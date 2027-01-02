import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron'
import { closeAllTeamEngines } from './lib/echo/team/team-engine'
import { cleanupActiveDemoOnQuitSync, cleanupStaleDemoSandboxes } from './lib/echo/demo-sandbox'
import { closeAllBriefingSyncServices } from './lib/briefing/runtime'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import dotenv from 'dotenv'
import { HTML_DELETE_SCRIPT } from '../src/lib/html-delete-script'
import { loadEnv, saveEnv, setConfigDir, setStateDir, getEnvPath } from './env'
import { registerAllIpc } from './ipc'
import { probeModelWithCredentials } from './lib/kimi'
import { runBootSequenceCore } from './lib/boot-sequence'
import { createBootCarouselCounter, resolveColdStartBootIndex } from './lib/boot-carousel'
import { bootCarouselIndexToVariant } from '../src/lib/boot-variant'
import { patchState, getCurrentState } from './ipc/state'
import { resolveAppPaths } from './lib/app-paths'
import { createStartupWatchdog } from './lib/startup-watchdog'
import { registerReportSchemePrivileges, registerReportProtocol } from './lib/report-protocol'
import { registerNotepadImageSchemePrivileges, registerNotepadImageProtocol } from './lib/notepad-image-protocol'
import { registerEchoAvatarSchemePrivileges, registerEchoAvatarProtocol } from './lib/echo-avatar-protocol'
import { syncConstitutionReportToLibrary, resolveBundledReportDir } from './lib/report-sync'
import { planLlmConfigs } from './lib/llm-configs'
import { seedDefaultBooks } from './lib/default-books'
import { ensureLibraryReadme } from './lib/library-readme'
import {
  applyMainWindowChrome, mainWindowChromeOptions, mainWindowVisibilityOptions,
  titleBarOverlayForTheme,
} from './lib/window-chrome'

// sp-report:// 特权注册必须在 app ready 之前
registerReportSchemePrivileges()
registerNotepadImageSchemePrivileges()
registerEchoAvatarSchemePrivileges()

// In packaged builds cwd is not writable for our config — macOS launches the
// .app with cwd=/ (read-only system volume → EROFS), Windows uses the install
// dir (may be Program Files → EPERM, and wiped on uninstall/update).
//
// We therefore keep runtime state (state.json) under the user's home dir
// (~/.studyparlor) by default. Dev mode keeps .env in cwd for convenience,
// but still writes state.json to ~/.studyparlor so dev and packaged builds
// share the same profile.
//
// E2E tests can override both dirs for full isolation.
const paths = resolveAppPaths({
  cwd: process.cwd(),
  homeDir: os.homedir(),
  e2eConfigDir: process.env.E2E_CONFIG_DIR,
  isPackaged: app.isPackaged,
})

setConfigDir(paths.configDir)
setStateDir(paths.stateDir)

if (process.env.E2E_CONFIG_DIR || !app.isPackaged) {
  // Only override userData/cache for isolated environments (E2E and dev).
  // Packaged builds keep Electron defaults under %APPDATA%/study-parlor.
  fs.mkdirSync(paths.userData, { recursive: true })
  fs.mkdirSync(paths.cache, { recursive: true })
  app.setPath('userData', paths.userData)
  app.setPath('cache', paths.cache)
}

dotenv.config({ path: getEnvPath() })

process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err)
})
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason)
})

let mainWindow: BrowserWindow | null = null
let fatalError: string | null = null
let pendingBootCfg: ReturnType<typeof loadEnv> | null = null
let bootCompleted = false
let ipcPrepared = false
let bootWorkReady = false
let demoJanitorScheduled = false
let bootInFlight: Promise<void> | null = null
let lastBootProgress: { stage: string; progress: number } | null = null
let bootT0 = 0
function bootTs(): string {
  if (!bootT0) bootT0 = Date.now()
  return `[+${String(Date.now() - bootT0).padStart(5, '0')}ms]`
}

const isDev = !!process.env.ELECTRON_RENDERER_URL
const isE2ESilent = process.env.E2E_SILENT === '1'

// Dev-only 启动健康看门狗：把整页 reload、init 重复、冷转换过慢、boot 卡死
// 等启动异常从隐晦日志信号变成显式报警 + 健康摘要。E2E 静默模式下默认关闭，
// 避免干扰基于日志的测试断言；启动健康 E2E（startup-health.spec.ts）通过
// E2E_STARTUP_WATCHDOG=1 显式开启并直接断言看门狗输出。
const watchdog = createStartupWatchdog({
  enabled: isDev && (!isE2ESilent || process.env.E2E_STARTUP_WATCHDOG === '1'),
})

if (isDev) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env.E2E_CDP_PORT || '9222')
  // dev 模式绕过系统代理自动检测（本机失效代理会拖慢首包本地连接）；LLM 调用在主进程 fetch 不受此影响
  app.commandLine.appendSwitch('no-proxy-server')
}

// 四案冷启动轮播 A(ink-a)→B(bleed-b)→C(bokeh-c)→D(original)：进程内 memo 一次（reload/HMR 不递增）。
// STUDY_BOOT_VARIANT 显式指定时不读也不递增持久化计数器（供单案隔离测试）。
const bootCarouselCounter = createBootCarouselCounter()
let memoCarouselIndex: number | null = null
function getResolvedBootCarouselIndex(): number {
  if (memoCarouselIndex !== null) return memoCarouselIndex
  memoCarouselIndex = resolveColdStartBootIndex({
    envValue: process.env.STUDY_BOOT_VARIANT,
    configDir: paths.configDir,
    counter: bootCarouselCounter,
  })
  return memoCarouselIndex
}
ipcMain.on('boot:carousel-variant-sync', (event) => {
  event.returnValue = getResolvedBootCarouselIndex()
})
ipcMain.on('boot:variant-sync', (event) => {
  event.returnValue = bootCarouselIndexToVariant(getResolvedBootCarouselIndex())
})

// 仅 E2E 诊断用（E2E_CAPTURE_HOOK=1 才激活）：从窗口 show 起在主进程自驱动抓帧环形缓存，
// 避免 CDP attach 延迟与 captureScreenshot 卡死造成前段黑屏盲区。正常 npm run dev 完全不运行。
const e2eCaptureEnabled = process.env.E2E_CAPTURE_HOOK === '1'
interface BootCaptureFrame {
  tMs: number
  ts: number
  bootProgress: number
  bootCompleted: boolean
  width: number
  height: number
  meanR: number
  meanG: number
  meanB: number
  centerMaxR: number
  centerContrast: number
  centerBallFraction: number
  jpegBase64: string
}
const bootCaptureFrames: BootCaptureFrame[] = []
let bootCaptureTimer: ReturnType<typeof setInterval> | null = null
let bootCaptureT0 = 0
let bootShownAt: number | null = null
let bootCompleteAt: number | null = null
let captureInFlight = false

function computeCaptureStats(img: Electron.NativeImage) {
  const bmp = img.getBitmap() // Windows BGRA
  const { width, height } = img.getSize()
  const step = 4
  let sumR = 0, sumG = 0, sumB = 0, n = 0
  let outerR = 0, outerN = 0
  let centerMaxR = 0
  let centerBallCount = 0, centerCount = 0
  const cx = width / 2, cy = height / 2, halfC = 110
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const k = (y * width + x) * 4
      const b = bmp[k], g = bmp[k + 1], r = bmp[k + 2]
      sumR += r; sumG += g; sumB += b; n++
      if (Math.abs(x - cx) <= halfC && Math.abs(y - cy) <= halfC) {
        centerCount++
        if (r > centerMaxR) centerMaxR = r
        if (r >= 48) centerBallCount++
      } else {
        outerR += r; outerN++
      }
    }
  }
  const meanR = n ? sumR / n : 0, meanG = n ? sumG / n : 0, meanB = n ? sumB / n : 0
  const bgR = outerN ? outerR / outerN : meanR
  return {
    width,
    height,
    meanR: +meanR.toFixed(2),
    meanG: +meanG.toFixed(2),
    meanB: +meanB.toFixed(2),
    centerMaxR: Math.round(centerMaxR),
    centerContrast: +(centerMaxR - bgR).toFixed(2),
    centerBallFraction: +(centerCount ? centerBallCount / centerCount : 0).toFixed(4),
  }
}

async function captureOneFrame(win: BrowserWindow, discardWarmup: boolean) {
  if (win.isDestroyed()) return null
  const wc = win.webContents
  if (discardWarmup) await wc.capturePage()
  const img = await wc.capturePage()
  if (!img || img.isEmpty()) return null
  const stats = computeCaptureStats(img)
  const small = img.getSize().width > 960 ? img.resize({ width: 960 }) : img
  return {
    ...stats,
    jpegBase64: small.toJPEG(75).toString('base64'),
  }
}

function startBootFrameCapture(win: BrowserWindow) {
  bootCaptureT0 = Date.now()
  bootShownAt = win.isVisible() ? bootCaptureT0 : null
  win.once('show', () => { bootShownAt = Date.now() })
  console.log('[e2e-capture] start t0 visible=' + win.isVisible())
  const tick = async () => {
    if (captureInFlight || win.isDestroyed()) return
    if (bootCompleteAt && Date.now() - bootCompleteAt > 4000) {
      if (bootCaptureTimer) clearInterval(bootCaptureTimer)
      bootCaptureTimer = null
      return
    }
    captureInFlight = true
    try {
      const f = await captureOneFrame(win, false)
      if (f) {
        const ts = Date.now()
        bootCaptureFrames.push({
          tMs: ts - bootCaptureT0,
          ts,
          bootProgress: lastBootProgress?.progress ?? 0,
          bootCompleted: bootCompleted || bootCompleteAt !== null,
          ...f,
        })
        if (bootCaptureFrames.length > 200) bootCaptureFrames.shift()
      }
    } catch {
      // 页面跳转或销毁期间 capturePage 失败可忽略，下一拍重试
    } finally {
      captureInFlight = false
    }
  }
  bootCaptureTimer = setInterval(() => { void tick() }, 120)
  // 安全上限 45s 后必停，释放内存
  setTimeout(() => {
    if (bootCaptureTimer) clearInterval(bootCaptureTimer)
    bootCaptureTimer = null
  }, 45000).unref?.()
  void tick()
}

function notifyBootCompleteCapture() {
  if (e2eCaptureEnabled && !bootCompleteAt) bootCompleteAt = Date.now()
}

if (e2eCaptureEnabled) {
  ipcMain.handle('e2e:capture-page', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return null
    return captureOneFrame(mainWindow, true)
  })
  ipcMain.handle('e2e:dump-boot-frames', () => ({
    frames: bootCaptureFrames.slice(),
    bootCompleteAt,
    bootCaptureT0,
    bootShownAt,
  }))
}


function verifyPackagedResources(): string | null {
  if (process.env.ELECTRON_RENDERER_URL) return null
  const required = [
    path.join(__dirname, '../preload/index.js'),
    path.join(__dirname, '../renderer/index.html')
  ]
  for (const file of required) {
    if (!fs.existsSync(file)) {
      return `打包资源缺失: ${file}`
    }
  }
  return null
}

async function bootstrap() {
  bootT0 = Date.now()
  console.log('[bootstrap] start', bootTs())

  // E2E tests can inject a temporary library path via environment variable.
  if (process.env.E2E_STUDY_LIBRARY_PATH) {
    process.env.STUDY_LIBRARY_PATH = process.env.E2E_STUDY_LIBRARY_PATH
    console.log('[bootstrap] E2E library override:', process.env.STUDY_LIBRARY_PATH, bootTs())
  }

  let cfg: ReturnType<typeof loadEnv> | undefined
  let needsSetup = false

  // Step 1: 加载配置
  try {
    cfg = loadEnv(process.env)
    if (!fs.existsSync(cfg.libraryPath)) {
      fs.mkdirSync(cfg.libraryPath, { recursive: true })
    }
    const testFile = path.join(cfg.libraryPath, '.write-test')
    fs.writeFileSync(testFile, '')
    fs.unlinkSync(testFile)
    console.log('[bootstrap] env loaded, library:', cfg.libraryPath, bootTs())
  } catch (err: any) {
    // 配置缺失 → 进入向导，不是 fatal
    console.log('[bootstrap] setup required:', err.message, bootTs())
    needsSetup = true
  }

  // Step 1.5: 打包后资源路径校验（仅生产模式）
  const resourceError = verifyPackagedResources()
  if (resourceError) {
    fatalError = resourceError
    console.error('[bootstrap] resource check failed:', resourceError)
  }

  // Step 1.6: sp-report:// 协议（宪法可视化报告 iframe 的内容来源）
  registerReportProtocol()
  registerNotepadImageProtocol()
  registerEchoAvatarProtocol(() => cfg?.libraryPath || process.env.STUDY_LIBRARY_PATH || '')

  // Step 2: 创建窗口（无论配置结果如何）
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    ...mainWindowVisibilityOptions(isE2ESilent),
    ...mainWindowChromeOptions(),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  applyMainWindowChrome(mainWindow)
  // 非 silent 创建即 show #1a1410 墨底并立即最大化，窗口前台可见（避免延迟 show 造成遮挡节流 rAF）
  if (!isE2ESilent) mainWindow.maximize()
  console.log('[bootstrap] window created', bootTs())
  if (e2eCaptureEnabled) startBootFrameCapture(mainWindow)

  ipcMain.on('window:sync-titlebar-theme', (event, isAcademic: boolean) => {
    if (process.platform !== 'win32') return
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win && !win.isDestroyed() && typeof win.setTitleBarOverlay === 'function') {
      win.setTitleBarOverlay(titleBarOverlayForTheme(Boolean(isAcademic)))
    }
  })

  // Timing instrumentation — renderer sends fire-and-forget timings;
  // handler must be registered before loadURL so the first logTiming
  // calls (during module evaluation) are received.
  ipcMain.on('log:timing', (_event, label: string, elapsed: number) => {
    console.log(`[renderer] ${label}  +${Math.round(elapsed)}ms`)
    watchdog.onRendererTiming(label, elapsed)
  })
  ipcMain.on('boot:work-ready', () => { bootWorkReady = true })

  // 提前在 loadURL 前完成 LLM 配置归一与全部业务 IPC 注册（幂等一次），
  // 使主进程在窗口 loadURL 后 ~100ms 即可开跑 boot 编舞，不再等 renderer 模块图下载完。
  if (!needsSetup && !fatalError && cfg) {
    prepareIpcOnce(cfg)
    pendingBootCfg = cfg
  }

  mainWindow.webContents.on('did-start-loading', () => {
    console.log('[bootstrap] renderer did-start-loading', bootTs())
    watchdog.onDidStartLoading()
  })
  mainWindow.webContents.on('did-finish-load', () => {
    console.log('[bootstrap] renderer did-finish-load', bootTs())
    watchdog.onDidFinishLoad()
    // 首屏加载完成后再异步清理上次进程异常退出残留的演示沙盒（绝不同步扫描 tmpdir，绝不动活跃沙盒）
    if (!demoJanitorScheduled) {
      demoJanitorScheduled = true
      setImmediate(() => {
        void cleanupStaleDemoSandboxes().catch(err => console.warn('[echo-demo] 启动 janitor 失败:', (err as Error)?.message))
      })
    }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    console.log('[bootstrap] loadURL start', bootTs())
    const devUrl = process.env.ELECTRON_RENDERER_URL.replace(/^http:\/\/localhost:/i, 'http://127.0.0.1:')
    mainWindow.loadURL(devUrl)
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  // loadURL 后立即开跑 boot 序列（共享 startBootOnce 单次在途逻辑），不等 did-finish-load
  if (!needsSetup && !fatalError) {
    setTimeout(() => {
      if (startBootOnce()) console.log('[bootstrap] early auto boot kicked without waiting did-finish-load', bootTs())
    }, 100)
  }

  // Keep external links in the system browser instead of navigating the app window.
  const isExternalLink = (targetUrl: string, currentUrl: string): boolean => {
    if (!/^https?:\/\//.test(targetUrl)) return false
    try {
      const target = new URL(targetUrl)
      const base = new URL(currentUrl || 'http://localhost')
      return target.origin !== base.origin
    } catch {
      return false
    }
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalLink(url, mainWindow?.webContents.getURL() ?? '')) {
      shell.openExternal(url).catch(err => console.error('[shell] openExternal failed:', err))
    }
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isExternalLink(url, mainWindow?.webContents.getURL() ?? '')) {
      event.preventDefault()
      shell.openExternal(url).catch(err => console.error('[shell] openExternal failed:', err))
    }
  })

  mainWindow.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    // sp-report:// 响应自带报告专属 CSP（见 lib/report-protocol.ts），不要覆盖
    if (details.url.startsWith('sp-report://')) {
      callback({ responseHeaders: details.responseHeaders })
      return
    }
    // HTML 删除模式的 srcdoc 内联脚本（html-srcdoc.ts 注入）被生产 CSP script-src 'self' 拦截；
    // 以 sha256 白名单放行，哈希运行时从同一常量计算，杜绝脚本改了忘同步 CSP 的漂移
    const htmlDeleteScriptCsp = `'sha256-${createHash('sha256').update(HTML_DELETE_SCRIPT, 'utf8').digest('base64')}'`
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          isDev
            ? "default-src 'self'; script-src 'self' 'unsafe-inline'; img-src 'self' data: https: file: sp-notepad-img: sp-echo-avatar:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' https://api.kimi.com; frame-src 'self' sp-report:"
            : `default-src 'self'; script-src 'self' ${htmlDeleteScriptCsp}; img-src 'self' data: https: file: sp-notepad-img: sp-echo-avatar:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' https://api.kimi.com; frame-src 'self' sp-report:`
        ]
      }
    })
  })

  // Step 3: IPC handlers
  ipcMain.handle('boot:fatal', () => fatalError)
  ipcMain.handle('boot:needsSetup', () => needsSetup)

  ipcMain.handle('setup:selectDirectory', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { canceled: true, path: null }
    }
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory'],
      title: '选择学习库目录'
    })
    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true, path: null }
    }
    return { canceled: false, path: result.filePaths[0] }
  })

  ipcMain.handle('setup:probeKey', async (_, args) => {
    // E2E tests can bypass the network probe for reliability.
    if (process.env.E2E_SKIP_PROBE === '1') {
      return { ok: true }
    }
    const { apiKey, baseUrl, model } = args
    const result = await probeModelWithCredentials({
      apiKey,
      baseUrl: baseUrl || 'https://api.kimi.com/coding/v1',
      model: model || 'kimi-k2.6'
    })
    return result
  })

  ipcMain.handle('setup:writeConfig', async (_, args) => {
    const { apiKey, baseUrl, model, libraryPath, name, profile_text, preferred_topics } = args

    fs.mkdirSync(libraryPath, { recursive: true })
    const testFile = path.join(libraryPath, '.write-test')
    fs.writeFileSync(testFile, '')
    fs.unlinkSync(testFile)

    const defaultBooksDir = app.isPackaged
      ? path.join(process.resourcesPath, 'default-books')
      : path.join(app.getAppPath(), 'resources', 'default-books')
    seedDefaultBooks(libraryPath, defaultBooksDir)
    await ensureLibraryReadme(libraryPath)

    // Mark setup as done BEFORE writing .env, because Vite dev server watches
    // .env and triggers a full-reload of the renderer — the reloaded page will
    // query boot:needsSetup immediately, so it must already be false.
    needsSetup = false

    // 1. Write .env
    saveEnv({ apiKey, baseUrl, model, libraryPath })

    // 2. Inject into process.env
    process.env.KIMI_API_KEY = apiKey
    process.env.KIMI_BASE_URL = baseUrl
    process.env.KIMI_MODEL = model
    process.env.STUDY_LIBRARY_PATH = libraryPath

    // 3. Reload config
    const newCfg = loadEnv(process.env)

    // 4. Update profile in state
    patchState({
      profile: {
        name,
        profile_text: profile_text || '',
        preferred_topics: preferred_topics || []
      }
    })

    // 5. Store config for when renderer requests boot
    pendingBootCfg = newCfg

    // 6. Notify renderer setup is done (triggers page transition to LoadingScreen)
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('setup:done')
    }
  })

  if (fatalError) return

  // Renderer calls this when LoadingScreen mounts and is ready to receive events
  ipcMain.handle('boot:start', async () => {
    console.log('[bootstrap] boot:start invoked', bootTs())
    if (!mainWindow || mainWindow.isDestroyed()) return { alreadyCompleted: false }
    if (bootCompleted) {
      console.log('[bootstrap] boot already completed, sending boot:complete on reload', bootTs())
      if (lastBootProgress) mainWindow.webContents.send('boot:progress', lastBootProgress.stage, lastBootProgress.progress)
      if (!mainWindow.isDestroyed()) mainWindow.webContents.send('boot:complete')
      watchdog.onBootComplete()
      return { alreadyCompleted: true }
    }
    // 自动启动已先行开跑或重复调用时共享在途 Promise；补发最近一次进度避免新监听器从 0 等起。
    if (!bootInFlight) {
      startBootOnce()
    } else if (lastBootProgress && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('boot:progress', lastBootProgress.stage, lastBootProgress.progress)
    }
    if (bootInFlight) await bootInFlight
    return { alreadyCompleted: false }
  })
  // needsSetup: wait for setup:writeConfig to trigger boot
}

function prepareIpcOnce(cfg: ReturnType<typeof loadEnv>) {
  if (ipcPrepared) return
  ipcPrepared = true
  // LLM 多配置：state.json 无配置时从 .env 播种首条；先于 registerAllIpc 生效。
  const planned = planLlmConfigs(getCurrentState(), { apiKey: cfg.apiKey, baseUrl: cfg.baseUrl, model: cfg.model })
  if (planned.changed) {
    patchState({ llmConfigs: planned.configs, activeLlmConfigId: planned.activeId })
  }
  const activeLlm = planned.configs.find(c => c.id === planned.activeId)!
  Object.assign(cfg, { apiKey: activeLlm.apiKey, baseUrl: activeLlm.baseUrl, model: activeLlm.model })
  registerAllIpc(cfg, () => mainWindow)
  console.log('[bootstrap] stage: register IPC done (pre-loadURL)', bootTs())
}

/** 主进程单次启动 boot 序列（自动提前启动与 renderer boot:start 共用；返回共享 Promise 或 null）。 */
function startBootOnce(): Promise<void> | null {
  if (bootCompleted || bootInFlight) return bootInFlight
  if (!mainWindow || mainWindow.isDestroyed()) return null
  const cfg = pendingBootCfg
  if (!cfg) return null
  pendingBootCfg = null
  prepareIpcOnce(cfg)
  console.log('[bootstrap] boot sequence start (early parallel)', bootTs())
  bootInFlight = runBootSequence(cfg, mainWindow)
    .then(() => {
      bootCompleted = true
      console.log('[bootstrap] boot sequence complete', bootTs())
      watchdog.onBootComplete()
    })
    .finally(() => { bootInFlight = null })
  return bootInFlight
}

async function runBootSequence(cfg: ReturnType<typeof loadEnv>, win: BrowserWindow) {
  const bootSeqStart = Date.now()

  // IPC 已在 loadURL 前注册完成（prepareIpcOnce 幂等兜底）；编舞不等 did-finish-load 立即推进，
  // 未订阅时发出的 progress 有 lastBootProgress 与 preload 缓存负责补发衔接。
  await runBootSequenceCore({
    prepareAndRegisterIpc: () => prepareIpcOnce(cfg),
    sendProgress: (stage, progress) => {
      lastBootProgress = { stage, progress }
      if (!win.isDestroyed()) win.webContents.send('boot:progress', stage, progress)
    },
    sendComplete: () => {
      notifyBootCompleteCapture()
      if (!win.isDestroyed()) win.webContents.send('boot:complete')
    },
    // 宪法可视化报告 → 学习库同步移出 boot:complete 之前，失败不影响启动。
    syncNonCriticalReport: () => {
      const bundledDir = resolveBundledReportDir(app.getAppPath(), __dirname)
      const sync = syncConstitutionReportToLibrary(cfg.libraryPath, bundledDir)
      if (sync.reportWritten || sync.sourceFilesSynced > 0) {
        console.log(
          '[bootstrap] constitution report synced to library:',
          sync.reportPath,
          `(html:${sync.reportWritten} source:${sync.sourceFilesSynced})`,
          bootTs()
        )
      }
    },
    onReportError: (err) => {
      console.warn('[bootstrap] constitution report sync failed:', err, bootTs())
    },
    durationMs: 4500,
    intervalMs: 40,
    isWorkReady: () => bootWorkReady,
    workReadyTimeoutMs: 5000,
  })
  console.log('[bootstrap] boot sequence total:', Date.now() - bootSeqStart, 'ms', bootTs())
}

app.whenReady().then(() => {
  console.log('[bootstrap] app.whenReady', bootTs())
  bootstrap()
})
app.on('window-all-closed', () => {
  mainWindow = null
  if (process.platform !== 'darwin') {
    // In dev mode, explicitly close any remaining webContents and exit.
    // This prevents electron.exe from lingering when the user clicks the
    // window close button, which would otherwise keep the DevTools port
    // and Vite dev-server connections alive.
    for (const wc of BrowserWindow.getAllWindows().map(w => w.webContents)) {
      if (!wc.isDestroyed()) wc.close()
    }
    app.quit()
  }
})
app.on('before-quit', () => {
  if (bootCaptureTimer) clearInterval(bootCaptureTimer)
  bootCaptureTimer = null
  console.log('[bootstrap] app before-quit')
  cleanupActiveDemoOnQuitSync()
  closeAllBriefingSyncServices()
  void closeAllTeamEngines()
})
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) bootstrap()
})

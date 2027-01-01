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
import { loadEnv, saveEnv, setConfigDir, setStateDir, getEnvPath, getConfigDir } from './env'
import { getBootCarouselVariantIndex } from './lib/boot-carousel'
import { registerAllIpc } from './ipc'
import { probeModelWithCredentials } from './lib/kimi'
import { createBootController, runBootSequenceCore } from './lib/boot-sequence'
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
let bootWorkReady = false
let demoJanitorScheduled = false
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
  app.commandLine.appendSwitch('remote-debugging-port', '9222')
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
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })
  applyMainWindowChrome(mainWindow)
  // 非 silent 创建即 show #1a1410 墨底并立即最大化，LoadingScreen 在已亮窗口内完整播放。
  if (!isE2ESilent) mainWindow.maximize()
  console.log('[bootstrap] window created', bootTs())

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
  // 同步返回本次冷启动轮播索引（memo 缓存，主进程生命周期内只递增一次）；必须在 loadURL 之前注册
  ipcMain.on('boot:carousel-variant-sync', (event) => {
    event.returnValue = getBootCarouselVariantIndex(getConfigDir())
  })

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
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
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

  // 原生 splash 使用与 LoadingScreen 1:1 的内联脚本；打包后 CSP script-src 'self' 需放行其精确 sha256。
  // 直接读取构建产物中的 <script> 原文计算哈希，避免 HTML 压缩或源码改动后白名单漂移。
  let splashScriptCsp = ''
  if (!isDev) {
    try {
      const builtHtml = fs.readFileSync(path.join(__dirname, '../renderer/index.html'), 'utf8')
      const splashScript = builtHtml.match(/<script>([\s\S]*?)<\/script>/)?.[1]
      if (splashScript !== undefined) {
        splashScriptCsp = ` 'sha256-${createHash('sha256').update(splashScript, 'utf8').digest('base64')}'`
      }
    } catch (err) {
      console.warn('[bootstrap] failed to compute splash script CSP hash:', err)
    }
  }
  const htmlDeleteScriptCsp = `'sha256-${createHash('sha256').update(HTML_DELETE_SCRIPT, 'utf8').digest('base64')}'`
  mainWindow.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    // sp-report:// 响应自带报告专属 CSP（见 lib/report-protocol.ts），不要覆盖
    if (details.url.startsWith('sp-report://')) {
      callback({ responseHeaders: details.responseHeaders })
      return
    }
    // HTML 删除模式的 srcdoc 内联脚本（html-srcdoc.ts 注入）被生产 CSP script-src 'self' 拦截；
    // 以 sha256 白名单放行，哈希运行时从同一常量计算，杜绝脚本改了忘同步 CSP 的漂移
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          isDev
            ? "default-src 'self'; script-src 'self' 'unsafe-inline'; img-src 'self' data: https: file: sp-notepad-img: sp-echo-avatar:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' https://api.kimi.com; frame-src 'self' sp-report:"
            : `default-src 'self'; script-src 'self' ${htmlDeleteScriptCsp}${splashScriptCsp}; img-src 'self' data: https: file: sp-notepad-img: sp-echo-avatar:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' https://api.kimi.com; frame-src 'self' sp-report:`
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

  const bootController = createBootController<ReturnType<typeof loadEnv>>({
    takeConfig: () => {
      const cfg = pendingBootCfg
      pendingBootCfg = null
      return cfg
    },
    run: async (cfg, sendProgress, sendComplete) => {
      console.log('[bootstrap] boot sequence start', bootTs())
      await runBootSequence(cfg, sendProgress, sendComplete)
      console.log('[bootstrap] boot sequence complete', bootTs())
    },
    onComplete: () => watchdog.onBootComplete(),
  })

  // Renderer 或首屏内联 splash 调用：幂等共享在途序列并补发最近一次真实进度。
  ipcMain.handle('boot:start', async (event) => {
    console.log('[bootstrap] boot:start invoked', bootTs())
    if (!mainWindow || mainWindow.isDestroyed()) return { alreadyCompleted: false }
    const { alreadyCompleted, done } = bootController.request(mainWindow.webContents, event.sender)
    if (alreadyCompleted) {
      console.log('[bootstrap] boot already completed, sending boot:complete on reload', bootTs())
    }
    await done
    return { alreadyCompleted }
  })

  if (!needsSetup && !fatalError) {
    pendingBootCfg = cfg!
    // 窗口创建并发起 loadURL 后立即并行启动（不等 did-finish-load / React 挂载），
    // 原生 splash 与稍后挂载的 LoadingScreen 通过进度事件与 bootStart 无缝接上。
    // 先让出 120ms 给主进程 webRequest 响应头钩子与 HTML 首绘，再进入同步 registerAllIpc，
    // 避免主进程同步 IPC 注册把首批网络响应堵在窗口 show 之后数秒（纯黑窗口）。
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        void bootController.request(mainWindow.webContents).done.catch(err => {
          console.error('[bootstrap] early boot sequence failed:', err, bootTs())
        })
      }
    }, 120)
  }
  // needsSetup: wait for setup:writeConfig to trigger boot
}

async function runBootSequence(
  cfg: ReturnType<typeof loadEnv>,
  sendProgress: (stage: string, progress: number) => void,
  sendComplete: () => void,
) {
  const bootSeqStart = Date.now()

  // 关键路径只做「LLM 配置归一 + IPC 注册 → 分阶段本地编舞 → boot:complete」，
  // 不阻塞等待模型网络探活（首屏揭示后单次后台 llmProbe 检查），也不跑宪法报告同步。
  await runBootSequenceCore({
    prepareAndRegisterIpc: () => {
      // LLM 多配置：state.json 无配置时从 .env 播种首条；先于 registerAllIpc 生效。
      const planned = planLlmConfigs(getCurrentState(), { apiKey: cfg.apiKey, baseUrl: cfg.baseUrl, model: cfg.model })
      if (planned.changed) {
        patchState({ llmConfigs: planned.configs, activeLlmConfigId: planned.activeId })
      }
      const activeLlm = planned.configs.find(c => c.id === planned.activeId)!
      Object.assign(cfg, { apiKey: activeLlm.apiKey, baseUrl: activeLlm.baseUrl, model: activeLlm.model })
      registerAllIpc(cfg, () => mainWindow)
      console.log('[bootstrap] stage: register IPC done', bootTs())
    },
    sendProgress,
    sendComplete,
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
    isWorkReady: () => bootWorkReady,
    workReadyTimeoutMs: 9000,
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
  console.log('[bootstrap] app before-quit')
  cleanupActiveDemoOnQuitSync()
  closeAllBriefingSyncServices()
  void closeAllTeamEngines()
})
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) bootstrap()
})

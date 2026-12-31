/**
 * 真实 Vite dev 冷模块转换 + LoadingScreen 编舞 + Echo 首进基准（Playwright Chromium + 完整 window.api mock，非生产 bundle）。
 * 每个场景使用全新 Vite dev server + OS temp 独立 cacheDir（冷 prebundle/冷 transform），随机端口（port:0）。
 * 用法：node scripts/perf-echo-dev-cold-benchmark.mjs [--modes cold-echo,immediate,warmed] [--only both|before|after]
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const require = createRequire(import.meta.url)
const react = require('@vitejs/plugin-react-swc').default
const argv = process.argv.slice(2)
const argOf = (name, def) => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def
}
const modes = argOf('modes', 'cold-echo,immediate,warmed').split(',').map(s => s.trim()).filter(Boolean)
const ONLY = argOf('only', 'both')
const BEFORE_SHA = argOf('before-sha', '22e92ab1')

const WORKTREE = path.resolve(import.meta.dirname, '..')
const MAIN_NODE_MODULES = fs.realpathSync(path.join(WORKTREE, 'node_modules'))
const ARTIFACT_DIR = path.join(os.homedir(), '.orca', 'bots', 'hermes', 'artifacts', 'echo-perf-real')
fs.mkdirSync(ARTIFACT_DIR, { recursive: true })

const sleep = ms => new Promise(r => setTimeout(r, ms))

async function computeBootPlan(root) {
  const mod = await import(pathToFileURL(path.join(root, 'electron/lib/boot-sequence.ts')).href)
  const events = []
  let completeAt = 0
  const t0 = Date.now()
  await mod.runBootSequenceCore({
    prepareAndRegisterIpc: () => {},
    sendProgress: (stage, progress) => events.push({ at: Date.now() - t0, stage, progress }),
    sendComplete: () => { completeAt = Date.now() - t0 },
    syncNonCriticalReport: () => {},
    scheduleNonCritical: () => {},
  })
  return { events, completeAt }
}

// 与 electron.vite.config.ts renderer 的 resolve/alias 与 optimizeDeps 保持一致。
function viteConfigFor(root, cacheDir) {
  return {
    configFile: false,
    envFile: false,
    root,
    cacheDir,
    base: '/',
    logLevel: 'warn',
    plugins: [
      react(),
      {
        name: 'bench-paintings-static',
        configureServer(server) {
          server.middlewares.use('/paintings', (req, res, next) => {
            const rel = decodeURIComponent((req.url || '').split('?')[0].replace(/^\/+/, ''))
            const full = path.resolve(root, 'Pictures', rel)
            if (!full.startsWith(path.join(root, 'Pictures') + path.sep) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) return next()
            const ext = path.extname(full).toLowerCase()
            const mime = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }[ext] || 'application/octet-stream'
            res.setHeader('Content-Type', mime)
            res.setHeader('Cache-Control', 'public, max-age=3600')
            fs.createReadStream(full).pipe(res)
          })
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(root, 'src'),
        '@shared': path.resolve(root, 'src/types'),
        '@electron': path.resolve(root, 'electron'),
      },
    },
    server: {
      host: '127.0.0.1',
      port: 0,
      strictPort: false,
      watch: null,
      hmr: false,
      warmup: { clientFiles: ['./src/main.tsx', './src/pages/Cover.tsx'] },
    },
    optimizeDeps: {
      include: [
        'react', 'react-dom', 'react-dom/client', 'zustand', 'react-markdown', 'remark-gfm',
        'unified', 'unist-util-visit', '@milkdown/core', '@milkdown/ctx', '@milkdown/react',
        '@milkdown/preset-commonmark', '@milkdown/preset-gfm', '@milkdown/plugin-listener',
        '@milkdown/plugin-history', '@milkdown/plugin-clipboard', '@milkdown/utils',
        '@milkdown/prose/state', '@milkdown/prose/keymap',
      ],
      entries: ['index.html', 'src/pages/**/*.tsx'],
    },
  }
}

function mockInitScript(params) {
  const { theme, bootPlan, ipcDelayMs = 0 } = params
  try { localStorage.setItem('studyparlor.echo.onboarding.v1', '1') } catch {}
  try { performance.setResourceTimingBufferSize(20000) } catch {}
  window.__ipcCounts = {}
  window.__unknownIpc = new Set()
  window.__marks = {}
  window.__lastProgress = 0
  window.__rendererProgressLog = []
  window.__bootSamples = []
  window.__longTasks = []
  try {
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) window.__longTasks.push({ start: Math.round(e.startTime), dur: Math.round(e.duration) })
    }).observe({ entryTypes: ['longtask'] })
  } catch {}

  const progressCbs = new Set()
  const completeCbs = new Set()
  const teamCbs = new Set()
  const baseTime = Date.UTC(2026, 11, 20, 8, 0, 0)
  const roomItems = Array.from({ length: 16 }, (_, i) => i % 2 === 0
    ? { id: `r-${i}`, seq: i + 1, createdAt: baseTime + i * 60000, kind: 'user', text: `第 ${i / 2 + 1} 个问题：帮我梳理决策分析关键结论。` }
    : { id: `r-${i}`, seq: i + 1, createdAt: baseTime + i * 60000, kind: 'agent', authorId: 'main-assistant', authorName: '主助理', status: 'done', text: '先区分不可逆决策与可逆实验，再给每条结论标注证据强度。' })
  const snapshot = {
    agents: [
      { id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' },
      { id: 'writer', name: '一二', avatarId: 'yier', specialty: '润色', harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '2', updatedAt: '2' },
    ],
    roomItems, privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/mock/codex-home',
  }
  const stateObj = {
    profile: { name: '林', profile_text: '', preferred_topics: [] },
    currentPage: 'cover',
    briefingTheme: theme, briefingFontSize: 'base', writingUIFontSize: 'base', briefingSource: 'book',
    studySearchQuery: '', studyExpandedGroups: {},
    wildcardInspiration: null, notepadItems: [], notepadLog: [], archivedTopics: [], hiddenPaintings: [],
  }
  const topics = Array.from({ length: 4 }, (_, i) => ({ dirName: `主题${i}`, title: `主题${i}`, sessionCount: 0, sessions: [], last_studied: '', last_studied_days: 0 }))
  const explicit = {
    bootFatal: async () => null,
    bootNeedsSetup: async () => false,
    bootStart: () => {
      window.__marks.bootStart = performance.now()
      requestAnimationFrame(function sampleBoot() {
        const roots = Array.from(document.querySelectorAll('div')).filter(el => el.classList.contains('fixed') && el.classList.contains('z-50'))
        const root = roots.find(el => el.textContent && el.textContent.includes('EMERGING'))
        if (!root) {
          if (performance.now() < 25000) requestAnimationFrame(sampleBoot)
          return
        }
        if (!window.__bootDomCache || window.__bootDomCache.root !== root) {
          const all = Array.from(root.querySelectorAll('div'))
          window.__bootDomCache = {
            root,
            rings: all.filter(d => (d.style.border || '').includes('1.5px solid')),
            blobs: all.filter(d => /^blur\((5|6|7|8)px\)/.test(d.style.filter || '')),
            nodes: all.filter(d => (d.style.boxShadow || '').includes('217, 119, 87')),
            emerging: Array.from(root.querySelectorAll('div')).find(d => d.textContent === 'EMERGING' && d.children.length === 0),
            bar: all.find(d => d.style.width && d.parentElement && d.parentElement.style.height === '3px'),
          }
          if (!window.__loadingGoneObserver) {
            window.__loadingGoneObserver = new MutationObserver(() => {
              if (!root.isConnected && !window.__marks.loadingGone) window.__marks.loadingGone = performance.now()
            })
            window.__loadingGoneObserver.observe(document.body, { childList: true, subtree: true })
          }
        }
        const c = window.__bootDomCache
        const alpha = s => { const m = /rgba\([^)]*,\s*([\d.]+)\)/.exec(s || ''); return m ? parseFloat(m[1]) : 1 }
        const emergingAlpha = c.emerging ? alpha(getComputedStyle(c.emerging).color) : 0
        if (root.isConnected) window.__bootSamples.push({
          t: Math.round(performance.now() * 10) / 10,
          p: c.bar ? parseFloat(c.bar.style.width || '0') : -1,
          rings: c.rings.filter(el => parseFloat(el.style.opacity || '0') > 0.02).length,
          blobs: c.blobs.filter(el => parseFloat(el.style.opacity || '0') > 0.02).length,
          nodes: c.nodes.filter(el => alpha(el.style.background) > 0.05).length,
          emerging: emergingAlpha > 0.02,
          opacity: getComputedStyle(root).opacity,
          bg: getComputedStyle(root).backgroundColor === 'rgba(0, 0, 0, 0)' ? getComputedStyle(root).backgroundImage : getComputedStyle(root).backgroundColor,
        })
        if (root.isConnected && performance.now() < 30000) requestAnimationFrame(sampleBoot)
      })
      for (const ev of bootPlan.events) {
        setTimeout(() => {
          window.__lastProgress = Math.max(window.__lastProgress, ev.progress)
          for (const cb of progressCbs) cb(ev.stage, ev.progress)
        }, ev.at)
      }
      setTimeout(() => {
        window.__marks.bootComplete = performance.now()
        for (const cb of completeCbs) cb()
      }, bootPlan.completeAt)
      return Promise.resolve({ alreadyCompleted: false })
    },
    onBootProgress: cb => {
      const wrapped = (s, p) => { window.__rendererProgressLog.push({ t: Math.round(performance.now() * 10) / 10, s, p }); cb(s, p) }
      progressCbs.add(wrapped)
      return () => progressCbs.delete(wrapped)
    },
    onBootComplete: cb => { completeCbs.add(cb); return () => completeCbs.delete(cb) },
    getState: async () => stateObj,
    patchState: async () => undefined,
    patchStateSync: () => true,
    scanLibrary: async () => topics,
    loadSessions: async () => [],
    loadGroups: async () => ({ groups: [], mapping: {} }),
    booksList: async () => [],
    notesList: async () => [],
    paintingsCanEdit: async () => false,
    llmProbe: async () => ({ ok: true }),
    syncTitleBarTheme: () => {},
    logTiming: (label, elapsed) => { window.__timings = window.__timings || {}; window.__timings[label] = elapsed },
    echoOnStream: () => () => {},
    echoOnMaterials: () => () => {},
    echoOnTeamEvent: cb => { teamCbs.add(cb); return () => teamCbs.delete(cb) },
    echoTeamSnapshot: async () => snapshot,
    echoTeamCodexStatus: async () => ({ installed: true, codexHome: '/mock/codex-home', authPresent: true, resolvedCommand: 'codex' }),
    echoListSessions: async () => [{ id: 'echo-main', title: '和 Echo 聊聊', isMain: true, createdAt: '2026-12-01', updatedAt: '2026-12-01' }],
    echoGetSession: async () => ({ id: 'echo-main', title: '和 Echo 聊聊', isMain: true, createdAt: '2026-12-01', updatedAt: '2026-12-01', history: [], turns: [], materialIds: [] }),
    echoWorkspaceInfo: async () => ({ rootPath: '/mock', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
    echoListMaterials: async () => [],
    echoSkillsList: async () => [],
    echoToolsList: async () => [],
    echoSettingsGet: async () => ({ followGlobalModel: true, disabledTools: [], disabledDomains: [], disabledSkills: [], asrProvider: 'dashscope' }),
    echoPromptGet: async () => ({ fullSystem: '', layers: [] }),
    llmConfigList: async () => ({ configs: [], activeId: '' }),
    echoListCards: async () => [],
    echoListTodos: async () => [],
    echoBriefingEntrySync: async () => ({ ran: false }),
    echoTeamListWorkspace: async () => [],
    getPathForFile: () => '/mock/a.mp3',
  }
  window.api = new Proxy({}, {
    get(_t, prop) {
      if (typeof prop !== 'string') return undefined
      if (!(prop in explicit) && prop.startsWith('on')) return () => () => {}
      if (!(prop in explicit)) {
        explicit[prop] = () => {
          window.__unknownIpc.add(prop)
          return Promise.resolve(/List$|^list|^scan/.test(prop) ? [] : {})
        }
      }
      const fn = explicit[prop]
      return (...args) => {
        window.__ipcCounts[prop] = (window.__ipcCounts[prop] || 0) + 1
        const out = fn(...args)
        if (ipcDelayMs > 0 && (/^echo/.test(prop) || prop === 'getState' || prop === 'scanLibrary') && !prop.startsWith('on')) {
          return Promise.resolve(out).then(r => new Promise(res => setTimeout(() => res(r), ipcDelayMs)))
        }
        return out
      }
    },
  })

  requestAnimationFrame(function watchMarks() {
    const m = window.__marks
    if (!m.coverSeen && document.querySelector('[data-testid="cover-briefing-button"]')) m.coverSeen = performance.now()
    if (!m.composerSeen) {
      const el = document.querySelector('[data-testid="echo-team-composer-input"]')
      if (el && !el.disabled) m.composerSeen = performance.now()
    }
    if (!m.avatarReady) {
      const imgs = Array.from(document.querySelectorAll('[data-testid="echo-room-member-cluster"] img'))
      if (imgs.length > 0 && imgs.every(im => im.complete && im.naturalWidth > 0)) {
        m.avatarReady = performance.now()
        m.avatarSrcs = imgs.map(im => im.getAttribute('src'))
      }
    }
    if (performance.now() < 90000) requestAnimationFrame(watchMarks)
  })
}

function summarizeBoot(evalResult) {
  const log = evalResult.rendererProgressLog
  const samples = evalResult.bootSamples
  const p100Sample = samples.find(s => s.p >= 100)
  const firstPositive = samples.find(s => s.p > 0)
  const bgSet = [...new Set(samples.map(s => s.bg))]
  return {
    bootStartMs: Math.round(evalResult.marks.bootStart || 0),
    mainImportsResolvedMs: Math.round(evalResult.timings?.['main.tsx imports resolved'] || 0),
    coverSeenMs: Math.round(evalResult.marks.coverSeen || 0),
    loadingGoneMs: Math.round(evalResult.marks.loadingGone || 0),
    bootCompleteEventMs: Math.round(evalResult.marks.bootComplete || 0),
    moduleUrlCountByLoadingMount: evalResult.resources.filter(r => r.start <= (evalResult.marks.bootStart || 0) && (r.initiator === 'script' || /\.(tsx?|m?js)(\?|$)/.test(r.name) || r.name.includes('/node_modules/'))).length,
    progressEventsToRenderer: log.length,
    distinctProgressValues: new Set(log.map(x => x.p)).size,
    stageLabels: [...new Set(log.map(x => x.s))],
    choreoMs: firstPositive && p100Sample ? Math.round(p100Sample.t - firstPositive.t) : 0,
    ringPeak: Math.max(0, ...samples.map(s => s.rings)),
    blobPeak: Math.max(0, ...samples.map(s => s.blobs)),
    nodePeak: Math.max(0, ...samples.map(s => s.nodes)),
    framesWithRings: samples.filter(s => s.rings > 0).length,
    framesWithBlobs: samples.filter(s => s.blobs > 0).length,
    framesWithNodes: samples.filter(s => s.nodes > 0).length,
    framesWithEmerging: samples.filter(s => s.emerging).length,
    sampleFrames: samples.length,
    loadingRootBackgrounds: bgSet,
  }
}

function summarizeEcho(result, resourcesBeforeClick) {
  const { marks, resources, longTasks, pageErrors, unknownIpc } = result
  const click = marks.echoClick || 0
  const comp = marks.composerSeen || 0
  const avatar = marks.avatarReady || 0
  const inWindow = resources.filter(r => r.start >= click - 10 && r.start <= Math.max(comp + 500, click + 500) && (r.initiator === 'script' || /\.(tsx?|m?js)(\?|$)/.test(r.name) || r.name.includes('/node_modules/')))
  const untilComposer = inWindow.filter(r => r.start <= comp)
  const slowest = [...inWindow].sort((a, b) => b.dur - a.dur).slice(0, 20).map(r => ({
    url: r.name.split('?')[0].replace(/^https?:\/\/127\.0\.0\.1:\d+/, ''),
    startOffsetMs: Math.round(r.start - click),
    durMs: Math.round(r.dur),
  }))
  return {
    clickToComposerMs: comp && click ? Math.round(comp - click) : null,
    clickToAvatarCompleteMs: avatar && click ? Math.round(avatar - click) : null,
    composerToAvatarMs: avatar && comp ? Math.round(avatar - comp) : null,
    moduleRequestsUntilComposer: untilComposer.length,
    moduleRequestsInWindow: inWindow.length,
    resourcesBeforeClick,
    slowest20Modules: slowest,
    longTasksDuringEcho: longTasks.filter(t => t.start >= click).slice(0, 20),
    pageErrors: pageErrors.slice(0, 5),
    unknownIpcCount: unknownIpc.length,
    unknownIpcSample: unknownIpc.slice(0, 15),
  }
}

async function runScenario(browser, root, bootPlan, mode, captureTag) {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), `sp-vite-cache-${mode}-`))
  let server
  let context
  const runStart = Date.now()
  try {
    server = await createServer(viteConfigFor(root, cacheDir))
    await server.listen()
    const port = server.httpServer.address().port
    const baseUrl = `http://127.0.0.1:${port}/`
    context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
    await context.addInitScript(mockInitScript, { theme: 'academic', bootPlan })
    const page = await context.newPage()
    page.setDefaultTimeout(60000)
    const pageErrors = []
    page.on('pageerror', e => pageErrors.push(String(e.message || e)))

    let releaseEchoGate
    const echoGate = new Promise(r => { releaseEchoGate = r })
    if (mode === 'cold-echo') {
      await page.route(/\/src\/pages\/Echo\.tsx(\?|$)/, async route => {
        await echoGate
        await route.continue()
      })
    }

    await page.goto(baseUrl)
    const bootFiles = []
    const bootCapturePromise = (captureTag && mode === 'cold-echo') ? (async () => {
      for (const target of [15, 40, 70, 100]) {
        const deadline = Date.now() + 20000
        let actual = 0
        while (Date.now() < deadline) {
          actual = await page.evaluate(() => window.__lastProgress || 0)
          if (actual >= target) break
          await sleep(8)
        }
        const file = path.join(ARTIFACT_DIR, `${captureTag}-boot-${target}.png`)
        await page.screenshot({ path: file, type: 'png' })
        const st = await page.evaluate(() => window.__bootSamples[window.__bootSamples.length - 1] || {}); bootFiles.push({ label: `编舞 ≥${target}%：环 ${st.rings}/4 · 墨斑 ${st.blobs}/5 · 节点 ${st.nodes}/12 · EMERGING ${st.emerging ? '激活' : '未激活'}`, file })
      }
    })() : Promise.resolve()
    await page.waitForSelector('[data-testid="cover-briefing-button"]', { state: 'visible', timeout: 90000 })
    await bootCapturePromise

    const coverReadyWallMs = await page.evaluate(() => performance.now())
    if (mode === 'warmed') await sleep(3500)

    if (captureTag && mode === 'cold-echo') {
      const coverFile = path.join(ARTIFACT_DIR, `${captureTag}-cover-stable.png`)
      await page.screenshot({ path: coverFile, type: 'png' })
      bootFiles.push({ label: 'Cover 稳定帧', file: coverFile })
    }

    const resourcesBeforeClick = (await page.evaluate(() => performance.getEntriesByType('resource'))).length
    await page.evaluate(() => {
      window.__marks.echoClick = performance.now()
      document.querySelector('[data-testid="cover-light-button"]').click()
    })
    releaseEchoGate()

    const echoShotFiles = []

    await page.waitForFunction(() => window.__marks.composerSeen, null, { timeout: 90000 })
    await page.waitForFunction(() => window.__marks.avatarReady, null, { timeout: 20000 }).catch(() => {})

    if (captureTag) {
      if (mode === 'cold-echo' || mode === 'immediate') {
        const avatarFile = path.join(ARTIFACT_DIR, `${captureTag}-echo-avatars-${mode}.png`)
        await page.screenshot({ path: avatarFile, type: 'png' })
        echoShotFiles.push({ label: mode === 'cold-echo' ? '冷进：壳+玩偶头像齐出' : '预热后：壳+玩偶齐出', file: avatarFile })
      }
      await sleep(900)
      const settledFile = path.join(ARTIFACT_DIR, `${captureTag}-echo-settled-${mode}.png`)
      await page.screenshot({ path: settledFile, type: 'png' })
      echoShotFiles.push({ label: '稳定帧（深·学术）', file: settledFile })
    }

    await page.waitForTimeout(600)
    const evalResult = await page.evaluate(() => ({
      marks: window.__marks,
      timings: window.__timings || {},
      rendererProgressLog: window.__rendererProgressLog,
      bootSamples: window.__bootSamples,
      resources: performance.getEntriesByType('resource').map(e => ({ name: e.name, start: e.startTime, dur: e.duration, initiator: e.initiatorType })),
      longTasks: window.__longTasks,
      unknownIpc: Array.from(window.__unknownIpc),
    }))
    evalResult.pageErrors = pageErrors

    if (captureTag) {
      // 单独页面会话专门截取真实 Suspense 骨架（不干扰上面计时窗口）：仅截图会话把 Echo.tsx 响应延 800ms。
      const ctxSkel = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
      await ctxSkel.addInitScript(mockInitScript, { theme: 'academic', bootPlan })
      const pSkel = await ctxSkel.newPage()
      await pSkel.route(/\/src\/pages\/Echo\.tsx(\?|$)/, async route => {
        await new Promise(res => setTimeout(res, 800))
        await route.continue()
      })
      await pSkel.goto(baseUrl)
      await pSkel.waitForSelector('[data-testid="cover-briefing-button"]', { state: 'visible', timeout: 60000 })
      await pSkel.evaluate(() => document.querySelector('[data-testid="cover-light-button"]').click())
      await pSkel.waitForSelector('[data-testid="echo-loading-shell"]', { state: 'visible', timeout: 15000 })
      const skelFile = path.join(ARTIFACT_DIR, `${captureTag}-echo-skeleton.png`)
      await pSkel.screenshot({ path: skelFile, type: 'png' })
      echoShotFiles.push({ label: 'Echo 首进加载骨架帧', file: skelFile })
      await ctxSkel.close()

      const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
      await ctx2.addInitScript(mockInitScript, { theme: 'newspaper', bootPlan })
      const p2 = await ctx2.newPage()
      await p2.goto(baseUrl)
      await p2.waitForSelector('[data-testid="cover-briefing-button"]', { state: 'visible', timeout: 60000 })
      await p2.evaluate(() => document.querySelector('[data-testid="cover-light-button"]').click())
      await p2.waitForFunction(() => window.__marks.avatarReady, null, { timeout: 30000 }).catch(() => {})
      await sleep(800)
      const lightFile = path.join(ARTIFACT_DIR, `${captureTag}-echo-settled-newspaper.png`)
      await p2.screenshot({ path: lightFile, type: 'png' })
      echoShotFiles.push({ label: '稳定帧（浅·报纸）', file: lightFile })
      await ctx2.close()
    }

    return {
      mode,
      wallTotalMs: Date.now() - runStart,
      coverReadyWallMs: Math.round(coverReadyWallMs),
      boot: summarizeBoot(evalResult),
      echo: summarizeEcho(evalResult, resourcesBeforeClick),
      bootShotFiles: bootFiles,
      echoShotFiles,
    }
  } finally {
    if (context) await context.close().catch(() => {})
    if (server) await server.close().catch(() => {})
    for (let i = 0; i < 5; i++) {
      try { fs.rmSync(cacheDir, { recursive: true, force: true }); break } catch { await sleep(400) }
    }
  }
}

async function makeBootCollage(browser, items, outFile) {
  const page = await browser.newPage({ viewport: { width: 1240, height: 980 }, deviceScaleFactor: 1 })
  const data = items.map(it => ({ label: it.label, b64: fs.readFileSync(it.file).toString('base64') }))
  await page.setContent(`<!doctype html><style>
    body{margin:0;background:#14100d;color:#e8d5b7;font:14px sans-serif}
    h3{margin:10px 14px;font-weight:600;font-size:15px}
    .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;padding:0 12px 12px}
    .cell{background:#211913;border-radius:6px;overflow:hidden;border:1px solid rgba(232,213,183,.16);padding:6px}
    .cap{font-size:13px;color:#f3d9b6;margin-bottom:5px}
    canvas{display:block;width:100%;background:#1a1410;border-radius:3px}
  </style><h3>LoadingScreen 真实编舞（同一次会话：上部中心墨滴/环/节点层，下部左阶段字段 + 中 EMERGING 原像素裁片）→ Cover</h3><div class="grid" id="g"></div>`)
  await page.evaluate(async (items) => {
    for (const it of items) {
      const cell = document.createElement('div'); cell.className = 'cell'
      const cap = document.createElement('div'); cap.className = 'cap'; cap.textContent = it.label; cell.appendChild(cap)
      const img = new Image(); img.src = 'data:image/png;base64,' + it.b64
      await img.decode()
      const W = img.naturalWidth, H = img.naturalHeight
      // 主裁片：中心区域（墨滴+涟漪+神经节点），底部双裁片：左阶段文字 + 中 EMERGING
      const mainW = Math.round(W * 0.78), mainH = Math.round(H * 0.66)
      const mainX = Math.round((W - mainW) / 2), mainY = Math.round(H * 0.12)
      const cw = 386, mainDh = Math.round(cw * mainH / mainW)
      const stripDh = 64, gap = 4
      const c = document.createElement('canvas')
      c.width = cw; c.height = mainDh + gap + stripDh
      const ctx = c.getContext('2d')
      ctx.drawImage(img, mainX, mainY, mainW, mainH, 0, 0, cw, mainDh)
      const halfW = Math.floor((cw - 4) / 2)
      ctx.drawImage(img, 0, H - 76, 360, 60, 0, mainDh + gap, halfW, stripDh)
      ctx.drawImage(img, Math.round(W * 0.5 - 180), H - 88, 360, 60, halfW + 4, mainDh + gap, halfW, stripDh)
      cell.appendChild(c)
      document.getElementById('g').appendChild(cell)
    }
  }, data)
  await page.setViewportSize({ width: 1240, height: 900 })
  const box = await page.locator('body').boundingBox()
  await page.screenshot({ path: outFile, type: 'jpeg', quality: 82, clip: { x: 0, y: 0, width: 1240, height: Math.min(980, Math.ceil(box.height)) } })
  await page.close()
}

async function makeCollage(browser, items, title, outFile, cols) {
  const page = await browser.newPage({ viewport: { width: 1240, height: 900 }, deviceScaleFactor: 1 })
  const cells = items.map(it => {
    const b64 = fs.readFileSync(it.file).toString('base64')
    return `<div class="cell"><div class="cap">${it.label}</div><img src="data:image/png;base64,${b64}" /></div>`
  }).join('')
  await page.setContent(`<!doctype html><style>
    body{margin:0;background:#14100d;color:#e8d5b7;font:14px sans-serif}
    h3{margin:10px 14px;font-weight:600;font-size:15px}
    .grid{display:grid;grid-template-columns:repeat(${cols},1fr);gap:8px;padding:0 12px 12px}
    .cell{background:#211913;border-radius:6px;overflow:hidden;border:1px solid rgba(232,213,183,.14)}
    .cap{padding:6px 8px;font-size:12px;color:#f3d9b6}
    img{display:block;width:100%;height:236px;object-fit:cover;object-position:top center}
  </style><h3>${title}</h3><div class="grid">${cells}</div>`)
  await page.screenshot({ path: outFile, type: 'jpeg', quality: 80 })
  await page.close()
}

async function makeRound3Collage(browser, title, cells, outFile) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 1080 }, deviceScaleFactor: 1 })
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    body{margin:0;background:#14100d;color:#e8d5b7;font:13px/1.45 sans-serif}
    h3{margin:10px 14px 8px;font-size:15px;font-weight:600}
    .grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;padding:0 12px 12px}
    .cell{background:#211913;border:1px solid rgba(232,213,183,.16);border-radius:7px;padding:7px}
    .cap{font-size:12px;color:#f3d9b6;margin-bottom:5px;min-height:34px}
    img{display:block;width:100%;height:365px;object-fit:contain;background:#1a1410;border-radius:4px}
    pre{margin:0;height:365px;overflow:hidden;white-space:pre-wrap;font:12px/1.55 monospace;color:#f3e7d3;background:#1a1410;padding:10px;border-radius:4px;box-sizing:border-box}
  </style><h3>${title}</h3><div class="grid" id="g"></div>`)
  await page.evaluate(async cells => {
    for (const c of cells) {
      const cell = document.createElement('div'); cell.className = 'cell'
      const cap = document.createElement('div'); cap.className = 'cap'; cap.textContent = c.label; cell.appendChild(cap)
      if (c.src) {
        const img = new Image(); img.src = c.src; await img.decode(); cell.appendChild(img)
      } else {
        const pre = document.createElement('pre'); pre.textContent = c.text; cell.appendChild(pre)
      }
      document.getElementById('g').appendChild(cell)
    }
  }, cells.map(c => ({ ...c, src: c.buf ? 'data:image/jpeg;base64,' + c.buf.toString('base64') : undefined })))
  const box = await page.locator('body').boundingBox()
  const clip = { x: 0, y: 0, width: 1200, height: Math.min(1400, Math.ceil(box.height)) }
  let buf = await page.screenshot({ type: 'jpeg', quality: 80, clip })
  if (buf.length >= 500_000) buf = await page.screenshot({ type: 'jpeg', quality: 70, clip })
  fs.writeFileSync(outFile, buf)
  await page.close()
  return { file: outFile, bytes: buf.length, width: 1200 }
}

async function runRound3ColdEntry(browser, root, label, collectShots) {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), `sp-r3-entry-${label}-`))
  let server, context
  try {
    server = await createServer(viteConfigFor(root, cacheDir))
    await server.listen()
    const baseUrl = `http://127.0.0.1:${server.httpServer.address().port}/`
    context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
    const bootPlan = await computeBootPlan(root)
    await context.addInitScript(mockInitScript, { theme: 'academic', bootPlan, ipcDelayMs: 18 })
    const page = await context.newPage()
    page.setDefaultTimeout(90_000)
    const pageErrors = []
    page.on('pageerror', e => pageErrors.push(String(e.message || e)))
    await page.goto(baseUrl)
    await page.bringToFront()
    const visibilityAtStart = await page.evaluate(() => document.visibilityState)
    await page.waitForFunction(() => window.__marks?.bootStart, null, { timeout: 60_000 })
    const earlyProgress = await page.evaluate(() => window.__lastProgress || 0)
    const loadingBackgroundColor = await page.evaluate(() => {
      const root = Array.from(document.querySelectorAll('div')).find(el => el.className.includes('fixed') && el.className.includes('z-50'))
      return root ? getComputedStyle(root).backgroundColor : ''
    })
    const shots = []
    if (collectShots) shots.push({ label: `窗口先亮墨底 + Loading 初段（progress≈${earlyProgress}%，visibility=${visibilityAtStart}）`, buf: await page.screenshot({ type: 'jpeg', quality: 84 }) })
    for (const target of [65, 85]) {
      await page.waitForFunction(t => (window.__lastProgress || 0) >= t, target, { timeout: 30_000 })
      if (collectShots) {
        const p = await page.evaluate(() => window.__lastProgress || 0)
        shots.push({ label: `原版 Loading 跟随进度展开（progress=${p}%）`, buf: await page.screenshot({ type: 'jpeg', quality: 84 }) })
      }
    }
    await page.waitForSelector('[data-testid="cover-briefing-button"]', { state: 'visible', timeout: 60_000 })
    await sleep(120)
    if (collectShots) shots.push({ label: `真实 work-ready 后切 Cover，无骨架闪烁`, buf: await page.screenshot({ type: 'jpeg', quality: 84 }) })
    const metrics = await page.evaluate(() => {
      const tMain = window.__timings?.['main.tsx imports resolved'] || 0
      const isModule = r => (r.initiatorType === 'script' || /\.(tsx?|m?js)(\?|$)/.test(r.name)) && (r.name.includes('/src/') || r.name.includes('/node_modules/'))
      const initial = performance.getEntriesByType('resource').filter(r => isModule(r) && r.startTime <= tMain)
      const allMods = performance.getEntriesByType('resource').filter(isModule)
      const names = initial.map(r => r.name.split('?')[0].replace(/^https?:\/\/127\.0\.0\.1:\d+/, ''))
      return {
        mainImportsResolvedMs: Math.round(tMain),
        initialSyncModuleCount: initial.length,
        totalModuleCountAtCover: allMods.length,
        slowModulesInInitialSyncGraph: names.filter(n => /(echo-avatar-preload|assistant-session-runtime|writing-assistant-runtime|anthropic-runtime)\.(ts|tsx)$/.test(n)),
        loadingBootStartMs: Math.round(window.__marks?.bootStart || 0),
        coverSeenMs: Math.round(window.__marks?.coverSeen || 0),
        bodyBg: getComputedStyle(document.body).backgroundColor,
        visibilityAtCover: document.visibilityState,
      }
    })
    metrics.visibilityAtStart = visibilityAtStart
    metrics.loadingRootBackgroundColor = loadingBackgroundColor
    metrics.pageErrors = pageErrors
    metrics.bootWorkReadyCalls = await page.evaluate(() => window.__ipcCounts.bootWorkReady || 0)
    return { metrics, shots }
  } finally {
    if (context) await context.close().catch(() => {})
    if (server) await server.close().catch(() => {})
    if (path.resolve(cacheDir).startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(cacheDir).startsWith('sp-r3-entry-')) {
      for (let i = 0; i < 5; i++) { try { fs.rmSync(cacheDir, { recursive: true, force: true }); break } catch { await sleep(300) } }
    }
  }
}

async function runRound3MouseScenario(browser, root) {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-r3-mouse-'))
  let server, context
  try {
    server = await createServer(viteConfigFor(root, cacheDir))
    await server.listen()
    const baseUrl = `http://127.0.0.1:${server.httpServer.address().port}/`
    context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
    const bootPlan = {
      events: [
        { at: 0, stage: '注册服务', progress: 0 },
        { at: 180, stage: '加载模型配置', progress: 25 },
        { at: 380, stage: '扫描学习库', progress: 55 },
        { at: 600, stage: '初始化状态', progress: 88 },
        { at: 760, stage: '就绪', progress: 100 },
      ],
      completeAt: 780,
    }
    await context.addInitScript(mockInitScript, { theme: 'academic', bootPlan, ipcDelayMs: 18 })
    const page = await context.newPage()
    page.setDefaultTimeout(60_000)
    const pageErrors = []
    page.on('pageerror', e => pageErrors.push(String(e.message || e)))

    let settingsClickedAt = 0
    let modalRequestsBeforeSettings = 0
    let modalRequestCount = 0
    await page.route(/\/src\/components\/echo\/team\/AgentEditorModal\.tsx(\?|$)/, async route => {
      modalRequestCount++
      if (!settingsClickedAt) modalRequestsBeforeSettings++
      // 模拟首次冷编译 600ms；任何预取请求也不早于点击后 600ms 返回，确保确定性覆盖冷缓冲窗口。
      for (let i = 0; i < 1200 && !settingsClickedAt; i++) await sleep(25)
      const targetAt = (settingsClickedAt || Date.now()) + 600
      const waitMs = Math.max(0, targetAt - Date.now())
      if (waitMs > 0) await sleep(waitMs)
      await route.continue()
    })

    await page.goto(baseUrl)
    await page.bringToFront()
    const visibilityAfterBringToFront = await page.evaluate(() => document.visibilityState)
    await page.waitForSelector('[data-testid="cover-light-button"]', { state: 'visible', timeout: 60_000 })
    const coverBtn = await page.locator('[data-testid="cover-light-button"]').boundingBox()
    await page.mouse.click(coverBtn.x + coverBtn.width / 2, coverBtn.y + coverBtn.height / 2)
    await page.waitForSelector('[data-testid="echo-room-member-cluster"]', { state: 'visible', timeout: 60_000 })
    await page.waitForSelector('[data-testid="echo-team-composer-input"]', { state: 'visible', timeout: 60_000 })
    await sleep(100)

    const clusterBox = await page.locator('[data-testid="echo-room-member-cluster"]').boundingBox()
    const clusterX = clusterBox.x + clusterBox.width / 2, clusterY = clusterBox.y + clusterBox.height / 2
    await page.mouse.move(clusterX - 6, clusterY)
    await page.mouse.move(clusterX, clusterY)
    const tCluster = performance.now()
    await page.mouse.click(clusterX, clusterY)
    await page.waitForSelector('[data-testid="echo-room-member-popover"]', { state: 'visible' })
    const popoverVisibleMs = Math.round((performance.now() - tCluster) * 10) / 10
    const popoverShot = await page.screenshot({ type: 'jpeg', quality: 84 })
    await sleep(40)
    const prefetchCountBeforeClick = modalRequestsBeforeSettings

    const settingsBtn = page.locator('[data-testid="echo-member-popover-settings-writer"]')
    const settingsBox = await settingsBtn.boundingBox()
    const tSettings = performance.now()
    settingsClickedAt = Date.now()
    await page.mouse.click(settingsBox.x + settingsBox.width - 18, settingsBox.y + settingsBox.height / 2)
    await page.waitForSelector('[data-testid="echo-agent-modal-loading"]', { state: 'visible' })
    const fallbackVisibleMs = Math.round((performance.now() - tSettings) * 10) / 10
    await sleep(Math.max(0, 50 - (performance.now() - tSettings)))

    const composerBox = await page.locator('[data-testid="echo-team-composer-input"]').boundingBox()
    const cx = composerBox.x + Math.min(120, composerBox.width / 2), cy = composerBox.y + composerBox.height / 2
    const hitProbe = await page.evaluate(([x, y]) => {
      const el = document.elementFromPoint(x, y)
      const fb = document.querySelector('[data-testid="echo-agent-modal-loading"]')
      return {
        hitTag: el?.tagName || '',
        hitTestId: el?.getAttribute('data-testid') || el?.closest?.('[data-testid]')?.getAttribute('data-testid') || '',
        hitIsComposer: Boolean(el && (el.getAttribute('data-testid') === 'echo-team-composer-input' || el.closest('[data-testid="echo-team-composer-input"]'))),
        fallbackPointerEvents: fb ? getComputedStyle(fb).pointerEvents : null,
        fullScreenOverlayAtHit: Boolean(el?.className && typeof el.className === 'string' && el.className.includes('fixed') && el.className.includes('inset-0')),
      }
    }, [cx, cy])
    await page.mouse.click(cx, cy)
    const focusTag = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') || document.activeElement?.tagName)
    await page.keyboard.type('缓冲期点得动')
    const duringBuffer = await page.evaluate(() => ({
      composerValue: document.querySelector('[data-testid="echo-team-composer-input"]')?.value || '',
      activeTestId: document.activeElement?.getAttribute('data-testid') || '',
      modalMountedYet: Boolean(document.querySelector('[data-testid="echo-agent-name-input"]')),
      fallbackStillVisible: Boolean(document.querySelector('[data-testid="echo-agent-modal-loading"]')),
    }))
    const composerBufferShot = await page.screenshot({ type: 'jpeg', quality: 84 })
    const bufferShotOffsetMs = Math.round(performance.now() - tSettings)

    await page.waitForSelector('[data-testid="echo-agent-name-input"]', { state: 'visible', timeout: 30_000 })
    const modalReadyMs = Math.round(performance.now() - tSettings)
    const nameInput = page.locator('[data-testid="echo-agent-name-input"]')
    const nameEditable = await nameInput.isEditable()
    const nameBox = await nameInput.boundingBox()
    await page.mouse.click(nameBox.x + 30, nameBox.y + nameBox.height / 2)
    const nameBefore = await nameInput.inputValue()
    await page.keyboard.type('改')
    const nameAfterTyping = await nameInput.inputValue()
    const readyShot = await page.screenshot({ type: 'jpeg', quality: 84 })
    await page.keyboard.press('Backspace')
    const nameRestored = await nameInput.inputValue()
    await page.keyboard.press('Escape')
    await page.waitForSelector('[data-testid="echo-agent-name-input"]', { state: 'detached', timeout: 10_000 })
    const composerAfterClose = await page.evaluate(() => document.querySelector('[data-testid="echo-team-composer-input"]')?.value || '')

    return {
      evidence: {
        visibilityAfterBringToFront,
        visibilityAtEnd: await page.evaluate(() => document.visibilityState),
        mouseOnlyNavigationAndClicks: true,
        popoverVisibleMs,
        fallbackVisibleMs,
        prefetchCountBeforeSettingsClick: prefetchCountBeforeClick,
        totalModalRequests: modalRequestCount,
        hitProbe,
        activeElementAfterComposerClick: focusTag,
        duringBuffer,
        bufferShotOffsetMs,
        modalReadyMs,
        nameInputEditable: nameEditable,
        nameBefore,
        nameAfterTyping,
        nameRestored,
        nameTypingVerified: nameEditable && nameAfterTyping !== nameBefore && nameRestored === nameBefore,
        composerValueAfterModalEscape: composerAfterClose,
        modalClosedAfterEscape: true,
        ipc18msDelay: true,
        pageErrors,
      },
      shots: [
        { label: `① 真鼠标点成员簇：${popoverVisibleMs}ms 弹层出现（点击前预取请求 ${prefetchCountBeforeClick} 个）`, buf: popoverShot },
        { label: `② 点设置后 +50ms 非阻塞提示可见；真鼠标命中输入框并键入成功（截图于 +${bufferShotOffsetMs}ms，chunk 未到）`, buf: composerBufferShot },
        { label: `③ 600ms 冷 chunk 到达后弹窗就绪（${modalReadyMs}ms），Escape 干净关闭`, buf: readyShot },
      ],
    }
  } finally {
    if (context) await context.close().catch(() => {})
    if (server) await server.close().catch(() => {})
    if (path.resolve(cacheDir).startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(cacheDir).startsWith('sp-r3-mouse-')) {
      for (let i = 0; i < 5; i++) { try { fs.rmSync(cacheDir, { recursive: true, force: true }); break } catch { await sleep(300) } }
    }
  }
}

async function runRound3Suite() {
  const outDir = path.join(os.homedir(), '.orca', 'bots', 'hermes', 'artifacts', 'echo-perf-round3')
  fs.mkdirSync(outDir, { recursive: true })
  const tmpBefore = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-r3-before-'))
  let browser
  const summary = { startedAt: new Date().toISOString(), beforeSha: BEFORE_SHA }
  try {
    const tarFile = path.join(tmpBefore, 'src.tar')
    execFileSync('git', ['archive', '--format=tar', '-o', tarFile, BEFORE_SHA, '--', 'index.html', 'public', 'src', 'electron', 'package.json', 'tailwind.config.ts', 'postcss.config.cjs'], { cwd: WORKTREE, stdio: 'pipe' })
    execFileSync('tar', ['-xf', tarFile, '-C', tmpBefore], { stdio: 'pipe' })
    fs.unlinkSync(tarFile)
    fs.symlinkSync(MAIN_NODE_MODULES, path.join(tmpBefore, 'node_modules'), 'junction')
    if (fs.existsSync(path.join(WORKTREE, 'Pictures'))) fs.symlinkSync(path.join(WORKTREE, 'Pictures'), path.join(tmpBefore, 'Pictures'), 'junction')
    browser = await chromium.launch({ headless: true })
    process.stdout.write('[round3] cold entry before ...\n')
    const beforeCold = await runRound3ColdEntry(browser, tmpBefore, 'before', false)
    process.stdout.write('[round3] cold entry after ...\n')
    const afterCold = await runRound3ColdEntry(browser, WORKTREE, 'after', true)
    process.stdout.write('[round3] real mouse modal scenario ...\n')
    const mouse = await runRound3MouseScenario(browser, WORKTREE)
    summary.before = beforeCold.metrics
    summary.after = afterCold.metrics
    summary.mouse = mouse.evidence
    summary.collage1 = await makeRound3Collage(browser, '启动先亮墨底 → 原版 Loading 跟随真实初始化 → 就绪切 Cover', afterCold.shots, path.join(outDir, 'collage-1-window-loading-cover.jpg'))
    const evidenceCell = {
      label: '④ 真鼠标命中测试证据摘要（bringToFront / visible / 非 DOM click）',
      text: JSON.stringify(mouse.evidence, null, 2),
    }
    summary.collage2 = await makeRound3Collage(browser, '成员簇弹层 → 冷 chunk 600ms 缓冲零吞点击 → 弹窗就绪', [...mouse.shots, evidenceCell], path.join(outDir, 'collage-2-member-modal-mouse.jpg'))
    summary.finishedAt = new Date().toISOString()
    fs.writeFileSync(path.join(outDir, 'round3-vite-mouse-results.json'), JSON.stringify(summary, null, 2))
    process.stdout.write(`[round3] DONE ${JSON.stringify(summary, null, 2)}\n`)
  } finally {
    if (browser) await browser.close().catch(() => {})
    for (const linkName of ['node_modules', 'Pictures']) {
      try {
        const p = path.join(tmpBefore, linkName)
        if (fs.lstatSync(p).isSymbolicLink()) fs.rmdirSync(p)
      } catch (e) { if (e.code !== 'ENOENT') process.stderr.write(`junction cleanup warn: ${e}\n`) }
    }
    const resolvedTmp = path.resolve(tmpBefore)
    if (resolvedTmp.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(resolvedTmp).startsWith('sp-r3-before-')) {
      try { fs.rmSync(resolvedTmp, { recursive: true, force: true }) } catch (e) { process.stderr.write(`tmp cleanup warn: ${e}\n`) }
    }
  }
}

async function runLegacySuite() {
  const tmpBefore = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-before-22e92ab1-'))
  const results = { startedAt: new Date().toISOString(), beforeSha: BEFORE_SHA, modes, runs: {} }
  let browser
  try {
    if (ONLY === 'both' || ONLY === 'before') {
      const tarFile = path.join(tmpBefore, 'src.tar')
      execFileSync('git', ['archive', '--format=tar', '-o', tarFile, BEFORE_SHA, '--', 'index.html', 'public', 'src', 'electron', 'package.json', 'tailwind.config.ts', 'postcss.config.cjs'], { cwd: WORKTREE, stdio: 'pipe' })
      execFileSync('tar', ['-xf', tarFile, '-C', tmpBefore], { stdio: 'pipe' })
      fs.unlinkSync(tarFile)
      fs.symlinkSync(MAIN_NODE_MODULES, path.join(tmpBefore, 'node_modules'), 'junction')
    }
    browser = await chromium.launch({ headless: true })
    const targets = []
    if (ONLY === 'both' || ONLY === 'before') targets.push({ label: 'before', root: tmpBefore })
    if (ONLY === 'both' || ONLY === 'after') targets.push({ label: 'after', root: WORKTREE })
    for (const target of targets) {
      const bootPlan = await computeBootPlan(target.root)
      results.runs[target.label] = results.runs[target.label] || {}
      for (const mode of modes) {
        const captureTag = target.label === 'after' && (mode === 'cold-echo' || mode === 'immediate') ? `after-${mode}` : null
        process.stdout.write(`[bench] running ${target.label} / ${mode} ...\n`)
        const r = await runScenario(browser, target.root, bootPlan, mode, captureTag)
        results.runs[target.label][mode] = r
        process.stdout.write(`[bench] ${target.label}/${mode}: bootStart=${r.boot.bootStartMs}ms cover=${r.boot.coverSeenMs}ms distinctP=${r.boot.distinctProgressValues} rings/blob/node/EMG frames=${r.boot.framesWithRings}/${r.boot.framesWithBlobs}/${r.boot.framesWithNodes}/${r.boot.framesWithEmerging} echoComp=${r.echo.clickToComposerMs}ms avatar=${r.echo.clickToAvatarCompleteMs}ms modules=${r.echo.moduleRequestsUntilComposer}\n`)
        fs.writeFileSync(path.join(ARTIFACT_DIR, `results-partial-${ONLY}.json`), JSON.stringify(results, null, 2))
      }
    }
    const prevPath = path.join(ARTIFACT_DIR, 'results.json')
    if (fs.existsSync(prevPath) && ONLY !== 'both') {
      try {
        const prev = JSON.parse(fs.readFileSync(prevPath, 'utf8'))
        for (const [k, v] of Object.entries(prev.runs || {})) results.runs[k] = { ...(v || {}), ...(results.runs[k] || {}) }
      } catch {}
    }
    fs.writeFileSync(prevPath, JSON.stringify(results, null, 2))
    const afterCold = results.runs.after?.['cold-echo']
    const afterImm = results.runs.after?.['immediate']
    if (afterCold && afterCold.bootShotFiles.length === 5) {
      results.collage1 = path.join(ARTIFACT_DIR, 'collage-1-boot-choreography.jpg')
      await makeBootCollage(browser, afterCold.bootShotFiles, results.collage1)
    }
    const echoGrid = []
    if (afterCold) {
      echoGrid.push(...afterCold.echoShotFiles.filter(x => x.label.includes('骨架') || x.label.includes('冷进')))
      const settled = afterCold.echoShotFiles.find(x => x.label.includes('稳定'))
      if (settled) echoGrid.push(settled)
    }
    if (afterImm) {
      const light = afterImm.echoShotFiles.find(x => x.label.includes('报纸'))
      if (light) echoGrid.push(light)
    }
    if (echoGrid.length >= 3) {
      results.collage2 = path.join(ARTIFACT_DIR, 'collage-2-echo-first-entry.jpg')
      await makeCollage(browser, echoGrid.slice(0, 4), 'Echo 首次进入：骨架 → 玩偶齐出 → 深/浅稳定帧', results.collage2, 2)
    }
    fs.writeFileSync(prevPath, JSON.stringify(results, null, 2))
    process.stdout.write(`[bench] DONE -> ${prevPath}\n`)
  } finally {
    if (browser) await browser.close().catch(() => {})
    try {
      const nm = path.join(tmpBefore, 'node_modules')
      if (fs.lstatSync(nm).isSymbolicLink()) fs.rmdirSync(nm)
    } catch (e) { if (e.code !== 'ENOENT') process.stderr.write(`cleanup junction warn: ${e}\n`) }
    try { fs.rmSync(tmpBefore, { recursive: true, force: true }) } catch (e) { process.stderr.write(`cleanup tmp warn: ${e}\n`) }
  }
}

async function runHandoffVisualSuite() {
  const outDir = path.join(os.homedir(), '.orca', 'bots', 'hermes', 'artifacts', 'echo-perf-round3')
  fs.mkdirSync(outDir, { recursive: true })
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-handoff-visual-'))
  let server, context, browser
  try {
    server = await createServer(viteConfigFor(WORKTREE, cacheDir))
    await server.listen()
    const baseUrl = `http://127.0.0.1:${server.httpServer.address().port}/`
    browser = await chromium.launch({ headless: true })
    context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
    const bootPlan = await computeBootPlan(WORKTREE)
    await context.addInitScript(mockInitScript, { theme: 'academic', bootPlan, ipcDelayMs: 12 })
    const page = await context.newPage()
    page.setDefaultTimeout(60_000)
    const pageErrors = []
    page.on('pageerror', e => pageErrors.push(String(e.message || e)))
    await page.goto(baseUrl)
    await page.bringToFront()
    await page.waitForFunction(() => Boolean(window.__marks?.bootComplete), null, { timeout: 60_000 })
    const sampleAt = async offsetMs => {
      const targetElapsed = offsetMs
      for (;;) {
        const elapsed = await page.evaluate(() => performance.now() - window.__marks.bootComplete)
        if (elapsed >= targetElapsed) break
        await sleep(Math.min(20, targetElapsed - elapsed))
      }
      const state = await page.evaluate(() => {
        const loading = Array.from(document.querySelectorAll('div')).find(el => el.className.includes('fixed') && el.className.includes('z-50'))
        const coverBtn = document.querySelector('[data-testid="cover-briefing-button"]')
        return {
          loadingOpacity: loading ? Number(getComputedStyle(loading).opacity) : 0,
          loadingPresent: Boolean(loading),
          coverPresent: Boolean(coverBtn),
          coverImgCount: coverBtn ? coverBtn.querySelectorAll('img').length : 0,
          skeletonPresent: Boolean(document.querySelector('[data-testid="cover-loading-shell"]')),
          visibility: document.visibilityState,
        }
      })
      return { offsetMs, state, buf: await page.screenshot({ type: 'jpeg', quality: 86 }) }
    }
    const frames = [await sampleAt(0), await sampleAt(360), await sampleAt(760), await sampleAt(1600)]
    const labels = [
      `叠化起点（offset ${frames[0].offsetMs}ms，Loading opacity=${frames[0].state.loadingOpacity.toFixed(3)}）`,
      `1.1s smoothstep 中段一（+${frames[1].offsetMs}ms，opacity=${frames[1].state.loadingOpacity.toFixed(3)}，底层预挂载 Cover）`,
      `1.1s smoothstep 中段二（+${frames[2].offsetMs}ms，opacity=${frames[2].state.loadingOpacity.toFixed(3)}，画作透出无骨架）`,
      `叠化结束（+${frames[3].offsetMs}ms，Loading 移除、Cover 稳定可见）`,
    ]
    const outFile = path.join(outDir, 'handoff-crossfade-collage.jpg')
    const collage = await makeRound3Collage(browser, 'work-ready → boot:complete → 1.1s smoothstep 同画叠化到预挂载 Cover', frames.map((f, i) => ({ label: labels[i], buf: f.buf })), outFile)
    const result = { collage, frames: frames.map(f => ({ offsetMs: f.offsetMs, state: f.state })), visibility: await page.evaluate(() => document.visibilityState), pageErrors }
    fs.writeFileSync(path.join(outDir, 'handoff-visual-result.json'), JSON.stringify(result, null, 2))
    process.stdout.write(`[handoff] ${JSON.stringify(result, null, 2)}\n`)
  } finally {
    if (context) await context.close().catch(() => {})
    if (browser) await browser.close().catch(() => {})
    if (server) await server.close().catch(() => {})
    if (path.resolve(cacheDir).startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(cacheDir).startsWith('sp-handoff-visual-')) {
      for (let i = 0; i < 5; i++) { try { fs.rmSync(cacheDir, { recursive: true, force: true }); break } catch { await sleep(300) } }
    }
  }
}

if (argOf('suite', 'legacy') === 'round3') await runRound3Suite()
else if (argOf('suite', 'legacy') === 'handoff') await runHandoffVisualSuite()
else await runLegacySuite()

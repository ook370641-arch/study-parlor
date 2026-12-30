/**
 * Reproducible renderer startup / navigation benchmark using the production
 * renderer bundle (out/renderer), headless Chromium (Playwright), and mock IPC.
 * NEVER launches Electron or touches an existing dev instance.
 *
 * Usage:
 *   npx electron-vite build
 *   node scripts/perf-echo-startup-benchmark.mjs --label before --out <dir>
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, arr) => {
    if (cur.startsWith('--')) acc.push([cur.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true])
    return acc
  }, []),
)
const label = String(args.label || 'run')
const outDir = path.resolve(String(args.out || path.join(process.env.TEMP || '.', 'sp-perf-bench')))
const chunkDelayMs = Number(args['chunk-delay'] ?? 400)
const echoIpcDelayMs = Number(args['echo-ipc-delay'] ?? 350)
const skipScreenshots = Boolean(args['no-screenshots'])
fs.mkdirSync(outDir, { recursive: true })

const rendererDir = path.resolve(String(args['renderer-dir'] || 'out/renderer'))
if (!fs.existsSync(path.join(rendererDir, 'index.html'))) {
  throw new Error('out/renderer/index.html missing; run `npx electron-vite build` first')
}

function collectBundleStats() {
  const assetsDir = path.join(rendererDir, 'assets')
  const jsFiles = fs.readdirSync(assetsDir).filter(f => f.endsWith('.js'))
  const sizeOf = f => fs.statSync(path.join(assetsDir, f)).size
  const importsOf = f => {
    const txt = fs.readFileSync(path.join(assetsDir, f), 'utf8')
    return [...txt.matchAll(/(?:from|import)\s*"\.\/([^"]+)"/g)].map(m => m[1]).filter(x => fs.existsSync(path.join(assetsDir, x)))
  }
  const closure = entry => {
    const seen = new Set()
    const stack = [entry]
    while (stack.length) {
      const f = stack.pop()
      if (!f || seen.has(f) || !fs.existsSync(path.join(assetsDir, f))) continue
      seen.add(f)
      for (const im of importsOf(f)) stack.push(im)
    }
    return [...seen]
  }
  const html = fs.readFileSync(path.join(rendererDir, 'index.html'), 'utf8')
  const entryFile = (html.match(/assets\/(index-[^"]+\.js)/) || [])[1]
  const findPrefix = p => jsFiles.find(f => f.startsWith(p)) || null
  const summarize = file => {
    if (!file) return null
    const files = closure(file)
    return {
      entryFile: file,
      entryKb: +(sizeOf(file) / 1024).toFixed(1),
      closureFiles: files,
      closureCount: files.length,
      closureKb: +(files.reduce((a, f) => a + sizeOf(f), 0) / 1024).toFixed(1),
    }
  }
  const cssFiles = fs.readdirSync(assetsDir).filter(f => f.endsWith('.css'))
  return {
    entryChunk: summarize(entryFile),
    briefingClosure: summarize(findPrefix('Briefing-')),
    echoClosure: summarize(findPrefix('Echo-')),
    entryCssKb: +(cssFiles.reduce((a, f) => a + sizeOf(f), 0) / 1024).toFixed(1),
    totalJsAssetsKb: +(jsFiles.reduce((a, f) => a + sizeOf(f), 0) / 1024).toFixed(1),
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg',
}

async function startServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url || '/', 'http://127.0.0.1')
      let rel = decodeURIComponent(u.pathname).replace(/^\/+/, '')
      if (!rel) rel = 'index.html'
      const full = path.resolve(rendererDir, rel)
      if (!full.startsWith(rendererDir) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404); res.end('not found'); return
      }
      if (/assets\/(Briefing|Echo)-[\w-]+\.js$/.test(rel)) {
        await new Promise(r => setTimeout(r, chunkDelayMs))
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' })
      fs.createReadStream(full).pipe(res)
    } catch (e) {
      res.writeHead(500); res.end(String(e?.message || e))
    }
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  return { server, url: `http://127.0.0.1:${server.address().port}` }
}

function mockInitScript({ theme, echoIpcDelay }) {
  try { localStorage.setItem('studyparlor.echo.onboarding.v1', '1') } catch { /* ignore */ }
  window.__ipcCounts = {}
  window.__unknownIpc = new Set()
  window.__longTasks = []
  window.__teamSnapshotResolved = false
  window.__codexStatusCalls = []
  try {
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) window.__longTasks.push({ start: e.startTime, dur: e.duration })
    }).observe({ entryTypes: ['longtask'] })
  } catch { /* longtask unsupported */ }
  const bootCbs = new Set()
  const teamCbs = new Set()
  const topics = Array.from({ length: 10 }, (_, i) => ({
    dirName: `学习主题${i + 1}`, title: `学习主题${i + 1}`, sessionCount: 1,
    sessions: [{ sessionNumber: 1, date: '2026-12-01T00:00:00Z', hasReport: true, hasTranscript: true, hasReview: false, hasFable: false, fableCount: 0, hasDiagram: false, reportFile: '学习报告.md' }],
    last_studied: '2026-12-01T00:00:00Z', last_studied_days: 1, groupId: 'default',
  }))
  const baseTime = Date.UTC(2026, 11, 20, 8, 0, 0)
  const roomItems = Array.from({ length: 24 }, (_, i) => i % 2 === 0
    ? { id: `r-${i}`, seq: i + 1, createdAt: baseTime + i * 60000, kind: 'user', text: `第 ${i / 2 + 1} 条提问：请帮我梳理**决策分析**的关键结论与风险，并比较方案差异。` }
    : {
        id: `r-${i}`, seq: i + 1, createdAt: baseTime + i * 60000, kind: 'agent', authorId: 'main-assistant', authorName: '主助理', status: 'done',
        text: `关于第 ${Math.ceil(i / 2)} 个问题的整理：\n\n**核心判断**：先区分不可逆决策与可逆实验，再给每条结论标注证据强度。\n\n- 要点一：优先验证最大不确定项\n- 要点二：保留回滚边界\n- 要点三：用 \`pre-mortem\` 检查盲区\n\n建议下一步先完成小范围复盘。`,
      })
  const snapshot = {
    agents: [
      { id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' },
      { id: 'writer', name: '写作搭档', avatarId: 'yier', specialty: '润色', harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '2', updatedAt: '2' },
    ],
    roomItems, privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/mock/codex-home',
  }
  const stateObj = {
    profile: { name: '林', profile_text: '', preferred_topics: [] },
    briefingTheme: theme, briefingFontSize: 'base', writingUIFontSize: 'base', briefingSource: 'book',
    studySearchQuery: '', studyExpandedGroups: {},
    wildcardInspiration: null, notepadItems: [], notepadLog: [], archivedTopics: [], hiddenPaintings: [],
  }
  const explicit = {
    bootFatal: async () => null,
    bootNeedsSetup: async () => false,
    bootStart: () => { setTimeout(() => bootCbs.forEach(cb => { try { cb() } catch {} }), 10); return Promise.resolve({ alreadyCompleted: false }) },
    onBootProgress: () => () => {},
    onBootComplete: cb => { bootCbs.add(cb); return () => bootCbs.delete(cb) },
    getState: async () => stateObj,
    patchState: async () => undefined,
    patchStateSync: () => true,
    scanLibrary: async () => topics,
    loadSessions: async () => [],
    loadGroups: async () => ({ groups: [{ id: 'default', name: '默认', color: '#d97757' }], mapping: {} }),
    booksList: async () => [
      { dir: 'book-1', title: 'Decision Analysis for the Professional', importedAt: '2026-11-01', hasToc: true, chapterCount: 12 },
      { dir: 'book-2', title: 'Shape Up', importedAt: '2026-11-05', hasToc: true, chapterCount: 10 },
      { dir: 'book-3', title: 'Think Bayes', importedAt: '2026-11-12', hasToc: true, chapterCount: 14 },
    ],
    notesList: async () => [],
    booksChapters: async () => Array.from({ length: 12 }, (_, i) => ({ title: `Chapter ${i + 1} – Decision Analysis`, chapterFile: `chapters/${i + 1}.md`, pageStart: i * 20 + 1, pageEnd: (i + 1) * 20 })),
    paintingsCanEdit: async () => false,
    llmProbe: async () => ({ ok: true }),
    llmWildcardInspiration: async () => ({ topic: '候选新主题（基准）', difficulty: 'mid', reason: 'benchmark' }),
    syncTitleBarTheme: () => {},
    logTiming: () => {},
    echoOnStream: () => () => {},
    echoOnMaterials: () => () => {},
    echoOnTeamEvent: cb => { teamCbs.add(cb); return () => teamCbs.delete(cb) },
    echoTeamSnapshot: async () => {
      await new Promise(r => setTimeout(r, echoIpcDelay))
      window.__teamSnapshotResolved = true
      return snapshot
    },
    echoTeamCodexStatus: async () => {
      window.__codexStatusCalls.push(performance.now())
      return { installed: true, codexHome: '/mock/codex-home', authPresent: true, resolvedCommand: 'codex' }
    },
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
  window.__emitTeamEvent = e => teamCbs.forEach(cb => cb(e))
  const apiTarget = {}
  window.api = new Proxy(apiTarget, {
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
        return fn(...args)
      }
    },
  })

  window.__domSummary = () => {
    const q = s => document.querySelector(s)
    const visible = el => {
      if (!el) return false
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity || '1') > 0.05
    }
    const mainAnchor = q('[data-testid="briefing-content-shell"]') || q('[data-testid="echo-main-sheet"]') || document.getElementById('root')
    let bg = 'rgba(0, 0, 0, 0)'
    for (let n = mainAnchor; n; n = n.parentElement) {
      const b = getComputedStyle(n).backgroundColor
      if (b && b !== 'rgba(0, 0, 0, 0)' && b !== 'transparent') { bg = b; break }
    }
    let structural = 0
    const scope = q('[data-testid="briefing-page"]') || q('[data-testid="echo-page"]') || document.getElementById('root')
    if (scope) {
      for (const el of scope.querySelectorAll('div, section, article, aside, main, header, footer, button, img, p')) {
        if (!visible(el)) continue
        const r = el.getBoundingClientRect()
        if (r.width * r.height >= 500) structural++
      }
    }
    const inp = q('[data-testid="echo-team-composer-input"]')
    let composerRect = null
    if (inp) { const r = inp.getBoundingClientRect(); composerRect = [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] }
    const bubbles = document.querySelectorAll('[data-testid="echo-agent-bubble"]').length
    const roomRowIds = Array.from(document.querySelectorAll('[data-testid^="echo-room-item-r-"]')).filter(e => e.dataset.testid !== 'echo-room-item-time').length
    const textScope = q('[data-testid="briefing-content-shell"]') || q('[data-testid="echo-team-stream"]')
    return {
      t: Math.round(performance.now() * 10) / 10,
      bg,
      hasBackdropImg: Boolean(q('[data-testid="surface-background"] img')),
      structural,
      mainTextChars: (textScope?.innerText || '').replace(/\s+/g, '').length,
      mainButtons: mainAnchor ? Array.from(mainAnchor.querySelectorAll('button')).filter(visible).length : 0,
      hasBriefingPage: Boolean(q('[data-testid="briefing-page"]')),
      hasBriefingSkeleton: Boolean(q('[data-testid="briefing-loading-shell"]')),
      hasEchoPage: Boolean(q('[data-testid="echo-page"]')),
      hasEchoSkeleton: Boolean(q('[data-testid="echo-loading-shell"]')),
      hasRoomMain: Boolean(q('[data-testid="echo-team-room-main"]')),
      composerPresent: Boolean(inp && !inp.disabled),
      composerRect,
      bubbles,
      roomRowIds,
      emptyHintVisible: Boolean(q('[data-testid="echo-room-empty-hint"]')),
      loadingSkeletonVisible: Boolean(q('[data-testid="echo-room-loading-skeleton"]')),
      snapshotResolved: window.__teamSnapshotResolved,
    }
  }
  window.__installClickSampler = () => {
    window.__clickPerf = performance.now()
    window.__samples = []
    window.__longTasks = []
    window.__readyMarks = {}
    for (const ms of [0, 50, 150, 300, 600]) {
      setTimeout(() => window.__samples.push({ target: ms, sinceClick: Math.round((performance.now() - window.__clickPerf) * 10) / 10, ...window.__domSummary() }), ms)
    }
    const checkReady = () => {
      const now = performance.now() - window.__clickPerf
      const s = window.__domSummary()
      if (!window.__readyMarks.briefingPage && s.hasBriefingPage) window.__readyMarks.briefingPage = Math.round(now * 10) / 10
      if (!window.__readyMarks.echoComposer && s.composerPresent) window.__readyMarks.echoComposer = Math.round(now * 10) / 10
      if (!window.__readyMarks.echoContent && s.snapshotResolved && s.roomRowIds > 0) window.__readyMarks.echoContent = Math.round(now * 10) / 10
      if (!window.__readyMarks.briefingSettled && s.hasBriefingPage && s.mainButtons > 5 && now > 250) window.__readyMarks.briefingSettled = Math.round(now * 10) / 10
      if (now < 5000) setTimeout(checkReady, 8)
    }
    checkReady()
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

async function openBootedPage(browser, baseUrl, theme) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  await context.addInitScript(mockInitScript, { theme, echoIpcDelay: echoIpcDelayMs })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', e => errors.push(String(e.message || e)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 400)) })
  await page.goto(baseUrl)
  await page.waitForSelector('[data-testid="cover-briefing-button"]', { state: 'visible', timeout: 10000 })
  const coldMs = await page.evaluate(() => performance.now())
  return { context, page, coldMs, errors }
}

async function measureScenarios(browser, baseUrl) {
  const result = { themes: {} }
  for (const theme of ['academic', 'newspaper']) {
    const { context, page, coldMs, errors } = await openBootedPage(browser, baseUrl, theme)
    let platformFonts = null
    try {
      const cdp = await context.newCDPSession(page)
      await cdp.send('DOM.enable')
      await cdp.send('CSS.enable')
      const doc = await cdp.send('DOM.getDocument', { depth: 1 })
      const q = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '[data-testid="app-titlebar-title"]' })
      if (q.nodeId) {
        const f = await cdp.send('CSS.getPlatformFontsForNode', { nodeId: q.nodeId })
        platformFonts = (f.fonts || []).map(x => ({ familyName: x.familyName, postScriptName: x.postScriptName, glyphCount: x.glyphCount }))
      }
    } catch (e) { platformFonts = [{ error: String(e?.message || e) }] }
    const entryResources = await page.evaluate(() => {
      const res = performance.getEntriesByType('resource')
      return { resourceCount: res.length, scriptJsCount: res.filter(e => e.name.includes('/assets/') && e.name.endsWith('.js')).length }
    })
    await page.evaluate(() => {
      window.__installClickSampler()
      document.querySelector('[data-testid="cover-briefing-button"]').click()
    })
    await sleep(1400)
    const backCount = await page.locator('[data-testid="briefing-back-to-cover"]').count()
    if (!backCount) {
      const dbg = await page.evaluate(() => ({
        samples: window.__samples,
        testids: Array.from(document.querySelectorAll('[data-testid]')).map(e => e.dataset.testid).slice(0, 60),
        text: document.body.innerText.slice(0, 600),
        unknown: Array.from(window.__unknownIpc),
      }))
      throw new Error('Briefing did not render back button: ' + JSON.stringify({ dbg, errors: errors.slice(0, 8) }))
    }
    const briefing = await page.evaluate(() => ({
      samples: window.__samples, ready: window.__readyMarks,
      longTasks: window.__longTasks.map(x => ({ start: Math.round(x.start), dur: Math.round(x.dur) })),
    }))
    await page.click('[data-testid="briefing-back-to-cover"]')
    await page.waitForSelector('[data-testid="cover-light-button"]', { state: 'visible' })
    await sleep(350)
    await page.evaluate(() => {
      window.__installClickSampler()
      document.querySelector('[data-testid="cover-light-button"]').click()
    })
    await sleep(1500)
    const echoFirst = await page.evaluate(() => ({
      samples: window.__samples, ready: window.__readyMarks,
      longTasks: window.__longTasks.map(x => ({ start: Math.round(x.start), dur: Math.round(x.dur) })),
      codexStatusCalls: window.__codexStatusCalls.slice(),
      snapshotIpcCalls: window.__ipcCounts.echoTeamSnapshot || 0,
    }))
    const typing = await page.evaluate(async () => {
      const el = document.querySelector('[data-testid="echo-team-composer-input"]')
      if (!el) return null
      el.focus()
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
      const chars = '你好灯火这是一个输入响应基准测试abcdefghijklmnopqrstuvwxyz'.split('').slice(0, 30)
      let value = ''
      const durations = []
      for (const ch of chars) {
        value += ch
        const t0 = performance.now()
        setter.call(el, value)
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ch }))
        durations.push(performance.now() - t0)
      }
      await new Promise(r => setTimeout(r, 100))
      return {
        totalMs: +durations.reduce((a, b) => a + b, 0).toFixed(1),
        meanMs: +(durations.reduce((a, b) => a + b, 0) / durations.length).toFixed(2),
        maxMs: +Math.max(...durations).toFixed(2),
        over50msCount: durations.filter(d => d > 50).length,
      }
    })
    const backgroundEventStorm = await page.evaluate(() => {
      const times = []
      for (let i = 0; i < 20; i++) {
        const t0 = performance.now()
        window.__emitTeamEvent({ type: 'running', key: 'private:writer', running: i % 2 === 0 })
        times.push(performance.now() - t0)
      }
      return { totalMs: +times.reduce((a, b) => a + b, 0).toFixed(1), meanMs: +(times.reduce((a, b) => a + b, 0) / times.length).toFixed(2), maxMs: +Math.max(...times).toFixed(2) }
    })
    const snapshotCallsBeforeSecond = await page.evaluate(() => window.__ipcCounts.echoTeamSnapshot || 0)
    await page.click('[data-testid="echo-rail-back-cover"]')
    await page.waitForSelector('[data-testid="cover-light-button"]', { state: 'visible' })
    await sleep(150)
    await page.evaluate(() => {
      window.__installClickSampler()
      document.querySelector('[data-testid="cover-light-button"]').click()
    })
    await sleep(500)
    const echoSecond = await page.evaluate(() => ({
      samples: window.__samples, ready: window.__readyMarks,
      snapshotTotal: window.__ipcCounts.echoTeamSnapshot || 0,
      codexStatusCallsCount: window.__codexStatusCalls.length,
    }))
    result.themes[theme] = {
      coldCoverMs: Math.round(coldMs * 10) / 10,
      platformFonts,
      entryResources, briefing, echoFirst, typing, backgroundEventStorm,
      echoSecond: {
        samples: echoSecond.samples, ready: echoSecond.ready,
        snapshotIpcCallsDelta: echoSecond.snapshotTotal - snapshotCallsBeforeSecond,
        codexStatusCallsTotal: echoSecond.codexStatusCallsCount,
      },
      pageErrors: errors.slice(0, 10),
    }
    await context.close()
  }
  return result
}

async function captureScreenshots(browser, baseUrl) {
  const shots = []
  const plans = [
    { scenario: 'briefing', theme: 'academic' },
    { scenario: 'briefing', theme: 'newspaper' },
    { scenario: 'echo', theme: 'academic' },
    { scenario: 'echo', theme: 'newspaper' },
  ]
  for (const plan of plans) {
    const times = plan.scenario === 'echo' ? [0, 50, 150, 300, 600] : [0, 50, 150, 300]
    for (const target of [...times, 'stable']) {
      const { context, page } = await openBootedPage(browser, baseUrl, plan.theme)
      await page.evaluate((sel) => {
        window.__installClickSampler()
        document.querySelector(sel).click()
      }, plan.scenario === 'briefing' ? '[data-testid="cover-briefing-button"]' : '[data-testid="cover-light-button"]')
      let atMs
      if (target === 'stable') {
        if (plan.scenario === 'briefing') {
          await page.waitForSelector('[data-testid="briefing-page"]', { timeout: 8000 })
          await sleep(500)
        } else {
          await page.waitForSelector('[data-testid="echo-room-item-r-5"]', { timeout: 8000 })
          await sleep(450)
        }
        atMs = await page.evaluate(() => Math.round(performance.now() - window.__clickPerf))
      } else {
        for (let attempt = 0; attempt < 20; attempt++) {
          const elapsed = await page.evaluate(() => performance.now() - window.__clickPerf)
          if (elapsed >= target - 3) break
          await sleep(Math.min(10, Math.max(1, target - elapsed - 2)))
        }
        atMs = await page.evaluate(() => Math.round(performance.now() - window.__clickPerf))
      }
      const file = path.join(outDir, `${label}-${plan.scenario}-${plan.theme}-t${target}.png`)
      await page.screenshot({ path: file })
      shots.push({ scenario: plan.scenario, theme: plan.theme, target, atMs, file })
      await context.close()
    }
    if (plan.scenario === 'echo') {
      // Deterministic screenshot of the exact pre-snapshot window (Echo shell mounted, snapshot IPC not resolved).
      const { context, page } = await openBootedPage(browser, baseUrl, plan.theme)
      await page.evaluate(() => {
        window.__installClickSampler()
        document.querySelector('[data-testid="cover-light-button"]').click()
      })
      await page.waitForFunction(() => {
        const s = window.__domSummary()
        return s.hasEchoPage && !window.__teamSnapshotResolved
      }, null, { timeout: 8000 })
      await page.screenshot({ path: path.join(outDir, `${label}-echo-${plan.theme}-pre-snapshot.png`) })
      shots.push({ scenario: 'echo-pre-snapshot', theme: plan.theme, target: 'pre-snapshot', file: path.join(outDir, `${label}-echo-${plan.theme}-pre-snapshot.png`) })
      await context.close()
    }
  }
  return shots
}

const bundle = collectBundleStats()
const { server, url } = await startServer()
let browser
try {
  browser = await chromium.launch({ headless: true })
  const metrics = await measureScenarios(browser, url)
  const screenshots = skipScreenshots ? [] : await captureScreenshots(browser, url)
  const report = {
    label, chunkDelayMs, echoIpcDelayMs, measuredAt: new Date().toISOString(),
    environment: 'production renderer bundle + headless Chromium (Playwright) + mock window.api; no Electron',
    bundle, ...metrics, screenshots,
  }
  const outFile = path.join(outDir, `${label}-benchmark.json`)
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2))
  console.log(JSON.stringify({
    outFile, bundle,
    summary: Object.fromEntries(Object.entries(metrics.themes).map(([t, m]) => [t, {
      coldCoverMs: m.coldCoverMs,
      briefingReadyMs: m.briefing.ready.briefingPage,
      echoComposerMs: m.echoFirst.ready.echoComposer,
      echoContentMs: m.echoFirst.ready.echoContent,
      echoSecondContentMs: m.echoSecond.ready.echoContent,
      echoSecondSnapshotDelta: m.echoSecond.snapshotIpcCallsDelta,
      typing: m.typing, backgroundEventStorm: m.backgroundEventStorm,
      falseEmptyHintInFirstEcho: m.echoFirst.samples.some(s => s.emptyHintVisible && !s.snapshotResolved),
      firstEchoSampleSummaries: m.echoFirst.samples.map(s => ({ target: s.target, hasEchoPage: s.hasEchoPage, composer: s.composerPresent, bubbles: s.bubbles, roomRows: s.roomRowIds, emptyHint: s.emptyHintVisible, skeleton: s.loadingSkeletonVisible, bg: s.bg, structural: s.structural })),
      briefingSampleSummaries: m.briefing.samples.map(s => ({ target: s.target, hasBriefingPage: s.hasBriefingPage, skeleton: s.hasBriefingSkeleton, bg: s.bg, structural: s.structural })),
      pageErrors: m.pageErrors.slice(0, 3),
    }])),
    screenshotCount: screenshots.length,
  }, null, 2))
} finally {
  await browser?.close()
  server.close()
}

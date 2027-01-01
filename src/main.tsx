// Performance timing: all performance.now() values are relative to
// navigationStart — the moment the browser began loading the page.
// This gives us the renderer-side breakdown of the ~21s
// did-start-loading → did-finish-load gap, reported via logTiming IPC.
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles/globals.css'
import { reportStartupResources } from '@/lib/startup-diag'

const t1 = performance.now()
window.api?.logTiming('main.tsx imports resolved', t1)

// Capture browser resource waterfall for startup diagnostics.
// Sends structured summary via logTiming IPC → terminal output.
// Dead-code eliminated in production builds (import.meta.env.DEV is
// a compile-time constant — Vite strips the branch and tree-shakes
// the import).
if (import.meta.env.DEV) {
  reportStartupResources()
}

createRoot(document.getElementById('root')!).render(<App />)

const t2 = performance.now()
window.api?.logTiming('main.tsx React.render() done', t2)

// 原生 splash 已与 LoadingScreen 同节奏推进进度。等 React LoadingScreen 挂载、
// data-progress（visualP）追平原生 splash 最近 visualP（容差 4%）后，再经双 rAF 交叉淡出，
// 避免 React 未画好或进度回跳时先撤掉原生画面；800ms forceRemove 兜底防 rAF 冻结双壳。
const splashWindow = window as Window & {
  __splashBootUnsub?: (() => void) | null
  __splashLastP?: number
  __mainSplashHandoffCleanup?: (() => void) | null
}
if (typeof splashWindow.__mainSplashHandoffCleanup === 'function') {
  try { splashWindow.__mainSplashHandoffCleanup() } catch { /* 忽略上一轮清理异常 */ }
}
let handoffScheduled = false
let handoffStarted = false
let handoffDisposed = false
let reactLoadingMounted = false
let progressVersion = 0
let versionAtMount = -1
let mountObserver: MutationObserver | undefined
let fallbackTimer: number | undefined
let forceRemoveTimer: number | undefined
let handoffCheckTimer: number | undefined
let unsubProgress: (() => void) | undefined

const cleanupHandoffWatchers = () => {
  mountObserver?.disconnect()
  mountObserver = undefined
  if (fallbackTimer !== undefined) { window.clearTimeout(fallbackTimer); fallbackTimer = undefined }
  if (forceRemoveTimer !== undefined) { window.clearTimeout(forceRemoveTimer); forceRemoveTimer = undefined }
  if (handoffCheckTimer !== undefined) { window.clearInterval(handoffCheckTimer); handoffCheckTimer = undefined }
  unsubProgress?.()
  unsubProgress = undefined
  if (typeof splashWindow.__splashBootUnsub === 'function') {
    try { splashWindow.__splashBootUnsub() } catch { /* 忽略已失效监听 */ }
    splashWindow.__splashBootUnsub = null
  }
}

const forceRemove = () => {
  if (handoffDisposed) return
  handoffStarted = true
  cleanupHandoffWatchers()
  document.getElementById('loading-splash')?.remove()
}

const fadeSplashOnce = () => {
  if (handoffStarted || handoffDisposed) return
  handoffStarted = true
  cleanupHandoffWatchers()
  const splash = document.getElementById('loading-splash')
  if (!splash) return
  splash.style.transition = 'opacity 350ms ease-out'
  splash.style.opacity = '0'
  window.setTimeout(() => splash.remove(), 350)
}

const scheduleFadeAfterPaint = () => {
  if (handoffScheduled || handoffStarted || handoffDisposed) return
  handoffScheduled = true
  if (fallbackTimer !== undefined) { window.clearTimeout(fallbackTimer); fallbackTimer = undefined }
  // 不依赖 rAF 的兜底：即使浏览器冻结 rAF，原生 splash 也必被移除，绝不留下双壳
  forceRemoveTimer = window.setTimeout(forceRemove, 800)
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      fadeSplashOnce()
    })
  })
}

const isReactProgressCaughtUp = () => {
  const rootEl = document.querySelector('[data-testid="loading-screen-root"]')
  if (!rootEl) return false
  const lastSplashP = typeof splashWindow.__splashLastP === 'number' && Number.isFinite(splashWindow.__splashLastP)
    ? splashWindow.__splashLastP
    : 0
  const parsed = parseFloat(rootEl.getAttribute('data-progress') || '0')
  const dataP = Number.isFinite(parsed) ? parsed : 0
  return dataP >= lastSplashP - 4
}

const maybeScheduleFade = () => {
  if (handoffScheduled || handoffStarted || handoffDisposed || !reactLoadingMounted) return
  const hasProgressSignal = progressVersion > versionAtMount || Boolean(window.api?.getCachedBootProgress?.())
  if (!hasProgressSignal || !isReactProgressCaughtUp()) return
  scheduleFadeAfterPaint()
}

unsubProgress = window.api?.onBootProgress?.(() => {
  progressVersion += 1
  maybeScheduleFade()
})

const checkReactLoading = () => {
  if (handoffScheduled || handoffStarted || handoffDisposed) return
  if (!document.querySelector('[data-testid="loading-screen-root"]')) return
  if (!reactLoadingMounted) {
    reactLoadingMounted = true
    versionAtMount = progressVersion
    mountObserver?.disconnect()
    mountObserver = undefined
    // 主动请求一次幂等回放，确保当前 DOM 中的 LoadingScreen 收到与原生 splash 相同的进度。
    void window.api?.bootStart?.().catch?.(() => {})
  }
  maybeScheduleFade()
}

checkReactLoading()
if (!reactLoadingMounted) {
  mountObserver = new MutationObserver(() => checkReactLoading())
  mountObserver.observe(document.getElementById('root') ?? document.body, { childList: true, subtree: true })
}
handoffCheckTimer = window.setInterval(maybeScheduleFade, 80)
// 极端无事件 / 进入设置或 fatal 分支兜底：最长 500ms 后仍走双 rAF 交接，不盖死后续界面。
fallbackTimer = window.setTimeout(scheduleFadeAfterPaint, 500)

splashWindow.__mainSplashHandoffCleanup = () => {
  handoffDisposed = true
  cleanupHandoffWatchers()
}

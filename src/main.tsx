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

// 原生 splash 已与 LoadingScreen 1:1 同构。等 React LoadingScreen 挂载并收到真实进度回放后，
// 再经双 rAF（确保 commit + paint）叠化，避免 React 未画好就先撤掉原生画面露出空底或从 0% 跳变。
const splashWindow = window as Window & {
  __splashBootUnsub?: (() => void) | null
}
let handoffScheduled = false
let handoffStarted = false
let reactLoadingMounted = false
let progressReceived = false
let progressVersion = 0
let versionAtMount = -1
let mountObserver: MutationObserver | undefined
let fallbackTimer: number | undefined
let unsubProgress: (() => void) | undefined

const cleanupHandoffWatchers = () => {
  mountObserver?.disconnect()
  mountObserver = undefined
  if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer)
  unsubProgress?.()
  unsubProgress = undefined
  if (typeof splashWindow.__splashBootUnsub === 'function') {
    try { splashWindow.__splashBootUnsub() } catch { /* 忽略已失效监听 */ }
    splashWindow.__splashBootUnsub = null
  }
}

const fadeSplashOnce = () => {
  if (handoffStarted) return
  handoffStarted = true
  cleanupHandoffWatchers()
  const splash = document.getElementById('loading-splash')
  if (!splash) return
  splash.style.transition = 'opacity 350ms ease-out'
  splash.style.opacity = '0'
  window.setTimeout(() => splash.remove(), 350)
}

const scheduleFadeAfterPaint = () => {
  if (handoffScheduled || handoffStarted) return
  handoffScheduled = true
  if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer)
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      fadeSplashOnce()
    })
  })
}

const maybeScheduleFade = () => {
  if (handoffScheduled || handoffStarted || !progressReceived || !reactLoadingMounted) return
  if (progressVersion <= versionAtMount) return
  scheduleFadeAfterPaint()
}

unsubProgress = window.api?.onBootProgress?.(() => {
  progressReceived = true
  progressVersion += 1
  maybeScheduleFade()
})

const checkReactLoading = () => {
  if (handoffScheduled || handoffStarted) return
  if (!document.querySelector('[data-testid="loading-screen-root"]')) return
  reactLoadingMounted = true
  versionAtMount = progressVersion
  mountObserver?.disconnect()
  mountObserver = undefined
  // 主动请求一次幂等回放，确保当前 DOM 中的 LoadingScreen 收到与原生 splash 相同的进度。
  void window.api?.bootStart?.().catch?.(() => {})
  maybeScheduleFade()
}

checkReactLoading()
if (!reactLoadingMounted) {
  mountObserver = new MutationObserver(() => checkReactLoading())
  mountObserver.observe(document.getElementById('root') ?? document.body, { childList: true, subtree: true })
}
// 极端无事件 / 进入设置或 fatal 分支兜底：最长 500ms 后仍走双 rAF 交接，不盖死后续界面。
fallbackTimer = window.setTimeout(scheduleFadeAfterPaint, 500)

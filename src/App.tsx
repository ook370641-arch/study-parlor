import { useEffect, useState, useCallback, useRef, lazy, Suspense } from 'react'
import { useStore } from '@/store'
import { Toast } from '@/components/Toast'
import { BootToCoverStage } from '@/components/BootToCoverStage'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { NotepadFab } from '@/components/NotepadFab'
import { AppTitleBar } from '@/components/AppTitleBar'
import { BriefingLoadSkeleton, CoverLoadSkeleton, EchoLoadSkeleton, StudyLoadSkeleton } from '@/components/PageLoadSkeleton'
import { ipc } from '@/lib/ipc'
import { preloadBriefingPage, preloadEchoPage, preloadStudyPage } from '@/lib/page-preload'
import { useEchoSessionEpoch } from '@/lib/echo-demo-session'

// Lazy-load pages to reduce Vite dev-server first-page transform cost.
// All 7 pages + their dependency trees were eagerly parsed on startup, but the
// user only needs one.  Lazy loading cuts the initial module graph roughly in
// half, which is especially noticeable on Windows where Vite's esbuild
// transform pipeline is 3–5× slower than on macOS/Linux.
// Pages use named exports; React.lazy needs a default export.
const Cover    = lazy(() => import('@/pages/Cover').then(m => ({ default: m.Cover })))
const Study    = lazy(() => import('@/pages/Study').then(m => ({ default: m.Study })))
const Briefing = lazy(() => import('@/pages/Briefing').then(m => ({ default: m.Briefing })))
const Echo      = lazy(() => import('@/pages/Echo').then(m => ({ default: m.Echo })))
const PreStudyModal = lazy(() => import('@/components/PreStudyModal').then(m => ({ default: m.PreStudyModal })))
const SetupWizard = lazy(() => import('@/components/SetupWizard').then(m => ({ default: m.SetupWizard })))

export function App() {
  const page = useStore(s => s.currentPage)
  const echoSessionEpoch = useEchoSessionEpoch()
  const briefingTheme = useStore(s => s.briefingTheme)
  const settingsReturnTo = useStore(s => s.settingsReturnTo)
  const echoSettingsPage = page === 'settings' && settingsReturnTo === 'echo'
  const modal = useStore(s => s.modal)
  const init = useStore(s => s.init)
  const [fatal, setFatal] = useState<string | null>(null)
  const [needsSetup, setNeedsSetup] = useState(false)
  const [isBooting, setIsBooting] = useState(true)
  const [preMountReady, setPreMountReady] = useState(false)
  const [coverReadyForHandoff, setCoverReadyForHandoff] = useState(false)
  const mainAreaRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const tMount = performance.now()
    window.api?.logTiming('App mounted', tMount)

    Promise.all([ipc.bootFatal(), ipc.bootNeedsSetup()]).then(([f, ns]) => {
      window.api?.logTiming('App boot checks resolved', performance.now())
      if (f) {
        setFatal(f)
        setIsBooting(false)
        return
      }
      if (ns) {
        setNeedsSetup(true)
        setIsBooting(false)
        return
      }
      // LoadingScreen 显示期间，boot sequence 在后台运行
      // boot:complete 事件会触发 LoadingScreen 的 onComplete
    })
  }, [])

  // Attach article assistant streaming listeners once globally
  useEffect(() => {
    let cancelled = false
    void import('@/lib/assistant-session-runtime')
      .then(m => { if (!cancelled) m.attachAssistantSessionListeners() })
      .catch(err => console.warn('assistant runtime load failed', err))
    return () => { cancelled = true }
  }, [])
  useEffect(() => {
    let cancelled = false
    void import('@/lib/writing-assistant-runtime')
      .then(m => { if (!cancelled) m.attachWritingAssistantListeners() })
      .catch(err => console.warn('writing assistant runtime load failed', err))
    return () => { cancelled = true }
  }, [])
  useEffect(() => {
    let cancelled = false
    void import('@/lib/anthropic-runtime')
      .then(m => { if (!cancelled) m.initAnthropicRuntime() })
      .catch(err => console.warn('anthropic runtime load failed', err))
    return () => { cancelled = true }
  }, [])
  useEffect(() => { window.api?.syncTitleBarTheme?.(briefingTheme !== 'newspaper') }, [briefingTheme])

  // 预载在 LoadingScreen 动画播放期间并行完成（首个 boot:progress 表示 IPC 已注册、可安全 init）；
  // 预载完成后把真实 <Cover /> 预挂载在 LoadingScreen 下方，画作就绪后放行 1.1s 同画渐亮叠化。
  const bootWorkRef = useRef<Promise<void> | null>(null)
  const bootWorkNotifiedRef = useRef(false)
  const startBootWork = useCallback((): Promise<void> => {
    if (bootWorkRef.current) return bootWorkRef.current
    bootWorkRef.current = (async () => {
      const coverReady = import('@/pages/Cover').then(m => ({ default: m.Cover }))
      window.api?.logTiming('App store.init start', performance.now())
      try {
        await init()
        window.api?.logTiming('App store.init done', performance.now())
      } catch (err: any) {
        console.error('init failed', err)
        useStore.getState().showToast('初始化失败:' + err.message)
      }
      await coverReady
      if (!bootWorkNotifiedRef.current) {
        bootWorkNotifiedRef.current = true
        window.api?.bootWorkReady?.()
      }
      // 让 React.lazy(Cover) 的模块缓存同步就绪（import() 已完成）。
    })()
    return bootWorkRef.current
  }, [init])

  const probeOnceRef = useRef(false)
  const probeAfterReveal = useCallback(() => {
    if (probeOnceRef.current) return
    probeOnceRef.current = true
    Promise.resolve(ipc.llmProbe()).then(r => {
      if (!r.ok) {
        const reason = r.reason ?? '未知'
        const msg = reason.includes('401')
          ? 'API Key 无效，请检查 .env 中的 KIMI_API_KEY'
          : '模型不可用:' + reason
        useStore.setState({ modelInvalid: true, modelInvalidReason: reason })
        useStore.getState().showToast(msg)
      }
    }).catch(() => { /* 网络失败,推迟到首次调用 */ })
  }, [])

  useEffect(() => {
    let cancelled = false
    const kick = () => {
      void startBootWork().then(() => {
        if (!cancelled) setPreMountReady(true)
      })
    }
    const unsubProgress = window.api?.onBootProgress?.(kick)
    const unsubComplete = window.api?.onBootComplete?.(kick)
    // reload / alreadyCompleted 等收不到首个 progress 的安全兜底：稍后并行启动预载。
    const fallback = window.setTimeout(kick, 800)
    return () => {
      cancelled = true
      unsubProgress?.()
      unsubComplete?.()
      window.clearTimeout(fallback)
    }
  }, [startBootWork])

  // 预挂载封面在遮罩下等画作图片就绪（最多等 250ms 兜底）后放行 LoadingScreen 叠化，防静止黑等。
  useEffect(() => {
    if (!preMountReady || coverReadyForHandoff) return
    if (page !== 'cover') {
      setCoverReadyForHandoff(true)
      return
    }
    let done = false
    const finishReady = () => {
      if (done) return
      done = true
      setCoverReadyForHandoff(true)
    }
    const checkImages = () => {
      const imgs = mainAreaRef.current?.querySelectorAll('img')
      if (imgs && imgs.length > 0 && Array.from(imgs).some(img => img.complete)) finishReady()
    }
    const fallbackTimer = window.setTimeout(finishReady, 250)
    const interval = window.setInterval(checkImages, 30)
    checkImages()
    return () => {
      done = true
      window.clearTimeout(fallbackTimer)
      window.clearInterval(interval)
    }
  }, [preMountReady, coverReadyForHandoff, page])

  // LoadingScreen 首帧绘制完成后（延时让出首帧与 Cover 预载请求头），后台预热 Echo 模块与静态玩偶图。
  // 只 import 模块与图片缓存，不挂载 Echo、不触发录音/轮询副作用。
  useEffect(() => {
    if (fatal || needsSetup) return
    let timer: number | null = null
    let cancelled = false
    const raf = requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        if (cancelled) return
        void import('@/lib/echo-avatar-preload')
          .then(m => m.preloadEchoAnchorAvatars())
          .catch(err => console.warn('echo avatar preload failed', err))
        void preloadEchoPage()
      }, 450)
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [fatal, needsSetup])

  // After boot, prefetch the common page chunks during idle. Pages are
  // React.lazy; idle prefetch (Echo included) warms chunks before the user
  // clicks so Suspense rarely trips. If it still trips, structured skeletons
  // replace null so no plain brown blank area is exposed.
  useEffect(() => {
    if (isBooting) return
    const prefetch = () => {
      void preloadStudyPage()
      void preloadBriefingPage()
      void preloadEchoPage()
    }
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void) => number
      cancelIdleCallback?: (id: number) => void
    }
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(prefetch)
      return () => w.cancelIdleCallback?.(id)
    }
    const t = setTimeout(prefetch, 300)
    return () => clearTimeout(t)
  }, [isBooting])

  const handleSetupDone = () => {
    setNeedsSetup(false)
    setPreMountReady(false)
    setCoverReadyForHandoff(false)
    bootWorkRef.current = null
    bootWorkNotifiedRef.current = false
    setIsBooting(true)
  }

  const handleBootComplete = useCallback(() => {
    window.api?.logTiming('App LoadingScreen onComplete', performance.now())
    setIsBooting(false)
    probeAfterReveal()
  }, [probeAfterReveal])

  if (fatal) {
    const isKeyError = fatal.includes('KIMI_API_KEY')
    const isLibraryError = fatal.includes('STUDY_LIBRARY_PATH') || fatal.includes('学习库')

    return (
      <div className="h-full flex flex-col bg-ink">
        <AppTitleBar />
        <div className="min-h-0 flex-1 flex items-center justify-center p-8">
          <div className="panel p-10 max-w-md w-full space-y-6">
            {/* 装饰图标 */}
            <div className="flex justify-center">
              <div className="w-12 h-12 rounded-full border border-ember/40 flex items-center justify-center">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#d97757" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10"/>
                  <line x1="12" y1="8" x2="12" y2="12"/>
                  <line x1="12" y1="16" x2="12.01" y2="16"/>
                </svg>
              </div>
            </div>

            <div className="text-center space-y-2">
              <h2 className="text-xl font-semibold text-parchment">启动失败</h2>
              <p className="text-sm text-parchment/60">请检查以下配置后重启应用</p>
            </div>

            <div className="divider" />

            {/* 错误描述 */}
            <div className="bg-wine/10 border border-wine/30 rounded-md px-4 py-3">
              <p className="text-sm text-parchment/80 whitespace-pre-wrap">{fatal}</p>
            </div>

            {/* 引导步骤 */}
            {isKeyError && (
              <div className="space-y-3 text-sm text-parchment/70">
                <div className="flex gap-3">
                  <span className="text-ember font-medium shrink-0">1</span>
                  <p>打开项目根目录的 <code className="bg-ink px-1.5 py-0.5 rounded text-parchment/90 border border-slate/30">.env</code> 文件</p>
                </div>
                <div className="flex gap-3">
                  <span className="text-ember font-medium shrink-0">2</span>
                  <p>前往你使用的 API 服务商（如 Moonshot、OpenAI、DeepSeek 等）获取真实 API Key</p>
                </div>
                <div className="flex gap-3">
                  <span className="text-ember font-medium shrink-0">3</span>
                  <p>替换占位符后，<strong className="text-parchment">重启应用</strong></p>
                </div>
              </div>
            )}

            {isLibraryError && (
              <div className="space-y-3 text-sm text-parchment/70">
                <div className="flex gap-3">
                  <span className="text-ember font-medium shrink-0">1</span>
                  <p>打开项目根目录的 <code className="bg-ink px-1.5 py-0.5 rounded text-parchment/90 border border-slate/30">.env</code> 文件</p>
                </div>
                <div className="flex gap-3">
                  <span className="text-ember font-medium shrink-0">2</span>
                  <p>确认 <code className="bg-ink px-1.5 py-0.5 rounded text-parchment/90 border border-slate/30">STUDY_LIBRARY_PATH</code> 指向的目录存在</p>
                </div>
                <div className="flex gap-3">
                  <span className="text-ember font-medium shrink-0">3</span>
                  <p>若目录不存在，先创建该目录，或修改为有效的路径</p>
                </div>
                <div className="flex gap-3">
                  <span className="text-ember font-medium shrink-0">4</span>
                  <p>保存后<strong className="text-parchment">重启应用</strong></p>
                </div>
              </div>
            )}

            {!isKeyError && !isLibraryError && (
              <div className="text-sm text-parchment/70">
                检查 .env 文件是否存在，并确认其中包含 KIMI_API_KEY 与 STUDY_LIBRARY_PATH。
              </div>
            )}

              <div className="text-xs text-parchment/40 text-center">
                {import.meta.env.DEV
                  ? '修改配置后，请按 Ctrl+C 终止进程，然后重新运行 npm run dev'
                  : '修改配置后，请关闭应用并重新启动'}
              </div>
          </div>
        </div>
      </div>
    )
  }

  if (needsSetup) {
    return (
      <div className="h-full flex flex-col bg-ink">
        <AppTitleBar />
        <div className="min-h-0 flex-1">
          <Suspense fallback={<div className="h-full w-full flex items-center justify-center text-sm opacity-70">正在载入设置…</div>}>
            <SetupWizard onDone={handleSetupDone} />
          </Suspense>
        </div>
      </div>
    )
  }

  const routeFallback = (page === 'echo' || echoSettingsPage)
    ? <EchoLoadSkeleton />
    : (page === 'briefing' || (page === 'settings' && !echoSettingsPage))
      ? <BriefingLoadSkeleton />
      : page === 'study'
        ? <StudyLoadSkeleton />
        : <CoverLoadSkeleton />

  return (
    <div className="h-full flex flex-col">
      <AppTitleBar title={page === 'briefing' || (page === 'settings' && !echoSettingsPage) ? '夜航简报' : (page === 'echo' || echoSettingsPage) ? '点亮灯火' : undefined} />
      <BootToCoverStage
        isBooting={isBooting}
        preMountReady={preMountReady}
        readyToExit={coverReadyForHandoff}
        routeFallback={routeFallback}
        onBootComplete={handleBootComplete}
        mainAreaRef={mainAreaRef}
        renderMain={(handoffProgress, bootVariant, bootProgress) => (
          <ErrorBoundary>
            <Suspense fallback={routeFallback}>
              {page === 'cover' && <Cover handoffProgress={handoffProgress} bootVariant={bootVariant} bootProgress={bootProgress} />}
              {page === 'study' && <Study />}
              {(page === 'briefing' || (page === 'settings' && !echoSettingsPage)) && <Briefing />}
              {(page === 'echo' || echoSettingsPage) && <Echo key={echoSessionEpoch} />}
            </Suspense>
          </ErrorBoundary>
        )}
      />
      {modal === 'preStudy' && (
        <Suspense fallback={null}>
          <PreStudyModal />
        </Suspense>
      )}
      {!isBooting && <NotepadFab />}
      <Toast />
    </div>
  )
}

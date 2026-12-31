import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ipc } from '@/lib/ipc'
import { preloadAgentEditorModal, preloadEchoAgentConfigPage } from '@/lib/page-preload'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { AcademicStageBackdrop } from '@/components/AcademicStageBackdrop'
import { EchoHoverControls } from '@/components/echo/team/EchoHoverControls'
import { BriefingThemeToggle } from '@/components/briefing/BriefingThemeToggle'
import { EchoTeamSidebar } from '@/components/echo/team/EchoTeamSidebar'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { useEchoTeamStore } from '@/store/echo-team'
import { ACADEMIC_BODY_STYLES, BRIEFING_FONT_SIZES } from '@/lib/briefing-font-size'

// 弹窗/设置/配置页/右侧栏按需懒加载，不堵主聊天首屏静态模块树。
const AgentEditorModal = lazy(() => preloadAgentEditorModal().then(m => ({ default: m.AgentEditorModal })))
const EchoOnboardingModal = lazy(() => import('@/components/echo/EchoOnboardingModal').then(m => ({ default: m.EchoOnboardingModal })))
const EchoAgentConfigPage = lazy(() => preloadEchoAgentConfigPage().then(m => ({ default: m.EchoAgentConfigPage })))
const EchoSidePanel = lazy(() => import('@/components/echo/team/EchoSidePanel').then(m => ({ default: m.EchoSidePanel })))
const EchoConfigPanel = lazy(() => import('@/components/echo/EchoConfigPanel').then(m => ({ default: m.EchoConfigPanel })))
const Settings = lazy(() => import('@/pages/Settings').then(m => ({ default: m.Settings })))
const SettingsNav = lazy(() => import('@/components/settings/SettingsNav').then(m => ({ default: m.SettingsNav })))

const LEFT_SIDEBAR_STORAGE_KEY = 'studyparlor.echo.leftSidebarCollapsed'
const ONBOARDING_STORAGE_KEY = 'studyparlor.echo.onboarding.v1'

export function shouldMountEchoOnboarding(opts: {
  editorOpen: boolean
  onboardingOpen: boolean
  teamReady: boolean
  storage?: Pick<Storage, 'getItem'> | null
}): boolean {
  if (opts.editorOpen) return false
  if (opts.onboardingOpen) return true
  let done = false
  try {
    const s = opts.storage !== undefined ? opts.storage : globalThis.localStorage
    done = s?.getItem(ONBOARDING_STORAGE_KEY) === '1'
  } catch { done = false }
  return !done && opts.teamReady
}

function readInitialLeftSidebarCollapsed(): boolean {
  try { return globalThis.localStorage?.getItem(LEFT_SIDEBAR_STORAGE_KEY) === '1' } catch { return false }
}

export function Echo() {
  const briefingTheme = useStore(s => s.briefingTheme)
  const writingUIFontSize = useStore(s => s.writingUIFontSize) || 'base'
  const briefingFontSize = useStore(s => s.briefingFontSize) || 'base'
  const goto = useStore(s => s.goto)
  const currentPage = useStore(s => s.currentPage)
  const isSettingsOpen = currentPage === 'settings'
  const tab = useEchoStore(s => s.tab)
  const agentConfigPage = useEchoTeamStore(s => s.agentConfigPage)
  const editorOpen = useEchoTeamStore(s => s.editorOpen)
  const teamReady = useEchoTeamStore(s => s.initialized || s.agents.length > 0)
  const sidePanelOpen = useEchoTeamStore(s => s.sidePanelOpen)
  const setSidePanelOpen = useEchoTeamStore(s => s.setSidePanelOpen)
  const onboardingOpen = useEchoStore(s => s.onboardingOpen)
  const sourceDrawer = useEchoStore(s => s.sourceDrawer)
  const closeSource = useEchoStore(s => s.closeSource)
  const gotoSettingsSection = useEchoStore(s => s.gotoSettingsSection)
  const [dragOver, setDragOver] = useState(false)
  const [leftSidebarCollapsed, setLeftSidebarCollapsed] = useState(readInitialLeftSidebarCollapsed)
  const sourceCloseBtnRef = useRef<HTMLButtonElement | null>(null)
  const sourcePrevFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const alreadyInit = useEchoStore.getState().initialized
    void useEchoStore.getState().init()
    void useEchoTeamStore.getState().init()
    // 订阅与数据常驻 store（离开页面不再 dispose 退订流），重进直接复用已就绪数据；
    // 仅在重进时后台轻刷整理卡/待办，不阻塞首帧也不清空运行态。
    if (alreadyInit) void useEchoStore.getState().refreshOrganized()
    if (typeof ipc.echoBriefingEntrySync === 'function') {
      void ipc.echoBriefingEntrySync().catch(() => {})
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void preloadAgentEditorModal()
      void preloadEchoAgentConfigPage()
    }, 600)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!sourceDrawer) return
    sourcePrevFocusRef.current = document.activeElement as HTMLElement | null
    sourceCloseBtnRef.current?.focus?.()
    const t = window.setTimeout(() => {
      document.querySelector('[data-echo-source-hl="1"]')?.scrollIntoView?.({ block: 'center' })
    }, 60)
    return () => {
      window.clearTimeout(t)
      const prev = sourcePrevFocusRef.current
      if (prev && prev.isConnected && typeof prev.focus === 'function') prev.focus()
    }
  }, [sourceDrawer])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (useEchoStore.getState().sourceDrawer) closeSource()
      useEchoTeamStore.getState().closeEditor()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closeSource])

  const isAcademic = briefingTheme !== 'newspaper'
  const uiStepIndex = Math.max(0, BRIEFING_FONT_SIZES.indexOf(writingUIFontSize))
  // 每点一次严格 ±12%，避免 WRITING_UI_STYLES 中 lg/xl 同为 14px 造成的空档点击无变化
  const fontScale = Math.round((1 + (uiStepIndex - 1) * 0.12) * 100) / 100
  const baseBodySize = parseFloat(ACADEMIC_BODY_STYLES.base.size)
  const bodyScale = Math.round((parseFloat(ACADEMIC_BODY_STYLES[briefingFontSize]?.size || ACADEMIC_BODY_STYLES.base.size) / baseBodySize) * 1000) / 1000
  const panelStyle = {
    backgroundColor: isAcademic ? 'transparent' : '#f7f4ee',
    '--echo-font-scale': String(fontScale || 1),
    '--echo-body-scale': String(bodyScale || 1),
  } as React.CSSProperties
  const sidebarFontFamily = '"Source Han Sans SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif'
  const sideStyle = isAcademic
    ? { backgroundColor: 'rgba(18,13,10,0.48)', backdropFilter: 'blur(16px)', fontFamily: sidebarFontFamily } as React.CSSProperties
    : { backgroundColor: '#f2ede4', fontFamily: sidebarFontFamily } as React.CSSProperties

  const railBtn = 'font-sans flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-md border-none cursor-pointer transition-colors ' +
    (isAcademic ? 'text-parchment/80 hover:text-parchment hover:bg-white/10 bg-transparent' : 'text-[#2a1f1a]/80 hover:text-[#2a1f1a] hover:bg-black/5 bg-transparent')
  const settingsRailBtn = 'font-sans flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-md border-none cursor-pointer transition-colors ' +
    (isSettingsOpen
      ? (isAcademic ? 'bg-ember/20 text-[#f2a487] font-normal' : 'bg-white text-[#262421] font-normal shadow-sm')
      : (isAcademic ? 'text-parchment/80 hover:text-parchment hover:bg-white/10 bg-transparent' : 'text-[#2a1f1a]/80 hover:text-[#2a1f1a] hover:bg-black/5 bg-transparent'))
  const railLabel = `text-[11.5px] font-normal leading-none ${isAcademic ? 'text-parchment/75' : 'text-[#6f6a62]'}`
  const toggleLeftSidebar = (collapsed: boolean) => {
    try { globalThis.localStorage?.setItem(LEFT_SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0') } catch { /* ignore */ }
    setLeftSidebarCollapsed(collapsed)
  }
  const leftSidebarToggleBtn = (
    <button
      type="button"
      data-testid="echo-left-sidebar-toggle"
      aria-label={leftSidebarCollapsed ? '展开左栏' : '收起左栏'}
      aria-expanded={!leftSidebarCollapsed}
      title={leftSidebarCollapsed ? '展开左栏' : '收起左栏'}
      onClick={() => toggleLeftSidebar(!leftSidebarCollapsed)}
      style={{
        width: 28, height: 28, borderRadius: 8,
        ...(isAcademic
          ? { background: 'rgba(24,18,13,0.46)', border: '1px solid rgba(232,213,183,0.10)' }
          : { background: 'rgba(255,255,255,0.78)', border: '1px solid rgba(42,31,26,0.10)' }),
      }}
      className={`app-no-drag shrink-0 flex items-center justify-center cursor-pointer ${isAcademic ? 'text-parchment/85 hover:text-parchment' : 'text-[#5f5348]'}`}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/></svg>
    </button>
  )
  const [titleBarSlot, setTitleBarSlot] = useState<HTMLElement | null>(null)
  useEffect(() => {
    setTitleBarSlot(document.getElementById('app-titlebar-left-slot'))
  }, [])
  const toggleSlot = (
    <div data-testid="echo-titlebar-toggle-slot" className="flex h-10 w-16 shrink-0 items-center justify-center">
      {leftSidebarToggleBtn}
    </div>
  )
  const rightPanelToggleBtn = (
    <button
      type="button"
      data-testid="echo-side-panel-toggle"
      aria-label={sidePanelOpen ? '收起侧栏' : '展开侧栏'}
      aria-expanded={sidePanelOpen}
      title={sidePanelOpen ? '收起侧栏' : '展开侧栏'}
      onClick={() => setSidePanelOpen(!sidePanelOpen)}
      style={{ position: 'fixed', top: 48, right: 14, zIndex: 70 }}
      className={`app-no-drag w-8 h-8 rounded-lg flex items-center justify-center border-none bg-transparent cursor-pointer shrink-0 ${isAcademic ? 'text-parchment/80 hover:text-parchment hover:bg-white/10' : 'text-[#5f5348] hover:text-[#2d261f] hover:bg-black/[0.06]'}`}
    >
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M15 4v16"/></svg>
    </button>
  )

  return (
    <div
      className="relative h-full w-full overflow-hidden text-[#262421]"
      onDragOver={e => { if (Array.from(e.dataTransfer.types).includes('Files')) { e.preventDefault(); setDragOver(true) } }}
      onDragLeave={e => { if (e.currentTarget === e.target) setDragOver(false) }}
      onDrop={e => {
        e.preventDefault()
        setDragOver(false)
        const paths = Array.from(e.dataTransfer.files).map(f => ipc.getPathForFile(f)).filter(Boolean)
        if (paths.length) void useEchoStore.getState().ingestPaths(paths)
      }}
    >
      {isAcademic && <AcademicStageBackdrop surface="briefing" overlayTestId="echo-dark-overlay" />}
      {titleBarSlot ? createPortal(toggleSlot, titleBarSlot) : <div className="absolute left-0 top-0 z-30">{toggleSlot}</div>}
      {!isSettingsOpen && !sidePanelOpen && typeof document !== 'undefined' ? createPortal(rightPanelToggleBtn, document.body) : null}
      {editorOpen && (
        <Suspense fallback={<div data-testid="echo-agent-modal-loading" role="status" className="pointer-events-none fixed bottom-24 left-1/2 z-[65] -translate-x-1/2 rounded-full border border-white/10 bg-[#241b15]/95 px-4 py-2 font-sans text-xs text-[#f3e7d3] shadow-xl">正在打开成员设置…</div>}>
          <AgentEditorModal />
        </Suspense>
      )}
      {shouldMountEchoOnboarding({ editorOpen: Boolean(editorOpen), onboardingOpen, teamReady }) && (
        <Suspense fallback={null}>
          <EchoOnboardingModal />
        </Suspense>
      )}
      <div className={`relative z-[5] flex h-full gap-0 p-0 ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`} style={panelStyle} data-testid="echo-page">
        {!leftSidebarCollapsed && (
          <aside data-testid="echo-left-sidebar" style={{ ...sideStyle, borderRight: isAcademic ? '1px solid rgba(232,213,183,0.09)' : '1px solid rgba(42,31,26,0.10)' }} className={`font-sans w-[264px] shrink-0 flex flex-col px-3 pt-2 ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`}>
            {isSettingsOpen ? (
              <div data-testid="echo-settings-nav-panel" className="font-sans flex-1 min-h-0 flex flex-col overflow-y-auto">
                <button
                  type="button"
                  data-testid="settings-back-button"
                  onClick={() => void goto('echo')}
                  style={{ fontSize: '15px', fontFamily: sidebarFontFamily }}
                  className={`font-sans font-normal mx-1 mb-1 h-[34px] shrink-0 rounded-lg px-2 text-left border-none cursor-pointer transition-colors flex items-center gap-1.5 ${isAcademic ? 'bg-transparent text-parchment/75 hover:bg-white/[0.06] hover:text-parchment' : 'bg-transparent text-[#4b4036] hover:bg-black/[0.05]'}`}
                >
                  <span aria-hidden="true">‹</span>
                  <span>返回灯火</span>
                </button>
                <Suspense fallback={null}><SettingsNav variant="echo" /></Suspense>
              </div>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden"><EchoTeamSidebar /></div>
            )}

            <div data-testid="echo-rail-controls" className={`font-sans mt-auto px-1 pt-2 pb-1 flex items-center justify-around gap-1 border-t ${isAcademic ? 'border-parchment/10' : 'border-black/10'}`}>
              <button type="button" data-testid="echo-bottom-settings-btn" aria-label="设置"
                onClick={() => void gotoSettingsSection('service')} className={settingsRailBtn} title="设置（模型与语音识别）">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-3.5 h-3.5"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21h-4v-.08A1.7 1.7 0 0 0 8.94 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.57 15 1.7 1.7 0 0 0 3 14H3v-4h.08A1.7 1.7 0 0 0 4.6 8.94a1.7 1.7 0 0 0-.34-1.88L4.2 7l2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.57 1.7 1.7 0 0 0 10 3V3h4v.08A1.7 1.7 0 0 0 15.06 4.6a1.7 1.7 0 0 0 1.88-.34L17 4.2 19.83 7l-.06.06A1.7 1.7 0 0 0 19.43 9 1.7 1.7 0 0 0 21 10h.08v4H21a1.7 1.7 0 0 0-1.6 1Z"/></svg>
                <span className={isSettingsOpen ? `text-[11.5px] leading-none font-normal ${isAcademic ? 'text-[#f2a487]' : 'text-[#262421]'}` : railLabel}>设置</span>
              </button>

              <button type="button" data-testid="echo-rail-back-cover" aria-label="返回封面" onClick={() => void goto('cover')} className={railBtn} title="返回封面">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
                  <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>
                </svg>
                <span className={railLabel}>封面</span>
              </button>

              <div className="echo-rail-theme flex flex-col items-center justify-center gap-0.5 [&>button]:w-6 [&>button]:h-6 [&_svg]:w-3.5 [&_svg]:h-3.5">
                <BriefingThemeToggle />
                <span className={railLabel}>版式</span>
              </div>
            </div>
        </aside>
        )}

        <div data-testid="echo-main-sheet" className="flex-1 min-w-0 min-h-0 flex flex-col relative bg-transparent" style={{ backgroundColor: isAcademic ? 'transparent' : undefined, backdropFilter: 'none' }}>
          <div className={isAcademic ? 'flex-1 min-h-0 flex echo-academic-theme bg-transparent' : 'flex-1 min-h-0 flex'}>
            {isSettingsOpen ? (
              <div className="echo-embedded-settings flex-1 min-w-0 min-h-0 flex">
                <Suspense fallback={<div className="flex-1 bg-parchment/5" />}><Settings /></Suspense>
              </div>
            ) : agentConfigPage ? (
              <div className="flex-1 min-w-0 min-h-0 flex">
                <Suspense fallback={<div className="pointer-events-none flex-1 flex items-start justify-center pt-24"><span role="status" className="rounded-full border border-white/10 bg-[#241b15]/95 px-4 py-2 font-sans text-xs text-[#f3e7d3] shadow-xl">正在打开成员配置…</span></div>}><EchoAgentConfigPage /></Suspense>
                {sidePanelOpen && <Suspense fallback={null}><div className="pl-2 pr-2 pb-2 shrink-0 flex min-h-0"><EchoSidePanel /></div></Suspense>}
              </div>
            ) : (
              <div className="flex-1 min-w-0 min-h-0 flex flex-col">
                {tab !== 'config' && <EchoTeamRoomMain leftSidebarCollapsed={leftSidebarCollapsed} />}
                {tab === 'config' && (
                  <div className="flex-1 min-w-0 min-h-0 flex">
                    <div className="flex-1 min-w-0 min-h-0 flex flex-col">
                      <div
                        data-testid="echo-secondary-toolbar"
                        className={`flex h-12 shrink-0 items-center justify-end border-b pl-4 pr-14 ${isAcademic ? 'border-parchment/10 bg-[#1a1310]/35' : 'border-black/10 bg-[#efe9dd]/70'}`}
                      >
                        <EchoHoverControls />
                      </div>
                      <Suspense fallback={<div className="flex-1 bg-parchment/5" />}><EchoConfigPanel /></Suspense>
                    </div>
                    {sidePanelOpen && <Suspense fallback={null}><div className="pl-2 pr-2 pb-2 shrink-0 flex min-h-0"><EchoSidePanel /></div></Suspense>}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {dragOver && createPortal(
        <div data-testid="echo-drop-overlay" className="fixed inset-0 z-[70] bg-[#faf8f4]/90 flex items-center justify-center pointer-events-none">
          <div className="text-xl font-semibold text-[#262421]">松开鼠标，把录音丢进灯火</div>
        </div>,
        document.body,
      )}

      {sourceDrawer && createPortal(
        <div className="fixed inset-x-0 bottom-0 top-10 z-[65] bg-black/35" onClick={closeSource}>
          <div role="dialog" aria-modal="true" aria-label={sourceDrawer.title || '来源原文'} className={`absolute right-0 top-0 bottom-0 w-[380px] max-w-[92vw] shadow-2xl flex flex-col ${isAcademic ? 'bg-[#211913] text-[#f3e7d3]' : 'bg-white text-[#262421]'}`} onClick={e => e.stopPropagation()} data-testid="echo-source-drawer">
            <div className={`px-5 py-4 border-b flex items-start justify-between gap-3 ${isAcademic ? 'border-white/10' : 'border-black/10'}`}>
              <div>
                <div className={`text-sm font-semibold ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`}>{sourceDrawer.title}</div>
                <div className={`text-[11px] mt-0.5 ${isAcademic ? 'text-parchment/70' : 'text-[#8b857c]'}`}>逐句转写原文 · 高亮行为引用的原话位置</div>
              </div>
              <button ref={sourceCloseBtnRef} type="button" aria-label="关闭来源原文" data-testid="echo-source-close" onClick={closeSource} className={`text-xs bg-transparent border-none cursor-pointer px-1.5 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c96445] ${isAcademic ? 'text-parchment' : 'text-[#4b4741]'}`}>关闭 ✕</button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-1">
              {sourceDrawer.text.split('\n').map((line, i) => {
                const isHl = sourceDrawer.highlightIndex === i
                return (
                  <div
                    key={i}
                    data-echo-source-hl={isHl ? '1' : '0'}
                    className={`text-xs leading-relaxed rounded-md px-2.5 py-1.5 ${isHl ? (isAcademic ? 'bg-[#c96445]/25 text-[#ffd9c7] font-medium border-l-2 border-[#e07c58]' : 'bg-[#fbece5] text-[#9c3f1e] font-medium border-l-2 border-[#c96445]') : (isAcademic ? 'text-[#f3e7d3]/90' : 'text-[#4b4741]')}`}
                  >{line}</div>
                )
              })}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { AcademicStageBackdrop } from '@/components/AcademicStageBackdrop'
import { EchoHoverControls } from '@/components/echo/team/EchoHoverControls'
import { BriefingThemeToggle } from '@/components/briefing/BriefingThemeToggle'
import { EchoTeamSidebar } from '@/components/echo/team/EchoTeamSidebar'
import { AgentEditorModal } from '@/components/echo/team/AgentEditorModal'
import { EchoOnboardingModal } from '@/components/echo/EchoOnboardingModal'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { useEchoTeamStore } from '@/store/echo-team'
import { EchoMaterialsPanel } from '@/components/echo/EchoMaterialsPanel'
import { EchoConfigPanel } from '@/components/echo/EchoConfigPanel'
import { Settings } from '@/pages/Settings'
import { WRITING_UI_STYLES } from '@/lib/briefing-font-size'
import { ECHO_SCHEME_A_BAR_HEIGHT } from '@/lib/echo-topbar'

const LEFT_SIDEBAR_STORAGE_KEY = 'studyparlor.echo.leftSidebarCollapsed'
function readInitialLeftSidebarCollapsed(): boolean {
  try { return globalThis.localStorage?.getItem(LEFT_SIDEBAR_STORAGE_KEY) === '1' } catch { return false }
}

export function Echo() {
  const briefingTheme = useStore(s => s.briefingTheme)
  const writingUIFontSize = useStore(s => s.writingUIFontSize) || 'base'
  const goto = useStore(s => s.goto)
  const currentPage = useStore(s => s.currentPage)
  const isSettingsOpen = currentPage === 'settings'
  const tab = useEchoStore(s => s.tab)
  const setTab = useEchoStore(s => s.setTab)
  const sourceDrawer = useEchoStore(s => s.sourceDrawer)
  const closeSource = useEchoStore(s => s.closeSource)
  const gotoSettingsSection = useEchoStore(s => s.gotoSettingsSection)
  const [dragOver, setDragOver] = useState(false)
  const [leftSidebarCollapsed, setLeftSidebarCollapsed] = useState(readInitialLeftSidebarCollapsed)
  const sourceCloseBtnRef = useRef<HTMLButtonElement | null>(null)
  const sourcePrevFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    void useEchoStore.getState().init()
    void useEchoTeamStore.getState().init()
    if (typeof ipc.echoBriefingEntrySync === 'function') {
      void ipc.echoBriefingEntrySync().catch(() => {})
    }
    return () => { useEchoStore.getState().dispose(); useEchoTeamStore.getState().dispose() }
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
  const baseUiSize = parseFloat(WRITING_UI_STYLES.base)
  const fontScale = Math.round((parseFloat(WRITING_UI_STYLES[writingUIFontSize] || WRITING_UI_STYLES.base) / baseUiSize) * 1000) / 1000
  const panelStyle = { backgroundColor: isAcademic ? 'transparent' : '#f7f4ee', '--echo-font-scale': String(fontScale || 1) } as React.CSSProperties
  const sideStyle = isAcademic ? { backgroundColor: 'rgba(18,13,10,0.48)', backdropFilter: 'blur(16px)' } as React.CSSProperties : { backgroundColor: '#f2ede4' } as React.CSSProperties

  const railBtn = 'flex flex-col items-center justify-center gap-1 w-full py-1.5 rounded-xl border-none cursor-pointer transition-colors ' +
    (isAcademic ? 'text-parchment/80 hover:text-parchment hover:bg-white/10 bg-transparent' : 'text-[#2a1f1a]/80 hover:text-[#2a1f1a] hover:bg-black/5 bg-transparent')
  const settingsRailBtn = 'flex flex-col items-center justify-center gap-1 w-full py-1.5 rounded-xl border-none cursor-pointer transition-colors ' +
    (isSettingsOpen
      ? (isAcademic ? 'bg-ember/20 text-[#f2a487] font-semibold' : 'bg-white text-[#262421] font-semibold shadow-sm')
      : (isAcademic ? 'text-parchment/80 hover:text-parchment hover:bg-white/10 bg-transparent' : 'text-[#2a1f1a]/80 hover:text-[#2a1f1a] hover:bg-black/5 bg-transparent'))
  const railLabel = `text-[11px] leading-none ${isAcademic ? 'text-parchment/75' : 'text-[#6f6a62]'}`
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
        position: 'absolute', left: 10, top: 6, zIndex: 50, width: 28, height: 28, borderRadius: 8,
        ...(isAcademic
          ? { background: 'rgba(24,18,13,0.46)', border: '1px solid rgba(232,213,183,0.10)' }
          : { background: 'rgba(255,255,255,0.78)', border: '1px solid rgba(42,31,26,0.10)' }),
      }}
      className={`shrink-0 flex items-center justify-center cursor-pointer ${isAcademic ? 'text-parchment/85 hover:text-parchment' : 'text-[#5f5348]'}`}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/></svg>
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
      {leftSidebarToggleBtn}
      <AgentEditorModal />
      <EchoOnboardingModal />
      <div className={`relative z-[5] flex h-full gap-0 p-0 ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`} style={panelStyle} data-testid="echo-page">
        {!leftSidebarCollapsed && (
          <aside data-testid="echo-left-sidebar" style={{ ...sideStyle, borderRight: isAcademic ? '1px solid rgba(232,213,183,0.09)' : '1px solid rgba(42,31,26,0.10)' }} className={`w-60 shrink-0 flex flex-col ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`}>
            <div data-testid="echo-brand-row" className="flex items-center gap-2 shrink-0 text-[15px] font-semibold tracking-wide mb-4" style={{ height: ECHO_SCHEME_A_BAR_HEIGHT, paddingLeft: 50 }}>
              <span className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-[#c96445]" />点亮灯火</span>
            </div>

            <div className="space-y-0.5 px-3">
              {(['chat', 'materials', 'config'] as const).map(t => {
                const label = t === 'chat' ? '对话' : t === 'materials' ? '录音' : '配置'
                return (
                  <button
                    key={t}
                    type="button"
                    data-testid={`echo-tab-${t}`}
                    aria-current={tab === t && !isSettingsOpen ? 'page' : undefined}
                    onClick={() => {
                      setTab(t)
                      if (isSettingsOpen) void goto('echo')
                    }}
                    className={`w-full text-left px-3 py-2 rounded-xl text-[13.5px] border-none cursor-pointer transition-colors ${tab === t && !isSettingsOpen
                      ? (isAcademic ? 'bg-ember/20 font-semibold text-[#f2a487]' : 'bg-white font-semibold text-[#262421] shadow-sm')
                      : (isAcademic ? 'bg-transparent text-parchment/80 hover:bg-white/[0.08]' : 'bg-transparent text-[#5f5a52] hover:bg-white/50')}`}
                  >{label}</button>
                )
              })}
            </div>

            <div className="flex-1 min-h-0 flex flex-col overflow-hidden px-3"><EchoTeamSidebar onNavigate={() => { if (isSettingsOpen) void goto('echo') }} /></div>

            <div data-testid="echo-rail-controls" className="flex items-center justify-around gap-1 px-3 pt-2 pb-5 mt-2">
              <div className="flex-1 flex flex-col items-center">
                <button type="button" data-testid="echo-bottom-settings-btn" aria-label="设置"
                  onClick={() => void gotoSettingsSection('service')} className={settingsRailBtn} title="设置（模型与语音识别）">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-4 h-4"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21h-4v-.08A1.7 1.7 0 0 0 8.94 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.57 15 1.7 1.7 0 0 0 3 14H3v-4h.08A1.7 1.7 0 0 0 4.6 8.94a1.7 1.7 0 0 0-.34-1.88L4.2 7l2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.57 1.7 1.7 0 0 0 10 3V3h4v.08A1.7 1.7 0 0 0 15.06 4.6a1.7 1.7 0 0 0 1.88-.34L17 4.2 19.83 7l-.06.06A1.7 1.7 0 0 0 19.43 9 1.7 1.7 0 0 0 21 10h.08v4H21a1.7 1.7 0 0 0-1.6 1Z"/></svg>
                  <span className={isSettingsOpen ? `text-[11px] leading-none font-semibold ${isAcademic ? 'text-[#f2a487]' : 'text-[#262421]'}` : railLabel}>设置</span>
                </button>
              </div>

              <div className="flex-1 flex flex-col items-center">
                <button type="button" data-testid="echo-rail-back-cover" aria-label="返回封面" onClick={() => void goto('cover')} className={railBtn} title="返回封面">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>
                  </svg>
                  <span className={railLabel}>封面</span>
                </button>
              </div>

              <div className="echo-rail-theme flex-1 flex flex-col items-center gap-1">
                <BriefingThemeToggle />
                <span className={railLabel}>版式</span>
              </div>
            </div>
        </aside>
        )}

        <div data-testid="echo-main-sheet" className="flex-1 min-w-0 min-h-0 flex flex-col relative bg-transparent" style={{ backgroundColor: isAcademic ? 'transparent' : undefined, backdropFilter: 'none' }}>
          {(tab !== 'chat' && !isSettingsOpen) && (
            <div className="echo-hover-zone absolute top-1 right-[146px] z-30 w-60 h-12 flex items-center justify-end pr-2">
              <EchoHoverControls />
            </div>
          )}
          <div className={isAcademic ? 'flex-1 min-h-0 flex echo-academic-theme bg-transparent' : 'flex-1 min-h-0 flex'}>
            {isSettingsOpen ? (
              <div className="echo-embedded-settings flex-1 min-w-0 min-h-0 flex" style={leftSidebarCollapsed ? { paddingTop: ECHO_SCHEME_A_BAR_HEIGHT } : undefined}><Settings embedded /></div>
            ) : (
              <div className="flex-1 min-w-0 min-h-0 flex flex-col">
                {tab === 'chat' && <EchoTeamRoomMain leftSidebarCollapsed={leftSidebarCollapsed} />}
                {tab === 'materials' && <EchoMaterialsPanel />}
                {tab === 'config' && <EchoConfigPanel />}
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
        <div className="fixed inset-0 z-[65] bg-black/35" onClick={closeSource}>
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

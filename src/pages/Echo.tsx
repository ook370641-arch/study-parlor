import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { SurfaceBackground } from '@/components/SurfaceBackground'
import { StudyControlsGroup } from '@/components/StudyControlsGroup'
import { BriefingThemeToggle } from '@/components/briefing/BriefingThemeToggle'
import { EchoTeamSidebar } from '@/components/echo/team/EchoTeamSidebar'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { useEchoTeamStore } from '@/store/echo-team'
import { EchoMaterialsPanel } from '@/components/echo/EchoMaterialsPanel'
import { EchoConfigPanel } from '@/components/echo/EchoConfigPanel'
import { Settings } from '@/pages/Settings'

export function Echo() {
  const briefingTheme = useStore(s => s.briefingTheme)
  const goto = useStore(s => s.goto)
  const currentPage = useStore(s => s.currentPage)
  const isSettingsOpen = currentPage === 'settings'
  const tab = useEchoStore(s => s.tab)
  const setTab = useEchoStore(s => s.setTab)
  const painting = useStore(s => s.currentPaintings.briefing)
  const paintingPlateEnabled = useStore(s => s.paintingPlateEnabled)
  const togglePaintingPlate = useStore(s => s.togglePaintingPlate)
  const sourceDrawer = useEchoStore(s => s.sourceDrawer)
  const closeSource = useEchoStore(s => s.closeSource)
  const gotoSettingsSection = useEchoStore(s => s.gotoSettingsSection)
  const [dragOver, setDragOver] = useState(false)

  useEffect(() => {
    void useEchoStore.getState().init()
    void useEchoTeamStore.getState().init()
    return () => { useEchoStore.getState().dispose(); useEchoTeamStore.getState().dispose() }
  }, [])

  useEffect(() => {
    if (!sourceDrawer) return
    const t = window.setTimeout(() => {
      document.querySelector('[data-echo-source-hl="1"]')?.scrollIntoView({ block: 'center' })
    }, 60)
    return () => window.clearTimeout(t)
  }, [sourceDrawer])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (useEchoStore.getState().sourceDrawer) closeSource()
      useEchoTeamStore.getState().closeEditor()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closeSource])

  const isAcademic = briefingTheme !== 'newspaper'
  const panelStyle = isAcademic ? { backgroundColor: 'rgba(250,248,244,0.03)' } as React.CSSProperties : { backgroundColor: '#f7f4ee' } as React.CSSProperties
  const sideStyle = isAcademic ? { backgroundColor: 'rgba(24,17,12,0.78)', backdropFilter: 'blur(14px)' } as React.CSSProperties : undefined
  const mainSheetStyle = isAcademic ? { backgroundColor: 'rgba(30,22,16,0.80)', backdropFilter: 'blur(16px)' } as React.CSSProperties : undefined

  const titleMap = { chat: '', materials: '录音材料库', config: 'Echo 配置' }
  const iconCircle = 'w-8 h-8 rounded-full border flex items-center justify-center transition-colors ' +
    (isAcademic ? 'border-parchment/25 text-parchment/75 hover:text-parchment hover:border-parchment/45 bg-black/15' : 'border-[#2a1f1a]/20 text-[#2a1f1a]/70 hover:text-[#2a1f1a] hover:bg-white/60')
  const railLabel = `text-[10px] leading-none ${isAcademic ? 'text-parchment/60' : 'text-[#6f6a62]'}`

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
      {isAcademic && <SurfaceBackground surface="briefing" />}
      {isAcademic && <div className="fixed inset-0 z-[1] bg-[#0c0806]/[0.55] pointer-events-none" aria-hidden="true" data-testid="echo-dark-overlay" />}
      <div className={`relative z-[5] flex h-full ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`} style={panelStyle} data-testid="echo-page">
        <aside style={sideStyle} className={`w-60 shrink-0 flex flex-col px-3 py-5 ${isAcademic ? 'border-r border-parchment/15 text-parchment' : 'bg-[#f0ede6] text-[#262421]'}`}>
          <div className="flex items-center gap-2 px-3 mb-5 text-[15px] font-semibold tracking-wide">
            <span className="w-2 h-2 rounded-full bg-[#c96445]" />点亮灯火
          </div>

          <div className="space-y-0.5">
            {(['chat', 'materials', 'config'] as const).map(t => {
              const label = t === 'chat' ? '对话' : t === 'materials' ? '素材' : '配置'
              return (
                <button
                  key={t}
                  type="button"
                  data-testid={`echo-tab-${t}`}
                  onClick={() => {
                    setTab(t)
                    if (isSettingsOpen) void goto('echo')
                  }}
                  className={`w-full text-left px-3 py-2 rounded-xl text-[13.5px] border-none cursor-pointer transition-colors ${tab === t
                    ? (isAcademic ? 'bg-ember/20 font-semibold text-[#f2a487]' : 'bg-white font-semibold text-[#262421] shadow-sm')
                    : (isAcademic ? 'bg-transparent text-parchment/80 hover:bg-white/8' : 'bg-transparent text-[#5f5a52] hover:bg-white/50')}`}
                >{label}</button>
              )
            })}
          </div>

          <div className="flex-1 min-h-0 flex flex-col overflow-hidden"><EchoTeamSidebar onNavigate={() => { if (isSettingsOpen) void goto('echo') }} /></div>

          <div data-testid="echo-rail-controls" className={`flex flex-wrap items-start justify-around gap-y-2 py-3 mt-2 border-t ${isAcademic ? 'border-parchment/15' : 'border-black/10'}`}>
            <div className="flex flex-col items-center gap-1">
              <button type="button" data-testid="echo-bottom-settings-btn" aria-label="设置"
                onClick={() => void gotoSettingsSection('service')} className={iconCircle} title="设置（模型与语音识别）">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-4 h-4"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21h-4v-.08A1.7 1.7 0 0 0 8.94 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.57 15 1.7 1.7 0 0 0 3 14H3v-4h.08A1.7 1.7 0 0 0 4.6 8.94a1.7 1.7 0 0 0-.34-1.88L4.2 7l2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.57 1.7 1.7 0 0 0 10 3V3h4v.08A1.7 1.7 0 0 0 15.06 4.6a1.7 1.7 0 0 0 1.88-.34L17 4.2 19.83 7l-.06.06A1.7 1.7 0 0 0 19.43 9 1.7 1.7 0 0 0 21 10h.08v4H21a1.7 1.7 0 0 0-1.6 1Z"/></svg>
              </button>
              <span className={railLabel}>设置</span>
            </div>

            {isAcademic && painting && (
              <div className="flex flex-col items-center gap-1">
                <button type="button" data-testid="painting-plate-toggle" aria-pressed={paintingPlateEnabled}
                  onClick={() => void togglePaintingPlate()} className={`${iconCircle} ${paintingPlateEnabled ? '!border-ember text-ember bg-ember/15' : ''}`}
                  title="展品展示（并置画框）">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                    <rect x="3" y="5" width="18" height="14" rx="1"/><rect x="6.5" y="8" width="11" height="8"/>
                  </svg>
                </button>
                <span className={railLabel}>画框</span>
              </div>
            )}

            <div className="flex flex-col items-center gap-1">
              <button type="button" data-testid="echo-rail-back-cover" aria-label="返回封面" onClick={() => void goto('cover')} className={iconCircle} title="返回封面">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                  <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>
                </svg>
              </button>
              <span className={railLabel}>封面</span>
            </div>

            <div className="flex flex-col items-center gap-1">
              <BriefingThemeToggle />
              <span className={railLabel}>版式</span>
            </div>
          </div>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col" style={mainSheetStyle}>
          <div className={`h-14 px-6 flex items-center justify-between shrink-0 border-b ${isAcademic ? 'border-parchment/10' : 'border-black/5'}`}>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => void goto('cover')} className={`text-xs bg-transparent border-none cursor-pointer ${isAcademic ? 'text-parchment/70 hover:text-parchment' : 'text-[#6f6a62] hover:text-[#262421]'}`} data-testid="echo-back-cover">‹ 封面</button>
              {(isSettingsOpen || titleMap[tab]) && <span className={`text-xs ${isAcademic ? 'text-parchment/50' : 'text-[#8b857c]'}`}>{isSettingsOpen ? '设置' : titleMap[tab]}</span>}
            </div>
            <div className="echo-ctrl-group flex items-center gap-2">
              <StudyControlsGroup surface="briefing" fontMode="writing" />
            </div>
          </div>

          <div className={isAcademic ? 'flex-1 min-h-0 flex echo-academic-theme' : 'flex-1 min-h-0 flex'}>
          {isSettingsOpen ? (
            <div className="echo-embedded-settings flex-1 min-w-0 min-h-0 flex"><Settings embedded /></div>
          ) : (
            <div className="flex-1 min-w-0 min-h-0 flex flex-col">
              {tab === 'chat' && <EchoTeamRoomMain />}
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
          <div className="absolute right-0 top-0 bottom-0 w-[380px] max-w-[92vw] bg-white text-[#262421] shadow-2xl flex flex-col" onClick={e => e.stopPropagation()} data-testid="echo-source-drawer">
            <div className="px-5 py-4 border-b border-black/10 flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-[#262421]">{sourceDrawer.title}</div>
                <div className="text-[11px] text-[#8b857c] mt-0.5">逐句转写原文 · 高亮行为引用的原话位置</div>
              </div>
              <button type="button" data-testid="echo-source-close" onClick={closeSource} className="text-xs text-[#4b4741] bg-transparent border-none cursor-pointer px-1.5 py-0.5">关闭 ✕</button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-1">
              {sourceDrawer.text.split('\n').map((line, i) => {
                const isHl = sourceDrawer.highlightIndex === i
                return (
                  <div
                    key={i}
                    data-echo-source-hl={isHl ? '1' : '0'}
                    className={`text-xs leading-relaxed rounded-md px-2.5 py-1.5 ${isHl ? 'bg-[#fbece5] text-[#9c3f1e] font-medium border-l-2 border-[#c96445]' : 'text-[#4b4741]'}`}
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

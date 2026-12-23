import { useEffect, useState } from 'react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { SurfaceBackground } from '@/components/SurfaceBackground'
import { StudyControlsGroup } from '@/components/StudyControlsGroup'
import { BriefingThemeToggle } from '@/components/briefing/BriefingThemeToggle'
import { EchoChatPanel } from '@/components/echo/EchoChatPanel'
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
  const sessionsMeta = useEchoStore(s => s.sessionsMeta)
  const activeId = useEchoStore(s => s.session?.id)
  const activeTurnBySession = useEchoStore(s => s.activeTurnBySession)
  const selectSession = useEchoStore(s => s.selectSession)
  const startNewChat = useEchoStore(s => s.startNewChat)
  const sourceDrawer = useEchoStore(s => s.sourceDrawer)
  const closeSource = useEchoStore(s => s.closeSource)
  const gotoSettingsSection = useEchoStore(s => s.gotoSettingsSection)
  const [dragOver, setDragOver] = useState(false)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 })
  const [confirmDel, setConfirmDel] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameVal, setRenameVal] = useState('')

  useEffect(() => {
    void useEchoStore.getState().init()
    return () => { useEchoStore.getState().dispose() }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (useEchoStore.getState().sourceDrawer) closeSource()
      setMenuFor(null); setConfirmDel(null); setRenamingId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closeSource])

  useEffect(() => {
    if (!menuFor) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null
      if (!t?.closest?.('[data-echo-session-dropdown]') && !t?.closest?.('[data-testid^="echo-session-menu-"]')) {
        setMenuFor(null); setConfirmDel(null)
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [menuFor])

  const toggleMenu = (id: string, el: HTMLElement) => {
    if (menuFor === id) { setMenuFor(null); setConfirmDel(null); return }
    const r = el.getBoundingClientRect()
    const estH = id === (main?.id ?? 'echo-main') ? 48 : 84
    const below = r.bottom + 4
    const top = below + estH > window.innerHeight - 8 ? Math.max(8, r.top - estH - 4) : below
    setMenuPos({ top, left: Math.max(8, Math.min(r.right - 176, window.innerWidth - 184)) })
    setMenuFor(id)
    setConfirmDel(null)
  }

  const main = sessionsMeta.find(s => s.isMain)
  const others = sessionsMeta.filter(s => !s.isMain)
  const isAcademic = briefingTheme !== 'newspaper'
  const panelStyle = isAcademic ? undefined : { backgroundColor: '#f7f4ee' } as React.CSSProperties
  const sideStyle = isAcademic ? { backgroundColor: 'rgba(22,15,10,0.52)', backdropFilter: 'blur(10px)' } as React.CSSProperties : undefined

  const titleMap = { chat: '', materials: '录音材料库', config: 'Echo 配置' }
  const circleBtn = `w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
    isAcademic ? 'border-parchment/25 text-parchment/60 hover:text-parchment hover:border-parchment/40' : 'border-[#2a1f1a]/25 text-[#2a1f1a]/50 hover:text-[#2a1f1a]'
  }`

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
      {isAcademic && <div className="fixed inset-0 z-[1] bg-[#0c0806]/[0.72] pointer-events-none" aria-hidden="true" data-testid="echo-dark-overlay" />}
      <div className={`relative z-[5] flex h-full ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`} style={panelStyle} data-testid="echo-page">
        <style>{`.echo-academic-theme [data-testid^="echo-trace-group-"] { background: rgba(250,248,244,0.92); border-radius: 12px; padding: 6px 12px; margin-bottom: 8px; }`}</style>
        <aside style={sideStyle} className={`w-60 shrink-0 flex flex-col px-3 py-5 ${isAcademic ? 'border-r border-parchment/15' : 'bg-[#f0ede6]'}`}>
          <div className={`flex items-center gap-2 px-3 mb-5 text-[15px] font-semibold tracking-wide ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`}>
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
                    ? (isAcademic ? 'bg-ember/15 font-semibold text-ember' : 'bg-white/80 font-semibold text-[#262421] shadow-sm')
                    : (isAcademic ? 'bg-transparent text-parchment/70 hover:bg-white/5' : 'bg-transparent text-[#6f6a62] hover:bg-white/40')}`}
                >{label}</button>
              )
            })}
          </div>

          <div className="mt-6 flex-1 min-h-0 overflow-y-auto">
            <div className="relative group">
              {renamingId === (main?.id ?? 'echo-main') ? (
                <input data-testid="echo-session-rename-input" autoFocus value={renameVal} onChange={e => setRenameVal(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && main) { void useEchoStore.getState().renameSessionAction(main.id, renameVal); setRenamingId(null) } else if (e.key === 'Escape') setRenamingId(null) }} className="w-full text-xs px-2 py-1.5 rounded-lg border border-black/15 bg-white focus:ring-0 focus:ring-offset-0" />
              ) : (
                <div className="flex items-center">
                  <button
                    type="button"
                    data-testid="echo-main-session"
                    onClick={() => {
                      if (isSettingsOpen) void goto('echo')
                      main ? void selectSession(main.id) : void useEchoStore.getState().init()
                    }}
                    className={`flex-1 flex items-center gap-2 px-3 py-2 rounded-lg text-[13px] text-left border-none cursor-pointer ${tab === 'chat' && (activeId === main?.id)
                      ? (isAcademic ? 'bg-white/10 font-medium text-parchment' : 'bg-white/70 font-medium text-[#262421]')
                      : (isAcademic ? 'bg-transparent text-parchment/75 hover:bg-white/5' : 'bg-transparent text-[#6f6a62]')}`}
                  >
                    <span data-testid={`echo-session-running-${main?.id ?? 'echo-main'}`} className={`w-1.5 h-1.5 rounded-full bg-[#c96445] shrink-0 ${activeTurnBySession[main?.id ?? 'echo-main'] ? 'animate-pulse' : 'opacity-60'}`} />
                    <span className="truncate">和 Echo 聊聊</span>
                  </button>
                  <button type="button" data-testid={`echo-session-menu-${main?.id ?? 'echo-main'}`} onClick={e => toggleMenu(main?.id ?? 'echo-main', e.currentTarget)} className={`w-6 h-6 text-xs bg-transparent border-none cursor-pointer ${isAcademic ? 'text-parchment/40' : 'text-[#a49e94]'}`}>···</button>
                </div>
              )}
              {menuFor === (main?.id ?? 'echo-main') && (
                <div data-echo-session-dropdown style={{ top: menuPos.top, left: menuPos.left, width: 176 }} className="fixed bg-white rounded-xl shadow-lg border border-black/10 p-1.5 z-40">
                  <button type="button" data-testid="echo-session-rename-echo-main" onClick={() => { setRenamingId(main?.id ?? 'echo-main'); setRenameVal(main?.title ?? '和 Echo 聊聊'); setMenuFor(null) }} className="w-full text-left text-xs px-2.5 py-1.5 rounded-lg bg-transparent hover:bg-[#f3f1ec] border-none cursor-pointer">重命名</button>
                </div>
              )}
            </div>

            <div className={`px-3 text-[11px] mt-4 mb-1.5 flex items-center justify-between ${isAcademic ? 'text-parchment/40' : 'text-[#a49e94]'}`}>
              <span>对话列表</span>
              <button type="button" onClick={() => { void startNewChat(); if (isSettingsOpen) void goto('echo') }} className={`${isAcademic ? 'text-parchment/55' : 'text-[#8b857c]'} bg-transparent border-none cursor-pointer`} data-testid="echo-new-session">＋</button>
            </div>
            {others.map(s => (
              <div key={s.id} className="relative group">
                {renamingId === s.id ? (
                  <input data-testid="echo-session-rename-input" autoFocus value={renameVal} onChange={e => setRenameVal(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { void useEchoStore.getState().renameSessionAction(s.id, renameVal); setRenamingId(null) } else if (e.key === 'Escape') setRenamingId(null) }} className="w-full text-xs px-2 py-1.5 rounded-lg border border-black/15 bg-white focus:ring-0 focus:ring-offset-0" />
                ) : (
                  <div className="flex items-center">
                    <button
                      type="button"
                      data-testid={`echo-session-${s.id}`}
                      onClick={() => { setMenuFor(null); void selectSession(s.id); if (isSettingsOpen) void goto('echo') }}
                      className={`flex-1 min-w-0 text-left px-3 py-1.5 rounded-lg text-[13px] truncate border-none cursor-pointer ${tab === 'chat' && s.id === activeId
                        ? (isAcademic ? 'bg-white/10 text-parchment' : 'bg-white/70 text-[#262421]')
                        : (isAcademic ? 'bg-transparent text-parchment/70 hover:bg-white/5' : 'bg-transparent text-[#6f6a62] hover:bg-white/40')}`}
                      title={s.title}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        {activeTurnBySession[s.id] && <span className="w-1.5 h-1.5 rounded-full bg-[#c96445] animate-pulse shrink-0" />}
                        <span className="truncate">{s.title}</span>
                      </span>
                    </button>
                    <button type="button" data-testid={`echo-session-menu-${s.id}`} onClick={e => toggleMenu(s.id, e.currentTarget)} className={`w-6 h-6 text-xs bg-transparent border-none cursor-pointer shrink-0 ${isAcademic ? 'text-parchment/40' : 'text-[#a49e94]'}`}>···</button>
                  </div>
                )}
                {menuFor === s.id && (
                  <div data-echo-session-dropdown style={{ top: menuPos.top, left: menuPos.left, width: 176 }} className="fixed bg-white rounded-xl shadow-lg border border-black/10 p-1.5 z-40">
                    <button type="button" data-testid={`echo-session-rename-${s.id}`} onClick={() => { setRenamingId(s.id); setRenameVal(s.title); setMenuFor(null) }} className="w-full text-left text-xs px-2.5 py-1.5 rounded-lg bg-transparent hover:bg-[#f3f1ec] border-none cursor-pointer">重命名</button>
                    {confirmDel !== s.id ? (
                      <button type="button" data-testid={`echo-session-delete-${s.id}`} onClick={() => setConfirmDel(s.id)} className="w-full text-left text-xs px-2.5 py-1.5 rounded-lg text-[#b04a3a] bg-transparent hover:bg-[#faf0ed] border-none cursor-pointer">删除</button>
                    ) : (
                      <button type="button" data-testid={`echo-session-del-${s.id}`} onClick={() => { setMenuFor(null); setConfirmDel(null); void useEchoStore.getState().deleteSessionAction(s.id) }} className="w-full text-left text-xs px-2.5 py-1.5 rounded-lg bg-[#b04a3a] text-white border-none cursor-pointer">确认删除此会话</button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div data-testid="echo-rail-controls" className={`flex flex-col items-center gap-2 py-2 border-t ${isAcademic ? 'border-parchment/15' : 'border-black/10'}`}>
            <button type="button" data-testid="echo-bottom-settings-btn" aria-label="设置"
              onClick={() => void gotoSettingsSection('service')}
              className={circleBtn}
              title="设置（模型与语音识别）">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="w-4 h-4"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21h-4v-.08A1.7 1.7 0 0 0 8.94 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.57 15 1.7 1.7 0 0 0 3 14H3v-4h.08A1.7 1.7 0 0 0 4.6 8.94a1.7 1.7 0 0 0-.34-1.88L4.2 7l2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.57 1.7 1.7 0 0 0 10 3V3h4v.08A1.7 1.7 0 0 0 15.06 4.6a1.7 1.7 0 0 0 1.88-.34L17 4.2 19.83 7l-.06.06A1.7 1.7 0 0 0 19.43 9 1.7 1.7 0 0 0 21 10h.08v4H21a1.7 1.7 0 0 0-1.6 1Z"/></svg>
            </button>

            {isAcademic && painting && (
              <button type="button" data-testid="painting-plate-toggle" aria-pressed={paintingPlateEnabled}
                onClick={() => void togglePaintingPlate()}
                className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
                  paintingPlateEnabled
                    ? 'border-ember/60 text-ember bg-ember/10'
                    : 'border-parchment/25 text-parchment/50 hover:text-parchment'
                }`}
                title="展品展示（并置画框）">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                  <rect x="3" y="5" width="18" height="14" rx="1"/><rect x="6.5" y="8" width="11" height="8"/>
                </svg>
              </button>
            )}

            <button type="button" data-testid="echo-rail-back-cover" aria-label="返回封面"
              onClick={() => void goto('cover')}
              className={circleBtn}
              title="返回封面">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
                <polyline points="9 22 9 12 15 12 15 22"/>
              </svg>
            </button>

            <BriefingThemeToggle />
          </div>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col">
          <div className="h-14 px-6 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => void goto('cover')} className={`text-xs bg-transparent border-none cursor-pointer ${isAcademic ? 'text-parchment/60 hover:text-parchment' : 'text-[#6f6a62] hover:text-[#262421]'}`} data-testid="echo-back-cover">‹ 封面</button>
              {(isSettingsOpen || titleMap[tab]) && <span className={`text-xs ${isAcademic ? 'text-parchment/40' : 'text-[#a49e94]'}`}>{isSettingsOpen ? '设置' : titleMap[tab]}</span>}
            </div>
            <div className="echo-ctrl-group flex items-center gap-2">
              <StudyControlsGroup surface="briefing" fontMode="writing" />
            </div>
          </div>

          <div className={isAcademic ? 'flex-1 min-h-0 flex flex-col echo-academic-theme' : 'flex-1 min-h-0 flex flex-col'}>
          {isSettingsOpen ? <Settings embedded /> : (
            <>
              {tab === 'chat' && <EchoChatPanel />}
              {tab === 'materials' && <EchoMaterialsPanel />}
              {tab === 'config' && <EchoConfigPanel />}
            </>
          )}
          </div>
        </div>
      </div>

      {dragOver && (
        <div data-testid="echo-drop-overlay" className="fixed inset-0 z-50 bg-[#faf8f4]/90 flex items-center justify-center pointer-events-none">
          <div className="text-xl font-semibold text-[#262421]">松开鼠标，把录音丢进灯火</div>
        </div>
      )}

      {sourceDrawer && (
        <div className="fixed inset-0 z-50 bg-black/10" onClick={closeSource}>
          <div className="absolute right-0 top-0 bottom-0 w-80 bg-white shadow-2xl p-5 overflow-y-auto" onClick={e => e.stopPropagation()} data-testid="echo-source-drawer">
            <div className="flex justify-between items-center mb-4">
              <div className="text-sm font-semibold text-[#262421]">{sourceDrawer.title}</div>
              <button type="button" data-testid="echo-source-close" onClick={closeSource} className="text-xs text-[#8b857c] bg-transparent border-none cursor-pointer">✕</button>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-xs text-[#4b4741] leading-relaxed m-0">{sourceDrawer.text}</pre>
          </div>
        </div>
      )}
    </div>
  )
}

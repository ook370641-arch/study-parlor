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

export function Echo() {
  const briefingTheme = useStore(s => s.briefingTheme)
  const goto = useStore(s => s.goto)
  const tab = useEchoStore(s => s.tab)
  const setTab = useEchoStore(s => s.setTab)
  const sessionsMeta = useEchoStore(s => s.sessionsMeta)
  const activeId = useEchoStore(s => s.session?.id)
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
  const panelStyle = isAcademic ? { backgroundColor: 'rgba(250,248,244,0.93)', backdropFilter: 'blur(4px)' } as React.CSSProperties : { backgroundColor: '#f7f4ee' } as React.CSSProperties
  const sideStyle = isAcademic ? { backgroundColor: 'rgba(238,233,223,0.88)' } as React.CSSProperties : undefined

  const titleMap = { chat: '', materials: '录音材料库', config: 'Echo 配置' }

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
      <SurfaceBackground surface="study" />
      <div className="relative z-[5] flex h-full" style={panelStyle} data-testid="echo-page">
        <style>{`.echo-ctrl-group button { color: #5b544c !important; border-color: rgba(0,0,0,0.2) !important; background-color: rgba(255,255,255,0.75) !important; }
.echo-quote-scope [data-testid="quote-text"] { color: #2b2622 !important; text-shadow: none !important; }
.echo-quote-scope [data-testid="quote-meta"], .echo-quote-scope [data-testid="quote-meta"] span { color: #7a7369 !important; text-shadow: none !important; }`}</style>
        <aside style={sideStyle} className={`w-60 shrink-0 flex flex-col px-3 py-5 ${isAcademic ? '' : 'bg-[#f0ede6]'}`}>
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
                  onClick={() => setTab(t)}
                  className={`w-full text-left px-3 py-2 rounded-xl text-[13.5px] border-none cursor-pointer transition-colors ${tab === t ? 'bg-white/80 font-semibold text-[#262421] shadow-sm' : 'bg-transparent text-[#6f6a62] hover:bg-white/40'}`}
                >{label}</button>
              )
            })}
          </div>

          <div className="mt-6 flex-1 min-h-0 overflow-y-auto">
            <div className="px-3 text-[11px] text-[#a49e94] mb-1.5">主对话</div>
            <div className="relative group">
              {renamingId === (main?.id ?? 'echo-main') ? (
                <input data-testid="echo-session-rename-input" autoFocus value={renameVal} onChange={e => setRenameVal(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && main) { void useEchoStore.getState().renameSessionAction(main.id, renameVal); setRenamingId(null) } else if (e.key === 'Escape') setRenamingId(null) }} className="w-full text-xs px-2 py-1.5 rounded-lg border border-black/15 bg-white focus:ring-0 focus:ring-offset-0" />
              ) : (
                <div className="flex items-center">
                  <button
                    type="button"
                    data-testid="echo-main-session"
                    onClick={() => main ? void selectSession(main.id) : void useEchoStore.getState().init()}
                    className={`flex-1 flex items-center gap-2 px-3 py-2 rounded-lg text-[13px] text-left border-none cursor-pointer ${tab === 'chat' && (activeId === main?.id) ? 'bg-white/70 font-medium text-[#262421]' : 'bg-transparent text-[#6f6a62]'}`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[#c96445] shrink-0" />
                    <span className="truncate">和 Echo 聊聊</span>
                  </button>
                  <button type="button" data-testid={`echo-session-menu-${main?.id ?? 'echo-main'}`} onClick={e => toggleMenu(main?.id ?? 'echo-main', e.currentTarget)} className="w-6 h-6 text-xs text-[#a49e94] bg-transparent border-none cursor-pointer">···</button>
                </div>
              )}
              {menuFor === (main?.id ?? 'echo-main') && (
                <div data-echo-session-dropdown style={{ top: menuPos.top, left: menuPos.left, width: 176 }} className="fixed bg-white rounded-xl shadow-lg border border-black/10 p-1.5 z-40">
                  <button type="button" data-testid="echo-session-rename-echo-main" onClick={() => { setRenamingId(main?.id ?? 'echo-main'); setRenameVal(main?.title ?? '和 Echo 聊聊'); setMenuFor(null) }} className="w-full text-left text-xs px-2.5 py-1.5 rounded-lg bg-transparent hover:bg-[#f3f1ec] border-none cursor-pointer">重命名</button>
                </div>
              )}
            </div>

            <div className="px-3 text-[11px] text-[#a49e94] mt-4 mb-1.5 flex items-center justify-between">
              <span>对话列表</span>
              <button type="button" onClick={() => void startNewChat()} className="text-[#8b857c] bg-transparent border-none cursor-pointer" data-testid="echo-new-session">＋</button>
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
                      onClick={() => { setMenuFor(null); void selectSession(s.id) }}
                      className={`flex-1 min-w-0 text-left px-3 py-1.5 rounded-lg text-[13px] truncate border-none cursor-pointer ${tab === 'chat' && s.id === activeId ? 'bg-white/70 text-[#262421]' : 'bg-transparent text-[#6f6a62] hover:bg-white/40'}`}
                      title={s.title}
                    >{s.title}</button>
                    <button type="button" data-testid={`echo-session-menu-${s.id}`} onClick={e => toggleMenu(s.id, e.currentTarget)} className="w-6 h-6 text-xs text-[#a49e94] bg-transparent border-none cursor-pointer shrink-0">···</button>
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

          <div className="border-t border-black/5 pt-3 px-3 flex justify-between items-center text-[11px] text-[#8b857c]">
            <button type="button" onClick={() => void gotoSettingsSection('service')} className="bg-transparent border-none text-[11px] text-[#8b857c] cursor-pointer hover:text-[#262421] p-0">设置模型与语音识别</button>
          </div>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col">
          <div className="h-14 px-6 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => void goto('cover')} className="text-xs text-[#6f6a62] hover:text-[#262421] bg-transparent border-none cursor-pointer" data-testid="echo-back-cover">‹ 封面</button>
              {titleMap[tab] && <span className="text-xs text-[#a49e94]">{titleMap[tab]}</span>}
            </div>
            <div className="echo-ctrl-group flex items-center gap-2">
              <StudyControlsGroup surface="study" fontMode="writing" />
              <BriefingThemeToggle />
              <button
                type="button"
                data-testid="echo-top-settings-btn"
                aria-label="设置"
                onClick={() => void goto('settings')}
                className="w-8 h-8 rounded-full border border-[#2a1f1a]/25 text-[#2a1f1a]/50 hover:text-[#2a1f1a] bg-white/30 flex items-center justify-center cursor-pointer text-xs"
              >⚙</button>
            </div>
          </div>

          {tab === 'chat' && <EchoChatPanel />}
          {tab === 'materials' && <EchoMaterialsPanel />}
          {tab === 'config' && <EchoConfigPanel />}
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

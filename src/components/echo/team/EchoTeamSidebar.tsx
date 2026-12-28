import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { EchoAvatar } from '../EchoAvatar'
import { AgentEditorModal } from './AgentEditorModal'
import { LocalSearchModal } from './LocalSearchModal'
import type { EchoSession, EchoSessionMeta } from '@shared/echo'

export function EchoTeamSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const agents = useEchoTeamStore(s => s.agents)
  const activeTarget = useEchoTeamStore(s => s.activeTarget)
  const runningByKey = useEchoTeamStore(s => s.runningByKey)
  const selectTarget = useEchoTeamStore(s => s.selectTarget)
  const openEditor = useEchoTeamStore(s => s.openEditor)
  const init = useEchoTeamStore(s => s.init)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const sessionsMeta = useEchoStore(s => s.sessionsMeta)
  const [legacyOpen, setLegacyOpen] = useState(false)
  const [historyMeta, setHistoryMeta] = useState<EchoSessionMeta | null>(null)
  const legacySessions = (sessionsMeta || []).filter(s => !s.isMain).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))

  useEffect(() => {
    void init()
  }, [init])

  const mainAgent = agents.find(a => a.isMain) || agents[0]
  const members = agents.filter(a => a.id !== mainAgent?.id)
  const memberCount = members.length
  const roomRunning = Boolean(runningByKey.room)

  const itemBase = 'w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[13px] text-left border-none cursor-pointer transition-colors'
  const activeCls = isAcademic ? 'bg-white/[0.14] text-parchment font-semibold shadow-sm' : 'bg-white text-[#262421] font-semibold shadow-sm'
  const idleCls = isAcademic ? 'bg-transparent text-parchment/80 hover:bg-white/5' : 'bg-transparent text-[#5f5a52] hover:bg-white/50'

  return (
    <div className="mt-5 flex-1 min-h-0 flex flex-col overflow-y-auto" data-testid="echo-team-sidebar">
      <button
        type="button"
        data-testid="echo-team-room-btn"
        onClick={() => { selectTarget('room'); useEchoStore.getState().setTab('chat'); onNavigate?.() }}
        className={`${itemBase} ${activeTarget === 'room' ? activeCls : idleCls}`}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#d97757" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0"><path d="M12 3c.6 3-2.5 4.5-2.5 7.5a2.5 2.5 0 0 0 5 0c0-1.3.9-2.8 1.5-3.5 1 1.5 2 3 2 5a6 6 0 0 1-12 .8C5.6 9.8 9.5 7.6 12 3Z"/></svg>
        <span className="flex-1 min-w-0">
          <span className="flex items-center justify-between gap-2">
            <span className="truncate">主群聊</span>
            {roomRunning && (
              <span data-testid="echo-room-running-indicator" className={`inline-flex items-center gap-1 text-[11px] font-normal shrink-0 ${isAcademic ? 'text-[#9ed0ab]' : 'text-[#2f6a44]'}`}>
                <span className="w-1.5 h-1.5 rounded-full bg-[#7fa68c] animate-pulse" aria-hidden="true" />正在回复…
              </span>
            )}
          </span>
          <span className={`block text-[11px] font-normal truncate mt-0.5 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>{mainAgent?.name || '主助理'} 掌管 · {memberCount} 位成员</span>
        </span>
      </button>

      <div className={`px-3 text-[11px] mt-5 mb-1.5 flex items-center justify-between ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>
        <span>专属 Agent</span>
        <span className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="echo-sidebar-local-search"
            aria-label="本机历史检索"
            title="本机历史检索"
            onClick={() => {
              useEchoStore.getState().setTab('chat')
              useEchoTeamStore.getState().openSideTab(activeTarget || 'room', { key: 'special:search', kind: 'search', title: '历史检索' })
              onNavigate?.()
            }}
            className={`w-6 h-6 inline-flex items-center justify-center rounded bg-transparent border-none cursor-pointer ${isAcademic ? 'text-parchment/70 hover:text-parchment hover:bg-white/10' : 'text-[#6f6a62] hover:text-[#262421] hover:bg-black/5'}`}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
          </button>
          <button
            type="button"
            data-testid="echo-team-add-agent"
            title="新增 Agent"
            onClick={() => openEditor(null)}
            className={`bg-transparent border-none cursor-pointer text-xs font-medium ${isAcademic ? 'text-[#f0a082] hover:text-parchment' : 'text-[#a84627]'}`}
          >＋ 新增</button>
        </span>
      </div>

      <div className="space-y-0.5">
        {members.map(a => {
          const running = Boolean(runningByKey[`private:${a.id}`])
          return (
            <div key={a.id} className="relative group flex items-center gap-1" data-testid={`echo-team-agent-wrap-${a.id}`}>
              <button
                type="button"
                data-testid={`echo-team-agent-item-${a.id}`}
                onClick={() => { selectTarget(a.id); useEchoStore.getState().setTab('chat'); onNavigate?.() }}
                className={`flex-1 min-w-0 flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] text-left border-none cursor-pointer ${activeTarget === a.id ? activeCls : idleCls}`}
                title={`${a.name}：${a.specialty || '点击查看专属窗口'}`}
              >
                <span className="relative shrink-0">
                  <EchoAvatar id={a.avatarId} size={28} />
                  {running && <span data-testid={`echo-agent-running-dot-${a.id}`} title="正在回复" className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#7fa68c] ring-2 ring-white animate-pulse" />}
                </span>
                <span className="flex-1 min-w-0 truncate">{a.name}</span>
                {running && <span className={`text-[11px] shrink-0 font-normal ${isAcademic ? 'text-parchment/75' : 'text-[#2f6a44]'}`}>回复中</span>}
              </button>
              <button
                type="button"
                aria-label={`编辑 ${a.name}`}
                data-testid={`echo-team-edit-agent-${a.id}`}
                onClick={() => openEditor(a)}
                className={`w-6 h-6 rounded-md text-xs bg-transparent border-none cursor-pointer shrink-0 ${isAcademic ? 'text-parchment/70 hover:text-parchment' : 'text-[#6f6a62] hover:text-[#262421]'}`}
              >⋯</button>
            </div>
          )
        })}
      </div>

      {legacySessions.length > 0 && (
        <div className="mt-4 px-1" data-testid="echo-legacy-sessions-section">
          <button
            type="button"
            data-testid="echo-legacy-sessions-toggle"
            aria-expanded={legacyOpen}
            title="旧版录音专题会话（只读查看原文，可挂载到主群聊继续聊）"
            onClick={() => setLegacyOpen(v => !v)}
            className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[11px] bg-transparent border-none cursor-pointer ${isAcademic ? 'text-parchment/75 hover:text-parchment hover:bg-white/5' : 'text-[#5f5348] hover:bg-white/50'}`}
          >
            <span>{legacyOpen ? '▾' : '▸'} 历史录音会话 ({legacySessions.length})</span>
            <span className={`text-[11px] ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>只读</span>
          </button>
          {legacyOpen && (
            <div className="mt-1 space-y-0.5 max-h-44 overflow-y-auto">
              {legacySessions.map(s => (
                <button
                  key={s.id}
                  type="button"
                  data-testid={`echo-legacy-session-item-${s.id}`}
                  onClick={() => setHistoryMeta(s)}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs bg-transparent border-none cursor-pointer truncate ${isAcademic ? 'text-parchment/80 hover:bg-white/[0.08]' : 'text-[#4b4741] hover:bg-white/60'}`}
                  title={s.title}
                >{s.title}</button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="mt-auto" />

      <AgentEditorModal />
      <LocalSearchModal />
      {historyMeta && <LegacyHistoryModal meta={historyMeta} onClose={() => setHistoryMeta(null)} onNavigate={onNavigate} />}
    </div>
  )
}

function LegacyHistoryModal({ meta, onClose, onNavigate }: { meta: EchoSessionMeta; onClose: () => void; onNavigate?: () => void }) {
  const [session, setSession] = useState<EchoSession | null>(null)
  useEffect(() => {
    let alive = true
    void ipc.echoGetSession(meta.id).then(s => { if (alive) setSession(s) }).catch(() => {})
    return () => { alive = false }
  }, [meta.id])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const recId = session?.recordingId || session?.materialIds?.[0] || ''
  const msgs = (session?.history || []).filter(m => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())

  return createPortal(
    <div className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-6" onClick={onClose}>
      <div data-testid="echo-history-session-modal" className="bg-[#fdfcf9] text-[#262421] rounded-2xl w-full max-w-3xl h-[80vh] shadow-2xl flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-black/10 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold m-0 text-[#262421]">{meta.title}</h3>
            <p className="text-xs text-[#6f6a62] m-0 mt-1">旧版录音专题会话 · 只读档案（不会在后台新建会话）</p>
          </div>
          <button type="button" onClick={onClose} className="text-sm text-[#4b4741] bg-transparent border-none cursor-pointer">✕</button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-3" data-testid="echo-history-session-messages">
          {!session ? (
            <div className="text-center text-xs text-[#6f6a62] py-10">加载会话原文中…</div>
          ) : msgs.length === 0 ? (
            <div className="text-center text-xs text-[#6f6a62] py-10">这条会话还没有文本对话记录。</div>
          ) : msgs.map((m, i) => (
            <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap ${m.role === 'user' ? 'bg-[#f4ece2] text-[#262421] border border-black/5' : 'bg-white text-[#262421] border border-black/10'}`}>
                {String(m.content)}
              </div>
            </div>
          ))}
        </div>
        <div className="px-5 py-3.5 border-t border-black/10 flex items-center justify-between bg-[#faf8f4]">
          <span className="text-xs text-[#6f6a62]">继续在新的主群聊窗口里聊这段录音</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="px-4 py-1.5 rounded-full text-xs bg-white text-[#4b4741] border border-black/15 cursor-pointer">关闭</button>
            {recId && (
              <button
                type="button"
                data-testid="echo-history-mount-chat-btn"
                onClick={() => {
                  onClose()
                  void useEchoStore.getState().openMaterialChat(recId)
                  onNavigate?.()
                }}
                className="px-4 py-1.5 rounded-full text-xs bg-[#262421] text-white border-none cursor-pointer"
              >挂载这段录音到主群聊 ›</button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

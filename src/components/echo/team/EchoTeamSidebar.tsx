import { useEffect } from 'react'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import type { EchoAgentProfile } from '@shared/echo'
import { EchoAvatar } from '../EchoAvatar'
import { useEchoDollLiveState } from '../useEchoDollLiveState'
import { AgentEditorModal } from './AgentEditorModal'

function AgentSidebarRow({ a, isAcademic, isActive, activeCls, idleCls, onNavigate }: {
  a: EchoAgentProfile
  isAcademic: boolean
  isActive: boolean
  activeCls: string
  idleCls: string
  onNavigate?: () => void
}) {
  const running = useEchoTeamStore(s => Boolean(s.runningByKey[`private:${a.id}`]))
  const selectTarget = useEchoTeamStore(s => s.selectTarget)
  const openEditor = useEchoTeamStore(s => s.openEditor)
  const dollState = useEchoDollLiveState(`private:${a.id}`)

  return (
    <div className="relative group flex items-center gap-1" data-testid={`echo-team-agent-wrap-${a.id}`}>
      <button
        type="button"
        data-testid={`echo-team-agent-item-${a.id}`}
        onClick={() => { selectTarget(a.id); useEchoStore.getState().setTab('chat'); onNavigate?.() }}
        style={{ fontSize: 'calc(13px * var(--echo-font-scale, 1))' }}
        className={`flex-1 min-w-0 flex items-center gap-2.5 px-3 py-2 rounded-xl text-left border-none cursor-pointer ${isActive ? activeCls : idleCls}`}
        title={`${a.name}：${a.specialty || '点击查看专属窗口'}`}
      >
        <span className="relative shrink-0">
          <EchoAvatar id={a.avatarId} size={30} state={dollState} />
        </span>
        <span className="flex-1 min-w-0 truncate">{a.name}</span>
        {running && (
          <span
            data-testid={`echo-agent-running-dot-${a.id}`}
            title="运行中"
            aria-label="运行中"
            className="flex h-4 w-4 shrink-0 items-center justify-center"
          >
            <svg viewBox="0 0 16 16" className={`h-3.5 w-3.5 animate-spin ${isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}`} fill="none" aria-hidden="true">
              <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
              <path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </span>
        )}
      </button>
      <button
        type="button"
        aria-label={`编辑 ${a.name}`}
        data-testid={`echo-team-edit-agent-${a.id}`}
        onClick={() => openEditor(a)}
        className={`w-6 h-6 rounded-md text-xs bg-transparent border-none cursor-pointer shrink-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 transition-opacity ${isAcademic ? 'text-parchment/70 hover:text-parchment' : 'text-[#6f6a62] hover:text-[#262421]'}`}
      >⋯</button>
    </div>
  )
}

export function EchoTeamSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const agents = useEchoTeamStore(s => s.agents)
  const activeTarget = useEchoTeamStore(s => s.activeTarget)
  const runningByKey = useEchoTeamStore(s => s.runningByKey)
  const selectTarget = useEchoTeamStore(s => s.selectTarget)
  const openEditor = useEchoTeamStore(s => s.openEditor)
  const init = useEchoTeamStore(s => s.init)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const roomDollState = useEchoDollLiveState('room')

  useEffect(() => {
    void init()
  }, [init])

  const mainAgent = agents.find(a => a.isMain) || agents[0]
  const members = agents.filter(a => a.id !== mainAgent?.id)
  const roomRunning = Boolean(runningByKey.room)

  const itemBase = 'w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left border-none cursor-pointer transition-colors'
  const activeCls = isAcademic ? 'bg-white/[0.14] text-parchment font-semibold shadow-sm' : 'bg-white text-[#262421] font-semibold shadow-sm'
  const idleCls = isAcademic ? 'bg-transparent text-parchment/80 hover:bg-white/5' : 'bg-transparent text-[#5f5a52] hover:bg-white/50'

  return (
    <div className="group/side mt-1 flex-1 min-h-0 flex flex-col overflow-y-auto" data-testid="echo-team-sidebar">
      <button
        type="button"
        data-testid="echo-team-room-btn"
        onClick={() => { selectTarget('room'); useEchoStore.getState().setTab('chat'); onNavigate?.() }}
        style={{ fontSize: 'calc(14px * var(--echo-font-scale, 1))' }}
        className={`${itemBase} ${activeTarget === 'room' ? activeCls : idleCls}`}
      >
        <EchoAvatar id={mainAgent?.avatarId} size={32} state={roomDollState} />
        <span className="flex-1 min-w-0 truncate font-semibold">主对话</span>
        {roomRunning && (
          <span data-testid="echo-room-running-indicator" title="正在回复" className={`inline-flex items-center gap-1 text-[11px] font-normal shrink-0 ${isAcademic ? 'text-[#9ed0ab]' : 'text-[#2f6a44]'}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-[#7fa68c] animate-pulse" aria-hidden="true" />正在回复
          </span>
        )}
      </button>

      <div className={`px-3 mt-4 mb-1.5 flex items-center justify-between ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`} style={{ fontSize: 'calc(11.5px * var(--echo-font-scale, 1))' }}>
        <span>专属 Agent</span>
        <button
          type="button"
          data-testid="echo-team-add-agent"
          title="新增 Agent"
          aria-label="新增 Agent"
          onClick={() => openEditor(null)}
          className={`opacity-0 group-hover/side:opacity-100 group-focus-within/side:opacity-100 focus-visible:opacity-100 transition-opacity bg-transparent border-none cursor-pointer text-xs font-medium ${isAcademic ? 'text-[#f0a082] hover:text-parchment' : 'text-[#a84627]'}`}
        >＋ 新增</button>
      </div>

      <div className="space-y-0.5">
        {members.map(a => (
          <AgentSidebarRow
            key={a.id}
            a={a}
            isAcademic={isAcademic}
            isActive={activeTarget === a.id}
            activeCls={activeCls}
            idleCls={idleCls}
            onNavigate={onNavigate}
          />
        ))}
      </div>

      <div className="mt-auto" />

      <AgentEditorModal />
    </div>
  )
}

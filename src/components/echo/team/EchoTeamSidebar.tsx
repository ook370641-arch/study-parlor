import { useEffect } from 'react'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import type { EchoAgentProfile } from '@shared/echo'
import { EchoAvatar } from '../EchoAvatar'
import { useEchoDollLiveState } from '../useEchoDollLiveState'
import { dollStateLabel } from '@/lib/echo-doll-state'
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
  const stateLabel = dollStateLabel(dollState)

  return (
    <div className="relative group flex items-center gap-1" data-testid={`echo-team-agent-wrap-${a.id}`}>
      <button
        type="button"
        data-testid={`echo-team-agent-item-${a.id}`}
        onClick={() => { selectTarget(a.id); useEchoStore.getState().setTab('chat'); onNavigate?.() }}
        className={`flex-1 min-w-0 flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] text-left border-none cursor-pointer ${isActive ? activeCls : idleCls}`}
        title={`${a.name}：${a.specialty || '点击查看专属窗口'}`}
      >
        <span className="relative shrink-0">
          <EchoAvatar id={a.avatarId} size={30} state={dollState} />
          {running && <span data-testid={`echo-agent-running-dot-${a.id}`} title="正在回复" className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#7fa68c] ring-2 ring-white animate-pulse" />}
        </span>
        <span className="flex-1 min-w-0 truncate">{a.name}</span>
        {stateLabel && (
          <span data-testid={`echo-agent-doll-label-${a.id}`} className={`text-[11px] shrink-0 font-normal ${isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}`}>{stateLabel}</span>
        )}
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
}

export function EchoTeamSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const agents = useEchoTeamStore(s => s.agents)
  const activeTarget = useEchoTeamStore(s => s.activeTarget)
  const runningByKey = useEchoTeamStore(s => s.runningByKey)
  const selectTarget = useEchoTeamStore(s => s.selectTarget)
  const openEditor = useEchoTeamStore(s => s.openEditor)
  const init = useEchoTeamStore(s => s.init)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')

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
        <button
          type="button"
          data-testid="echo-team-add-agent"
          title="新增 Agent"
          onClick={() => openEditor(null)}
          className={`bg-transparent border-none cursor-pointer text-xs font-medium ${isAcademic ? 'text-[#f0a082] hover:text-parchment' : 'text-[#a84627]'}`}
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

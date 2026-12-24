import { useEffect, useState } from 'react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { EchoAvatar } from '../EchoAvatar'
import { AgentEditorModal } from './AgentEditorModal'
import { LocalSearchModal } from './LocalSearchModal'

export function EchoTeamSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const agents = useEchoTeamStore(s => s.agents)
  const activeTarget = useEchoTeamStore(s => s.activeTarget)
  const runningByKey = useEchoTeamStore(s => s.runningByKey)
  const selectTarget = useEchoTeamStore(s => s.selectTarget)
  const openEditor = useEchoTeamStore(s => s.openEditor)
  const setLocalSearchOpen = useEchoTeamStore(s => s.setLocalSearchOpen)
  const init = useEchoTeamStore(s => s.init)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const currentTab = useEchoStore(s => s.tab)
  const [codexOk, setCodexOk] = useState<boolean | null>(null)

  useEffect(() => {
    void init()
    if (typeof ipc.echoTeamCodexStatus === 'function') void ipc.echoTeamCodexStatus().then(r => setCodexOk(r.installed)).catch(() => setCodexOk(false))
  }, [init, currentTab])

  const mainAgent = agents.find(a => a.isMain) || agents[0]
  const members = agents.filter(a => a.id !== mainAgent?.id)
  const memberCount = members.length

  const itemBase = 'w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[13px] text-left border-none cursor-pointer transition-colors'
  const activeCls = isAcademic ? 'bg-white/14 text-parchment font-semibold shadow-sm' : 'bg-white text-[#262421] font-semibold shadow-sm'
  const idleCls = isAcademic ? 'bg-transparent text-parchment/80 hover:bg-white/5' : 'bg-transparent text-[#5f5a52] hover:bg-white/50'

  return (
    <div className="mt-5 flex-1 min-h-0 flex flex-col overflow-y-auto" data-testid="echo-team-sidebar">
      <button
        type="button"
        data-testid="echo-team-room-btn"
        onClick={() => { selectTarget('room'); useEchoStore.getState().setTab('chat'); onNavigate?.() }}
        className={`${itemBase} ${activeTarget === 'room' ? activeCls : idleCls}`}
      >
        <span className="text-base leading-none">🔥</span>
        <span className="flex-1 min-w-0">
          <span className="block truncate">主群聊</span>
          <span className={`block text-[10.5px] font-normal truncate mt-0.5 ${isAcademic ? 'text-parchment/50' : 'text-[#a49e94]'}`}>{mainAgent?.name || '主助理'} 掌管 · {memberCount} 位成员</span>
        </span>
      </button>

      <div className={`px-3 text-[11px] mt-5 mb-1.5 flex items-center justify-between ${isAcademic ? 'text-parchment/45' : 'text-[#a49e94]'}`}>
        <span>专属 Agent</span>
        <button
          type="button"
          data-testid="echo-team-add-agent"
          title="新增 Agent"
          onClick={() => openEditor(null)}
          className={`bg-transparent border-none cursor-pointer text-xs font-medium ${isAcademic ? 'text-parchment/75 hover:text-ember' : 'text-[#c96445]'}`}
        >＋ 新增</button>
      </div>

      <div className="space-y-0.5">
        {members.map(a => {
          const running = Boolean(runningByKey[`private:${a.id}`] || runningByKey.room)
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
                  {running && <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#7fa68c] ring-2 ring-white" />}
                </span>
                <span className="flex-1 min-w-0 truncate">{a.name}</span>
              </button>
              <button
                type="button"
                aria-label={`编辑 ${a.name}`}
                data-testid={`echo-team-edit-agent-${a.id}`}
                onClick={() => openEditor(a)}
                className={`w-6 h-6 rounded-md text-xs bg-transparent border-none cursor-pointer shrink-0 ${isAcademic ? 'text-parchment/40 hover:text-parchment' : 'text-[#a49e94] hover:text-[#262421]'}`}
              >⋯</button>
            </div>
          )
        })}
      </div>

      <div className="mt-auto pt-4 px-1 space-y-2">
        <button
          type="button"
          data-testid="echo-team-local-search-btn"
          onClick={() => setLocalSearchOpen(true)}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs border cursor-pointer ${isAcademic ? 'border-parchment/20 text-parchment/80 bg-white/5 hover:bg-white/10' : 'border-black/10 text-[#4b4741] bg-white/60 hover:bg-white'}`}
        >
          <span>🔍 本机历史会话搜索</span>
          <span className="text-[10px] opacity-70">四家只读</span>
        </button>
        <div className={`px-2 text-[10.5px] flex items-center gap-1.5 ${isAcademic ? 'text-parchment/45' : 'text-[#a49e94]'}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${codexOk === null ? 'bg-[#c8c2b8]' : codexOk ? 'bg-[#7fa68c]' : 'bg-[#d0a24a]'}`} />
          {codexOk === null ? '检测本机 Codex 中…' : codexOk ? 'Codex harness 已就绪（独立环境）' : '未检测到 Codex CLI'}
        </div>
      </div>

      <AgentEditorModal />
      <LocalSearchModal />
    </div>
  )
}

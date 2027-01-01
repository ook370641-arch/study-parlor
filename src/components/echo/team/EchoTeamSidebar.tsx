import { useEffect } from 'react'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import type { EchoAgentProfile, RecordingMaterial } from '@shared/echo'

const SIDEBAR_SANS_FONT = '"Source Han Sans SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif'

function MenuIcon({ children }: { children: React.ReactNode }) {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
      {children}
    </svg>
  )
}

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

  return (
    <div className="relative group flex items-center gap-1" data-testid={`echo-team-agent-wrap-${a.id}`}>
      <button
        type="button"
        data-testid={`echo-team-agent-item-${a.id}`}
        aria-current={isActive ? 'page' : undefined}
        onClick={() => { selectTarget(a.id); useEchoStore.getState().setTab('chat'); onNavigate?.() }}
        style={{ fontSize: '15px', fontFamily: SIDEBAR_SANS_FONT }}
        className={`font-sans flex-1 min-w-0 h-9 flex items-center gap-2.5 px-2.5 py-0 rounded-lg text-left border-none cursor-pointer transition-colors ${isActive ? activeCls : idleCls}`}
        title={a.name}
      >
        <MenuIcon><circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.5 3-6 7-6s7 2.5 7 6"/></MenuIcon>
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
        title={`设置 ${a.name}`}
        data-testid={`echo-team-edit-agent-${a.id}`}
        onClick={() => openEditor(a)}
        className={`w-5 h-5 rounded-md text-sm flex items-center justify-center bg-transparent border-none cursor-pointer shrink-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 transition-opacity ${isAcademic ? 'text-parchment/70 hover:text-parchment' : 'text-[#6f6a62] hover:text-[#262421]'}`}
      >⋯</button>
    </div>
  )
}

const BUSY_STATUSES = new Set(['queued', 'transcoding', 'transcribing', 'summarizing'])

function RecentImports({ isAcademic, onNavigate }: { isAcademic: boolean; onNavigate?: () => void }) {
  const recentImportIds = useEchoStore(s => s.recentImportIds)
  const materials = useEchoStore(s => s.materials)
  const items = (recentImportIds || [])
    .map(id => (materials || []).find(m => m.id === id))
    .filter((m): m is RecordingMaterial => Boolean(m))
    .slice(0, 3)

  if (!items.length) return null
  return (
    <div data-testid="echo-sidebar-import-progress" className={`ml-4 pl-2.5 border-l flex flex-col gap-1 my-1 ${isAcademic ? 'border-[#c96445]/25' : 'border-[#c96445]/35'}`}>
      {items.map(m => (
        <div key={m.id} data-testid={`echo-sidebar-import-item-${m.id}`} className="flex flex-col gap-1">
          {BUSY_STATUSES.has(m.status) ? (
            <>
              <div className="flex items-center justify-between gap-1">
                <span className={`text-[12px] truncate ${isAcademic ? 'text-parchment/80' : 'text-[#4b3f35]'}`}>{m.fileName || m.title}</span>
                <button type="button" aria-label="收起这条导入提示" data-testid={`echo-sidebar-import-dismiss-${m.id}`} onClick={() => useEchoStore.getState().dismissRecentImport(m.id)} className={`shrink-0 bg-transparent border-none cursor-pointer text-xs leading-none px-0.5 ${isAcademic ? 'text-parchment/50 hover:text-parchment' : 'text-[#8b8177] hover:text-[#2a1f1a]'}`}>×</button>
              </div>
              <div className={`h-[3px] rounded-full overflow-hidden ${isAcademic ? 'bg-white/10' : 'bg-black/10'}`}>
                <div data-testid={`echo-sidebar-import-bar-${m.id}`} className="h-full bg-[#d97757] animate-pulse" style={{ width: '45%' }} />
              </div>
            </>
          ) : m.status === 'ready' ? (
            <div className="flex items-center justify-between gap-1">
              <span className={`text-[12px] truncate ${isAcademic ? 'text-parchment/80' : 'text-[#4b3f35]'}`}>{m.title || m.fileName}</span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  data-testid={`echo-sidebar-material-chat-${m.id}`}
                  onClick={() => { const st = useEchoStore.getState(); st.mountMaterial(m.id); st.setTab('chat'); st.dismissRecentImport(m.id); onNavigate?.() }}
                  className={`text-[12px] bg-transparent border-none cursor-pointer p-0 whitespace-nowrap ${isAcademic ? 'text-[#f0a486]' : 'text-[#a84627]'}`}
                >去聊聊 ›</button>
                <button type="button" aria-label="收起这条导入提示" data-testid={`echo-sidebar-import-dismiss-${m.id}`} onClick={() => useEchoStore.getState().dismissRecentImport(m.id)} className={`bg-transparent border-none cursor-pointer text-xs leading-none px-0.5 ${isAcademic ? 'text-parchment/50 hover:text-parchment' : 'text-[#8b8177] hover:text-[#2a1f1a]'}`}>×</button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-1">
              <span className={`text-[12px] truncate ${m.status === 'failed' ? 'text-[#e58b7b]' : (isAcademic ? 'text-parchment/50' : 'text-[#8b8177]')}`}>{m.status === 'failed' ? '转写失败' : '已取消'}</span>
              <button type="button" aria-label="收起这条导入提示" data-testid={`echo-sidebar-import-dismiss-${m.id}`} onClick={() => useEchoStore.getState().dismissRecentImport(m.id)} className={`shrink-0 bg-transparent border-none cursor-pointer text-xs leading-none px-0.5 ${isAcademic ? 'text-parchment/50 hover:text-parchment' : 'text-[#8b8177] hover:text-[#2a1f1a]'}`}>×</button>
            </div>
          )}
        </div>
      ))}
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
  const currentPage = useStore(s => s.currentPage)
  const goto = useStore(s => s.goto)
  const isSettingsOpen = currentPage === 'settings'
  const tab = useEchoStore(s => s.tab)
  const setTab = useEchoStore(s => s.setTab)
  const onboardingDone = useEchoStore(s => s.onboardingStatus === 'completed')

  useEffect(() => {
    void init()
  }, [init])

  const mainAgent = agents.find(a => a.isMain) || agents[0]
  const members = agents.filter(a => a.id !== mainAgent?.id)
  const roomRunning = Boolean(runningByKey.room)
  const roomActive = activeTarget === 'room' && tab === 'chat' && !isSettingsOpen
  const configActive = tab === 'config' && !isSettingsOpen

  const menuRowBase = 'font-sans h-9 px-2.5 rounded-lg gap-2.5 flex items-center w-full text-left border-none cursor-pointer transition-colors'
  const activeCls = isAcademic ? 'bg-white/10 text-[#f7ecda] font-medium' : 'bg-black/[0.06] text-[#2a1f1a] font-medium'
  const idleCls = isAcademic ? 'bg-transparent text-parchment/80 hover:bg-white/[0.05] font-normal' : 'bg-transparent text-[#3d342c] hover:bg-black/[0.04] font-normal'

  return (
    <div style={{ fontFamily: SIDEBAR_SANS_FONT }} className="font-sans group/side flex-1 min-h-0 flex flex-col overflow-y-auto" data-testid="echo-team-sidebar">
      <div className="flex flex-col gap-0.5 px-1">
        <div title={onboardingDone ? undefined : '请完成 onboarding 后导入'}>
          <button
            type="button"
            data-testid="echo-sidebar-import-audio"
            disabled={!onboardingDone}
            onClick={() => { void useEchoStore.getState().importAudioFromSidebar() }}
            style={{ fontSize: '15px', fontFamily: SIDEBAR_SANS_FONT }}
            className={`font-sans h-9 rounded-lg px-2.5 flex items-center gap-2.5 w-full text-left border-none transition-colors font-medium bg-transparent ${onboardingDone ? 'cursor-pointer' : 'cursor-not-allowed opacity-45'} ${isAcademic ? 'text-[#f0a486] hover:bg-white/[0.05]' : 'text-[#a84627] hover:bg-black/[0.04]'}`}
          >
            <MenuIcon><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></MenuIcon>
            <span>导入录音</span>
          </button>
          {!onboardingDone && (
            <div data-testid="echo-sidebar-import-onboarding-hint" className={`px-2.5 pb-1 text-[11px] leading-4 font-sans ${isAcademic ? 'text-parchment/65' : 'text-[#7c7064]'}`}>请完成 onboarding 后导入</div>
          )}
        </div>

        <RecentImports isAcademic={isAcademic} onNavigate={onNavigate} />

        <button
          type="button"
          data-testid="echo-team-room-btn"
          aria-current={roomActive ? 'page' : undefined}
          onClick={() => { selectTarget('room'); setTab('chat'); onNavigate?.() }}
          style={{ fontSize: '15px', fontFamily: SIDEBAR_SANS_FONT }}
          className={`${menuRowBase} ${roomActive ? activeCls : idleCls}`}
        >
          <MenuIcon><path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l.9-4.4A8 8 0 1 1 20 12Z"/></MenuIcon>
          <span className="flex-1 min-w-0 truncate">主对话</span>
          {roomRunning && (
            <span data-testid="echo-room-running-indicator" title="正在回复" className="w-1.5 h-1.5 rounded-full bg-[#8ec79b] shrink-0 ml-auto" aria-label="正在回复" />
          )}
        </button>

        <button
          type="button"
          data-testid="echo-tab-config"
          aria-label="配置"
          aria-current={configActive ? 'page' : undefined}
          onClick={() => {
            const teamStore = useEchoTeamStore.getState()
            teamStore.requestConfigPageLeave(() => {
              teamStore.closeAgentConfigPage()
              setTab('config')
              if (isSettingsOpen) void goto('echo')
            })
          }}
          style={{ fontSize: '15px', fontFamily: SIDEBAR_SANS_FONT }}
          className={`${menuRowBase} ${configActive ? activeCls : idleCls}`}
        >
          <MenuIcon><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/></MenuIcon>
          <span>配置</span>
        </button>
      </div>

      <div data-testid="echo-agent-header-row" style={{ fontSize: '12px', fontFamily: SIDEBAR_SANS_FONT }} className={`group/agent-header font-sans mt-5 mb-1.5 px-2.5 flex items-center justify-between font-normal ${isAcademic ? 'text-parchment/45' : 'text-[#6f6a62]/80'}`}>
        <span>专属 Agent</span>
        <button
          type="button"
          data-testid="echo-team-add-agent"
          title="新增 Agent"
          aria-label="新增 Agent"
          onClick={() => openEditor(null)}
          className={`w-5 h-5 flex items-center justify-center text-[14px] leading-none opacity-0 group-hover/agent-header:opacity-100 group-focus-within/agent-header:opacity-100 focus-visible:opacity-100 transition-opacity bg-transparent border-none cursor-pointer ${isAcademic ? 'text-[#f0a486]' : 'text-[#a84627]'}`}
        >＋</button>
      </div>

      <div className="flex flex-col gap-0.5 px-1">
        {members.map(a => (
          <AgentSidebarRow
            key={a.id}
            a={a}
            isAcademic={isAcademic}
            isActive={activeTarget === a.id && tab === 'chat' && !isSettingsOpen}
            activeCls={activeCls}
            idleCls={idleCls}
            onNavigate={onNavigate}
          />
        ))}
      </div>

      <div className="mt-auto" />
    </div>
  )
}

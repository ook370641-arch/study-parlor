import { ipc } from '@/lib/ipc'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'

/** 主进程清零完成后，同步清空渲染进程内 Echo 相关缓存，避免不刷新整页也能立即看到干净状态。 */
export async function resetEchoClientStores(): Promise<void> {
  useEchoTeamStore.setState({
    roomItems: [],
    privateThreads: {},
    runningByKey: {},
    sideTabsByTarget: {},
    activeTarget: 'room',
    privateTab: 'chat',
    draftsByTarget: {},
    mentionsByTarget: {},
    quotedRefsByTarget: {},
    error: null,
    lastAgentError: null,
  })
  useEchoStore.setState({
    materials: [],
    cards: [],
    todos: [],
    sessionsMeta: [],
    session: null,
    sessionCache: {},
    activeTurnBySession: {},
    queuedBySession: {},
    draftsBySession: {},
    compactingSessionIds: [],
    mountedMaterialId: null,
    mountedMaterialTitle: '',
    mountedByTarget: {},
    streaming: false,
    sourceDrawer: null,
    error: null,
  })
  try {
    const list = await ipc.echoListSessions()
    const main = await ipc.echoGetSession('echo-main')
    useEchoStore.setState({
      sessionsMeta: list || [],
      session: main,
      sessionCache: main ? { [main.id]: main } : {},
    })
  } catch { /* 保持已清空的本地状态 */ }
}

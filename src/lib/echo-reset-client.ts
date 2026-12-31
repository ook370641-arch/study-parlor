import { ipc } from '@/lib/ipc'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'

export const ECHO_ONBOARDING_STORAGE_KEY = 'studyparlor.echo.onboarding.v1'

let resetSeq = 0

/** 主进程清零完成后，同步清空渲染进程内 Echo 相关缓存，并重新拉取干净的首次进入状态。 */
export async function resetEchoClientStores(opts?: { resetOnboarding?: boolean }): Promise<void> {
  const resetOnboarding = opts?.resetOnboarding !== false
  const mySeq = ++resetSeq
  if (resetOnboarding) {
    try { globalThis.localStorage?.removeItem(ECHO_ONBOARDING_STORAGE_KEY) } catch { /* ignore */ }
  }

  useEchoTeamStore.setState({
    initialized: false,
    agents: [],
    roomItems: [],
    privateThreads: {},
    runningByKey: {},
    artifacts: {},
    memoryFiles: {},
    preview: null,
    editorOpen: null,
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
    initialized: false,
    onboardingOpen: resetOnboarding,
    tab: 'chat',
    configSubTab: 'context',
    composerDraft: null,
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

  await Promise.all([
    useEchoTeamStore.getState().init(),
    useEchoStore.getState().init(),
  ])

  if (mySeq !== resetSeq) return
  try {
    const list = await ipc.echoListSessions()
    const main = await ipc.echoGetSession('echo-main')
    if (mySeq !== resetSeq) return
    useEchoStore.setState({
      sessionsMeta: list || [],
      session: main,
      sessionCache: main ? { [main.id]: main } : {},
    })
  } catch { /* 保持已清空的本地状态 */ }
}

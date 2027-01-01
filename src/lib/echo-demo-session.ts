// src/lib/echo-demo-session.ts
// 封面「点亮灯火（测试）」渲染层会话收口：
// 1) 模块级 Echo zustand store 数据字段重置（保留 actions，dispose 退订并作废在途快照序号）；
// 2) Echo 专属 localStorage / sessionStorage key 清理，demo 结束后恢复老板进入前的本地偏好快照；
// 3) epoch++ 强制 React 重挂载 <Echo /> 子树，未来 Echo 新增的组件内 useState/useRef 自动清零。
// 维护约定：新增 Echo 持久化 localStorage key 时若为会话态，请登记到下方清单（前缀 studyparlor.echo. / sp.echo. 会自动覆盖）。
import { create } from 'zustand'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'

export const ECHO_DEMO_STORAGE_KEYS = [
  'studyparlor.echo.onboarding.v1',
  'studyparlor.echo.leftSidebarCollapsed',
  'studyparlor.echo.sidePanelOpen',
  'studyparlor.echo.sidePanelWidth',
] as const

export const ECHO_DEMO_SESSION_STORAGE_KEYS = [
  'sp.echo.openTextImport',
] as const

const isEchoStorageKey = (key: string) =>
  (ECHO_DEMO_STORAGE_KEYS as readonly string[]).includes(key)
  || key.startsWith('studyparlor.echo.')
  || key.startsWith('sp.echo.')

const isEchoSessionStorageKey = (key: string) =>
  (ECHO_DEMO_SESSION_STORAGE_KEYS as readonly string[]).includes(key) || isEchoStorageKey(key)

type EchoRouteState = { currentPage: string; settingsReturnTo?: string | null }

/** Echo 顶层视图（含 Echo 内嵌设置页）判定；Echo 内弹窗、右栏标签切换不走 currentPage，天然不算退出。 */
export function isEchoTopLevelView(s: EchoRouteState): boolean {
  return s.currentPage === 'echo' || (s.currentPage === 'settings' && s.settingsReturnTo === 'echo')
}

const useEchoDemoUiStore = create<{ isDemoSession: boolean; epoch: number }>(() => ({
  isDemoSession: false,
  epoch: 0,
}))

let demoSessionActive = false
let startPromise: Promise<void> | null = null
let exitPromise: Promise<void> | null = null
let unsubscribeNav: (() => void) | null = null

type StorageSnapshot = { local: Array<[string, string]>; session: Array<[string, string]> }
let savedStorageSnapshot: StorageSnapshot | null = null

function collectStorageKeys(storage: Pick<Storage, 'length' | 'key'>): string[] {
  const keys: string[] = []
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i)
    if (k) keys.push(k)
  }
  return keys
}

function safeLocalStorage(): Storage | null {
  try { return globalThis.localStorage } catch { return null }
}

function safeSessionStorage(): Storage | null {
  try { return globalThis.sessionStorage } catch { return null }
}

function captureEchoStorageSnapshot(): StorageSnapshot {
  const ls = safeLocalStorage()
  const ss = safeSessionStorage()
  const local: Array<[string, string]> = []
  const session: Array<[string, string]> = []
  if (ls) {
    for (const k of collectStorageKeys(ls)) {
      if (!isEchoStorageKey(k)) continue
      const v = ls.getItem(k)
      if (v !== null) local.push([k, v])
    }
  }
  if (ss) {
    for (const k of collectStorageKeys(ss)) {
      if (!isEchoSessionStorageKey(k)) continue
      const v = ss.getItem(k)
      if (v !== null) session.push([k, v])
    }
  }
  return { local, session }
}

function clearEchoStorage(): void {
  const ls = safeLocalStorage()
  const ss = safeSessionStorage()
  if (ls) {
    try {
      for (const k of collectStorageKeys(ls)) if (isEchoStorageKey(k)) ls.removeItem(k)
    } catch { /* 隐私模式下忽略 */ }
  }
  if (ss) {
    try {
      for (const k of collectStorageKeys(ss)) if (isEchoSessionStorageKey(k)) ss.removeItem(k)
    } catch { /* 忽略 */ }
  }
}

/** 重置 Echo 会话状态：清 Echo 存储 key、重置两个 Echo store 的业务字段（保留 actions）、不主动拉取 init。 */
export function resetEchoSessionState(opts?: { restoreStorageSnapshot?: boolean }): void {
  clearEchoStorage()
  if (opts?.restoreStorageSnapshot && savedStorageSnapshot) {
    const snap = savedStorageSnapshot
    try {
      const ls = safeLocalStorage()
      for (const [k, v] of snap.local) ls?.setItem(k, v)
      const ss = safeSessionStorage()
      for (const [k, v] of snap.session) ss?.setItem(k, v)
    } catch { /* 忽略 */ }
  }

  useEchoTeamStore.getState().dispose()
  useEchoTeamStore.setState({
    initialized: false,
    agents: [],
    roomItems: [],
    privateThreads: {},
    runningByKey: {},
    artifacts: {},
    memoryFiles: {},
    activeTarget: 'room',
    privateTab: 'chat',
    draftsByTarget: {},
    mentionsByTarget: {},
    quotedRefsByTarget: {},
    error: null,
    lastAgentError: null,
    preview: null,
    editorOpen: null,
    agentConfigPage: null,
    sideTabsByTarget: {},
    codexStatusCache: null,
  })

  useEchoStore.getState().dispose()
  useEchoStore.setState({
    initialized: false,
    onboardingStatus: 'pending',
    onboardingSnapshot: null,
    tab: 'chat',
    configSubTab: 'context',
    sessionsMeta: [],
    session: null,
    materials: [],
    recentImportIds: [],
    cards: [],
    todos: [],
    skills: [],
    tools: [],
    promptBundle: null,
    settings: null,
    modelLabel: '',
    streaming: false,
    mountedMaterialId: null,
    mountedMaterialTitle: '',
    mountedByTarget: {},
    sourceDrawer: null,
    error: null,
    composerDraft: null,
    activeTurnBySession: {},
    sessionCache: {},
    queuedBySession: {},
    draftsBySession: {},
    compactingSessionIds: [],
  })
}

export function isEchoDemoSessionActive(): boolean {
  return demoSessionActive
}

export function getEchoSessionEpoch(): number {
  return useEchoDemoUiStore.getState().epoch
}

export function useEchoSessionEpoch(): number {
  return useEchoDemoUiStore(s => s.epoch)
}

function ensureNavExitHook(): void {
  if (unsubscribeNav) return
  unsubscribeNav = useStore.subscribe((state, prevState) => {
    if (!demoSessionActive) return
    if (isEchoTopLevelView(prevState) && !isEchoTopLevelView(state)) {
      void exitEchoDemoFlow()
    }
  })
}

async function _startEchoDemoFlow(): Promise<void> {
  if (demoSessionActive) return
  // 主进程权威建立新沙盒并重定向 getEchoDir/profilePathFor；失败则抛错且不进入 Echo。
  await ipc.echoStartDemo()

  savedStorageSnapshot = captureEchoStorageSnapshot()
  resetEchoSessionState()

  demoSessionActive = true
  useEchoDemoUiStore.setState(s => ({ isDemoSession: true, epoch: s.epoch + 1 }))
  ensureNavExitHook()
  await useStore.getState().goto('echo')
}

export function startEchoDemoFlow(): Promise<void> {
  if (startPromise) return startPromise
  startPromise = _startEchoDemoFlow().finally(() => { startPromise = null })
  return startPromise
}

async function _exitEchoDemoFlow(): Promise<void> {
  if (!demoSessionActive) return
  demoSessionActive = false
  unsubscribeNav?.()
  unsubscribeNav = null
  useEchoDemoUiStore.setState(s => ({ isDemoSession: false, epoch: s.epoch + 1 }))

  // 第一步：渲染层先停手并清内存（阻断后续 effect 继续发 IPC 写请求）。
  try {
    const team = useEchoTeamStore.getState()
    for (const [target, running] of Object.entries(team.runningByKey)) {
      if (running && typeof ipc.echoTeamStop === 'function') {
        void Promise.resolve(ipc.echoTeamStop({ target })).catch(() => {})
      }
    }
  } catch { /* 取消请求失败不阻塞清理 */ }
  resetEchoSessionState()

  // 第二步：主进程排空 demo 写、恢复正式根并物理删除沙盒。
  try {
    await ipc.echoStopDemo()
  } catch (err) {
    console.warn('[echo-demo] 退出演示沙盒 IPC 异常:', (err as Error)?.message)
  }

  // 第三步：恢复老板进入 demo 前的 Echo 本地存储快照（如 onboarding.v1 标记、侧栏偏好），并再次确保 store 干净。
  resetEchoSessionState({ restoreStorageSnapshot: true })
  savedStorageSnapshot = null

  // 同步封面问候等读取的内存 profile（若演示中改过称呼，正式 profile 已回到真实 .profile.json）。
  try {
    const st = await ipc.getState()
    if (st && st.profile) useStore.setState({ profile: st.profile })
  } catch { /* 拉取失败不阻塞 */ }
}

export function exitEchoDemoFlow(): Promise<void> {
  if (exitPromise) return exitPromise
  exitPromise = _exitEchoDemoFlow().finally(() => { exitPromise = null })
  return exitPromise
}

/** 封面正式「点亮灯火」入口：若仍在 demo 或主进程有残留沙盒，先停 demo 再进正式 Echo，保证永不串沙盒。 */
export async function enterFormalEchoFromCover(gotoFn?: (p: 'echo') => unknown): Promise<void> {
  const go = async () => {
    if (gotoFn) await gotoFn('echo')
    else await useStore.getState().goto('echo')
  }
  if (demoSessionActive) {
    await exitEchoDemoFlow()
    await go()
    return
  }
  const stopDemo = typeof window !== 'undefined' ? window.api?.echoStopDemo : undefined
  if (typeof stopDemo !== 'function') {
    await go()
    return
  }
  try {
    const r = await stopDemo()
    if (r?.stopped) {
      resetEchoSessionState()
      useEchoDemoUiStore.setState(s => ({ epoch: s.epoch + 1 }))
    }
  } catch { /* 主进程无残留或查询失败不阻塞正常进入 */ }
  await go()
}

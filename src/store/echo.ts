import { create } from 'zustand'
import { ipc } from '@/lib/ipc'
import { useStore, resolveSettingsSectionFromTarget } from '@/store'
import { useEchoTeamStore } from './echo-team'
import type {
  EchoSession, EchoSessionMeta, RecordingMaterial, EchoSkillMeta, EchoToolDescriptor, EchoEventCard, EchoTodo,
  EchoPromptBundle, EchoSettings, EchoStreamPayload,
  EchoOnboardingSnapshot,
} from '@shared/echo'
import type { EchoDomainKey } from '@shared/echo'
import { upsertTurn } from '@/lib/echo-context'

export type EchoTab = 'chat' | 'materials' | 'config'
export type EchoConfigSubTab = 'context' | 'skills' | 'team'
export type EchoQueuedMessage = { id: string; text: string; createdAt: number }

type EchoState = {
  initialized: boolean
  onboardingStatus: 'pending' | 'completed'
  onboardingSnapshot: EchoOnboardingSnapshot | null
  tab: EchoTab
  configSubTab: EchoConfigSubTab
  sessionsMeta: EchoSessionMeta[]
  session: EchoSession | null
  materials: RecordingMaterial[]
  recentImportIds: string[]
  cards: EchoEventCard[]
  todos: EchoTodo[]
  skills: EchoSkillMeta[]
  tools: EchoToolDescriptor[]
  promptBundle: EchoPromptBundle | null
  settings: EchoSettings | null
  modelLabel: string
  streaming: boolean
  mountedMaterialId: string | null
  mountedMaterialTitle: string
  mountedByTarget: Record<string, string | undefined>
  sourceDrawer: { title: string; text: string; highlightIndex?: number } | null
  error: string | null
  composerDraft: string | null
  activeTurnBySession: Record<string, string>
  sessionCache: Record<string, EchoSession>
  queuedBySession: Record<string, EchoQueuedMessage[]>
  draftsBySession: Record<string, string>
  compactingSessionIds: string[]
}

let unsubs: (() => void)[] = []
let initSeq = 0
let selectSeq = 0
let materialSyncSeq = 0
const turnEventSeq: Record<string, number> = {}
type EchoSet = (partial: Partial<EchoState>) => void
type EchoGet = () => EchoState

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `t-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function putCache(cache: Record<string, EchoSession>, session: EchoSession): Record<string, EchoSession> {
  const next = { ...cache, [session.id]: session }
  const keys = Object.keys(next)
  for (let i = 0; keys.length - 1 > 24 && i < keys.length; i++) {
    if (keys[i] !== session.id) { delete next[keys[i]]; keys.splice(i, 1); i-- }
  }
  return next
}

function mountFlatPatch(
  state: { mountedByTarget: Record<string, string | undefined>; materials: RecordingMaterial[] },
  target: string,
): Pick<EchoState, 'mountedMaterialId' | 'mountedMaterialTitle'> {
  const mid = state.mountedByTarget[target] ?? null
  return {
    mountedMaterialId: mid,
    mountedMaterialTitle: mid ? (state.materials.find(m => m.id === mid)?.title || '') : '',
  }
}

function mergeRecentImportIds(existing: string[], added: string[]): string[] {
  return Array.from(new Set([...added, ...existing])).slice(0, 5)
}

function materialsPruneMountsPatch(
  state: Pick<EchoState, 'mountedByTarget'>,
  materials: RecordingMaterial[],
  activeTarget: string,
) {
  const ids = new Set(materials.map(m => m.id))
  const nextMap: Record<string, string | undefined> = {}
  for (const [t, id] of Object.entries(state.mountedByTarget)) {
    if (id && ids.has(id)) nextMap[t] = id
  }
  return {
    materials,
    mountedByTarget: nextMap,
    ...mountFlatPatch({ mountedByTarget: nextMap, materials }, activeTarget),
  }
}

function withSessionMaterialIds(get: EchoGet, set: EchoSet, sessionId: string, materialIds: string[]): void {
  const cur = get()
  const patch = (s: EchoSession): EchoSession => ({ ...s, materialIds })
  const cached = cur.sessionCache[sessionId]
  set({
    ...(cached ? { sessionCache: putCache(cur.sessionCache, patch(cached)) } : {}),
    ...(cur.session?.id === sessionId ? { session: patch(cur.session) } : {}),
  })
}

function persistSessionMaterials(get: EchoGet, set: EchoSet, sessionId: string, materialIds: string[]): void {
  const seq = ++materialSyncSeq
  void Promise.resolve()
    .then(() => ipc.echoSetSessionMaterials({ sessionId, materialIds }))
    .then(saved => {
      if (!saved || seq !== materialSyncSeq) return
      withSessionMaterialIds(get, set, sessionId, saved.materialIds ?? materialIds)
    })
    .catch(() => { /* 落盘失败时下次发送仍会以界面当前挂载状态同步给主进程 */ })
}

function mergeWithCache(disk: EchoSession, cache: Record<string, EchoSession>, activeMap: Record<string, string>): EchoSession {
  const live = cache[disk.id]
  let out = disk
  if (live) {
    out = {
      ...disk,
      plan: live.plan ?? disk.plan,
      contextSummary: live.contextSummary ?? disk.contextSummary,
      compactions: live.compactions ?? disk.compactions,
    }
    for (const t of live.turns) out = upsertTurn(out, t)
  }
  if (!activeMap[disk.id]) {
    const running = [...out.turns].reverse().find(t => t.status === 'running')
    if (running) activeMap[disk.id] = running.id
  }
  return out
}

function applyTurnEvent(set: EchoSet, get: EchoGet, sid: string, turn: EchoSession['turns'][number], plan?: EchoSession['plan'] | null) {
  const state = get()
  const active = { ...state.activeTurnBySession }
  if (turn.status === 'running') active[sid] = turn.id
  else if (active[sid] === turn.id) delete active[sid]
  let cached = state.sessionCache[sid]
  if (cached) {
    let next = upsertTurn(cached, turn)
    if (plan !== undefined) next = { ...next, plan: plan ?? undefined }
    cached = next
  }
  let session = state.session
  if (session && session.id === sid) {
    session = upsertTurn(session, turn)
    if (plan !== undefined) session = { ...session, plan: plan ?? undefined }
  }
  set({
    activeTurnBySession: active,
    ...(cached ? { sessionCache: putCache(state.sessionCache, cached) } : {}),
    ...(session !== state.session ? { session } : {}),
    streaming: session ? Boolean(active[session.id]) : state.streaming,
  })
}

function dispatchToSession(set: EchoSet, get: EchoGet, sid: string, text: string): Promise<void> {
  const state = get()
  const base = state.sessionCache[sid] ?? (state.session?.id === sid ? state.session : undefined)
  if (!base) {
    return ipc.echoGetSession(sid).then(s => { if (s) return dispatchToSession(set, get, sid, text) }).then(() => undefined)
  }
  const turnId = newId()
  const optimistic = { id: turnId, userMessage: text, startedAt: Date.now(), status: 'running' as const, blocks: [] }
  const optimisticSession = upsertTurn(base, optimistic)
  const active = { ...get().activeTurnBySession, [sid]: turnId }
  const isCurrentSession = sid === get().session?.id
  const mid = isCurrentSession ? get().mountedMaterialId : (base.materialIds?.[0] ?? null)
  const nextMaterialIds = isCurrentSession ? (mid ? [mid] : []) : (base.materialIds ?? [])
  const optimisticWithMount = { ...optimisticSession, materialIds: nextMaterialIds }
  set({
    sessionCache: putCache(get().sessionCache, optimisticWithMount),
    ...(isCurrentSession ? { session: optimisticWithMount } : {}),
    activeTurnBySession: active,
    streaming: Boolean(active[get().session?.id ?? sid]),
    ...(get().session?.id === sid ? { error: null } : {}),
  })
  return Promise.resolve(ipc.echoSendTurn({ sessionId: sid, text, turnId, ...(isCurrentSession ? { materialIds: nextMaterialIds } : (mid ? { materialId: mid } : {})) }))
    .then(() => undefined)
    .catch(e => {
      const cur = get()
      if (cur.activeTurnBySession[sid] !== turnId) return
      const nextActive = { ...cur.activeTurnBySession }
      delete nextActive[sid]
      const failed = { ...optimistic, status: 'error' as const, errorMessage: (e as Error)?.message || '发送失败' }
      const nextSessionCache = putCache(cur.sessionCache, upsertTurn(cur.sessionCache[sid] ?? base, failed))
      const curDraft = cur.draftsBySession[sid] ?? ''
      set({
        activeTurnBySession: nextActive,
        sessionCache: nextSessionCache,
        ...(cur.session?.id === sid ? { session: upsertTurn(cur.session, failed), streaming: Boolean(nextActive[sid]), error: (e as Error)?.message || '发送失败' } : {}),
        draftsBySession: curDraft.trim() ? cur.draftsBySession : { ...cur.draftsBySession, [sid]: text },
      })
    })
}

function drainNext(set: EchoSet, get: EchoGet, sid: string) {
  const q = get().queuedBySession[sid] ?? []
  if (!q.length || get().activeTurnBySession[sid]) return
  const [first, ...rest] = q
  set({ queuedBySession: { ...get().queuedBySession, [sid]: rest } })
  void dispatchToSession(set, get, sid, first.text)
}

export const useEchoStore = create<EchoState & {
  init: () => Promise<void>
  dispose: () => void
  setTab: (t: EchoTab) => void
  refreshOnboarding: () => Promise<void>
  applyOnboardingSnapshot: (snap: EchoOnboardingSnapshot) => void
  setConfigSubTab: (t: EchoConfigSubTab) => void
  selectSession: (id: string) => Promise<void>
  startNewChat: () => Promise<void>
  sendMessage: (text: string) => Promise<void>
  stopTurn: () => Promise<void>
  answerClarify: (callId: string, answer: string) => Promise<boolean>
  compactSession: () => Promise<boolean>
  removeQueuedMessage: (sessionId: string, queueId: string) => void
  setDraft: (sessionId: string, text: string) => void
  dismissError: () => void
  renameSessionAction: (id: string, title: string) => Promise<void>
  deleteSessionAction: (id: string) => Promise<void>
  ingestPaths: (paths: string[]) => Promise<void>
  pickAudio: () => Promise<{ materialIds: string[]; reusedMaterialIds?: string[]; canceled?: boolean; failed?: { path: string; reason: string }[] }>
  importAudioFromSidebar: () => Promise<{ materialIds: string[]; reusedMaterialIds?: string[]; canceled?: boolean; failed?: { path: string; reason: string }[] }>
  dismissRecentImport: (id: string) => void
  ingestBytes: (bytes: number[], ext: string, title?: string) => Promise<void>
  importText: (text: string, title?: string) => Promise<void>
  useFixture: (kind: 'meeting' | 'cafe') => Promise<RecordingMaterial | undefined>
  cancelMaterial: (id: string) => Promise<void>
  retryMaterial: (id: string, asrProvider?: import('@shared/echo').EchoAsrProvider) => Promise<void>
  deleteMaterial: (id: string) => Promise<{ ok: boolean; error?: string }>
  refreshMaterials: () => Promise<void>
  openMaterialChat: (materialId: string) => Promise<void>
  mountMaterial: (materialId: string) => void
  unmountMaterial: (target?: string, expectedMaterialId?: string) => void
  refreshOrganized: () => Promise<void>
  toggleTodo: (id: string, done: boolean) => Promise<void>
  organizeMaterial: (materialId: string) => Promise<void>
  openTranscriptSource: (materialId: string, highlightStartSec?: number) => Promise<void>
  closeSource: () => void
  saveSettings: (p: Partial<EchoSettings>) => Promise<void>
  toggleDomain: (key: EchoDomainKey) => Promise<void>
  toggleTool: (name: string) => Promise<void>
  saveBasePrompt: (content: string) => Promise<void>
  resetBasePrompt: () => Promise<void>
  refreshPrompt: () => Promise<void>
  saveSkill: (name: string, content: string) => Promise<void>
  resetSkill: (name: string) => Promise<void>
  createSkillItem: (title: string) => Promise<string>
  useSkillInChat: (s: EchoSkillMeta) => Promise<void>
  gotoSettingsSection: (section: 'service' | 'storage' | 'profile') => Promise<void>
  clearDraft: () => void
}>()((set, get) => {
  const applyMaterials = (materials: RecordingMaterial[]) => {
    set(materialsPruneMountsPatch(get(), materials, useEchoTeamStore.getState().activeTarget || 'room'))
  }
  return ({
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

  init: async () => {
    if (get().initialized) return
    const mySeq = ++initSeq
    set({ initialized: true })
    const onStream = (p: EchoStreamPayload) => {
      turnEventSeq[p.sessionId] = (turnEventSeq[p.sessionId] ?? 0) + 1
      const cur = get().session
      if (p.type === 'turn_start') {
        const st = get()
        const active = { ...st.activeTurnBySession, [p.sessionId]: p.turnId }
        if (p.turn) applyTurnEvent(set, get, p.sessionId, p.turn)
        else {
          const existing = st.sessionCache[p.sessionId]?.turns.find(t => t.id === p.turnId) ?? (cur?.id === p.sessionId ? cur.turns.find(t => t.id === p.turnId) : undefined)
          applyTurnEvent(set, get, p.sessionId, existing ?? { id: p.turnId, userMessage: '', startedAt: Date.now(), status: 'running', blocks: [] })
        }
        set({ activeTurnBySession: active, streaming: Boolean(active[cur?.id ?? p.sessionId]) })
      } else if (p.type === 'turn_update') {
        applyTurnEvent(set, get, p.sessionId, p.turn, p.plan)
      } else if (p.type === 'turn_done') {
        const st = get()
        const active = { ...st.activeTurnBySession }
        if (active[p.sessionId] === p.turnId || active[p.sessionId]) delete active[p.sessionId]
        const cached = st.sessionCache[p.sessionId]
        const mergedDone: EchoSession = cached
          ? { ...p.session, plan: cached.plan ?? p.session.plan }
          : p.session
        const nextSession = cur?.id === p.sessionId ? mergedDone : cur
        set({
          activeTurnBySession: active,
          sessionCache: putCache(st.sessionCache, mergedDone),
          ...(nextSession !== cur ? { session: nextSession } : {}),
          streaming: nextSession ? Boolean(active[nextSession.id]) : st.streaming,
        })
        void ipc.echoListSessions().then(m => set({ sessionsMeta: m })).catch(() => {})
        void get().refreshOrganized()
        const finished = p.session.turns.find(t => t.id === p.turnId) ?? [...p.session.turns].pop()
        if (finished?.status === 'done') drainNext(set, get, p.sessionId)
      } else if (p.type === 'turn_error') {
        const st = get()
        const active = { ...st.activeTurnBySession }
        if (active[p.sessionId]) delete active[p.sessionId]
        const isCurrent = cur?.id === p.sessionId
        set({
          activeTurnBySession: active,
          ...(p.session ? { sessionCache: putCache(st.sessionCache, p.session) } : {}),
          ...(isCurrent ? { session: p.session ?? cur, streaming: Boolean(active[p.sessionId]), ...(p.session ? {} : { error: p.error }) } : {}),
        })
      } else if (p.type === 'context_compaction') {
        const st = get()
        if (p.phase === 'start') {
          set({ compactingSessionIds: Array.from(new Set([...st.compactingSessionIds, p.sessionId])) })
        } else {
          const ids = st.compactingSessionIds.filter(id => id !== p.sessionId)
          if (p.phase === 'done' && p.session) {
            const patch = (s: EchoSession): EchoSession => ({ ...s, contextSummary: p.session!.contextSummary, compactions: p.session!.compactions })
            const cached = st.sessionCache[p.sessionId]
            set({
              compactingSessionIds: ids,
              ...(cached ? { sessionCache: putCache(st.sessionCache, patch(cached)) } : {}),
              ...(cur?.id === p.sessionId ? { session: patch(cur) } : {}),
            })
          } else {
            set({ compactingSessionIds: ids, ...(cur?.id === p.sessionId && p.message ? { error: p.message } : {}) })
          }
        }
      }
    }
    unsubs.forEach(u => { try { u() } catch { /* ignore */ } })
    unsubs = [
      ipc.echoOnStream(onStream),
      ipc.echoOnMaterials(m => applyMaterials(m)),
      ...(typeof ipc.echoOnOnboardingChanged === 'function'
        ? [ipc.echoOnOnboardingChanged(snap => get().applyOnboardingSnapshot(snap))]
        : []),
    ]
    void get().refreshOnboarding()
    try {
      // 全部互不依赖的 IPC 同一波并发发起；会话正文只依赖 echoListSessions，
      // 不再被慢速 echoListMaterials（首次含 IngestEngine 初始化/恢复扫描）阻塞。
      // promptBundle / llmConfigList / 整理卡片同样并行，避免串行 4 波 IPC 瀑布。
      const wsP = Promise.resolve(ipc.echoWorkspaceInfo())
      const metasP = Promise.resolve(ipc.echoListSessions())
      const materialsP = Promise.resolve(ipc.echoListMaterials())
      const skillsP = Promise.resolve(ipc.echoSkillsList())
      const toolsP = Promise.resolve(ipc.echoToolsList())
      const settingsP = Promise.resolve(ipc.echoSettingsGet())
      const promptP = Promise.resolve(ipc.echoPromptGet())
      const llmP = Promise.resolve(ipc.llmConfigList()).catch(() => null)
      void get().refreshOrganized()
      const sessionP = metasP.then(metas => {
        const curId = get().session?.id
        const target = metas.find(m => m.id === curId) ?? metas.find(m => m.isMain) ?? metas[0]
        if (!target) return null
        const fetchEventSeq = turnEventSeq[target.id] ?? 0
        return Promise.resolve(ipc.echoGetSession(target.id)).then(s => ({ s, fetchEventSeq }))
      })
      const [ws, metas, materials, skills, tools, settings, promptBundle, llm, sessionResult] = await Promise.all([
        wsP, metasP, materialsP, skillsP, toolsP, settingsP, promptP, llmP, sessionP,
      ])
      void ws
      if (mySeq !== initSeq) return
      set({ sessionsMeta: metas, skills, tools, settings, promptBundle })
      applyMaterials(materials)
      if (mySeq === initSeq && sessionResult?.s) {
        const { s, fetchEventSeq } = sessionResult
        const st = get()
        const active = { ...st.activeTurnBySession }
        const mid = s.materialIds?.[0] ?? null
        const activeT = useEchoTeamStore.getState().activeTarget || 'room'
        const nextMap = mid && st.mountedByTarget[activeT] === undefined
          ? { ...st.mountedByTarget, [activeT]: mid }
          : st.mountedByTarget
        const mountPatch = { mountedByTarget: nextMap, ...mountFlatPatch({ mountedByTarget: nextMap, materials: st.materials }, activeT) }
        if ((turnEventSeq[s.id] ?? 0) === fetchEventSeq) {
          delete active[s.id]
          for (const t of s.turns) if (t.status === 'running') active[s.id] = t.id
          set({ session: s, sessionCache: putCache(st.sessionCache, s), activeTurnBySession: active, streaming: Boolean(active[s.id]), tab: st.tab, ...mountPatch })
        } else {
          const merged = mergeWithCache(s, st.sessionCache, active)
          set({ session: merged, sessionCache: putCache(st.sessionCache, merged), activeTurnBySession: active, streaming: Boolean(active[s.id]), tab: st.tab, ...mountPatch })
        }
      }
      if (llm) {
        const active = llm.configs.find(c => c.id === llm.activeId) ?? llm.configs[0]
        if (active) set({ modelLabel: settings.followGlobalModel ? active.model : (settings.model || active.model) })
      }
    } catch (e) {
      set({ error: (e as Error)?.message || '初始化失败' })
    }
  },

  dispose: () => {
    initSeq++
    unsubs.forEach(u => { try { u() } catch { /* ignore */ } })
    unsubs = []
    set({ initialized: false, activeTurnBySession: {}, streaming: false })
  },

  setTab: t => {
    set({ tab: t })
    if (t === 'materials') void get().refreshOrganized()
  },
  applyOnboardingSnapshot: snap => {
    if (!snap?.state) return
    set({ onboardingStatus: snap.state.status, onboardingSnapshot: snap })
    if (typeof snap.userName === 'string') {
      const profile = useStore.getState().profile
      if (profile.name !== snap.userName) useStore.setState({ profile: { ...profile, name: snap.userName } })
    }
  },
  refreshOnboarding: async () => {
    if (typeof ipc.echoOnboardingGet !== 'function') return
    try {
      const snap = await ipc.echoOnboardingGet()
      if (snap?.state) get().applyOnboardingSnapshot(snap)
    } catch { /* 拉取失败保持默认 pending，避免闪开录音门禁 */ }
  },
  setConfigSubTab: t => set({ configSubTab: t }),

  selectSession: async id => {
    const seq = ++selectSeq
    const fetchEventSeq = turnEventSeq[id] ?? 0
    const s = await ipc.echoGetSession(id)
    if (!s || seq !== selectSeq) return
    const st = get()
    const active = { ...st.activeTurnBySession }
    let merged = s
    if ((turnEventSeq[id] ?? 0) !== fetchEventSeq) merged = mergeWithCache(s, st.sessionCache, active)
    else {
      delete active[id]
      for (const t of s.turns) if (t.status === 'running') active[id] = t.id
    }
    const mid = s.materialIds?.[0] ?? null
    set({
      session: merged, sessionCache: putCache(st.sessionCache, merged), activeTurnBySession: active,
      tab: 'chat', mountedMaterialId: mid, mountedMaterialTitle: get().materials.find(m => m.id === mid)?.title || '',
      streaming: Boolean(active[s.id]), error: null,
    })
  },

  startNewChat: async () => {
    const cur = get().session
    if (cur && !cur.isMain && cur.turns.length === 0) {
      withSessionMaterialIds(get, set, cur.id, [])
      if (cur.materialIds?.length) persistSessionMaterials(get, set, cur.id, [])
      set({ tab: 'chat', mountedMaterialId: null, mountedMaterialTitle: '', composerDraft: null, streaming: Boolean(get().activeTurnBySession[cur.id]), error: null })
      return
    }
    selectSeq++
    const s = await ipc.echoCreateSession({})
    const metas = await ipc.echoListSessions()
    set({ session: s, sessionCache: putCache(get().sessionCache, s), sessionsMeta: metas, tab: 'chat', mountedMaterialId: null, mountedMaterialTitle: '', composerDraft: null, streaming: Boolean(get().activeTurnBySession[s.id]), error: null })
  },

  sendMessage: async text => {
    const clean = text.trim()
    if (!clean) return
    let session = get().session
    if (!session) {
      session = await ipc.echoCreateSession({})
      set({ session, sessionCache: putCache(get().sessionCache, session) })
    }
    const sid = session.id
    if (clean === '/compact') {
      set({ draftsBySession: { ...get().draftsBySession, [sid]: '' }, composerDraft: null })
      await get().compactSession()
      return
    }
    if (get().activeTurnBySession[sid]) {
      const item: EchoQueuedMessage = { id: newId(), text: clean, createdAt: Date.now() }
      set({
        queuedBySession: { ...get().queuedBySession, [sid]: [...(get().queuedBySession[sid] ?? []), item] },
        draftsBySession: { ...get().draftsBySession, [sid]: '' },
        composerDraft: null,
      })
      return
    }
    set({ draftsBySession: { ...get().draftsBySession, [sid]: '' }, composerDraft: null })
    await dispatchToSession(set, get, sid, clean)
  },

  compactSession: async () => {
    const sid = get().session?.id
    if (!sid) return false
    if (get().activeTurnBySession[sid]) { set({ error: '当前正在生成，结束后再压缩上下文' }); return false }
    set({ error: null, compactingSessionIds: Array.from(new Set([...get().compactingSessionIds, sid])) })
    try {
      const res = await ipc.echoCompactSession({ sessionId: sid })
      const st = get()
      const ids = st.compactingSessionIds.filter(id => id !== sid)
      if (!res.ok || !res.session) {
        set({ compactingSessionIds: ids, error: res.error || '当前对话较短，无需压缩' })
        return false
      }
      const next = mergeWithCache(res.session, {}, st.activeTurnBySession)
      set({
        compactingSessionIds: ids,
        session: st.session?.id === sid ? next : st.session,
        sessionCache: putCache(st.sessionCache, next),
      })
      return true
    } catch (e) {
      set({ compactingSessionIds: get().compactingSessionIds.filter(id => id !== sid), error: (e as Error)?.message || '上下文压缩失败' })
      return false
    }
  },

  answerClarify: async (callId, answer) => {
    if (!answer.trim()) return false
    try {
      const res = await ipc.echoAnswerClarify(callId, answer.trim())
      if (!res.ok) return false
      const patch = (s: EchoSession): EchoSession => ({
        ...s,
        turns: s.turns.map(t => ({ ...t, blocks: t.blocks.map(b => b.kind === 'clarify' && b.callId === callId ? { ...b, answered: answer.trim() } : b) })),
      })
      const st = get()
      const cur = st.session
      const cached = st.sessionCache[cur?.id ?? '']
      if (cur) {
        const nextCur = patch(cur)
        const nextCache = cached ? patch(cached) : nextCur
        set({ session: nextCur, sessionCache: putCache(st.sessionCache, nextCache) })
      }
      return true
    } catch {
      return false
    }
  },

  removeQueuedMessage: (sessionId, queueId) => {
    const q = get().queuedBySession[sessionId] ?? []
    set({ queuedBySession: { ...get().queuedBySession, [sessionId]: q.filter(i => i.id !== queueId) } })
  },

  setDraft: (sessionId, text) => {
    set({ draftsBySession: { ...get().draftsBySession, [sessionId]: text } })
  },

  dismissError: () => set({ error: null }),

  renameSessionAction: async (id, title) => {
    if (!title.trim()) return
    await ipc.echoRenameSession(id, title.trim())
    const metas = await ipc.echoListSessions()
    const cur = get().session
    set({ sessionsMeta: metas, ...(cur && cur.id === id ? { session: { ...cur, title: title.trim() } } : {}) })
  },

  deleteSessionAction: async id => {
    selectSeq++
    await ipc.echoDeleteSession(id)
    const metas = await ipc.echoListSessions()
    const active = { ...get().activeTurnBySession }
    delete active[id]
    const nextCache = { ...get().sessionCache }
    delete nextCache[id]
    const cur = get().session
    if (cur && cur.id === id) {
      const nextMain = metas.find(m => m.isMain) ?? metas[0]
      const s = nextMain ? await ipc.echoGetSession(nextMain.id) : null
      const mid = s?.materialIds?.[0] ?? null
      set({ session: s, sessionCache: s ? putCache(nextCache, s) : nextCache, activeTurnBySession: active, sessionsMeta: metas, streaming: s ? Boolean(active[s.id]) : false, mountedMaterialId: mid, mountedMaterialTitle: mid ? (get().materials.find(m => m.id === mid)?.title || '') : '' })
    } else {
      set({ sessionsMeta: metas, sessionCache: nextCache, activeTurnBySession: active, streaming: cur ? Boolean(active[cur.id]) : false })
    }
  },

  stopTurn: async () => {
    const id = get().session?.id
    if (id) await ipc.echoStopTurn({ sessionId: id })
  },

  ingestPaths: async paths => {
    if (get().onboardingStatus !== 'completed') {
      useStore.getState().showToast('请完成 onboarding 后导入')
      return
    }
    if (!paths.length) return
    try {
      const res = await ipc.echoIngestPaths(paths)
      applyMaterials(await ipc.echoListMaterials())
      const addedIds = res.materialIds || []
      const reusedIds = Array.from(new Set(res.reusedMaterialIds || []))
      const addedCount = new Set(addedIds).size
      const failed = res.failed || []
      if (addedCount > 0 || reusedIds.length > 0) {
        set({ recentImportIds: mergeRecentImportIds(get().recentImportIds, [...addedIds, ...reusedIds]) })
        const msg = addedCount > 0 && reusedIds.length > 0
          ? `已加入 ${addedCount} 段新录音转写，并复用 ${reusedIds.length} 段本地转写重新解析`
          : addedCount > 0
            ? `已加入 ${addedCount} 段录音，正在后台转写`
            : `已复用 ${reusedIds.length} 段本地转写重新解析（未重复语音转写）`
        if (failed.length) {
          useStore.getState().showToast(`${msg}，另有 ${failed.length} 个文件未导入：${failed[0].reason}`)
        } else {
          useStore.getState().showToast(msg)
        }
      } else if (failed.length) {
        useStore.getState().showToast(`录音导入失败：${failed.slice(0, 2).map(f => f.reason).join('；')}`)
      } else {
        useStore.getState().showToast('对应录音已在队列或素材库中，无需重复导入')
      }
    } catch (e) {
      useStore.getState().showToast('录音导入失败：' + ((e as Error)?.message || '未知错误'))
    }
  },

  pickAudio: async () => {
    if (get().onboardingStatus !== 'completed') {
      useStore.getState().showToast('请完成 onboarding 后导入')
      return { materialIds: [], canceled: true }
    }
    const res = await ipc.echoPickAndIngestAudio()
    applyMaterials(await ipc.echoListMaterials())
    return res
  },

  importAudioFromSidebar: async () => {
    if (get().onboardingStatus !== 'completed') {
      useStore.getState().showToast('请完成 onboarding 后导入')
      return { materialIds: [], canceled: true }
    }
    const res = await get().pickAudio()
    const addedIds = res.materialIds || []
    const reusedIds = Array.from(new Set(res.reusedMaterialIds || []))
    if (addedIds.length || reusedIds.length) {
      set({ recentImportIds: mergeRecentImportIds(get().recentImportIds, [...addedIds, ...reusedIds]) })
      const msg = addedIds.length && reusedIds.length
        ? `已加入 ${addedIds.length} 段新录音转写，复用 ${reusedIds.length} 段本地转写重新解析`
        : addedIds.length
          ? `已加入 ${addedIds.length} 段录音，正在后台转写`
          : `已复用 ${reusedIds.length} 段本地转写重新解析（未重复语音转写）`
      useStore.getState().showToast(msg)
    } else if (res.failed?.length) {
      useStore.getState().showToast('录音导入失败：' + (res.failed[0].reason || '格式不支持或读取失败'))
    }
    return res
  },

  dismissRecentImport: id => {
    set({ recentImportIds: get().recentImportIds.filter(x => x !== id) })
  },

  ingestBytes: async (bytes, ext, title) => {
    if (get().onboardingStatus !== 'completed') {
      useStore.getState().showToast('请完成 onboarding 后导入')
      return
    }
    await ipc.echoIngestBytes(bytes, ext, title)
    applyMaterials(await ipc.echoListMaterials())
  },

  importText: async (text, title) => {
    if (get().onboardingStatus !== 'completed') {
      useStore.getState().showToast('请完成 onboarding 后导入')
      return
    }
    await ipc.echoImportTranscriptText(text, title)
    applyMaterials(await ipc.echoListMaterials())
  },

  useFixture: async kind => {
    if (get().onboardingStatus !== 'completed') {
      useStore.getState().showToast('请完成 onboarding 后导入')
      return undefined
    }
    const created = await ipc.echoUseFixture(kind)
    applyMaterials(await ipc.echoListMaterials())
    return created
  },

  cancelMaterial: async id => { await ipc.echoCancelIngest(id); applyMaterials(await ipc.echoListMaterials()) },
  retryMaterial: async (id, asrProvider) => { await ipc.echoRetryIngest(id, asrProvider); applyMaterials(await ipc.echoListMaterials()) },
  deleteMaterial: async id => {
    const res = await ipc.echoDeleteMaterial(id)
    applyMaterials(await ipc.echoListMaterials())
    return res
  },
  refreshMaterials: async () => { applyMaterials(await ipc.echoListMaterials()) },

  openMaterialChat: async materialId => {
    // 收口到 Team 可见会话：统一落到主群聊并挂载素材，不再写入不可见的旧会话文件
    const m = get().materials.find(x => x.id === materialId)
    useEchoTeamStore.getState().selectTarget('room')
    if (useStore.getState().currentPage === 'settings') void useStore.getState().goto('echo')
    set({
      mountedMaterialId: materialId,
      mountedMaterialTitle: m?.title || '',
      mountedByTarget: { ...get().mountedByTarget, room: materialId },
      tab: 'chat',
      error: null,
    })
    focusTeamComposerSoon()
  },

  mountMaterial: materialId => {
    const m = get().materials.find(x => x.id === materialId)
    if (!m) return
    const target = useEchoTeamStore.getState().activeTarget || 'room'
    set({ mountedByTarget: { ...get().mountedByTarget, [target]: materialId }, mountedMaterialId: materialId, mountedMaterialTitle: m?.title || '' })
  },

  unmountMaterial: (target, expectedMaterialId) => {
    const activeT = useEchoTeamStore.getState().activeTarget || 'room'
    const t = target || activeT
    const cur = get().mountedByTarget[t]
    if (expectedMaterialId !== undefined && cur !== expectedMaterialId) return
    const next = { ...get().mountedByTarget }
    delete next[t]
    set({
      mountedByTarget: next,
      ...(activeT === t ? { mountedMaterialId: null, mountedMaterialTitle: '' } : {}),
    })
  },

  refreshOrganized: async () => {
    try {
      const [cards, todos] = await Promise.all([ipc.echoListCards(), ipc.echoListTodos()])
      set({ cards: Array.isArray(cards) ? cards : [], todos: Array.isArray(todos) ? todos : [] })
    } catch { /* 后台刷新失败不打断当前操作 */ }
  },

  toggleTodo: async (id, done) => {
    const prev = get().todos
    set({ todos: prev.map(t => t.id === id ? { ...t, done } : t) })
    try {
      const next = await ipc.echoToggleTodo(id, done)
      set({ todos: next })
    } catch (e) {
      set({ todos: prev, error: (e as Error)?.message || '更新待办失败' })
    }
  },

  organizeMaterial: async materialId => {
    if (useEchoTeamStore.getState().runningByKey.room) {
      useStore.getState().showToast('主群聊正在回复中，整理任务未提交，请稍后再试')
      return
    }
    await get().openMaterialChat(materialId)
    const sendTarget = useEchoTeamStore.getState().activeTarget || 'room'
    const sentMaterialId = get().mountedByTarget[sendTarget] || materialId
    const title = get().materials.find(m => m.id === materialId)?.title || '这段录音'
    const ok = await useEchoTeamStore.getState().send({
      textOverride: `请使用「录音整理成事件卡」（ingest-recording）技能整理《${title}》：分清已定结论、待办、待确认和灵感，忽略闲聊并说明忽略了什么，最后保存整理卡和待办。`,
      materialId,
    })
    if (ok !== false) {
      get().unmountMaterial(sendTarget, sentMaterialId)
    } else {
      useStore.getState().showToast('主群聊正在回复，本次整理未提交；已保留素材挂载，请稍后重试')
    }
  },

  openTranscriptSource: async (materialId, highlightStartSec) => {
    const t = await ipc.echoGetTranscript(materialId)
    if (!t) return
    const lines = t.segments.map(s => `[${String(Math.floor(s.startSec / 60)).padStart(2, '0')}:${String(Math.floor(s.startSec % 60)).padStart(2, '0')}] ${s.text}`)
    let highlightIndex: number | undefined
    if (typeof highlightStartSec === 'number') {
      const target = highlightStartSec
      let idx = t.segments.findIndex(s => s.startSec <= target + 0.5 && (s.endSec ?? (s.startSec + 5)) >= target)
      if (idx < 0 && t.segments.length) {
        // 无区间命中时取距离最近的一句
        let best = 0
        let bestDist = Math.abs(t.segments[0].startSec - target)
        for (let i = 1; i < t.segments.length; i++) {
          const d = Math.abs(t.segments[i].startSec - target)
          if (d < bestDist) { bestDist = d; best = i }
        }
        idx = best
      }
      if (idx >= 0) highlightIndex = idx
    }
    set({ sourceDrawer: { title: t.title, text: lines.join('\n'), ...(highlightIndex !== undefined ? { highlightIndex } : {}) } })
  },

  closeSource: () => set({ sourceDrawer: null }),

  saveSettings: async p => {
    const next = await ipc.echoSettingsSave(p)
    set({ settings: next, tools: await ipc.echoToolsList() })
  },

  toggleDomain: async key => {
    const s = get().settings
    const cur = new Set(s?.disabledDomains ?? [])
    if (cur.has(key)) cur.delete(key)
    else cur.add(key)
    await get().saveSettings({ disabledDomains: [...cur] })
  },

  toggleTool: async name => {
    const s = get().settings
    const cur = new Set(s?.disabledTools ?? [])
    if (cur.has(name)) cur.delete(name)
    else cur.add(name)
    await get().saveSettings({ disabledTools: [...cur] })
  },

  saveBasePrompt: async content => { set({ promptBundle: await ipc.echoPromptSaveBase(content) }) },
  resetBasePrompt: async () => { set({ promptBundle: await ipc.echoPromptResetBase() }) },
  refreshPrompt: async () => { set({ promptBundle: await ipc.echoPromptGet() }) },

  saveSkill: async (name, content) => {
    await ipc.echoSkillsSave({ name, content })
    set({ skills: await ipc.echoSkillsList(), promptBundle: await ipc.echoPromptGet() })
  },
  resetSkill: async name => {
    await ipc.echoSkillsReset(name)
    set({ skills: await ipc.echoSkillsList(), promptBundle: await ipc.echoPromptGet() })
  },
  createSkillItem: async title => {
    const name = 'custom-' + Math.random().toString(36).slice(2, 8)
    await ipc.echoSkillsCreate({ name, title, description: title, type: 'task' })
    set({ skills: await ipc.echoSkillsList() })
    return name
  },
  useSkillInChat: async s => {
    const prompt = s.type === 'task'
      ? `请使用「${s.title}」技能帮我处理当前挂载的素材（如无素材先引导我选一段）。`
      : `请结合「${s.title}」对应的上下文域回答我的问题。`
    // 直接写入 Team store 的当前草稿（落到主群聊），不写旧会话库
    useEchoTeamStore.getState().selectTarget('room')
    if (useStore.getState().currentPage === 'settings') void useStore.getState().goto('echo')
    get().setTab('chat')
    useEchoTeamStore.getState().setDraft('room', prompt)
    set({ error: null })
    focusTeamComposerSoon()
  },

  gotoSettingsSection: async section => {
    if (section === 'profile') useStoreGoSettings({ primary: 'profile' })
    else useStoreGoSettings({ primary: 'echo', echo: section })
  },
  clearDraft: () => set({ composerDraft: null }),
  })
})

function focusTeamComposerSoon() {
  if (typeof window === 'undefined') return
  window.setTimeout(() => {
    document.querySelector<HTMLTextAreaElement>('[data-testid="echo-team-composer-input"]')?.focus()
  }, 100)
}

function useStoreGoSettings(target: { primary: 'profile' | 'echo'; echo?: 'service' | 'storage' }) {
  useStore.setState(s => ({
    settingsTarget: null,
    settingsSection: resolveSettingsSectionFromTarget(target) ?? s.settingsSection,
    settingsReturnTo: s.currentPage === 'settings' ? s.settingsReturnTo : s.currentPage,
    currentPage: 'settings',
  }))
}

const unsubMountTargetSync = useEchoTeamStore.subscribe((s, prev) => {
  if (s.activeTarget === prev.activeTarget) return
  useEchoStore.setState(mountFlatPatch(useEchoStore.getState(), s.activeTarget || 'room'))
})

if (import.meta.hot) {
  import.meta.hot.dispose(() => unsubMountTargetSync())
}


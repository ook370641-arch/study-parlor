import { create } from 'zustand'
import { ipc } from '@/lib/ipc'
import type {
  EchoAgentProfile, EchoTeamArtifactMeta, EchoTeamSnapshot, EchoTeamStreamEvent,
  EchoTeamThreadView, TeamRoomItem,
} from '@shared/echo'
import {
  appendNewTabInSet, closeSideTabInSet, getTargetTabSet,
  openSideTabInSet, updateSideTabMetaInSet,
  type EchoSideTab, type EchoSideTabsByTarget,
} from '@/lib/echo-side-tabs'

export type TeamPrivateTab = 'chat' | 'work' | 'artifacts' | 'memory'

/** Muse 式单例详情浮卡：同一时刻全屏最多一张，内部历史栈支持浮卡内切换不叠窗。 */
export type EchoAssetModalItem = {
  kind: 'card' | 'todo' | 'material'
  id: string
  focusTopicIndex?: number
  materialId?: string
  seekSec?: number
  view?: 'detail' | 'transcript'
}

type CodexStatusInfo = { installed: boolean; authPresent?: boolean; error?: string; codexHome?: string; resolvedCommand?: string }

type EchoTeamState = {
  initialized: boolean
  agents: EchoAgentProfile[]
  roomItems: TeamRoomItem[]
  privateThreads: Record<string, EchoTeamThreadView>
  runningByKey: Record<string, boolean>
  artifacts: Record<string, EchoTeamArtifactMeta[]>
  memoryFiles: Record<string, string[]>
  activeTarget: string // 'room' | agentId
  privateTab: TeamPrivateTab
  draftsByTarget: Record<string, string>
  mentionsByTarget: Record<string, string[]>
  quotedRefsByTarget: Record<string, string[]>
  error: string | null
  lastAgentError: string | null
  preview: { title: string; content: string } | null
  editorOpen: { agent: EchoAgentProfile | null; draft?: Partial<EchoAgentProfile> } | null
  agentConfigPage: { agentId: string; returnTarget: string; draftOverride?: Partial<EchoAgentProfile> } | null
  sidePanelOpen: boolean
  sideTabsByTarget: EchoSideTabsByTarget
  assetModal: EchoAssetModalItem | null
  assetModalHistory: EchoAssetModalItem[]
  openAssetModal: (item: EchoAssetModalItem) => void
  pushAssetModal: (item: EchoAssetModalItem) => void
  backAssetModal: () => void
  closeAssetModal: () => void
  codexStatusCache: { at: number; value: CodexStatusInfo } | null

  init: () => Promise<void>
  refreshSnapshot: () => Promise<void>
  refreshCodexStatus: (force?: boolean) => Promise<CodexStatusInfo | null>
  dispose: () => void
  selectTarget: (target: string) => void
  setPrivateTab: (t: TeamPrivateTab) => void
  setDraft: (target: string, text: string) => void
  setMentions: (target: string, ids: string[]) => void
  toggleMention: (target: string, id: string) => void
  send: (opts?: { textOverride?: string; mentionIds?: string[]; materialId?: string }) => Promise<boolean>
  removeQuotedReference: (target: string, index: number) => void
  stop: () => Promise<void>
  respondApproval: (callId: string, decision: 'accept' | 'acceptForSession' | 'decline' | 'cancel') => Promise<void>
  upsertAgent: (input: Partial<EchoAgentProfile> & { name: string }) => Promise<boolean>
  deleteAgent: (agentId: string) => Promise<void>
  openEditor: (agent: EchoAgentProfile | null, draftOverride?: Partial<EchoAgentProfile>) => void
  closeEditor: () => void
  openAgentConfigPage: (agentId: string, returnTarget?: string, draftOverride?: Partial<EchoAgentProfile>) => void
  closeAgentConfigPage: () => void
  registerConfigPageLeaveGuard: (guard: ((action: () => void) => void) | null) => void
  requestConfigPageLeave: (action: () => void) => void
  openArtifact: (agentId: string, name: string) => Promise<void>
  openMemoryFile: (agentId: string, name: string, isIndex?: boolean) => Promise<void>
  closePreview: () => void
  insertQuotedReference: (text: string) => void
  setSidePanelOpen: (open: boolean) => void
  openSideTab: (target: string, tab: EchoSideTab) => void
  openNewSideTab: (target: string) => void
  activateSideTab: (target: string, key: string) => void
  closeSideTab: (target: string, key: string) => void
  updateSideTabMeta: (target: string, key: string, patch: Record<string, unknown>) => void
  clearError: () => void
}

let unsubscribe: (() => void) | null = null
let initPromise: Promise<void> | null = null
let snapshotSeq = 0
let configPageLeaveGuard: ((action: () => void) => void) | null = null
let codexStatusInflight: Promise<CodexStatusInfo> | null = null
let codexCacheSeq = 0
const CODEX_STATUS_TTL_MS = 60_000
const CODEX_NEGATIVE_TTL_MS = 15_000

const SIDE_PANEL_STORAGE_KEY = 'studyparlor.echo.sidePanelOpen'
function readInitialSidePanelOpen(): boolean {
  try { return globalThis.localStorage?.getItem(SIDE_PANEL_STORAGE_KEY) !== '0' } catch { return true }
}

function sortRoomItems(list: TeamRoomItem[]): TeamRoomItem[] {
  return [...list].sort((a, b) => a.seq - b.seq)
}

type SetState = (partial: Partial<EchoTeamState>) => void
type GetState = () => EchoTeamState

let roomUpdateBatch = new Map<string, TeamRoomItem>()
let roomBatchRafId: number | null = null

function scheduleFrame(cb: () => void): number {
  if (typeof globalThis.requestAnimationFrame === 'function') return globalThis.requestAnimationFrame(() => cb())
  return setTimeout(cb, 16) as unknown as number
}

function cancelFrame(id: number): void {
  if (typeof globalThis.cancelAnimationFrame === 'function') globalThis.cancelAnimationFrame(id)
  else clearTimeout(id)
}

function applyRoomItems(list: TeamRoomItem[], items: TeamRoomItem[]): TeamRoomItem[] {
  if (!items.length) return list
  let next = list
  for (const item of items) {
    next = next.some(i => i.id === item.id) ? next.map(i => i.id === item.id ? item : i) : [...next, item]
  }
  return sortRoomItems(next)
}

function cancelRoomUpdateBatch(): void {
  if (roomBatchRafId !== null) { cancelFrame(roomBatchRafId); roomBatchRafId = null }
  roomUpdateBatch = new Map()
}

function flushRoomUpdateBatch(set: SetState, get: GetState): void {
  if (roomBatchRafId !== null) { cancelFrame(roomBatchRafId); roomBatchRafId = null }
  const items = [...roomUpdateBatch.values()]
  roomUpdateBatch = new Map()
  if (items.length) set({ roomItems: applyRoomItems(get().roomItems, items) })
}

export const useEchoTeamStore = create<EchoTeamState>((set, get) => ({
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
  sidePanelOpen: readInitialSidePanelOpen(),
  sideTabsByTarget: {},
  assetModal: null,
  assetModalHistory: [],
  openAssetModal: (item) => {
    try { globalThis.localStorage?.setItem(SIDE_PANEL_STORAGE_KEY, '1') } catch { /* ignore */ }
    set({ assetModal: item, assetModalHistory: [], sidePanelOpen: true })
  },
  pushAssetModal: (item) => set(s => ({
    assetModal: item,
    assetModalHistory: s.assetModal ? [...s.assetModalHistory, s.assetModal] : [...s.assetModalHistory],
  })),
  backAssetModal: () => set(s => {
    if (!s.assetModalHistory.length) return s
    const nextHistory = s.assetModalHistory.slice(0, -1)
    return { assetModal: s.assetModalHistory[s.assetModalHistory.length - 1], assetModalHistory: nextHistory }
  }),
  closeAssetModal: () => set({ assetModal: null, assetModalHistory: [] }),
  codexStatusCache: null,

  init: async () => {
    cancelRoomUpdateBatch()
    if (!unsubscribe && typeof ipc.echoOnTeamEvent === 'function') {
      unsubscribe = ipc.echoOnTeamEvent((e: EchoTeamStreamEvent) => {
        // running 流式更新按 rAF 合并为每帧一次 set；其余事件先把挂起批次按到达顺序 flush，保证顺序与终态零延迟
        if (e.type === 'room_item_update' && e.item.status === 'running') {
          roomUpdateBatch.set(e.item.id, e.item)
          if (roomBatchRafId === null) {
            roomBatchRafId = scheduleFrame(() => {
              roomBatchRafId = null
              flushRoomUpdateBatch(set, get)
            })
          }
          return
        }
        flushRoomUpdateBatch(set, get)
        const st = get()
        switch (e.type) {
          case 'room_item':
            if (!st.roomItems.some(i => i.id === e.item.id)) set({ roomItems: sortRoomItems([...st.roomItems, e.item]) })
            break
          case 'room_item_update':
            set({ roomItems: applyRoomItems(st.roomItems, [e.item]) })
            break
          case 'thread_update':
            if (e.thread.scope === 'private') set({ privateThreads: { ...st.privateThreads, [e.agentId]: e.thread } })
            break
          case 'running':
            set({ runningByKey: { ...st.runningByKey, [e.key]: e.running } })
            break
          case 'agents':
            set({ agents: e.agents })
            break
          case 'artifacts':
            set({ artifacts: { ...st.artifacts, [e.agentId]: e.artifacts } })
            break
          case 'memory_files':
            set({ memoryFiles: { ...st.memoryFiles, [e.agentId]: e.files } })
              break
        }
      })
    }
    if (initPromise) return initPromise
    if (get().initialized) return
    initPromise = (async () => {
      if (typeof ipc.echoTeamSnapshot !== 'function') { set({ initialized: true }); return }
      const mySnapSeq = ++snapshotSeq
      set({ error: null })
      try {
        const snap: EchoTeamSnapshot = await ipc.echoTeamSnapshot()
        if (mySnapSeq !== snapshotSeq) return
        cancelRoomUpdateBatch()
        set({
          agents: snap.agents,
          roomItems: sortRoomItems(snap.roomItems),
          privateThreads: snap.privateThreads,
          runningByKey: snap.runningByKey,
          artifacts: snap.artifacts,
          memoryFiles: snap.memoryFiles || {},
          initialized: true,
        })
      } catch (err) {
        // 失败保持 initialized=false：保留错误提示且下次进入 Echo 可重试，不毒化成“已初始化空团队”。
        if (mySnapSeq === snapshotSeq) set({ error: (err as Error)?.message || '加载 Agent Team 失败', initialized: false })
      }
    })().finally(() => { initPromise = null })
    return initPromise
  },

  refreshSnapshot: async () => {
    if (typeof ipc.echoTeamSnapshot !== 'function') { set({ initialized: true }); return }
    const mySnapSeq = ++snapshotSeq
    try {
      const snap: EchoTeamSnapshot = await ipc.echoTeamSnapshot()
      if (mySnapSeq !== snapshotSeq) return
      cancelRoomUpdateBatch()
      set({
        agents: snap.agents,
        roomItems: sortRoomItems(snap.roomItems),
        privateThreads: snap.privateThreads,
        runningByKey: snap.runningByKey,
        artifacts: snap.artifacts,
        memoryFiles: snap.memoryFiles || {},
        initialized: true,
      })
    } catch (err) {
      if (mySnapSeq === snapshotSeq) set({ error: (err as Error)?.message || '加载 Agent Team 失败', initialized: true })
    }
  },

  refreshCodexStatus: (force = false) => {
    const cached = get().codexStatusCache
    if (!force && cached) {
      const ttl = cached.value.installed ? CODEX_STATUS_TTL_MS : CODEX_NEGATIVE_TTL_MS
      if (Date.now() - cached.at < ttl) return Promise.resolve(cached.value)
    }
    if (!force && codexStatusInflight) return codexStatusInflight
    if (typeof ipc.echoTeamCodexStatus !== 'function') return Promise.resolve(null)
    const mySeq = codexCacheSeq
    let rawPromise: Promise<unknown>
    try { rawPromise = Promise.resolve(ipc.echoTeamCodexStatus()) } catch (e) { rawPromise = Promise.reject(e) }
    const p = rawPromise.then(
      r => {
        const value = (r && typeof r === 'object' ? r : { installed: false }) as CodexStatusInfo
        if (mySeq === codexCacheSeq) set({ codexStatusCache: { at: Date.now(), value } })
        return value
      },
      err => {
        const value: CodexStatusInfo = { installed: false, error: (err as Error)?.message || String(err) }
        if (mySeq === codexCacheSeq) set({ codexStatusCache: { at: Date.now(), value } })
        return value
      },
    )
    codexStatusInflight = p
    const clearInflight = () => { if (codexStatusInflight === p) codexStatusInflight = null }
    void p.then(clearInflight, clearInflight)
    return p
  },

  dispose: () => {
    cancelRoomUpdateBatch()
    if (unsubscribe) { try { unsubscribe() } catch { /* ignore */ } unsubscribe = null }
    snapshotSeq++
    codexCacheSeq++
    codexStatusInflight = null
    set({ initialized: false, codexStatusCache: null })
  },

  selectTarget: (target) => {
    if (get().agentConfigPage) {
      get().requestConfigPageLeave(() => set({ activeTarget: target, privateTab: 'chat', agentConfigPage: null }))
      return
    }
    set({ activeTarget: target, privateTab: 'chat' })
  },
  setPrivateTab: (t) => set({ privateTab: t }),
  setDraft: (target, text) => set(s => ({ draftsByTarget: { ...s.draftsByTarget, [target]: text } })),
  setMentions: (target, ids) => set(s => ({ mentionsByTarget: { ...s.mentionsByTarget, [target]: ids } })),
  toggleMention: (target, id) => set(s => {
    const cur = s.mentionsByTarget[target] || []
    const next = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]
    return { mentionsByTarget: { ...s.mentionsByTarget, [target]: next } }
  }),

  send: async (opts) => {
    const st = get()
    const target = st.activeTarget
    const isOverride = opts?.textOverride !== undefined
    const userText = (opts?.textOverride ?? st.draftsByTarget[target] ?? '').trim()
    const mentionIds = opts?.mentionIds ?? st.mentionsByTarget[target] ?? []
    const quoted = isOverride ? [] : (st.quotedRefsByTarget[target] || [])
    if (!userText && !mentionIds.length && !quoted.length) return false
    if (st.runningByKey[target]) return false
    const text = userText || (quoted.length ? '请参考我引用的历史会话内容继续分析。' : '请处理这个任务')
    const contextRefs = quoted.length ? quoted : undefined
    const res = await ipc.echoTeamSend({
      target, text,
      ...(mentionIds.length ? { mentionAgentIds: mentionIds } : {}),
      ...(opts?.materialId ? { materialId: opts.materialId } : {}),
      ...(contextRefs ? { contextRefs } : {}),
    })
    if (!res.ok) {
      set({ error: res.error || '发送失败' })
      return false
    }
    else set(s => ({
      draftsByTarget: isOverride ? s.draftsByTarget : { ...s.draftsByTarget, [target]: '' },
      mentionsByTarget: isOverride ? s.mentionsByTarget : { ...s.mentionsByTarget, [target]: [] },
      quotedRefsByTarget: isOverride ? s.quotedRefsByTarget : { ...s.quotedRefsByTarget, [target]: [] },
      error: null,
    }))
    return true
  },

  removeQuotedReference: (target, index) => set(s => ({
    quotedRefsByTarget: {
      ...s.quotedRefsByTarget,
      [target]: (s.quotedRefsByTarget[target] || []).filter((_, i) => i !== index),
    },
  })),

  stop: async () => {
    const st = get()
    await ipc.echoTeamStop({ target: st.activeTarget })
    set(s => ({ runningByKey: { ...s.runningByKey, [s.activeTarget]: false } }))
  },

  respondApproval: async (callId, decision) => {
    await ipc.echoTeamApprovalRespond({ callId, decision })
  },

  upsertAgent: async (input) => {
    const r = await ipc.echoTeamUpsertAgent(input)
    if (!r.ok) { set({ lastAgentError: r.error || '保存成员失败' }); return false }
    if (r.agent) {
      set(s => {
        const exists = s.agents.some(a => a.id === r.agent!.id)
        const nextAgents = exists ? s.agents.map(a => a.id === r.agent!.id ? r.agent! : a) : [...s.agents, r.agent!]
        const agents = [...nextAgents].sort((a, b) => a.isMain ? -1 : b.isMain ? 1 : a.createdAt.localeCompare(b.createdAt))
        return {
          agents,
          editorOpen: null,
          lastAgentError: null,
        }
      })
    } else set({ lastAgentError: null })
    return true
  },

  deleteAgent: async (agentId) => {
    const r = await ipc.echoTeamDeleteAgent({ agentId })
    if (!r.ok) { set({ error: r.error || '删除失败' }); return }
    set(s => ({
      agents: s.agents.filter(a => a.id !== agentId),
      editorOpen: null,
      agentConfigPage: s.agentConfigPage?.agentId === agentId ? null : s.agentConfigPage,
      activeTarget: s.activeTarget === agentId ? 'room' : s.activeTarget,
    }))
  },

  openEditor: (agent, draftOverride) => set({ editorOpen: { agent: agent ? { ...agent } : null, ...(draftOverride ? { draft: draftOverride } : {}) }, lastAgentError: null, error: null }),
  closeEditor: () => set({ editorOpen: null, lastAgentError: null, error: null }),
  openAgentConfigPage: (agentId, returnTarget, draftOverride) => set(s => ({
    agentConfigPage: { agentId, returnTarget: returnTarget || s.activeTarget, ...(draftOverride ? { draftOverride } : {}) },
  })),
  closeAgentConfigPage: () => set({ agentConfigPage: null }),
  registerConfigPageLeaveGuard: (guard) => { configPageLeaveGuard = guard },
  requestConfigPageLeave: (action) => {
    if (get().agentConfigPage && configPageLeaveGuard) configPageLeaveGuard(action)
    else action()
  },

  openArtifact: async (agentId, name) => {
    try {
      const r = await ipc.echoTeamReadFile({ agentId, subdir: 'artifacts', name })
      set({ preview: { title: name, content: r.content } })
    } catch (e) { set({ error: (e as Error)?.message || '读取产物失败' }) }
  },
  openMemoryFile: async (agentId, name, isIndex) => {
    try {
      const r = await ipc.echoTeamReadFile(isIndex ? { agentId, subdir: 'root', name: 'MEMORY.md' } : { agentId, subdir: 'memory', name })
      set({ preview: { title: isIndex ? 'MEMORY.md' : `memory/${name}`, content: r.content } })
    } catch (e) { set({ error: (e as Error)?.message || '读取记忆失败' }) }
  },
  closePreview: () => set({ preview: null }),

  insertQuotedReference: (text) => set(s => {
    const target = s.activeTarget
    const cur = s.quotedRefsByTarget[target] || []
    const clean = text.trim()
    if (!clean || cur.some(q => q.trim() === clean)) return s
    return { quotedRefsByTarget: { ...s.quotedRefsByTarget, [target]: [...cur, clean] } }
  }),

  setSidePanelOpen: (open) => {
    try { globalThis.localStorage?.setItem(SIDE_PANEL_STORAGE_KEY, open ? '1' : '0') } catch { /* ignore */ }
    set({ sidePanelOpen: open })
  },
  openSideTab: (target, tab) => set(s => {
    const cur = getTargetTabSet(s.sideTabsByTarget, target)
    const next = openSideTabInSet(cur, tab)
    return { sideTabsByTarget: { ...s.sideTabsByTarget, [target]: next }, sidePanelOpen: true }
  }),
  openNewSideTab: (target) => set(s => {
    const cur = getTargetTabSet(s.sideTabsByTarget, target)
    return { sideTabsByTarget: { ...s.sideTabsByTarget, [target]: appendNewTabInSet(cur) }, sidePanelOpen: true }
  }),
  activateSideTab: (target, key) => set(s => {
    const cur = getTargetTabSet(s.sideTabsByTarget, target)
    return { sideTabsByTarget: { ...s.sideTabsByTarget, [target]: { ...cur, activeKey: key } } }
  }),
  closeSideTab: (target, key) => set(s => {
    const cur = getTargetTabSet(s.sideTabsByTarget, target)
    return { sideTabsByTarget: { ...s.sideTabsByTarget, [target]: closeSideTabInSet(cur, key) } }
  }),
  updateSideTabMeta: (target, key, patch) => set(s => {
    const cur = getTargetTabSet(s.sideTabsByTarget, target)
    return { sideTabsByTarget: { ...s.sideTabsByTarget, [target]: updateSideTabMetaInSet(cur, key, patch) } }
  }),
  clearError: () => set({ error: null }),
}))

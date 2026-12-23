import { create } from 'zustand'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import type {
  EchoSession, EchoSessionMeta, RecordingMaterial, EchoSkillMeta, EchoToolDescriptor,
  EchoPromptBundle, EchoSettings, EchoStreamPayload,
} from '@shared/echo'
import type { EchoDomainKey } from '@shared/echo'

export type EchoTab = 'chat' | 'materials' | 'config'
export type EchoConfigSubTab = 'context' | 'skills'

type EchoState = {
  initialized: boolean
  tab: EchoTab
  configSubTab: EchoConfigSubTab
  sessionsMeta: EchoSessionMeta[]
  session: EchoSession | null
  materials: RecordingMaterial[]
  skills: EchoSkillMeta[]
  tools: EchoToolDescriptor[]
  promptBundle: EchoPromptBundle | null
  settings: EchoSettings | null
  modelLabel: string
  streaming: boolean
  mountedMaterialId: string | null
  mountedMaterialTitle: string
  sourceDrawer: { title: string; text: string } | null
  error: string | null
  composerDraft: string | null
  composerText: string
}

let unsubs: (() => void)[] = []
let initSeq = 0

export const useEchoStore = create<EchoState & {
  init: () => Promise<void>
  dispose: () => void
  setTab: (t: EchoTab) => void
  setConfigSubTab: (t: EchoConfigSubTab) => void
  setComposerText: (text: string) => void
  selectSession: (id: string) => Promise<void>
  startNewChat: () => Promise<void>
  sendMessage: (text: string) => Promise<void>
  stopTurn: () => Promise<void>
  answerClarify: (callId: string, answer: string) => Promise<void>
  renameSessionAction: (id: string, title: string) => Promise<void>
  deleteSessionAction: (id: string) => Promise<void>
  ingestPaths: (paths: string[]) => Promise<void>
  pickAudio: () => Promise<{ materialIds: string[]; canceled?: boolean }>
  ingestBytes: (bytes: number[], ext: string, title?: string) => Promise<void>
  importText: (text: string, title?: string) => Promise<void>
  useFixture: (kind: 'meeting' | 'cafe') => Promise<RecordingMaterial | undefined>
  cancelMaterial: (id: string) => Promise<void>
  retryMaterial: (id: string) => Promise<void>
  openMaterialChat: (materialId: string) => Promise<void>
  mountMaterial: (materialId: string) => void
  organizeMaterial: (materialId: string) => Promise<void>
  openTranscriptSource: (materialId: string) => Promise<void>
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
}>()((set, get) => ({
  initialized: false,
  tab: 'chat',
  configSubTab: 'context',
  sessionsMeta: [],
  session: null,
  materials: [],
  skills: [],
  tools: [],
  promptBundle: null,
  settings: null,
  modelLabel: '',
  streaming: false,
  mountedMaterialId: null,
  mountedMaterialTitle: '',
  sourceDrawer: null,
  error: null,
  composerDraft: null,
  composerText: '',

  init: async () => {
    if (get().initialized) return
    const mySeq = ++initSeq
    set({ initialized: true })
    const onStream = (p: EchoStreamPayload) => {
      const cur = get().session
      if (p.type === 'turn_start') {
        set({ streaming: true })
        if (cur && cur.id === p.sessionId && !cur.turns.some(t => t.id === p.turnId)) {
          set({ session: { ...cur, turns: [...cur.turns, { id: p.turnId, userMessage: '', startedAt: Date.now(), status: 'running', blocks: [] }] } })
        }
      } else if (p.type === 'turn_update') {
        if (cur && cur.id === p.sessionId) {
          const idx = cur.turns.findIndex(t => t.id === p.turn.id)
          const turns = idx >= 0 ? cur.turns.map((t, i) => i === idx ? p.turn : t) : [...cur.turns, p.turn]
          set({ session: { ...cur, turns }, streaming: p.turn.status === 'running' })
        }
      } else if (p.type === 'turn_done') {
        if (cur && cur.id === p.sessionId) set({ session: p.session, streaming: false })
        void ipc.echoListSessions().then(m => set({ sessionsMeta: m })).catch(() => {})
      } else if (p.type === 'turn_error') {
        set({ streaming: false, error: p.error })
      }
    }
    unsubs.forEach(u => { try { u() } catch { /* ignore */ } })
    unsubs = [ipc.echoOnStream(onStream), ipc.echoOnMaterials(m => set({ materials: m }))]
    try {
      const [ws, metas, materials, skills, tools, settings] = await Promise.all([
        ipc.echoWorkspaceInfo(), ipc.echoListSessions(), ipc.echoListMaterials(),
        ipc.echoSkillsList(), ipc.echoToolsList(), ipc.echoSettingsGet(),
      ])
      void ws
      if (mySeq !== initSeq) return
      set({ sessionsMeta: metas, materials, skills, tools, settings })
      const curId = get().session?.id
      const target = metas.find(m => m.id === curId) ?? metas.find(m => m.isMain) ?? metas[0]
      if (target) {
        const s = await ipc.echoGetSession(target.id)
        if (mySeq === initSeq) set({ session: s })
      }
      const promptBundle = await ipc.echoPromptGet()
      if (mySeq !== initSeq) return
      set({ promptBundle })
      try {
        const llm = await ipc.llmConfigList()
        const active = llm.configs.find(c => c.id === llm.activeId) ?? llm.configs[0]
        if (active) set({ modelLabel: settings.followGlobalModel ? active.model : (settings.model || active.model) })
      } catch { /* 模型标签缺失不影响对话 */ }
    } catch (e) {
      set({ error: (e as Error)?.message || '初始化失败' })
    }
  },

  dispose: () => {
    initSeq++
    unsubs.forEach(u => { try { u() } catch { /* ignore */ } })
    unsubs = []
    set({ initialized: false })
  },

  setTab: t => set({ tab: t }),
  setConfigSubTab: t => set({ configSubTab: t }),
  setComposerText: text => set({ composerText: text }),

  selectSession: async id => {
    const s = await ipc.echoGetSession(id)
    if (s) {
      const mid = s.materialIds?.[0] ?? null
      set({
        session: s,
        tab: 'chat',
        mountedMaterialId: mid,
        mountedMaterialTitle: get().materials.find(m => m.id === mid)?.title || '',
        streaming: s.turns.some(t => t.status === 'running'),
        ...(get().session?.id !== id ? { composerText: '', composerDraft: null } : {}),
      })
    }
  },

  startNewChat: async () => {
    const cur = get().session
    if (cur && !cur.isMain && cur.turns.length === 0) {
      set({ tab: 'chat', mountedMaterialId: null, mountedMaterialTitle: '', composerDraft: null })
      return
    }
    const s = await ipc.echoCreateSession({})
    const metas = await ipc.echoListSessions()
    set({ session: s, sessionsMeta: metas, tab: 'chat', mountedMaterialId: null, mountedMaterialTitle: '', composerText: '', composerDraft: null })
  },

  sendMessage: async text => {
    const clean = text.trim()
    if (!clean || get().streaming) return
    let session = get().session
    if (!session) {
      session = await ipc.echoCreateSession({})
      set({ session })
    }
    set({ streaming: true, error: null, composerDraft: null })
    try {
      const materialId = get().mountedMaterialId ?? undefined
      await ipc.echoSendTurn({ sessionId: session.id, text: clean, ...(materialId ? { materialId } : {}) })
      // 若后端事件尚未返回 turn，乐观添加用户行让发送立即可见
      const latest = get().session
      if (latest && latest.id === session.id && !latest.turns.some(t => t.status === 'running')) {
        set({ session: { ...latest, turns: [...latest.turns, { id: `local-${Date.now()}`, userMessage: clean, startedAt: Date.now(), status: 'running', blocks: [] }] } })
      }
    } catch (e) {
      set({ streaming: false, error: (e as Error)?.message || '发送失败' })
    }
  },

  answerClarify: async (callId, answer) => {
    const cur = get().session
    if (cur) {
      const turns = cur.turns.map(t => ({
        ...t,
        blocks: t.blocks.map(b => b.kind === 'clarify' && b.callId === callId ? { ...b, answered: answer } : b),
      }))
      set({ session: { ...cur, turns } })
    }
    await ipc.echoAnswerClarify(callId, answer)
  },

  renameSessionAction: async (id, title) => {
    if (!title.trim()) return
    await ipc.echoRenameSession(id, title.trim())
    const metas = await ipc.echoListSessions()
    const cur = get().session
    set({ sessionsMeta: metas, ...(cur && cur.id === id ? { session: { ...cur, title: title.trim() } } : {}) })
  },

  deleteSessionAction: async id => {
    await ipc.echoDeleteSession(id)
    const metas = await ipc.echoListSessions()
    const cur = get().session
    if (cur && cur.id === id) {
      const nextMain = metas.find(m => m.isMain) ?? metas[0]
      const s = nextMain ? await ipc.echoGetSession(nextMain.id) : null
      set({ session: s, sessionsMeta: metas, streaming: false, mountedMaterialId: null, mountedMaterialTitle: '' })
    } else {
      set({ sessionsMeta: metas })
    }
  },

  stopTurn: async () => {
    const id = get().session?.id
    if (id) await ipc.echoStopTurn({ sessionId: id })
  },

  ingestPaths: async paths => {
    if (!paths.length) return
    try {
      const res = await ipc.echoIngestPaths(paths)
      set({ materials: await ipc.echoListMaterials() })
      useStore.getState().showToast(`已加入 ${res.materialIds?.length ?? paths.length} 段录音到转写队列，可在「素材」页查看进度`)
    } catch (e) {
      useStore.getState().showToast('录音加入队列失败：' + ((e as Error)?.message || '未知错误'))
    }
  },

  pickAudio: async () => {
    const res = await ipc.echoPickAndIngestAudio()
    set({ materials: await ipc.echoListMaterials() })
    return res
  },

  ingestBytes: async (bytes, ext, title) => {
    await ipc.echoIngestBytes(bytes, ext, title)
    set({ materials: await ipc.echoListMaterials() })
  },

  importText: async (text, title) => {
    await ipc.echoImportTranscriptText(text, title)
    set({ materials: await ipc.echoListMaterials() })
  },

  useFixture: async kind => {
    const created = await ipc.echoUseFixture(kind)
    set({ materials: await ipc.echoListMaterials() })
    return created
  },

  cancelMaterial: async id => { await ipc.echoCancelIngest(id); set({ materials: await ipc.echoListMaterials() }) },
  retryMaterial: async id => { await ipc.echoRetryIngest(id); set({ materials: await ipc.echoListMaterials() }) },

  openMaterialChat: async materialId => {
    const m = get().materials.find(x => x.id === materialId)
    const curSession = get().session
    const existingMeta = get().sessionsMeta.find(s => !s.isMain && s.recordingId === materialId)
    const existingId = existingMeta?.id ?? (!curSession?.isMain && curSession?.recordingId === materialId ? curSession.id : undefined)
    let full: EchoSession | null = existingId ? await ipc.echoGetSession(existingId) : null
    if (!full) {
      const s = await ipc.echoCreateSession({ recordingId: materialId, materialId, title: m?.title || '录音追问' })
      full = await ipc.echoGetSession(s.id) ?? { ...s, materialIds: [materialId] }
    }
    set({
      session: full, mountedMaterialId: materialId, mountedMaterialTitle: m?.title || '', tab: 'chat', error: null,
      streaming: (full.turns ?? []).some(t => t.status === 'running'),
      ...(curSession?.id === full.id ? {} : { composerText: '' }),
    })
    if (!existingId) void ipc.echoListSessions().then(metas => set({ sessionsMeta: metas })).catch(() => {})
  },

  mountMaterial: materialId => {
    const m = get().materials.find(x => x.id === materialId)
    set({ mountedMaterialId: materialId, mountedMaterialTitle: m?.title || '' })
  },

  organizeMaterial: async materialId => {
    await get().openMaterialChat(materialId)
    const title = get().materials.find(m => m.id === materialId)?.title || '这段录音'
    await get().sendMessage(`请使用「录音整理成事件卡」（ingest-recording）技能整理《${title}》：分清已定结论、待办、待确认和灵感，忽略闲聊并说明忽略了什么，最后保存整理卡和待办。`)
  },

  openTranscriptSource: async materialId => {
    const t = await ipc.echoGetTranscript(materialId)
    if (!t) return
    const lines = t.segments.map(s => `[${String(Math.floor(s.startSec / 60)).padStart(2, '0')}:${String(Math.floor(s.startSec % 60)).padStart(2, '0')}] ${s.text}`).join('\n')
    set({ sourceDrawer: { title: t.title, text: lines } })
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
    await get().startNewChat()
    set({ composerDraft: s.type === 'task' ? `请使用「${s.title}」技能帮我处理当前挂载的素材（如无素材先引导我选一段）。` : `请结合「${s.title}」对应的上下文域回答我的问题。` })
  },

  gotoSettingsSection: async section => {
    if (section === 'profile') useStoreGoSettings({ primary: 'profile' })
    else useStoreGoSettings({ primary: 'echo', echo: section })
  },
  clearDraft: () => set({ composerDraft: null }),
}))

function useStoreGoSettings(target: { primary: 'profile' | 'echo'; echo?: 'service' | 'storage' }) {
  useStore.setState(s => ({
    settingsTarget: target,
    settingsReturnTo: s.currentPage === 'settings' ? s.settingsReturnTo : s.currentPage,
    currentPage: 'settings',
  }))
}


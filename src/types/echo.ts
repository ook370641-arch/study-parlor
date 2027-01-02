import type { EchoModelCapability } from '../lib/echo-model-capabilities'
import type { EchoOwnerFact } from './echo-owner-fact'
export type { EchoOwnerFact } from './echo-owner-fact'

export type EchoToolCall = { id: string; name: string; arguments: string }

export type AgentMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; tool_calls?: EchoToolCall[] }
  | { role: 'tool'; tool_call_id: string; name: string; content: string }

export type MaterialStatus = 'queued' | 'transcoding' | 'transcribing' | 'summarizing' | 'ready' | 'failed' | 'canceled'

export type RecordingParseRun = {
  id: string
  startedAt: string
  finishedAt?: string
  asrProvider: EchoAsrProvider
  provider: string
  model: string
  status: 'running' | 'ready' | 'failed' | 'canceled'
  errorMessage?: string
  durationSec?: number
  segmentCount?: number
  speakerCount?: number
  audioInsightsStatus?: 'pending' | 'ready' | 'failed'
}

export type RecordingMaterial = {
  id: string
  title: string
  fileName: string
  format: string
  sizeBytes: number
  durationSec: number
  sourceType: 'drop' | 'pick' | 'mic' | 'fixture' | 'text' | 'scan'
  status: MaterialStatus
  progressText?: string
  errorMessage?: string
  errorDetail?: string
  provider: string
  model: string
  summary?: string
  summaryError?: string
  tags: string[]
  linkedSessionId?: string
  cardIds: string[]
  createdAt: string
  audioInsightsStatus?: 'pending' | 'ready' | 'failed'
  audioInsightsError?: string
  agentEventAt?: string
  asrProvider?: EchoAsrProvider
  audioPath?: string
  primaryArea?: string
  areas?: string[]
  areaReason?: string
  parseRuns?: RecordingParseRun[]
  agentEventStatus?: 'queued' | 'running' | 'done' | 'error'
  agentEventError?: string
  asrTask?: { taskId: string; submittedAt: string }
  ingestJob?: {
    kind: 'audio' | 'fixture' | 'text'
    sourcePath?: string
    presetText?: string
    fixtureKind?: 'meeting' | 'cafe'
    asrProvider?: EchoAsrProvider
  }
  ownerAgentId?: string
  ownerAgentName?: string
  collaboratorIds?: string[]
}

export type RecordingScanReport = {
  ok: boolean
  error?: string
  code?: string
  found: number
  ingested: number
  moved: number
  skipped: number
  failed: { path: string; reason: string }[]
  warnings?: string[]
}

export type TranscriptSegment = {
  index: number
  startSec: number
  endSec: number
  speaker?: string
  text: string
  /** 词级时间戳（时间单位：毫秒 ms，对应百炼 begin_time/end_time 原始毫秒值） */
  words?: Array<{ beginTime?: number; endTime?: number; text: string }>
  /** 百炼原始句子编号 sentence_id 的字符串形式 */
  sentenceId?: string
}

export type TranscriptData = {
  recordingId: string
  title: string
  audioPath?: string
  sourceType: RecordingMaterial['sourceType']
  provider: string
  model: string
  durationSec: number
  createdAt: string
  estimatedTimestamps?: boolean
  rawText?: string
  segments: TranscriptSegment[]
}

export type EchoAsrProvider = 'local' | 'dashscope'

export const DASHSCOPE_DEFAULT_ASR_MODEL = 'qwen-audio-3.1-asr-flash-filetrans'
export const DASHSCOPE_DEFAULT_AUDIO_MODEL = 'qwen3.8-omni-flash'
export const DASHSCOPE_DEFAULT_API_BASE = 'https://dashscope.aliyuncs.com/api/v1'
export const DASHSCOPE_DEFAULT_COMPAT_BASE = 'https://dashscope.aliyuncs.com/compatible-mode/v1'
export const SENSEVOICE_LICENSE_URL = 'https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE'

export type AudioInsightKind = 'emotion' | 'hesitation' | 'laugh' | 'pause' | 'ambient' | 'speaker' | 'other'

export type AudioInsightEvent = {
  startSec: number
  endSec: number
  kind: AudioInsightKind
  detail: string
}

export type AudioInsightReport = {
  recordingId: string
  model: string
  generatedAt: string
  overview: string
  speakers: { label: string; traits: string }[]
  events: AudioInsightEvent[]
}

export type EchoListenAudioSegmentArgs = {
  materialId: string
  startSec: number
  endSec: number
  question?: string
}

export type EchoListenAudioSegmentResult = {
  materialId: string
  startSec: number
  endSec: number
  durationSec: number
  question: string
  answer: string
  model: string
  transcriptExcerpt: string
}

export type ToolTraceItem = {
  callId: string
  name: string
  label: string
  risk: 'read' | 'write-own'
  phase: 'running' | 'done' | 'error' | 'stopped'
  args: Record<string, unknown>
  startedAt: number
  durationMs?: number
  humanSummary?: string
  modelText?: string
  error?: string
}

export type EchoPlanItemStatus = 'pending' | 'in_progress' | 'completed'
export type EchoPlanItem = { id: string; text: string; status: EchoPlanItemStatus }
export type EchoSessionPlan = { explanation?: string; items: EchoPlanItem[]; updatedAt: number }
export type EchoCompactionRecord = { id: string; at: string; afterTurnIndex: number; beforeTokens: number; afterTokens: number }

export type TraceBlock =
  | { kind: 'reasoning'; text: string }
  | { kind: 'assistant_text'; text: string }
  | { kind: 'tool_group'; id: string; items: ToolTraceItem[] }
  | { kind: 'clarify'; id: string; callId: string; question: string; options: { label: string; description?: string }[]; answered?: string; canceled?: boolean; approval?: boolean; timeout?: boolean }

export type EchoTurn = {
  id: string
  userMessage: string
  startedAt: number
  durationMs?: number
  status: 'running' | 'done' | 'stopped' | 'error'
  errorMessage?: string
  blocks: TraceBlock[]
}

export type EchoSessionMeta = { id: string; title: string; isMain?: boolean; recordingId?: string; createdAt: string; updatedAt: string }

export type EchoSession = EchoSessionMeta & {
  history: AgentMessage[]
  turns: EchoTurn[]
  materialIds?: string[]
  plan?: EchoSessionPlan
  contextSummary?: string
  compactions?: EchoCompactionRecord[]
}

export type EchoTopicStatus = 'needs_user' | 'in_progress' | 'done' | 'daily_echo'

export type EchoTopic = {
  title: string
  conclusions?: string[]
  pending?: string[]
  insights?: string[]
  startSec?: number
  endSec?: number
  status?: EchoTopicStatus
  ownerAgentId?: string
  ownerName?: string
  collaboratorIds?: string[]
  collaboratorNames?: string[]
  todos?: { text: string; due?: string; owner?: string }[]
}

export type EchoEventCard = {
  id: string
  recordingId?: string
  title: string
  summary: string
  category: 'event' | 'inspiration'
  createdAt: string
  updatedAt?: string
  brief?: {
    oneLiner: string
    keyPoints: string[]
    decisionsNeeded?: string[]
    suggestedNextStep?: string
  }
  topics?: EchoTopic[]
  todos?: { text: string; owner?: string; due?: string }[]
  quoteRefs?: { startSec?: number; quote: string }[]
  ignoredSummary?: string
  draftMarkdown?: string
}

export type PeopleEntry = {
  name: string
  aliases?: string[]
  note?: string
  source?: string
  updatedAt: string
}

export type EchoRenamePersonInput = {
  materialId?: string
  cardId?: string
  from: string
  to: string
  note?: string
  rememberAlias?: boolean
}

export type EchoRenamePersonResult =
  | { ok: true; people: PeopleEntry[]; card?: EchoEventCard; replacedCount: number }
  | { ok: false; error: string }

export type EchoRecordingSpeakerItem = { label: string; displayName: string }

export type EchoTodo = {
  id: string
  text: string
  done: boolean
  remind_at?: string
  source_recording_id?: string
  card_id?: string
  topic_title?: string
  due?: string
  owner?: string
  source_key?: string
  created_at: string
}

export type EchoSkillMeta = {
  name: string
  title: string
  description: string
  type: 'context' | 'task'
  tools: string[]
  enabled: boolean
  overridden: boolean
  callCount: number
  content: string
}

export type EchoDomainKey = 'notes' | 'study' | 'books' | 'writing' | 'anthropic'

export const ECHO_DOMAIN_OPTIONS: { key: EchoDomainKey; label: string; sublabel: string; dirs: string[] }[] = [
  { key: 'notes', label: '学习笔记与主题资料', sublabel: 'notes / repository 目录', dirs: ['notes', 'repository'] },
  { key: 'study', label: '苏格拉底学习报告', sublabel: '含现成 progress_summary 摘要', dirs: ['苏格拉底对话'] },
  { key: 'books', label: '书籍导读与章节笔记', sublabel: 'books 目录', dirs: ['books'] },
  { key: 'writing', label: '写作草稿', sublabel: 'writing 目录', dirs: ['writing'] },
  { key: 'anthropic', label: 'Anthropic 博客', sublabel: '已缓存技术文章', dirs: ['Anthropic博客'] },
]

export type EchoReasoningEffort = 'low' | 'high' | 'max'

export type EchoModelGroup = {
  configId: string
  label: string
  models: EchoModelCapability[]
  source: 'api' | 'fallback'
}

export type EchoModelCatalogResult = {
  groups: EchoModelGroup[]
  activeConfigId: string
  updatedAt: string
}

export type EchoSettings = {
  followGlobalModel: boolean
  llmConfigId?: string | null
  model?: string | null
  reasoningEffort?: EchoReasoningEffort | null
  asrProvider: EchoAsrProvider
  asrBaseUrl: string
  asrModel: string
  dashscopeWorkspaceId?: string
  audioModel?: string
  audioInsightEnabled?: boolean
  disabledTools: string[]
  disabledDomains: string[]
  disabledSkills: string[]
  autoOrganizeOnReady: boolean
  teamCodexCommand?: string
  teamMaxDelegationsPerTurn?: number
  teamDefaultPermissionPreset?: EchoPermissionPreset
  briefingDailySyncEnabled?: boolean
  briefingDailySyncTime?: string
  briefingDailySyncCatchUp?: boolean
  briefingDailyTriggerEnabled?: boolean
  recordingEventTriggerEnabled?: boolean
  recordingScanDir?: string
  recordingScanAutoEnabled?: boolean
  asrSpeakerCount?: number
  asrVocabularyId?: string
  asrContextText?: string
}

export type EchoAsrPublicSettings = {
  provider: EchoAsrProvider
  baseUrl: string
  model: string
  dashscopeWorkspaceId: string
  audioModel: string
  audioInsightEnabled: boolean
  configured: boolean
  keyIssue?: string
}

export type EchoLocalAsrStatus = {
  ready: boolean
  modelDir: string
  missing: string[]
  modelName: string
  license: string
  nativeAddonLoaded: boolean
  detail: string
}

export type EchoWorkspaceInfo = {
  rootPath: string
  counts: { materials: number; transcripts: number; cards: number }
  sizeBytes: number
}

export type EchoPromptLayerView = {
  key: 'base' | 'profile' | 'skillIndex' | 'safety'
  title: string
  content: string
  editable: boolean
  locked: boolean
  sourceLabel: string
}

export type EchoPromptBundle = { layers: EchoPromptLayerView[]; fullSystem: string }

export type EchoToolDescriptor = {
  name: string
  label: string
  description: string
  risk: 'read' | 'write-own'
  parameters: Record<string, unknown>
  enabled: boolean
}

export type EchoStreamPayload =
  | { type: 'turn_start'; sessionId: string; turnId: string; turn?: EchoTurn }
  | { type: 'turn_update'; sessionId: string; turn: EchoTurn; plan?: EchoSessionPlan | null }
  | { type: 'turn_done'; sessionId: string; turnId: string; session: EchoSession }
  | { type: 'turn_error'; sessionId: string; turnId: string; error: string; session?: EchoSession }
  | { type: 'context_compaction'; sessionId: string; phase: 'start' | 'done' | 'error'; beforeTokens?: number; afterTokens?: number; session?: EchoSession; message?: string }

export type EchoHealthItem = { key: string; label: string; ok: boolean; detail: string }

export type EchoContextSearchItem = {
  itemId: string
  domain: EchoDomainKey
  relativePath: string
  title: string
  summary: string
  snippet: string
}

export type EchoBriefingSyncStatus = {
  enabled: boolean
  time: string
  running: boolean
  lastStartedAt: string | null
  lastSuccessAt: string | null
  lastFullPollSuccessAt?: string | null
  nextRunAt: string | null
  lastResult: { batchId: string; changeCount: number; summaryUpdated: number; baseline: boolean; error?: string; remoteError?: string } | null
}


export type EchoHarnessKind = 'codex' | 'claude' | 'dsh' | 'pi'
export type EchoPermissionPreset = 'readonly' | 'workspace' | 'trusted-workspace'

export type EchoAgentProfile = {
  id: string
  name: string
  avatarId: string
  /** 自定义头像文件路径（仅指向 agents/<agentId>/avatar.webp），为空时使用内置玩偶 avatarId */
  avatarPath?: string
  specialty: string
  isMain?: boolean
  harness: EchoHarnessKind
  model?: string | null
  reasoningEffort?: string | null
  soul: string
  skillNames: string[]
  permissionPreset: EchoPermissionPreset
  includeGlobalProfile?: boolean
  /** 成员级额外停用工具；null/undefined 跟随团队全局停用列表（生效取两者并集）。 */
  disabledTools?: string[] | null
  createdAt: string
  updatedAt: string
}

export interface EchoOnboardingState {
  version: 1
  status: 'pending' | 'completed'
  userConfirmed: boolean
  assistantConfirmed: boolean
  avatarConfirmed: boolean
  ownerAliasesConfirmed: boolean
  peopleOffered: boolean
  openingMessageId?: string
  startedAt: string
  completedAt?: string
}

export interface EchoOnboardingSnapshot {
  state: EchoOnboardingState
  userName: string
  assistantName: string
  avatarId: string
  avatarPath?: string
}

export interface EchoOnboardingUpdateInput {
  userName?: string
  assistantName?: string
  avatarId?: string
  avatarPath?: string
  avatarConfirmed?: boolean
  ownerAliases?: string[]
  peopleOffered?: boolean
  complete?: boolean
}

export interface EchoOnboardingUpdateResult extends EchoOnboardingSnapshot {
  ok: boolean
  completed: boolean
  missing: string[]
  error?: string
}

export type TeamRoomItem = {
  id: string
  seq: number
  createdAt: number
  kind: 'user' | 'agent' | 'delegation' | 'system' | 'event'
  authorId?: string
  authorName: string
  authorAvatarId?: string
  text?: string
  mentionAgentIds?: string[]
  fromName?: string
  targetAgentId?: string
  targetAgentName?: string
  task?: string
  status?: 'running' | 'done' | 'error'
  childTurn?: EchoTurn
  artifactNames?: string[]
  errorMessage?: string
  event?: EchoAgentEventInput
  eventStatus?: 'queued' | 'running' | 'done' | 'error'
  resultCardId?: string
  agentProposal?: {
    proposalId: string
    status: 'pending' | 'approved' | 'rejected'
    name: string
    specialty: string
    avatarId?: string
    reason: string
    sourceMaterialId?: string
    createdAgentId?: string
  }
}

export type EchoAgentProposal = {
  id: string
  name: string
  specialty: string
  reason: string
  soul?: string
  skillNames?: string[]
  avatarId?: string
  sourceMaterialId?: string
  status: 'pending' | 'approved' | 'rejected'
  createdAt: string
  decidedAt?: string
  createdAgentId?: string
  roomItemId?: string
}

export type EchoAgentEventType = 'recording.ready' | 'briefing.poll.changed'

export type EchoAgentEventInput = {
  eventId: string
  type: EchoAgentEventType
  title: string
  summary: string
  occurredAt: string
  materialId?: string
  batchId?: string
  changeCount?: number
  changeSummary?: { added: number; modified: number; removed: number }
  changes?: Array<{ eventId: string; itemId: string; title: string; changeType: string; sourceUrl?: string }>
  resultCardId?: string
}

export type EchoTeamThreadView = {
  id: string
  agentId: string
  scope: 'private' | 'room'
  title: string
  externalThreadId?: string
  turns: EchoTurn[]
  plan?: EchoSessionPlan
  updatedAt: string
}

export type EchoTeamArtifactMeta = { name: string; path: string; size: number; mtimeMs: number }
export type EchoWorkspaceTreeNode = { name: string; relPath: string; type: 'dir' | 'file'; children?: EchoWorkspaceTreeNode[] }

export type EchoTeamSnapshot = {
  agents: EchoAgentProfile[]
  roomItems: TeamRoomItem[]
  privateThreads: Record<string, EchoTeamThreadView>
  runningByKey: Record<string, boolean>
  artifacts: Record<string, EchoTeamArtifactMeta[]>
  memoryFiles: Record<string, string[]>
  codexHome: string
}

export type EchoTeamStreamEvent =
  | { type: 'room_item'; item: TeamRoomItem }
  | { type: 'room_item_update'; item: TeamRoomItem }
  | { type: 'thread_update'; agentId: string; thread: EchoTeamThreadView }
  | { type: 'running'; key: string; running: boolean }
  | { type: 'agents'; agents: EchoAgentProfile[] }
  | { type: 'artifacts'; agentId: string; artifacts: EchoTeamArtifactMeta[] }
  | { type: 'memory_files'; agentId: string; files: string[] }

export type EchoLocalSearchSource = 'codex' | 'claude' | 'dsh' | 'pi'
export type EchoLocalSearchResultItem = {
  key: string
  source: EchoLocalSearchSource
  sessionId: string
  title: string
  cwd?: string
  updatedAt?: string
  isSubagent?: boolean
  subagentLabel?: string
  snippet: string
  highlightRanges?: [number, number][]
  filePath: string
}
export type EchoLocalSearchResponse = {
  items: EchoLocalSearchResultItem[]
  truncated?: boolean
  indexedFiles: number
  updatedAt?: string
}
export type EchoLocalSearchPreviewMessage = { role: 'user' | 'assistant' | 'tool'; text: string; ts?: string }

export interface EchoIpcMethods {
  echoStartDemo: () => Promise<{ ok: boolean; started?: boolean }>
  echoStopDemo: () => Promise<{ ok: boolean; stopped: boolean }>
  echoWorkspaceInfo: () => Promise<EchoWorkspaceInfo>
  echoOnboardingGet: () => Promise<EchoOnboardingSnapshot>
  echoEnsureOnboardingOpening: () => Promise<{ ok: boolean; created: boolean; item?: TeamRoomItem }>
  echoConfirmOnboardingAvatar: (avatarId: string) => Promise<{ ok: boolean; error?: string; snapshot?: EchoOnboardingSnapshot }>
  echoUploadAssistantAvatar: () => Promise<{ ok: boolean; canceled?: boolean; error?: string; snapshot?: EchoOnboardingSnapshot }>
  echoOnOnboardingChanged: (cb: (snapshot: EchoOnboardingSnapshot) => void) => () => void
  echoResetData: (mode?: 'all' | 'analysis-only') => Promise<{ ok: boolean; sessionsCleared?: number; materialsCleared?: number; mode?: 'all' | 'analysis-only'; materialsKept?: number }>
  echoOpenFolder: () => Promise<void>
  echoListMaterials: () => Promise<RecordingMaterial[]>
  echoPickAndIngestAudio: () => Promise<{ materialIds: string[]; reusedMaterialIds?: string[]; canceled?: boolean; failed?: { path: string; reason: string }[] }>
  echoIngestPaths: (paths: string[]) => Promise<{ materialIds: string[]; reusedMaterialIds?: string[]; failed?: { path: string; reason: string }[] }>
  echoIngestBytes: (data: number[], ext: string, title?: string) => Promise<{ materialIds: string[] }>
  echoImportTranscriptText: (text: string, title?: string) => Promise<RecordingMaterial>
  echoUseFixture: (kind: 'meeting' | 'cafe') => Promise<RecordingMaterial>
  echoCancelIngest: (materialId: string) => Promise<void>
  echoDeleteMaterial: (materialId: string) => Promise<{ ok: boolean; error?: string }>
  echoRetryIngest: (materialId: string, asrProvider?: EchoAsrProvider) => Promise<void>
  echoGetTranscript: (materialId: string) => Promise<TranscriptData | null>
  echoGetMaterialAudioData: (materialId: string) => Promise<{ data: Uint8Array; mimeType: string } | null>
  echoOpenMaterialFolder: (materialId: string) => Promise<void>
  echoListCards: () => Promise<EchoEventCard[]>
  echoListTodos: () => Promise<EchoTodo[]>
  echoToggleTodo: (id: string, done: boolean) => Promise<EchoTodo[]>
  echoListSessions: () => Promise<EchoSessionMeta[]>
  echoGetSession: (id: string) => Promise<EchoSession | null>
  echoCreateSession: (a?: { title?: string; recordingId?: string; materialId?: string }) => Promise<EchoSession>
  echoSetSessionMaterials: (a: { sessionId: string; materialIds: string[] }) => Promise<EchoSession | null>
  echoRenameSession: (id: string, title: string) => Promise<void>
  echoDeleteSession: (id: string) => Promise<void>
  echoSendTurn: (a: { sessionId: string; text: string; materialId?: string; materialIds?: string[]; turnId?: string }) => Promise<{ turnId: string }>
  echoStopTurn: (a: { sessionId: string }) => Promise<void>
  echoCompactSession: (a: { sessionId: string }) => Promise<{ ok: boolean; session: EchoSession | null; error?: string }>
  echoAnswerClarify: (callId: string, answer: string) => Promise<{ ok: boolean }>
  echoOnStream: (cb: (p: EchoStreamPayload) => void) => () => void
  echoOnMaterials: (cb: (m: RecordingMaterial[]) => void) => () => void
  echoSkillsList: () => Promise<EchoSkillMeta[]>
  echoSkillsSave: (a: { name: string; content: string }) => Promise<EchoSkillMeta>
  echoSkillsReset: (name: string) => Promise<EchoSkillMeta>
  echoSkillsCreate: (a: { name: string; title: string; description: string; type: 'context' | 'task' }) => Promise<EchoSkillMeta>
  echoSkillsToggle: (name: string, enabled: boolean) => Promise<EchoSkillMeta[]>
  echoPromptGet: () => Promise<EchoPromptBundle>
  echoPromptSaveBase: (content: string) => Promise<EchoPromptBundle>
  echoPromptResetBase: () => Promise<EchoPromptBundle>
  echoPromptPreview: (sessionId?: string) => Promise<{ systemPrompt: string; messages: AgentMessage[]; estimatedTokens: number }>
  echoToolsList: () => Promise<EchoToolDescriptor[]>
  echoSettingsGet: () => Promise<EchoSettings>
  echoSettingsSave: (partial: Partial<EchoSettings>) => Promise<EchoSettings>
  echoBriefingSyncStatus: () => Promise<EchoBriefingSyncStatus>
  echoBriefingEntrySync: () => Promise<{ ran: boolean; reason?: string }>
  echoBriefingSyncNow: () => Promise<{ batchId: string; changeCount: number; summaryUpdated: number; baseline: boolean; error?: string }>
  echoBriefingChanges: (a?: { sinceSeq?: number; batchId?: string; itemId?: string; domain?: string; limit?: number; order?: 'asc' | 'desc' }) => Promise<{ events: import('./briefing').BriefingChangeEvent[]; nextCursor: number | null; total: number }>
  echoBriefingDiff: (a: { eventIds?: string[]; itemId?: string; maxChars?: number }) => Promise<{ items: Array<{ eventId?: string; itemId: string; title: string; changeType: string; diff: string }>; truncated: boolean }>
  echoLlmOptions: () => Promise<{ options: { id: string; label: string; model: string; models: string[] }[]; activeId: string }>
  echoModelCatalog: (opts?: { refresh?: boolean }) => Promise<EchoModelCatalogResult>
  echoAsrSettingsGet: () => Promise<EchoAsrPublicSettings>
  echoAsrSettingsSave: (a: { provider?: EchoAsrProvider; baseUrl?: string; model?: string; apiKey?: string; dashscopeWorkspaceId?: string; audioModel?: string; audioInsightEnabled?: boolean }) => Promise<EchoAsrPublicSettings>
  echoAsrTest: (override?: { provider?: EchoAsrProvider; baseUrl?: string; model?: string; apiKey?: string; dashscopeWorkspaceId?: string }) => Promise<{ ok: boolean; message: string }>
  echoLocalAsrStatus: () => Promise<EchoLocalAsrStatus>
  echoLocalAsrPrepare: () => Promise<{ ok: boolean; status?: EchoLocalAsrStatus; error?: string }>
  echoGetAudioInsights: (materialId: string) => Promise<AudioInsightReport | null>
  echoGenerateAudioInsights: (materialId: string) => Promise<AudioInsightReport>
  echoListenAudioSegment: (a: EchoListenAudioSegmentArgs) => Promise<EchoListenAudioSegmentResult>
  echoHealthCheck: () => Promise<EchoHealthItem[]>
  echoTeamSnapshot: () => Promise<EchoTeamSnapshot>
  echoTeamUpsertAgent: (a: Partial<EchoAgentProfile> & { name: string }) => Promise<{ ok: boolean; agent?: EchoAgentProfile; error?: string }>
  echoTeamDeleteAgent: (a: { agentId: string }) => Promise<{ ok: boolean; error?: string }>
  echoTeamSend: (a: { target: string; text: string; mentionAgentIds?: string[]; materialId?: string; contextRefs?: string[] }) => Promise<{ ok: boolean; error?: string }>
  echoTeamStop: (a: { target: string }) => Promise<{ ok: boolean }>
  echoTeamApprovalRespond: (a: { callId: string; decision?: 'accept' | 'acceptForSession' | 'decline' | 'cancel'; answer?: string }) => Promise<{ ok: boolean }>
  echoTeamRetryEvent: (itemId: string) => Promise<{ ok: boolean; error?: string }>
  echoTeamRetryMaterialEvent: (materialId: string | { materialId: string; forceAsr?: boolean }, forceAsr?: boolean) => Promise<{ ok: boolean; error?: string }>
  echoOrganizeMaterial: (a: string | { materialId?: string; forceAsr?: boolean }) => Promise<{ ok: boolean; error?: string }>
  echoListOwnerFacts: () => Promise<EchoOwnerFact[]>
  echoSetOwnerFactStatus: (id: string, status: 'confirmed' | 'rejected') => Promise<EchoOwnerFact[]>
  echoDeleteOwnerFact: (id: string) => Promise<EchoOwnerFact[]>
  echoListPeople: () => Promise<PeopleEntry[]>
  echoUpsertPeople: (entries: Array<{ name: string; aliases?: string[]; note?: string }>, source?: string) => Promise<PeopleEntry[]>
  echoRemovePeople: (names: string[]) => Promise<PeopleEntry[]>
  echoRenamePerson: (input: EchoRenamePersonInput) => Promise<EchoRenamePersonResult>
  echoListRecordingSpeakers: (materialId: string) => Promise<EchoRecordingSpeakerItem[]>
  onEchoOrganizedChanged: (cb: (payload: { cardId?: string; recordingId?: string }) => void) => () => void
  echoTeamListArtifacts: (a: { agentId: string }) => Promise<EchoTeamArtifactMeta[]>
  echoTeamListWorkspace: (a: { agentId: string }) => Promise<EchoWorkspaceTreeNode[]>
  echoTeamReadFile: (a: { agentId: string; subdir: 'artifacts' | 'memory' | 'root' | 'workspace'; name: string }) => Promise<{ content: string }>
  echoTeamOpenDir: (a: { agentId: string; subdir: 'root' | 'workspace' | 'artifacts' | 'memory' }) => Promise<void>
  echoTeamCodexStatus: () => Promise<{ installed: boolean; version?: string; resolvedCommand?: string; codexHome: string; authPresent: boolean; error?: string }>
  echoTeamModels: () => Promise<{ models: { id: string; label: string; efforts: string[]; defaultEffort?: string }[] }>
  echoOnTeamEvent: (cb: (e: EchoTeamStreamEvent) => void) => () => void
  echoLocalSearch: (a: { query: string; sources?: EchoLocalSearchSource[]; includeSubagents?: boolean; limit?: number; refresh?: boolean }) => Promise<EchoLocalSearchResponse>
  echoLocalSearchPreview: (a: { filePath: string; source: EchoLocalSearchSource; query?: string }) => Promise<{ messages: EchoLocalSearchPreviewMessage[]; title: string; isSubagent?: boolean; hitIndex?: number }>
  echoLocalSearchReindex: () => Promise<{ ok: boolean }>
  echoScanRecordingsNow: () => Promise<RecordingScanReport>
  echoOpenScanDir: () => Promise<{ ok: boolean; error?: string }>
  echoTeamApproveAgentProposal: (proposalId: string) => Promise<{ ok: boolean; agentId?: string; error?: string }>
  echoTeamRejectAgentProposal: (proposalId: string) => Promise<{ ok: boolean; error?: string }>
}

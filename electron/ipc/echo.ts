import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { dialog, shell } from 'electron'
import type { BrowserWindow } from 'electron'
import type { AppConfig } from '../env'
import { ipcMain } from 'electron'
import type { EchoSession, EchoSettings, EchoEventCard, EchoTodo } from '@shared/echo'
import { DASHSCOPE_DEFAULT_ASR_MODEL, DASHSCOPE_DEFAULT_AUDIO_MODEL, type EchoAsrProvider, type EchoListenAudioSegmentArgs } from '../../src/types/echo'
import {
  ensureEchoWorkspace, getEchoDir, readEchoSettings, saveEchoSettings, assertInsideEchoDir, readJsonSafe,
} from '../lib/echo/storage'
import { IngestEngine } from '../lib/echo/ingest'
import { transcribeWithProvider, convertAudioToMp3, defaultFindFfmpeg } from '../lib/echo/asr'
import { transcribeVolcArk, transcribeVolcOpenspeech } from '../lib/echo/asr-volc'
import { transcribeDashScopeFile, probeDashScopeApiKey } from '../lib/echo/asr-dashscope'
import { transcribeLocalOffline, getLocalAsrStatus, selfCheckLocalAsr, prepareLocalAsrModel } from '../lib/echo/local-sherpa-asr'
import { readAudioInsights, generateAndStoreAudioInsights, runListenOnMaterial } from '../lib/echo/audio-service'
import { getTeamEngine } from '../lib/echo/team/team-engine'
import { readAgentSpaceFile } from '../lib/echo/team/team-storage'
import { getAgentPaths } from '../lib/echo/team/paths'
import { LocalSearchService } from '../lib/echo/local-search/service'
import type { EchoLocalSearchSource } from '../../src/types/echo'
import { sanitizeAgentHistory } from '../../src/lib/echo-context'
import { resolveEchoCreds, makeTestWavBuffer } from '../lib/echo/creds'
import { getEchoModelCatalog, lookupModelCapability } from '../lib/echo/model-catalog'
import { createLlmConfigActions } from '../lib/llm-configs'
import { getPromptBundle, saveBasePrompt, resetBasePrompt } from '../lib/echo/prompt-builder'
import { getTeamEchoToolDescriptors } from '../lib/echo/team/mcp/tools-defs'
import { buildAgentDeveloperInstructions } from '../lib/echo/team/team-instructions'
import { listAgents } from '../lib/echo/team/agent-store'
import {
  ensureMainSession, listSessionMetas, getSession, saveSession, createSession, renameSession, deleteSession,
} from '../lib/echo/session-store'
import { listSkills, saveSkillContent, resetSkillOverride, createSkill, toggleSkill } from '../lib/echo/skills'
import { setAsrApiKey, getAsrApiKey, hasAsrApiKey } from '../lib/credentials'
import { getCurrentState, patchState } from './state'
import { chatNonStream } from '../lib/kimi'
import { configureBriefingSyncRuntime, getBriefingSyncService, dispatchBriefingAgentEvent } from '../lib/briefing/runtime'
import { listBriefingChanges, getBriefingDiff } from '../lib/briefing/change-journal'
import { llmConfigLabel } from '../../src/lib/llm-configs'
function parseSummaryJson(raw: string): { title: string; summary: string; tags: string[] } {
  const stripped = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
  const start = stripped.indexOf('{')
  const end = stripped.lastIndexOf('}')
  const jsonStr = start >= 0 && end > start ? stripped.slice(start, end + 1) : stripped
  const obj = JSON.parse(jsonStr) as { title?: unknown; summary?: unknown; tags?: unknown }
  return {
    title: typeof obj.title === 'string' ? obj.title : '',
    summary: typeof obj.summary === 'string' ? obj.summary : '',
    tags: Array.isArray(obj.tags) ? obj.tags.map(String) : [],
  }
}

const isE2E = () => process.env.NODE_ENV === 'test' && Boolean(process.env.E2E_CONFIG_DIR)

export function registerEchoIpc(cfg: AppConfig, getMainWindow: () => BrowserWindow | null): void {
  const send = (channel: string, payload: unknown) => {
    const win = getMainWindow()
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
  }

  const engines = new Map<string, IngestEngine>()
  const getEngine = (): IngestEngine => {
    const lib = cfg.libraryPath
    let e = engines.get(lib)
    if (!e) {
      e = new IngestEngine({
        libraryPath: lib,
        convert: (src, dst, signal) => {
          if (readEchoSettings(lib).asrProvider === 'local') return Promise.resolve(src)
          return convertAudioToMp3(src, dst, signal)
        },
        transcribe: async (filePath, signal, onProgress) => {
          const s = readEchoSettings(lib)
          if (s.asrProvider === 'local') {
            return transcribeLocalOffline({ filePath, signal, onProgress })
          }
          if (s.asrProvider === 'dashscope') {
            const dKey = await getAsrApiKey()
            if (!dKey) throw new Error('未配置阿里云百炼 API Key：请到 设置 → 点亮灯火 语音识别卡片填写百炼 API Key 并保存')
            return transcribeDashScopeFile({
              filePath, apiKey: dKey, model: s.asrModel || DASHSCOPE_DEFAULT_ASR_MODEL,
              baseUrl: s.asrBaseUrl, workspaceId: s.dashscopeWorkspaceId || undefined, signal,
            })
          }
          if (s.asrProvider === 'volcengine') {
            const vKey = await getAsrApiKey()
            if (!vKey) throw new Error('未配置火山 API Key：请到 设置 → 点亮灯火 → 模型与语音识别 填写方舟 API Key 或新版 APP Key 并保存，或先用「载入示例录音」')
            if (s.volcMode === 'openspeech') throw new Error('火山「录音文件识别（openspeech）」需要公网音频链接，本地录音请切换到「火山方舟本地直传」模式')
            const arkBase = s.asrBaseUrl.includes('volces.com') ? s.asrBaseUrl : undefined
            return transcribeVolcArk({ filePath, apiKey: vKey, model: s.asrModel || 'doubao-seed-2-2-turbo-261215', ...(arkBase ? { baseUrl: arkBase } : {}), signal })
          }
          const key = await getAsrApiKey()
          if (!key) throw new Error('未配置 ASR API Key：请到 设置 → 点亮灯火 → 模型与语音识别 填写 Key 并保存，或先使用「载入示例录音」')
          return transcribeWithProvider({ filePath, baseUrl: s.asrBaseUrl, model: s.asrModel, apiKey: key, signal })
        },
        audioLimits: () => {
          const s = readEchoSettings(lib)
          if (s.asrProvider === 'local') {
            return { maxInputBytes: 2 * 1024 * 1024 * 1024, splitLongAudio: false, stepTimeoutMs: 30 * 60_000 }
          }
          if (s.asrProvider === 'dashscope') {
            return { maxInputBytes: 2 * 1024 * 1024 * 1024, splitLongAudio: false, stepTimeoutMs: 20 * 60_000 }
          }
          return {}
        },
        afterTranscript: async (material, transcript, signal) => {
          const s = readEchoSettings(lib)
          if (s.asrProvider !== 'dashscope' || s.audioInsightEnabled === false) return
          const key = await getAsrApiKey()
          if (!key) return
          const e = getEngine()
          e.updateMaterialMeta(material.id, { audioInsightsStatus: 'pending', audioInsightsError: undefined })
          try {
            await generateAndStoreAudioInsights({
              libraryPath: lib, material, transcript, apiKey: key,
              model: s.audioModel || DASHSCOPE_DEFAULT_AUDIO_MODEL,
              baseUrl: s.asrBaseUrl, workspaceId: s.dashscopeWorkspaceId || undefined, signal,
            })
            e.updateMaterialMeta(material.id, { audioInsightsStatus: 'ready', audioInsightsError: undefined })
          } catch (err) {
            e.updateMaterialMeta(material.id, { audioInsightsStatus: 'failed', audioInsightsError: (err as Error)?.message || '声学洞察报告生成失败' })
          }
        },
        summarize: async (text) => {
          const creds = credsForLibrary(lib, readEchoSettings(lib))
          const raw = await chatNonStream({ ...creds, libraryPath: lib }, {
            messages: [
              { role: 'system', content: '你是简洁的录音概览助手。只输出一个 JSON 对象，不要任何其他文字或代码围栏。字段：title（不超过16字的标题）、summary（不超过80字的核心概览，突出人名、决定、书单或灵感）、tags（2到4个简短中文标签的数组）。' },
              { role: 'user', content: text },
            ],
            temperature: 0.2,
          })
          return parseSummaryJson(raw)
        },
        emit: list => send('echo:materials-progress', list),
        onMaterialReady: async material => {
          if (readEchoSettings(lib).recordingEventTriggerEnabled === false) return
          await dispatchBriefingAgentEvent(lib, {
            eventId: `recording:${material.id}`,
            type: 'recording.ready',
            title: `录音转写就绪：《${material.title}》`,
            summary: material.summary || '录音转写与概览已生成，可读取原文做进一步研判。',
            occurredAt: material.agentEventAt || new Date().toISOString(),
            materialId: material.id,
          })
        },
      })
      engines.set(lib, e)
    }
    return e
  }

  const activeTurns = new Map<string, AbortController>()
  const deletedIds = new Set<string>()
  const localSearch = new LocalSearchService()
  const emitTeam = (e: unknown) => send('echo:team-event', e)
  const team = () => getTeamEngine(cfg.libraryPath, emitTeam)
  configureBriefingSyncRuntime({
    libraryPath: cfg.libraryPath,
    emitAgentEvent: ev => team().emitAgentEvent(ev),
    emitBackfill: articles => send('anthropic:backfill', { articles }),
  })
  team().resumePendingEvents()

  const recoverStaleSession = (id: string): EchoSession | null => {
    const lib = cfg.libraryPath
    const s = getSession(lib, id)
    if (!s) return null
    if (activeTurns.has(id) || !s.turns.some(t => t.status === 'running')) return s
    const fixed: EchoSession = structuredClone(s)
    for (const t of fixed.turns) {
      if (t.status !== 'running') continue
      t.status = 'stopped'
      t.durationMs = t.durationMs ?? (Date.now() - t.startedAt)
      for (const b of t.blocks) {
        if (b.kind === 'clarify' && b.answered === undefined) b.canceled = true
        if (b.kind === 'tool_group') for (const item of b.items) if (item.phase === 'running') { item.phase = 'stopped'; item.humanSummary = '已中止' }
      }
    }
    fixed.history = sanitizeAgentHistory(fixed.history)
    return saveSession(lib, fixed)
  }

  const credsForLibrary = (lib: string, settings: EchoSettings) => {
    const st = getCurrentState()
    return resolveEchoCreds(st.llmConfigs ?? [], st.activeLlmConfigId, settings, m => lookupModelCapability(lib, m))
  }

  const handlers: Record<string, (...args: never[]) => unknown> = {
    echoWorkspaceInfo: () => ensureEchoWorkspace(cfg.libraryPath),
    echoOpenFolder: async () => {
      const info = ensureEchoWorkspace(cfg.libraryPath)
      if (isE2E()) {
        fs.writeFileSync(path.join(cfg.libraryPath, '.e2e-open-folder-called'), info.rootPath, 'utf8')
        return
      }
      await shell.openPath(getEchoDir(cfg.libraryPath))
    },
    echoListMaterials: () => getEngine().listMaterials(),
    echoPickAndIngestAudio: async () => {
      if (isE2E() && process.env.E2E_OPEN_DIALOG_CANCEL === '1') return { materialIds: [], canceled: true }
      let filePaths: string[] | undefined
      if (isE2E() && process.env.E2E_OPEN_DIALOG_PATHS) {
        const raw = process.env.E2E_OPEN_DIALOG_PATHS.trim()
        try {
          const parsed = JSON.parse(raw) as unknown
          if (Array.isArray(parsed)) filePaths = parsed.map(String).map(s => s.trim()).filter(Boolean)
        } catch {
          filePaths = raw.split(process.platform === 'win32' ? ';' : ':').map(s => s.trim()).filter(Boolean)
        }
        if (!filePaths?.length) return { materialIds: [], canceled: true }
      }
      if (!filePaths) {
        const win = getMainWindow()
        const opts = { title: '选择完整录音文件', properties: ['openFile', 'multiSelections'] as ('openFile' | 'multiSelections')[], filters: [{ name: '音频文件', extensions: ['mp3', 'm4a', 'wav', 'webm', 'ogg', 'mp4', 'aac', 'flac'] }] }
        const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
        if (res.canceled || !res.filePaths.length) return { materialIds: [], canceled: true }
        filePaths = res.filePaths
      }
      const report = getEngine().enqueuePathsWithReport(filePaths, 'pick')
      return { materialIds: Array.from(new Set(report.added.map(m => m.id))), ...(report.failed.length ? { failed: report.failed } : {}) }
    },
    echoIngestPaths: (paths: string[]) => {
      const report = getEngine().enqueuePathsWithReport(Array.isArray(paths) ? paths : [], 'drop')
      return { materialIds: Array.from(new Set(report.added.map(m => m.id))), ...(report.failed.length ? { failed: report.failed } : {}) }
    },
    echoIngestBytes: (data: number[], ext: string, title?: string) => {
      const m = getEngine().enqueueBytes(new Uint8Array(data), ext, title)
      return { materialIds: [m.id] }
    },
    echoImportTranscriptText: (text: string, title?: string) => getEngine().importText(text, title),
    echoUseFixture: (kind: 'meeting' | 'cafe') => getEngine().useFixture(kind),
    echoCancelIngest: (materialId: string) => { getEngine().cancel(materialId) },
    echoDeleteMaterial: (materialId: string) => getEngine().deleteMaterial(materialId),
    echoRetryIngest: (materialId: string) => { getEngine().retry(materialId) },
    echoGetTranscript: (materialId: string) => getEngine().getTranscript(materialId),
    echoListCards: () => {
      ensureEchoWorkspace(cfg.libraryPath)
      const dir = path.join(getEchoDir(cfg.libraryPath), 'cards')
      return fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => readJsonSafe<EchoEventCard | null>(path.join(dir, f), null)).filter((x): x is EchoEventCard => Boolean(x)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    },
    echoListTodos: () => {
      ensureEchoWorkspace(cfg.libraryPath)
      return readJsonSafe(path.join(getEchoDir(cfg.libraryPath), 'todos.json'), [])
    },
    echoToggleTodo: (id: string, done: boolean) => {
      const p = path.join(getEchoDir(cfg.libraryPath), 'todos.json')
      const list = readJsonSafe<EchoTodo[]>(p, [])
      const next = list.map(t => t.id === id ? { ...t, done } : t)
      ensureEchoWorkspace(cfg.libraryPath)
      fs.writeFileSync(p + '.tmp', JSON.stringify(next, null, 2), 'utf8')
      fs.renameSync(p + '.tmp', p)
      return next
    },
    echoListSessions: () => { ensureMainSession(cfg.libraryPath); return listSessionMetas(cfg.libraryPath) },
    echoGetSession: (id: string) => recoverStaleSession(id),
    echoCreateSession: (a?: { title?: string; recordingId?: string; materialId?: string }) => createSession(cfg.libraryPath, a ?? {}),
    echoSetSessionMaterials: (a: { sessionId?: string; materialIds?: unknown } | undefined) => {
      const lib = cfg.libraryPath
      if (!a?.sessionId || !Array.isArray(a.materialIds)) return null
      const cur = getSession(lib, String(a.sessionId))
      if (!cur) return null
      const ids = Array.from(new Set(a.materialIds.map(x => String(x ?? '').trim()).filter(Boolean))).slice(0, 4)
      return saveSession(lib, { ...cur, materialIds: ids })
    },
    echoRenameSession: (id: string, title: string) => { renameSession(cfg.libraryPath, id, title) },
    echoDeleteSession: (id: string) => {
      deletedIds.add(id)
      activeTurns.get(id)?.abort()
      deleteSession(cfg.libraryPath, id)
    },
    echoSendTurn: async (a: { sessionId: string; text: string; materialId?: string; materialIds?: string[]; turnId?: string }) => {
      const lib = cfg.libraryPath
      if (!a.text?.trim()) throw new Error('消息内容不能为空')
      const session = getSession(lib, a.sessionId)
      if (session && Array.isArray(a.materialIds)) {
        const mids = Array.from(new Set(a.materialIds.map(x => String(x ?? '').trim()).filter(Boolean))).slice(0, 4)
        saveSession(lib, { ...session, materialIds: mids })
      }
      const agents = (await team().getSnapshot()).agents
      const target = a.sessionId !== 'echo-main' && agents.some(ag => ag.id === a.sessionId) ? a.sessionId : 'room'
      const res = await team().sendUserMessage({ target, text: a.text, ...(a.materialId ? { materialId: a.materialId } : {}) })
      if (!res.ok) throw new Error(res.error || '发送失败')
      return { turnId: a.turnId || crypto.randomUUID() }
    },
    echoStopTurn: (a: { sessionId: string }) => { activeTurns.get(a.sessionId)?.abort(); team().stop(a.sessionId === 'echo-main' ? 'room' : a.sessionId) },
    echoCompactSession: async (a: { sessionId: string }) => {
      const session = getSession(cfg.libraryPath, a.sessionId)
      const r = await team().compactThread(a.sessionId)
      return { ok: r.ok, session: session ? getSession(cfg.libraryPath, a.sessionId) : null, ...(r.error ? { error: r.error } : {}) }
    },
    echoAnswerClarify: (callId: string, answer: string) => ({ ok: team().broker.answer(callId, answer) }),
    echoSkillsList: () => listSkills(cfg.libraryPath),
    echoSkillsSave: (a: { name: string; content: string }) => saveSkillContent(cfg.libraryPath, a.name, a.content),
    echoSkillsReset: (name: string) => resetSkillOverride(cfg.libraryPath, name),
    echoSkillsCreate: (a: { name: string; title: string; description: string; type: 'context' | 'task' }) => createSkill(cfg.libraryPath, a),
    echoSkillsToggle: (name: string, enabled: boolean) => toggleSkill(cfg.libraryPath, name, enabled),
    echoPromptGet: () => getPromptBundle(cfg.libraryPath),
    echoPromptSaveBase: (content: string) => { saveBasePrompt(cfg.libraryPath, content); return getPromptBundle(cfg.libraryPath) },
    echoPromptResetBase: () => { resetBasePrompt(cfg.libraryPath); return getPromptBundle(cfg.libraryPath) },
    echoPromptPreview: (sessionId?: string) => {
      const lib = cfg.libraryPath
      const allAgents = listAgents(lib)
      const agent = allAgents.find(a => a.id === sessionId) || allAgents.find(a => a.isMain) || allAgents[0]
      const systemPrompt = agent
        ? buildAgentDeveloperInstructions(lib, agent, { scope: agent.isMain ? 'room' : 'private', allAgents })
        : ''
      const messages = [
        { role: 'system' as const, content: systemPrompt },
        { role: 'user' as const, content: '（预览示例）请帮我整理最近一段录音的结论与待办。' },
      ]
      return { systemPrompt, messages, estimatedTokens: Math.round(systemPrompt.length / 1.5) }
    },
    echoToolsList: () => getTeamEchoToolDescriptors(readEchoSettings(cfg.libraryPath).disabledTools),
    echoSettingsGet: () => readEchoSettings(cfg.libraryPath),
    echoSettingsSave: (partial: Partial<EchoSettings>) => saveEchoSettings(cfg.libraryPath, partial),
    echoBriefingSyncStatus: () => getBriefingSyncService(cfg.libraryPath).getStatus(),
    echoBriefingSyncNow: async () => {
      const r = await getBriefingSyncService(cfg.libraryPath).runSync({
        trigger: 'manual', refreshRemote: true,
        emitAgent: readEchoSettings(cfg.libraryPath).briefingDailyTriggerEnabled !== false,
      })
      return {
        batchId: r.batchId, changeCount: r.changeCount, summaryUpdated: r.summaryUpdated,
        baseline: r.baseline, ...(r.error ? { error: r.error } : {}),
      }
    },
    echoBriefingChanges: (a?: { sinceSeq?: number; batchId?: string; itemId?: string; limit?: number; order?: 'asc' | 'desc' }) =>
      listBriefingChanges(cfg.libraryPath, a ?? {}),
    echoBriefingDiff: (a: { eventIds?: string[]; itemId?: string; maxChars?: number }) =>
      getBriefingDiff(cfg.libraryPath, a ?? {}),
    echoLlmOptions: () => {
      const state = getCurrentState()
      const configs = state.llmConfigs ?? []
      return { activeId: state.activeLlmConfigId ?? configs[0]?.id ?? '', options: configs.map(c => ({ id: c.id, label: llmConfigLabel(c, configs), model: c.model, models: c.models ?? [] })) }
    },
    echoModelCatalog: async (opts?: { refresh?: boolean }) => {
      const state = getCurrentState()
      const configs = state.llmConfigs ?? []
      const actions = createLlmConfigActions(cfg, { getState: getCurrentState, patch: patchState })
      return getEchoModelCatalog({
        libraryPath: cfg.libraryPath,
        configs,
        activeConfigId: state.activeLlmConfigId ?? configs[0]?.id ?? '',
        labelOf: c => llmConfigLabel(c, configs),
        refresh: Boolean(opts?.refresh),
        onModelsDiscovered: (id, ids) => { actions.saveModels(id, ids) },
      })
    },
    echoAsrSettingsGet: async () => {
      const s = readEchoSettings(cfg.libraryPath)
      return {
        provider: s.asrProvider, baseUrl: s.asrBaseUrl, model: s.asrModel,
        volcMode: s.volcMode || 'ark', volcResourceId: s.volcResourceId || 'volc.seedasr.auc', volcAppId: s.volcAppId || '',
        dashscopeWorkspaceId: s.dashscopeWorkspaceId || '', audioModel: s.audioModel || DASHSCOPE_DEFAULT_AUDIO_MODEL,
        audioInsightEnabled: s.audioInsightEnabled !== false, configured: await hasAsrApiKey(),
      }
    },
    echoAsrSettingsSave: async (a: { provider?: EchoAsrProvider; baseUrl?: string; model?: string; volcMode?: 'ark' | 'openspeech'; volcResourceId?: string; volcAppId?: string; apiKey?: string; dashscopeWorkspaceId?: string; audioModel?: string; audioInsightEnabled?: boolean }) => {
      if (a.apiKey && a.apiKey.trim()) await setAsrApiKey(a.apiKey.trim())
      saveEchoSettings(cfg.libraryPath, {
        ...(a.provider ? { asrProvider: a.provider } : {}),
        ...(typeof a.baseUrl === 'string' && a.baseUrl.trim() ? { asrBaseUrl: a.baseUrl.trim().replace(/\/+$/, '') } : {}),
        ...(typeof a.model === 'string' && a.model.trim() ? { asrModel: a.model.trim() } : {}),
        ...(a.volcMode ? { volcMode: a.volcMode } : {}),
        ...(typeof a.volcResourceId === 'string' && a.volcResourceId.trim() ? { volcResourceId: a.volcResourceId.trim() } : {}),
        ...(typeof a.volcAppId === 'string' ? { volcAppId: a.volcAppId.trim() } : {}),
        ...(typeof a.dashscopeWorkspaceId === 'string' ? { dashscopeWorkspaceId: a.dashscopeWorkspaceId.trim() } : {}),
        ...(typeof a.audioModel === 'string' && a.audioModel.trim() ? { audioModel: a.audioModel.trim() } : {}),
        ...(typeof a.audioInsightEnabled === 'boolean' ? { audioInsightEnabled: a.audioInsightEnabled } : {}),
      })
      return handlers.echoAsrSettingsGet()
    },
    echoAsrTest: async (override?: { provider?: EchoAsrProvider; baseUrl?: string; model?: string; apiKey?: string; dashscopeWorkspaceId?: string }) => {
      const validProviders: EchoAsrProvider[] = ['local', 'openai-compatible', 'volcengine', 'dashscope']
      if (override?.provider !== undefined && !validProviders.includes(override.provider)) {
        return { ok: false, message: '不支持的语音识别通道' }
      }
      const lib = cfg.libraryPath
      ensureEchoWorkspace(lib)
      const base = readEchoSettings(lib)
      const hasExplicitBaseUrl = typeof override?.baseUrl === 'string'
      const hasExplicitWs = Boolean(override && Object.prototype.hasOwnProperty.call(override, 'dashscopeWorkspaceId'))
      const s = {
        ...base,
        ...(override?.provider ? { asrProvider: override.provider } : {}),
        ...(hasExplicitBaseUrl ? { asrBaseUrl: String(override.baseUrl).trim().replace(/\/+$/, '') } : {}),
        ...(typeof override?.model === 'string' ? { asrModel: override.model.trim() } : {}),
        ...(hasExplicitWs ? { dashscopeWorkspaceId: String(override?.dashscopeWorkspaceId || '').trim() } : {}),
      }
      if (s.asrProvider === 'local') {
        return selfCheckLocalAsr()
      }
      const effKey = override?.apiKey?.trim() ? override.apiKey.trim() : (s.asrProvider === base.asrProvider ? await getAsrApiKey() : '')
      if (s.asrProvider === 'dashscope') {
        const key = effKey
        if (!key) return { ok: false, message: s.asrProvider !== base.asrProvider && !override?.apiKey?.trim() ? '当前通道尚未保存 Key，请先输入 API Key 再测试' : '请先输入阿里云百炼 API Key' }
        return probeDashScopeApiKey({
          apiKey: key,
          model: s.asrModel || DASHSCOPE_DEFAULT_ASR_MODEL,
          baseUrl: s.asrBaseUrl || undefined,
          workspaceId: (!hasExplicitBaseUrl || hasExplicitWs) ? (s.dashscopeWorkspaceId || undefined) : undefined,
        })
      }
      if (s.asrProvider === 'volcengine') {
        if (s.volcMode === 'openspeech') {
          if (s.volcAppId) {
            // 旧版凭据格式静态检查
            const keyOld = effKey
            if (!keyOld) return { ok: false, message: '请先输入 AccessToken 作为 API Key' }
            return override ? { ok: true, message: '当前参数静态检查通过（未保存，未做真实转写）' } : { ok: true, message: '已保存旧版 AppID + AccessKey 配置（完整转写需公网音频 URL）' }
          }
          const k = effKey
          if (!k) return { ok: false, message: '请先输入 APP Key' }
          return override ? { ok: true, message: '当前参数静态检查通过（未保存，未做真实转写）' } : { ok: true, message: '已保存新版 APP Key（完整转写需公网音频 URL，可在方舟模式直接测试本地文件）' }
        }
      }
      const key = effKey
      if (!key) return { ok: false, message: s.asrProvider !== base.asrProvider && !override?.apiKey?.trim() ? '当前通道尚未保存 Key，请先输入 API Key 再测试' : '请先输入 ASR API Key' }
      if (s.asrProvider !== 'volcengine' && !s.asrBaseUrl) return { ok: false, message: '请填写接口 Base URL 后再测试' }
      const wavPath = assertInsideEchoDir(lib, path.join(getEchoDir(lib), 'audio', `_asr_probe_${Date.now()}.wav`))
      try {
        fs.writeFileSync(wavPath, makeTestWavBuffer())
        if (s.asrProvider === 'volcengine') {
          const mp3Path = wavPath.replace(/\.wav$/, '.mp3')
          try {
            await convertAudioToMp3(wavPath, mp3Path, new AbortController().signal)
            await transcribeVolcArk({ filePath: mp3Path, apiKey: key, model: s.asrModel || 'doubao-seed-2-2-turbo-261215', ...(s.asrBaseUrl.includes('volces.com') ? { baseUrl: s.asrBaseUrl } : {}), signal: new AbortController().signal, splitFn: async () => [{ path: mp3Path, format: 'mp3' }] })
          } finally { try { if (fs.existsSync(mp3Path)) fs.unlinkSync(mp3Path) } catch { /* ignore */ } }
        } else {
          await transcribeWithProvider({ filePath: wavPath, baseUrl: s.asrBaseUrl, model: s.asrModel, apiKey: key, signal: new AbortController().signal })
        }
        return { ok: true, message: 'ASR 端点与密钥鉴权连接成功（测试音频已发送）' }
      } catch (err) {
        return { ok: false, message: (err as Error)?.message || 'ASR 测试失败' }
      } finally {
        try { if (fs.existsSync(wavPath)) fs.unlinkSync(wavPath) } catch { /* ignore */ }
      }
    },
    echoGetAudioInsights: (materialId: string) => readAudioInsights(cfg.libraryPath, materialId),
    echoGenerateAudioInsights: async (materialId: string) => {
      const lib = cfg.libraryPath
      ensureEchoWorkspace(lib)
      const s = readEchoSettings(lib)
      if (s.asrProvider !== 'dashscope') throw new Error('请先切换到「阿里云百炼」语音通道并保存百炼 API Key')
      const key = await getAsrApiKey()
      if (!key) throw new Error('未配置阿里云百炼 API Key')
      const e = getEngine()
      const material = e.listMaterials().find(m => m.id === materialId)
      if (!material) throw new Error(`素材不存在：${materialId}`)
      const transcript = e.getTranscript(materialId)
      e.updateMaterialMeta(materialId, { audioInsightsStatus: 'pending', audioInsightsError: undefined })
      try {
        const report = await generateAndStoreAudioInsights({
          libraryPath: lib, material, transcript, apiKey: key,
          model: s.audioModel || DASHSCOPE_DEFAULT_AUDIO_MODEL,
          baseUrl: s.asrBaseUrl, workspaceId: s.dashscopeWorkspaceId || undefined,
        })
        e.updateMaterialMeta(materialId, { audioInsightsStatus: 'ready', audioInsightsError: undefined })
        return report
      } catch (err) {
        e.updateMaterialMeta(materialId, { audioInsightsStatus: 'failed', audioInsightsError: (err as Error)?.message || '生成失败' })
        throw err
      }
    },
    echoListenAudioSegment: async (a: EchoListenAudioSegmentArgs) => {
      const lib = cfg.libraryPath
      ensureEchoWorkspace(lib)
      const s = readEchoSettings(lib)
      if (s.asrProvider !== 'dashscope') throw new Error('按需复听当前走百炼语音理解模型，请先将语音识别切换为「阿里云百炼」并保存 Key')
      const key = await getAsrApiKey()
      if (!key) throw new Error('未配置阿里云百炼 API Key')
      const e = getEngine()
      const material = e.listMaterials().find(m => m.id === a?.materialId)
      if (!material) throw new Error(`素材不存在：${a?.materialId}`)
      return runListenOnMaterial({
        libraryPath: lib, material, transcript: e.getTranscript(material.id),
        startSec: Number(a?.startSec), endSec: Number(a?.endSec), question: a?.question,
        apiKey: key, model: s.audioModel || DASHSCOPE_DEFAULT_AUDIO_MODEL,
        baseUrl: s.asrBaseUrl, workspaceId: s.dashscopeWorkspaceId || undefined,
      })
    },
    echoLocalAsrStatus: () => getLocalAsrStatus(),
    echoLocalAsrPrepare: () => prepareLocalAsrModel({ appPath: process.cwd() }),
    echoTeamSnapshot: () => team().getSnapshot(),
    echoTeamUpsertAgent: (a: Partial<import('@shared/echo').EchoAgentProfile> & { name: string }) => team().upsertAgent(a),
    echoTeamDeleteAgent: (a: { agentId: string }) => team().removeAgent(String(a?.agentId || '')),
    echoTeamSend: (a: { target: string; text: string; mentionAgentIds?: string[]; materialId?: string; contextRefs?: string[] }) => team().sendUserMessage(a),
    echoTeamStop: (a: { target: string }) => { team().stop(a.target); return { ok: true } },
    echoTeamApprovalRespond: (a: { callId: string; decision?: string; answer?: string }) => team().respondApproval(a.callId, a),
    echoTeamListArtifacts: (a: { agentId: string }) => team().listArtifacts(a.agentId),
    echoTeamReadFile: (a: { agentId: string; subdir: 'artifacts' | 'memory' | 'root'; name: string }) => ({ content: readAgentSpaceFile(cfg.libraryPath, a.agentId, a.subdir, a.name) }),
    echoTeamOpenDir: async (a: { agentId: string; subdir: 'workspace' | 'artifacts' | 'memory' }) => {
      const p = getAgentPaths(cfg.libraryPath, a.agentId)
      const dir = a.subdir === 'workspace' ? p.workspaceDir : a.subdir === 'artifacts' ? p.artifactsDir : p.memoryDir
      fs.mkdirSync(dir, { recursive: true })
      await shell.openPath(dir)
    },
    echoTeamCodexStatus: () => team().codexStatus(),
    echoTeamModels: () => team().listModels(),
    echoLocalSearch: (a: { query: string; sources?: EchoLocalSearchSource[]; includeSubagents?: boolean; limit?: number; refresh?: boolean }) => localSearch.search(a),
    echoLocalSearchPreview: (a: { filePath: string; source: EchoLocalSearchSource; query?: string }) => localSearch.preview(a.filePath, a.source, a.query),
    echoLocalSearchReindex: async () => { await localSearch.ensureIndexed(true); return { ok: true } },
    echoHealthCheck: async () => {
      const lib = cfg.libraryPath
      const items = [] as { key: string; label: string; ok: boolean; detail: string }[]
      try {
        ensureEchoWorkspace(lib)
        const probe = assertInsideEchoDir(lib, path.join(getEchoDir(lib), 'index', '.health-probe'))
        fs.writeFileSync(probe, 'ok')
        fs.unlinkSync(probe)
        items.push({ key: 'dir', label: '专属目录可写', ok: true, detail: getEchoDir(lib) })
      } catch (e) { items.push({ key: 'dir', label: '专属目录可写', ok: false, detail: (e as Error).message }) }
      const sHealth = readEchoSettings(lib)
      if (sHealth.asrProvider === 'local') {
        const local = getLocalAsrStatus()
        items.push({ key: 'local-asr', label: '本地离线语音识别', ok: local.ready, detail: local.detail })
      } else {
        const ffmpeg = defaultFindFfmpeg()
        items.push({ key: 'ffmpeg', label: 'ffmpeg 转码工具', ok: Boolean(ffmpeg), detail: ffmpeg || '未找到 ffmpeg（可在 PATH 或 FFMPEG_PATH 配置）' })
        const asrKey = await hasAsrApiKey()
        items.push({ key: 'asr', label: 'ASR 密钥配置', ok: asrKey, detail: asrKey ? '已配置加密 Key' : '未配置 Key（可在设置中切换本地离线转写）' })
      }
      const st = await team().codexStatus()
      items.push({ key: 'llm', label: '本机 Codex harness 连接', ok: st.installed, detail: st.installed ? `Codex app-server 正常（${st.resolvedCommand}），Echo 独立环境就绪` : `未检测到可用的 Codex CLI（检查 Codex 命令路径配置或终端安装 codex）` })
      return items
    },
  }

  const toChannel = (methodName: string) => 'echo:' + methodName.slice(4).replace(/[A-Z]/g, m => '-' + m.toLowerCase()).replace(/^-/, '')
  for (const [name, fn] of Object.entries(handlers)) {
    ipcMain.handle(toChannel(name), (_event, ...args) => (fn as (...a: unknown[]) => unknown)(...args))
  }


}

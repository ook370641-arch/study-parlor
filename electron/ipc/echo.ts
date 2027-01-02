import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { dialog, shell, BrowserWindow } from 'electron'
import type { AppConfig } from '../env'
import { ipcMain } from 'electron'
import type { EchoSession, EchoSettings, EchoEventCard, EchoTodo } from '@shared/echo'
import { DASHSCOPE_DEFAULT_ASR_MODEL, DASHSCOPE_DEFAULT_AUDIO_MODEL, type EchoAsrProvider, type EchoListenAudioSegmentArgs } from '../../src/types/echo'
import {
  ensureEchoWorkspace, ensureEchoDirs, computeEchoWorkspaceInfo, getEchoDir, readEchoSettings, saveEchoSettings, assertInsideEchoDir, readJsonSafe,
} from '../lib/echo/storage'
import { IngestEngine } from '../lib/echo/ingest'
import { scanRecordingDirectory } from '../lib/echo/scan-directory'
import { convertAudioToMp3, splitAudioForAsr, defaultFindFfmpeg } from '../lib/echo/asr'
import { transcribeDashScopeFile, probeDashScopeApiKey, buildDashScopeExtraParameters } from '../lib/echo/asr-dashscope'
import { transcribeLocalOffline, getLocalAsrStatus, selfCheckLocalAsr, prepareLocalAsrModel } from '../lib/echo/local-sherpa-asr'
import { readAudioInsights, generateAndStoreAudioInsights, runListenOnMaterial } from '../lib/echo/audio-service'
import { findOriginalAudioPath } from '../lib/echo/recording-store'
import { audioMimeType } from '../../src/lib/echo-recording'
import { getTeamEngine, closeTeamEngine } from '../lib/echo/team/team-engine'
import { startEchoDemo, stopEchoDemo, getActiveDemoSandboxLibRoot, isEchoDemoClosing, ECHO_DEMO_CLOSING_MESSAGE } from '../lib/echo/demo-sandbox'
import { listOwnerFacts, setOwnerFactStatus, deleteOwnerFact } from '../lib/echo/owner-facts'
import { listPeople, upsertPeople, removePeople } from '../lib/echo/people-store'
import { loadProfile } from '../lib/library-data'
import { listRecordingSpeakers } from '../lib/echo/person-rename'
import { clearEchoWorkspaceData } from '../lib/echo/reset-data'
import {
  beginEchoReset, endEchoReset, isEchoResetting, shouldSuppressEchoAgentEvent,
  getEchoResetEpoch, ECHO_RESET_BUSY_MESSAGE,
} from '../lib/echo/reset-state'
import { readAgentSpaceFile } from '../lib/echo/team/team-storage'
import { listWorkspaceTree, resolveReadableFilePath } from '../lib/echo/team/workspace-tree'
import { getAgentPaths } from '../lib/echo/team/paths'
import { LocalSearchService } from '../lib/echo/local-search/service'
import type { EchoLocalSearchSource, RecordingScanReport } from '../../src/types/echo'
import { sanitizeAgentHistory } from '../../src/lib/echo-context'
import { resolveEchoCreds } from '../lib/echo/creds'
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
import { setAsrApiKey, getAsrApiKey, getAsrApiKeyDetailed, hasAsrApiKey } from '../lib/credentials'
import { getCurrentState, patchState } from './state'
import {
  assertOnboardingCompleted, isEchoOnboardingCompleted, getEchoOnboardingSnapshot,
  applyOnboardingUpdate, onEchoOnboardingChanged, ECHO_AVATAR_BUILTIN_IDS,
} from '../lib/echo/onboarding'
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
const onboardingBridgeCleanup = new Map<string, () => void>()

export function registerEchoIpc(cfg: AppConfig, getMainWindow: () => BrowserWindow | null, deps?: { listPeople?: (lib: string) => Array<{ name?: string }> }): void {
  const send = (channel: string, payload: unknown) => {
    const win = getMainWindow()
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
  }
  // 广播卡片/待办/老板事实变更给所有窗口（测试 mock 无 BrowserWindow 静态方法时回退主窗口 send）
  const broadcastOrganized = (payload: { cardId?: string; recordingId?: string }) => {
    const wins: BrowserWindow[] | undefined = BrowserWindow && typeof BrowserWindow.getAllWindows === 'function' ? BrowserWindow.getAllWindows() : undefined
    if (wins && wins.length) {
      for (const w of wins) if (!w.isDestroyed()) w.webContents.send('echo:organized-changed', payload)
    } else {
      send('echo:organized-changed', payload)
    }
  }
  const forceRerunIds = new Set<string>()
  const engines = new Map<string, IngestEngine>()
  // demo 沙盒期间有效学习库根指向沙盒目录；引擎缓存按有效根区分，正式引擎实例与 demo 引擎实例互不共用内存。
  const effectiveLibRoot = () => getActiveDemoSandboxLibRoot() || cfg.libraryPath
  const getEngine = (): IngestEngine => {
    const lib = effectiveLibRoot()
    let e = engines.get(lib)
    if (!e) {
      e = new IngestEngine({
        libraryPath: lib,
        resolveAsrProvider: () => readEchoSettings(lib).asrProvider,
        resolveScanDir: () => readEchoSettings(lib).recordingScanDir || '',
        convert: (src, dst, signal, asrProvider) => {
          if ((asrProvider ?? readEchoSettings(lib).asrProvider) === 'local') return Promise.resolve(src)
          return convertAudioToMp3(src, dst, signal)
        },
        transcribe: async (filePath, signal, onProgress, asrProvider, extra?: { resumeTaskId?: string; onTaskSubmitted?: (taskId: string) => void }) => {
          const s = readEchoSettings(lib)
          const provider = asrProvider ?? s.asrProvider
          if (provider === 'local') {
            return transcribeLocalOffline({ filePath, signal, onProgress })
          }
          if (provider === 'dashscope') {
            const dInfo = await getAsrApiKeyDetailed()
            if (!dInfo.key) throw new Error(dInfo.message || '未配置阿里云百炼 API Key：请到 设置 → 点亮灯火 语音识别卡片填写并保存 API Key')
            const sc = s.asrSpeakerCount
            // 官方文档 https://help.aliyun.com/zh/model-studio/qwen-audio-asr-filetrans-http-api ：
            // parameters.vocabulary_id 为预编译热词词表 ID；input.context 为上下文增强消息数组（单条 user 文本上限 400 字符）。不传任何 language 参数。
            const ctxText = s.asrContextText?.trim()
            const people = deps?.listPeople ? deps.listPeople(lib) : listPeople(lib)
            const extraParameters = buildDashScopeExtraParameters({ ...s, asrProvider: provider }, people, loadProfile(lib).aliases || [])
            return transcribeDashScopeFile({
              filePath, apiKey: dInfo.key, model: s.asrModel || DASHSCOPE_DEFAULT_ASR_MODEL,
              baseUrl: s.asrBaseUrl, workspaceId: s.dashscopeWorkspaceId || undefined, signal, onProgress,
              ...(typeof sc === 'number' && sc >= 2 && sc <= 20 ? { speakerCount: Math.floor(sc) } : {}),
              ...(Object.keys(extraParameters).length ? { extraParameters } : {}),
              ...(ctxText ? { extraInput: { context: [{ role: 'user', content: [{ type: 'input_text', text: ctxText.slice(0, 400) }] }] } } : {}),
              ...(extra?.resumeTaskId ? { taskId: extra.resumeTaskId } : {}),
              ...(extra?.onTaskSubmitted ? { onTaskSubmitted: extra.onTaskSubmitted } : {}),
            })
          }
          throw new Error(`不支持的语音识别通道：${provider}（仅支持本地离线或阿里云百炼）`)
        },
        audioLimits: (asrProvider) => {
          const provider = asrProvider ?? readEchoSettings(lib).asrProvider
          if (provider === 'local') {
            return { maxInputBytes: 2 * 1024 * 1024 * 1024, splitLongAudio: false, stepTimeoutMs: 0, convertTimeoutMs: 600_000 }
          }
          return { maxInputBytes: 2 * 1024 * 1024 * 1024, splitLongAudio: false, stepTimeoutMs: 0, convertTimeoutMs: 600_000 }
        },
        splitAsr: (mp3Path: string, signal: AbortSignal) => splitAudioForAsr(mp3Path, signal),
        afterTranscript: async (material, transcript, signal) => {
          const epochAtStart = getEchoResetEpoch()
          const s = readEchoSettings(lib)
          if ((material.asrProvider || s.asrProvider) !== 'dashscope' || s.audioInsightEnabled === false) return
          const key = await getAsrApiKey()
          if (!key) return
          const e = getEngine()
          e.updateMaterialMeta(material.id, { audioInsightsStatus: 'pending', audioInsightsError: undefined })
          try {
            await generateAndStoreAudioInsights({
              libraryPath: lib, material, transcript, apiKey: key,
              model: s.audioModel || DASHSCOPE_DEFAULT_AUDIO_MODEL,
              baseUrl: s.asrBaseUrl, workspaceId: s.dashscopeWorkspaceId || undefined, signal,
              expectedEpoch: epochAtStart,
            })
            if (epochAtStart === getEchoResetEpoch()) {
              e.updateMaterialMeta(material.id, { audioInsightsStatus: 'ready', audioInsightsError: undefined })
            }
          } catch (err) {
            if (epochAtStart === getEchoResetEpoch()) {
              e.updateMaterialMeta(material.id, { audioInsightsStatus: 'failed', audioInsightsError: signal.aborted ? '听感报告生成超时或已中止' : ((err as Error)?.message || '声学洞察报告生成失败') })
            }
          }
        },
        summarize: async (text) => {
          const creds = credsForLibrary(lib, readEchoSettings(lib))
          const raw = await chatNonStream({ ...creds, libraryPath: lib }, {
            messages: [
              { role: 'system', content: '你是录音概览整理助手。只输出一个 JSON 对象，不要任何其他文字或代码围栏。字段：title（准确概括录音主题的简短标题）、summary（一段简洁自然的场景与主题概要，以约 100–200 字的自然长度说清这是什么场合或对话场景、围绕什么主题、核心结论或值得注意的分歧；输入行带「说话人N：」标签时可利用说话人线索，不要写成生硬的标签清单）、tags（几个贴切的中文标签组成的数组）。' },
              { role: 'user', content: text },
            ],
            temperature: 0.2,
          })
          return parseSummaryJson(raw)
        },
        emit: list => send('echo:materials-progress', list),
        onMaterialReady: async (material, _transcript, opts?: { forceNewEventId?: boolean }) => {
          if (readEchoSettings(lib).recordingEventTriggerEnabled === false) return false
          const isForceRerun = opts?.forceNewEventId === true || forceRerunIds.delete(material.id)
          const res = await dispatchBriefingAgentEvent(lib, {
            eventId: isForceRerun ? `recording:${material.id}:rerun:${Date.now()}:${Math.random().toString(36).slice(2, 6)}` : `recording:${material.id}`,
            type: 'recording.ready',
            title: isForceRerun ? `重新解析：《${material.title}》` : `录音转写就绪：《${material.title}》`,
            summary: material.summary || '录音转写已完成，可读取原文做进一步研判。',
            occurredAt: material.agentEventAt || new Date().toISOString(),
            materialId: material.id,
          }) as { ok?: boolean; skipped?: string } | undefined
          if (res && res.ok === false && !res.skipped) throw new Error('录音主动事件投递失败')
          if (res?.skipped) return false
          return true
        },
      })
      engines.set(lib, e)
      try { e.recoverInterruptedJobs() } catch { /* 启动恢复失败不影响引擎使用 */ }
    }
    return e
  }

  // 录音扫描目录定时器（single-flight 防重叠）
  let scanTimer: ReturnType<typeof setInterval> | null = null
  let scanRunning = false
  const emptyScanReport = (error: string): RecordingScanReport => ({ ok: false, error, found: 0, ingested: 0, moved: 0, skipped: 0, failed: [] })
  const runScanNow = async (): Promise<RecordingScanReport> => {
    if (scanRunning) return emptyScanReport('上一次扫描尚未完成，请稍候')
    if (isEchoResetting()) return emptyScanReport(ECHO_RESET_BUSY_MESSAGE)
    if (!isEchoOnboardingCompleted(effectiveLibRoot())) return { ...emptyScanReport('请完成 onboarding 后导入'), code: 'ONBOARDING_REQUIRED' }
    const s = readEchoSettings(cfg.libraryPath)
    if (!s.recordingScanDir?.trim()) return emptyScanReport('未设置录音扫描目录，请先选择录音保存文件夹')
    scanRunning = true
    try {
      return await scanRecordingDirectory(getEngine(), { libraryPath: cfg.libraryPath, scanDir: s.recordingScanDir })
    } finally {
      scanRunning = false
    }
  }
  const stopScanTimer = () => {
    if (scanTimer) { clearInterval(scanTimer); scanTimer = null }
  }
  const refreshScanTimer = () => {
    stopScanTimer()
    const s = readEchoSettings(cfg.libraryPath)
    if (s.recordingScanAutoEnabled === true && s.recordingScanDir?.trim() && isEchoOnboardingCompleted(effectiveLibRoot())) {
      scanTimer = setInterval(() => { void runScanNow().catch(() => {}) }, 15_000)
      scanTimer.unref?.()
    }
  }
  try { refreshScanTimer() } catch { /* 设置读取异常时仅不启用定时器 */ }

  const activeTurns = new Map<string, AbortController>()
  const deletedIds = new Set<string>()
  const localSearch = new LocalSearchService()
  const emitTeam = (e: unknown) => send('echo:team-event', e)
  const team = () => {
    if (isEchoResetting()) throw new Error(ECHO_RESET_BUSY_MESSAGE)
    return getTeamEngine(effectiveLibRoot(), emitTeam, { onOrganizedChanged: broadcastOrganized, onMaterialsChanged: list => { const wins = BrowserWindow && typeof BrowserWindow.getAllWindows === 'function' ? BrowserWindow.getAllWindows() : []; if (wins.length) { for (const w of wins) if (!w.isDestroyed()) w.webContents.send('echo:materials-progress', list) } else { send('echo:materials-progress', list) } } })
  }
  onboardingBridgeCleanup.get(cfg.libraryPath)?.()
  onboardingBridgeCleanup.set(cfg.libraryPath, onEchoOnboardingChanged((snapshot, changedLib) => {
    if (changedLib !== effectiveLibRoot() && changedLib !== cfg.libraryPath) return
    const wins: BrowserWindow[] | undefined = BrowserWindow && typeof BrowserWindow.getAllWindows === 'function' ? BrowserWindow.getAllWindows() : undefined
    if (wins && wins.length) {
      for (const w of wins) if (!w.isDestroyed()) w.webContents.send('echo:onboarding-changed', snapshot)
    } else {
      send('echo:onboarding-changed', snapshot)
    }
    emitTeam({ type: 'agents', agents: listAgents(effectiveLibRoot()) })
    try { refreshScanTimer() } catch { /* ignore */ }
  }))
  configureBriefingSyncRuntime({
    libraryPath: cfg.libraryPath,
    emitAgentEvent: ev => shouldSuppressEchoAgentEvent()
      ? Promise.resolve({ ok: false, skipped: 'reset' })
      : team().emitAgentEvent(ev),
    emitBackfill: articles => send('anthropic:backfill', { articles }),
  })
  const deferredBootTimer = setTimeout(() => {
    void (async () => {
      try { getEngine() } catch (err) { console.warn('[echo] 后台初始化录音引擎失败', err) }
      await new Promise<void>(resolve => setImmediate(resolve))
      try { team().resumePendingEvents() } catch (err) { console.warn('[echo] 后台恢复团队事件失败', err) }
    })()
  }, 0)
  deferredBootTimer.unref?.()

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

  const organizeRecording = async (input: unknown, forceAsrArg?: unknown): Promise<{ ok: boolean; error?: string }> => {
    const obj = input && typeof input === 'object' ? input as { materialId?: unknown; forceAsr?: unknown } : undefined
    const materialId = String(typeof input === 'string' ? input : (obj?.materialId ?? '')).trim()
    const forceAsr = Boolean(forceAsrArg ?? obj?.forceAsr)
    if (!materialId) return { ok: false, error: '缺少 materialId' }
    if (isEchoResetting()) return { ok: false, error: ECHO_RESET_BUSY_MESSAGE }
    if (forceAsr) {
      try { assertOnboardingCompleted(effectiveLibRoot()) } catch (e) { return { ok: false, error: (e as Error)?.message || '请完成 onboarding 后导入' } }
    }
    try {
      if (forceAsr) {
        // 强制重新转写：清掉 asrTask 与 agentEventAt 走 ASR，完成后由 onMaterialReady 以唯一 rerun eventId 触发解析
        forceRerunIds.add(materialId)
        try { getEngine().retry(materialId) } catch (e) {
          forceRerunIds.delete(materialId)
          return { ok: false, error: (e as Error)?.message || '重新转写排队失败' }
        }
        return { ok: true }
      }
      // 默认复用已有 transcript.json，直接发主助理重新解析事件（全文进 prompt + 新 guide）
      return await team().organizeMaterialRerun(materialId)
    } catch (e) {
      return { ok: false, error: (e as Error)?.message || String(e) }
    }
  }

  const teardownActiveDemoRuntime = async () => {
    for (const [, ctl] of activeTurns) ctl.abort()
    activeTurns.clear()
    const lib = effectiveLibRoot()
    const e = engines.get(lib)
    if (e) {
      engines.delete(lib)
      e.cancelAll({ keepMaterials: true })
      await Promise.race([e.waitForIdle(), new Promise<void>(resolve => setTimeout(resolve, 3000))])
    }
    await closeTeamEngine(lib)
  }

  const handlers: Record<string, (...args: never[]) => unknown> = {
    echoWorkspaceInfo: async () => computeEchoWorkspaceInfo(cfg.libraryPath),
    echoOnboardingGet: () => getEchoOnboardingSnapshot(effectiveLibRoot()),
    echoConfirmOnboardingAvatar: (avatarId: unknown) => {
      const id = typeof avatarId === 'string' ? avatarId.trim() : ''
      if (!id || !(ECHO_AVATAR_BUILTIN_IDS as readonly string[]).includes(id)) {
        return { ok: false, error: '请从内置 8 款玩偶中选择头像形象' }
      }
      const updated = applyOnboardingUpdate(effectiveLibRoot(), { avatarId: id })
      if (!updated.ok) return { ok: false, error: updated.error || '头像保存失败' }
      const snapshot = {
        state: updated.state, userName: updated.userName, assistantName: updated.assistantName,
        avatarId: updated.avatarId, ...(updated.avatarPath ? { avatarPath: updated.avatarPath } : {}),
      }
      return { ok: true, snapshot }
    },
    echoEnsureOnboardingOpening: () => isEchoResetting() ? { ok: false, created: false } : team().ensureOnboardingOpening(),
    echoUploadAssistantAvatar: async () => {
      const opts = { title: '选择助手头像图片', properties: ['openFile'] as ('openFile')[], filters: [{ name: '图片文件', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }] }
      const win = getMainWindow()
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true }
      const updated = applyOnboardingUpdate(effectiveLibRoot(), { avatarPath: res.filePaths[0] })
      if (!updated.ok) return { ok: false, error: updated.error || '头像保存失败' }
      return { ok: true, snapshot: { state: updated.state, userName: updated.userName, assistantName: updated.assistantName, avatarId: updated.avatarId, ...(updated.avatarPath ? { avatarPath: updated.avatarPath } : {}) } }
    },
    echoStartDemo: async () => {
      stopScanTimer()
      // 首次进入时关闭缓存的正式 Team 引擎（close 内部先把未落盘房间项 flush 回真实根再封死回调），
      // 防止正式引擎在 demo 期间向重定向后的 getEchoDir 继续写消息；demo 结束后重新从真实盘懒加载。
      return startEchoDemo({
        realLibraryPath: cfg.libraryPath,
        onBeforeStart: async () => {
          for (const [, ctl] of activeTurns) ctl.abort()
          activeTurns.clear()
          await closeTeamEngine(cfg.libraryPath)
        },
        teardownDemoRuntime: teardownActiveDemoRuntime,
      })
    },
    echoStopDemo: async () => {
      const r = await stopEchoDemo({
        teardownRuntime: teardownActiveDemoRuntime,
      })
      try { refreshScanTimer() } catch { /* ignore */ }
      return r
    },
    echoResetData: async (modeArg?: unknown) => {
      const mode: 'all' | 'analysis-only' = modeArg === 'analysis-only' ? 'analysis-only' : 'all'
      const lib = cfg.libraryPath
      beginEchoReset()
      stopScanTimer()
      try {
        // 先中止旧式录音会话请求与转写队列，等待在途任务退出后再删文件
        for (const [, ctl] of activeTurns) ctl.abort()
        activeTurns.clear()
        const engine = getEngine()
        engine.cancelAll({ keepMaterials: mode === 'analysis-only' })
        await Promise.race([
          engine.waitForIdle(),
          new Promise<void>(resolve => setTimeout(resolve, 8000)),
        ])
        // 关闭并移除 Team 引擎缓存（close 内部中止活跃 turn、取消审批并封死旧实例 emit/落盘）
        await closeTeamEngine(lib)
        const summary = clearEchoWorkspaceData(lib, { mode })
        if (mode === 'analysis-only') {
          send('echo:materials-progress', getEngine().listMaterials())
          const agents = listAgents(lib)
          emitTeam({ type: 'agents', agents })
          broadcastOrganized({})
          return summary
        }
        send('echo:materials-progress', [])
        // 立即重建纯默认主助理并广播 agents 更新
        const agents = listAgents(lib)
        emitTeam({ type: 'agents', agents })
        return summary
      } finally {
        endEchoReset()
        try { refreshScanTimer() } catch { /* ignore */ }
      }
    },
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
      assertOnboardingCompleted(effectiveLibRoot())
      if (isEchoResetting()) throw new Error(ECHO_RESET_BUSY_MESSAGE)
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
      return {
        materialIds: Array.from(new Set(report.added.map(m => m.id))),
        ...(report.reusedMaterialIds?.length ? { reusedMaterialIds: report.reusedMaterialIds } : {}),
        ...(report.failed.length ? { failed: report.failed } : {}),
      }
    },
    echoIngestPaths: (paths: string[]) => {
      assertOnboardingCompleted(effectiveLibRoot())
      if (isEchoResetting()) throw new Error(ECHO_RESET_BUSY_MESSAGE)
      const report = getEngine().enqueuePathsWithReport(Array.isArray(paths) ? paths : [], 'drop')
      return {
        materialIds: Array.from(new Set(report.added.map(m => m.id))),
        ...(report.reusedMaterialIds?.length ? { reusedMaterialIds: report.reusedMaterialIds } : {}),
        ...(report.failed.length ? { failed: report.failed } : {}),
      }
    },
    echoIngestBytes: (data: number[], ext: string, title?: string) => {
      assertOnboardingCompleted(effectiveLibRoot())
      if (isEchoResetting()) throw new Error(ECHO_RESET_BUSY_MESSAGE)
      const m = getEngine().enqueueBytes(new Uint8Array(data), ext, title)
      return { materialIds: [m.id] }
    },
    echoImportTranscriptText: (text: string, title?: string) => {
      assertOnboardingCompleted(effectiveLibRoot())
      if (isEchoResetting()) throw new Error(ECHO_RESET_BUSY_MESSAGE)
      return getEngine().importText(text, title)
    },
    echoUseFixture: (kind: 'meeting' | 'cafe') => {
      assertOnboardingCompleted(effectiveLibRoot())
      if (isEchoResetting()) throw new Error(ECHO_RESET_BUSY_MESSAGE)
      return getEngine().useFixture(kind)
    },
    echoCancelIngest: (materialId: string) => { getEngine().cancel(materialId) },
    echoDeleteMaterial: (materialId: string) => getEngine().deleteMaterial(materialId),
    echoRetryIngest: (materialId: string, asrProvider?: EchoAsrProvider) => { assertOnboardingCompleted(effectiveLibRoot()); getEngine().retry(materialId, asrProvider) },
    echoGetTranscript: (materialId: string) => getEngine().getTranscript(materialId),
    echoGetMaterialAudioData: (materialId: string) => {
      const m = getEngine().listMaterials().find(x => x.id === materialId)
      const filePath = m ? findOriginalAudioPath(cfg.libraryPath, m) : null
      if (!filePath || !fs.existsSync(filePath)) return null
      return { data: new Uint8Array(fs.readFileSync(filePath)), mimeType: audioMimeType(filePath) }
    },
    echoOpenMaterialFolder: async (materialId: string) => {
      const m = getEngine().listMaterials().find(x => x.id === materialId)
      const filePath = m ? findOriginalAudioPath(cfg.libraryPath, m) : null
      if (isE2E()) {
        fs.writeFileSync(path.join(cfg.libraryPath, `.e2e-open-material-folder-${materialId}`), filePath || 'none', 'utf8')
        return
      }
      if (filePath) shell.showItemInFolder(filePath)
      else await shell.openPath(getEchoDir(cfg.libraryPath))
    },
    echoListCards: async () => {
      const root = ensureEchoDirs(cfg.libraryPath)
      const dir = path.join(root, 'cards')
      const files = (await fs.promises.readdir(dir)).filter(f => f.endsWith('.json'))
      const cards = await Promise.all(files.map(async f => {
        try { return JSON.parse(await fs.promises.readFile(path.join(dir, f), 'utf8')) as EchoEventCard } catch { return null }
      }))
      return cards.filter((x): x is EchoEventCard => Boolean(x)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    },
    echoListTodos: async () => {
      const root = ensureEchoDirs(cfg.libraryPath)
      try { return JSON.parse(await fs.promises.readFile(path.join(root, 'todos.json'), 'utf8')) as EchoTodo[] } catch { return [] }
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
      if (isEchoResetting()) throw new Error(ECHO_RESET_BUSY_MESSAGE)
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
    echoSettingsSave: (partial: Partial<EchoSettings>) => {
      const next = saveEchoSettings(cfg.libraryPath, partial)
      if (partial && ('recordingScanAutoEnabled' in partial || 'recordingScanDir' in partial)) refreshScanTimer()
      return next
    },
    echoBriefingSyncStatus: () => getBriefingSyncService(cfg.libraryPath).getStatus(),
    echoBriefingEntrySync: async () => {
      const r = await getBriefingSyncService(cfg.libraryPath).tick()
      return { ran: r.ran }
    },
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
    echoBriefingChanges: (a?: { sinceSeq?: number; batchId?: string; itemId?: string; domain?: string; limit?: number; order?: 'asc' | 'desc' }) =>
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
        dashscopeWorkspaceId: s.dashscopeWorkspaceId || '', audioModel: s.audioModel || DASHSCOPE_DEFAULT_AUDIO_MODEL,
        audioInsightEnabled: s.audioInsightEnabled !== false, ...(await (async () => { const k = await getAsrApiKeyDetailed(); return { configured: Boolean(k.key), keyIssue: k.key ? undefined : k.message } })()),
      }
    },
    echoAsrSettingsSave: async (a: { provider?: EchoAsrProvider; baseUrl?: string; model?: string; apiKey?: string; dashscopeWorkspaceId?: string; audioModel?: string; audioInsightEnabled?: boolean }) => {
      if (a.apiKey && a.apiKey.trim()) await setAsrApiKey(a.apiKey.trim())
      saveEchoSettings(cfg.libraryPath, {
        ...(a.provider === 'local' || a.provider === 'dashscope' ? { asrProvider: a.provider } : {}),
        ...(typeof a.baseUrl === 'string' && a.baseUrl.trim() ? { asrBaseUrl: a.baseUrl.trim().replace(/\/+$/, '') } : {}),
        ...(typeof a.model === 'string' && a.model.trim() ? { asrModel: a.model.trim() } : {}),
        ...(typeof a.dashscopeWorkspaceId === 'string' ? { dashscopeWorkspaceId: a.dashscopeWorkspaceId.trim() } : {}),
        ...(typeof a.audioModel === 'string' && a.audioModel.trim() ? { audioModel: a.audioModel.trim() } : {}),
        ...(typeof a.audioInsightEnabled === 'boolean' ? { audioInsightEnabled: a.audioInsightEnabled } : {}),
      })
      return handlers.echoAsrSettingsGet()
    },
    echoAsrTest: async (override?: { provider?: EchoAsrProvider; baseUrl?: string; model?: string; apiKey?: string; dashscopeWorkspaceId?: string }) => {
      const validProviders: EchoAsrProvider[] = ['local', 'dashscope']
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
      return { ok: false, message: '未知的语音识别通道' }
    },
    echoGetAudioInsights: (materialId: string) => readAudioInsights(cfg.libraryPath, materialId),
    echoGenerateAudioInsights: async (materialId: string) => {
      const lib = cfg.libraryPath
      if (isEchoResetting()) throw new Error(ECHO_RESET_BUSY_MESSAGE)
      const epochAtStart = getEchoResetEpoch()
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
          expectedEpoch: epochAtStart,
        })
        if (epochAtStart !== getEchoResetEpoch()) return report
        e.updateMaterialMeta(materialId, { audioInsightsStatus: 'ready', audioInsightsError: undefined })
        return report
      } catch (err) {
        if (epochAtStart === getEchoResetEpoch()) {
          e.updateMaterialMeta(materialId, { audioInsightsStatus: 'failed', audioInsightsError: (err as Error)?.message || '生成失败' })
        }
        throw err
      }
    },
    echoListenAudioSegment: async (a: EchoListenAudioSegmentArgs) => {
      const lib = cfg.libraryPath
      if (isEchoResetting()) throw new Error(ECHO_RESET_BUSY_MESSAGE)
      const epochAtStart = getEchoResetEpoch()
      ensureEchoWorkspace(lib)
      const s = readEchoSettings(lib)
      if (s.asrProvider !== 'dashscope') throw new Error('按需复听当前走百炼语音理解模型，请先将语音识别切换为「阿里云百炼」并保存 Key')
      const key = await getAsrApiKey()
      if (!key) throw new Error('未配置阿里云百炼 API Key')
      const e = getEngine()
      const material = e.listMaterials().find(m => m.id === a?.materialId)
      if (!material) throw new Error(`素材不存在：${a?.materialId}`)
      const result = await runListenOnMaterial({
        libraryPath: lib, material, transcript: e.getTranscript(material.id),
        startSec: Number(a?.startSec), endSec: Number(a?.endSec), question: a?.question,
        apiKey: key, model: s.audioModel || DASHSCOPE_DEFAULT_AUDIO_MODEL,
        baseUrl: s.asrBaseUrl, workspaceId: s.dashscopeWorkspaceId || undefined,
      })
      if (epochAtStart !== getEchoResetEpoch()) throw new Error(ECHO_RESET_BUSY_MESSAGE)
      return result
    },
    echoLocalAsrStatus: () => getLocalAsrStatus(),
    echoLocalAsrPrepare: () => prepareLocalAsrModel({ appPath: process.cwd() }),
    echoTeamSnapshot: () => team().getSnapshot(),
    echoTeamUpsertAgent: (a: Partial<import('@shared/echo').EchoAgentProfile> & { name: string }) => team().upsertAgent(a),
    echoTeamDeleteAgent: (a: { agentId: string }) => team().removeAgent(String(a?.agentId || '')),
    echoTeamSend: (a: { target: string; text: string; mentionAgentIds?: string[]; materialId?: string; contextRefs?: string[] }) =>
      isEchoResetting() ? { ok: false, error: ECHO_RESET_BUSY_MESSAGE } : team().sendUserMessage(a),
    echoTeamStop: (a: { target: string }) => { team().stop(a.target); return { ok: true } },
    echoTeamApprovalRespond: (a: { callId: string; decision?: string; answer?: string }) => team().respondApproval(a.callId, a),
    echoTeamRetryEvent: (itemId: string) => team().retryAgentEvent(itemId),
    echoTeamRetryMaterialEvent: (materialIdOrOpts: unknown, forceAsr?: boolean) => organizeRecording(materialIdOrOpts, forceAsr),
    echoOrganizeMaterial: (a: unknown) => organizeRecording(a),
    echoTeamListArtifacts: (a: { agentId: string }) => team().listArtifacts(a.agentId),
    echoTeamListWorkspace: (a: { agentId: string }) => listWorkspaceTree(getAgentPaths(cfg.libraryPath, a.agentId).dir),
    echoTeamReadFile: (a: { agentId: string; subdir: 'artifacts' | 'memory' | 'root' | 'workspace'; name: string }) => {
      if (a.subdir !== 'workspace') return { content: readAgentSpaceFile(cfg.libraryPath, a.agentId, a.subdir, a.name) }
      getAgentPaths(cfg.libraryPath, a.agentId)
      return resolveReadableFilePath(getEchoDir(cfg.libraryPath), a.name)
    },
    echoTeamOpenDir: async (a: { agentId: string; subdir: 'root' | 'workspace' | 'artifacts' | 'memory' }) => {
      const p = getAgentPaths(cfg.libraryPath, a.agentId)
      const dir = a.subdir === 'root' ? p.dir : a.subdir === 'workspace' ? p.workspaceDir : a.subdir === 'artifacts' ? p.artifactsDir : p.memoryDir
      fs.mkdirSync(dir, { recursive: true })
      await shell.openPath(dir)
    },
    echoTeamCodexStatus: () => team().codexStatus(),
    echoTeamModels: () => team().listModels(),
    echoLocalSearch: (a: { query: string; sources?: EchoLocalSearchSource[]; includeSubagents?: boolean; limit?: number; refresh?: boolean }) => localSearch.search(a),
    echoLocalSearchPreview: (a: { filePath: string; source: EchoLocalSearchSource; query?: string }) => localSearch.preview(a.filePath, a.source, a.query),
    echoLocalSearchReindex: async () => { await localSearch.ensureIndexed(true); return { ok: true } },
    echoScanRecordingsNow: () => runScanNow(),
    echoOpenScanDir: async () => {
      const dir = readEchoSettings(cfg.libraryPath).recordingScanDir
      if (!dir || !fs.existsSync(dir)) return { ok: false, error: '扫描目录未设置或不存在' }
      await shell.openPath(dir)
      return { ok: true }
    },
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
    echoTeamApproveAgentProposal: (proposalId: string) => team().approveAgentProposal(String(proposalId || '')),
    echoTeamRejectAgentProposal: (proposalId: string) => team().rejectAgentProposal(String(proposalId || '')),
    echoListRecordingSpeakers: (materialId: string) => listRecordingSpeakers(cfg.libraryPath, String(materialId || '')),
  }

  const toChannel = (methodName: string) => 'echo:' + methodName.slice(4).replace(/[A-Z]/g, m => '-' + m.toLowerCase()).replace(/^-/, '')
  for (const [name, fn] of Object.entries(handlers)) {
    ipcMain.handle(toChannel(name), (_event, ...args) => {
      // 退出清理窗口期拒绝一切新 Echo IPC（除 start/stop 自身），防止迟到调用在根恢复后写真实库。
      if (isEchoDemoClosing() && name !== 'echoStopDemo' && name !== 'echoStartDemo') {
        throw new Error(ECHO_DEMO_CLOSING_MESSAGE)
      }
      return (fn as (...a: unknown[]) => unknown)(...args)
    })
  }

  // 老板长期事实 IPC 使用固定约定通道名（非 echoXxxYyy 自动连字符映射名），返回未删除的全部项，前端自行 filter
  ipcMain.handle('echo:owner-facts-list', () => listOwnerFacts(cfg.libraryPath))
  ipcMain.handle('echo:owner-facts-set-status', (_event, id: unknown, status: unknown) => {
    if (typeof id !== 'string' || (status !== 'confirmed' && status !== 'rejected')) return listOwnerFacts(cfg.libraryPath)
    const next = setOwnerFactStatus(cfg.libraryPath, id, status)
    broadcastOrganized({})
    return next
  })
  ipcMain.handle('echo:owner-facts-delete', (_event, id: unknown) => {
    if (typeof id !== 'string' || !id) return listOwnerFacts(cfg.libraryPath)
    const next = deleteOwnerFact(cfg.libraryPath, id)
    broadcastOrganized({})
    return next
  })

  // ===== 共享人名词表与 GUI 快捷人名改名（独立隔离段；people.json 供 onboarding 直接复用） =====
  ipcMain.handle('echo:people-list', () => listPeople(cfg.libraryPath))
  ipcMain.handle('echo:people-upsert', (_event, entries: unknown, source?: unknown) => {
    const safeEntries = Array.isArray(entries)
      ? entries.filter(e => e && typeof e === 'object' && typeof (e as { name?: unknown }).name === 'string').map(e => {
          const rec = e as { name: string; aliases?: unknown; note?: unknown }
          return {
            name: rec.name,
            ...(Array.isArray(rec.aliases) ? { aliases: rec.aliases.map(String) } : {}),
            ...(typeof rec.note === 'string' ? { note: rec.note } : {}),
          }
        })
      : []
    const next = upsertPeople(cfg.libraryPath, safeEntries, typeof source === 'string' ? source : undefined)
    broadcastOrganized({})
    return next
  })
  ipcMain.handle('echo:people-remove', (_event, names: unknown) => {
    const next = removePeople(cfg.libraryPath, Array.isArray(names) ? names.map(n => String(n ?? '')) : [])
    broadcastOrganized({})
    return next
  })
  ipcMain.handle('echo:rename-person', (_event, input: unknown) => {
    if (!input || typeof input !== 'object') return { ok: false, error: '参数格式不正确' }
    const raw = input as Record<string, unknown>
    if (typeof raw.from !== 'string' || typeof raw.to !== 'string') return { ok: false, error: 'from 与 to 必须为字符串' }
    const payload = {
      ...(typeof raw.materialId === 'string' && raw.materialId.trim() ? { materialId: raw.materialId.trim() } : {}),
      ...(typeof raw.cardId === 'string' && raw.cardId.trim() ? { cardId: raw.cardId.trim() } : {}),
      from: raw.from,
      to: raw.to,
      ...(typeof raw.note === 'string' ? { note: raw.note } : {}),
      ...(typeof raw.rememberAlias === 'boolean' ? { rememberAlias: raw.rememberAlias } : {}),
    }
    try {
      const result = team().renamePersonDisplay(payload)
      if (result.ok) {
        broadcastOrganized({
          ...(result.card?.id ? { cardId: result.card.id } : {}),
          ...(result.card?.recordingId ? { recordingId: result.card.recordingId } : {}),
        })
      }
      return result
    } catch (e) {
      return { ok: false, error: (e as Error)?.message || String(e) }
    }
  })

}

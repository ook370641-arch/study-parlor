import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { TranscriptSegment } from '@shared/echo'
import { buildSegmentsFromText, type RawAsrResult } from './asr'
import { DASHSCOPE_DEFAULT_API_BASE, DASHSCOPE_DEFAULT_ASR_MODEL } from '../../../src/types/echo'

type FetchLike = typeof fetch

export type DashScopeEndpoints = { apiBase: string; uploadBase: string }

export function resolveDashScopeEndpoints(opts: { baseUrl?: string; workspaceId?: string } = {}): DashScopeEndpoints {
  const ws = opts.workspaceId?.trim()
  if (ws) {
    if (!/^[a-zA-Z0-9-]+$/.test(ws)) throw new Error('业务空间 ID（WorkspaceId）格式不正确（只允许字母、数字、短横线）')
    return {
      apiBase: `https://${ws}.cn-beijing.maas.aliyuncs.com/api/v1`,
      uploadBase: 'https://dashscope.aliyuncs.com',
    }
  }
  let apiBase = (opts.baseUrl || DASHSCOPE_DEFAULT_API_BASE).trim().replace(/\/+$/, '')
  if (apiBase.endsWith('/compatible-mode/v1')) apiBase = apiBase.replace(/\/compatible-mode\/v1$/, '/api/v1')
  const uploadBase = apiBase.endsWith('/api/v1') ? apiBase.slice(0, -'/api/v1'.length) : 'https://dashscope.aliyuncs.com'
  return { apiBase, uploadBase }
}

function combineSignal(signal: AbortSignal, timeoutMs: number): { signal: AbortSignal; cleanup: () => void } {
  const ctl = new AbortController()
  const onAbort = () => ctl.abort()
  if (signal.aborted) ctl.abort()
  else signal.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  return { signal: ctl.signal, cleanup: () => { clearTimeout(timer); signal.removeEventListener('abort', onAbort) } }
}

async function requestJson(opts: {
  url: string
  method: string
  headers: Record<string, string>
  body?: BodyInit
  timeoutMs: number
  signal: AbortSignal
  fetchImpl: FetchLike
  label: string
}): Promise<any> {
  const linked = combineSignal(opts.signal, opts.timeoutMs)
  try {
    const res = await opts.fetchImpl(opts.url, { method: opts.method, headers: opts.headers, body: opts.body, signal: linked.signal })
    const rawText = await res.text()
    if (!res.ok) throw dashScopeHttpError(opts.label, res.status, rawText)
    try { return JSON.parse(rawText) } catch { throw new Error(`${opts.label}返回了非 JSON 数据`) }
  } catch (err) {
    if (opts.signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
    if ((err as Error)?.name === 'AbortError') throw new Error(`${opts.label}超时`)
    throw err
  } finally {
    linked.cleanup()
  }
}

function dashScopeHttpError(label: string, status: number, rawText: string): Error {
  let code = ''
  let message = ''
  try {
    const j = JSON.parse(rawText)
    code = String(j.code || j.Code || '')
    message = String(j.message || j.Message || '')
  } catch { message = rawText.slice(0, 200) }
  if (status === 401 || code === 'InvalidApiKey') {
    return new Error(`${label}失败（401）：API Key 无效、已停用或未开通阿里云百炼服务`)
  }
  if (status === 403) {
    return new Error(`${label}失败（403）：当前 Key 无权访问该模型或地域不匹配（北京与新加坡地域的 Key 不通用）${message ? `：${message}` : ''}`)
  }
  if (status === 400 && /workspace/i.test(message)) {
    return new Error(`${label}失败：当前账号要求指定业务空间，请到设置中填写业务空间 ID（WorkspaceId）`)
  }
  return new Error(`${label} HTTP ${status}${code ? `（${code}）` : ''}：${message || '未知错误'}`)
}

export type DashScopeUploadPolicy = {
  policy: string
  signature: string
  ossAccessKeyId: string
  uploadHost: string
  uploadDir: string
  objectAcl: string
  forbidOverwrite: string
}

function readPolicyEqConditions(policyB64: string): Record<string, string> {
  const out: Record<string, string> = {}
  try {
    const decoded = JSON.parse(Buffer.from(policyB64, 'base64').toString('utf8'))
    const conditions: unknown[] = Array.isArray(decoded?.conditions) ? decoded.conditions : []
    for (const c of conditions) {
      if (Array.isArray(c) && c[0] === 'eq' && typeof c[1] === 'string' && c[1].startsWith('$') && c.length >= 3) {
        out[c[1].slice(1)] = String(c[2])
      }
    }
  } catch { /* 非标准 base64 policy 时回退到 data 字段 */ }
  return out
}

export async function getDashScopeUploadPolicy(opts: {
  apiKey: string
  model: string
  uploadBase?: string
  signal: AbortSignal
  fetchImpl?: FetchLike
}): Promise<DashScopeUploadPolicy> {
  const fetchImpl = opts.fetchImpl ?? fetch
  const uploadBase = (opts.uploadBase || 'https://dashscope.aliyuncs.com').replace(/\/+$/, '')
  const url = `${uploadBase}/api/v1/uploads?action=getPolicy&model=${encodeURIComponent(opts.model)}`
  const j = await requestJson({
    url, method: 'GET', label: '获取百炼临时上传凭证', timeoutMs: 20_000, signal: opts.signal, fetchImpl,
    headers: { Authorization: `Bearer ${opts.apiKey}` },
  })
  const d = j?.data
  if (!d?.policy || !d?.signature || !d?.upload_host || !d?.upload_dir || !d?.oss_access_key_id) {
    throw new Error('百炼临时上传凭证返回不完整，请检查模型名称与 API Key 权限')
  }
  const cond = readPolicyEqConditions(String(d.policy))
  return {
    policy: String(d.policy),
    signature: String(d.signature),
    ossAccessKeyId: String(d.oss_access_key_id),
    uploadHost: String(d.upload_host),
    uploadDir: String(d.upload_dir).replace(/^\/+|\/+$/g, ''),
    objectAcl: cond['x-oss-object-acl'] ?? String(d['x-oss-object-acl'] ?? d['x_oss_object_acl'] ?? 'private'),
    forbidOverwrite: cond['x-oss-forbid-overwrite'] ?? String(d['x-oss-forbid-overwrite'] ?? d['x_oss_forbid_overwrite'] ?? 'true'),
  }
}

export function buildOssObjectKey(uploadDir: string, filePath: string, uuid = crypto.randomUUID()): string {
  const ext = (path.extname(filePath).toLowerCase() || '.mp3').replace(/[^a-z0-9.]/g, '') || '.mp3'
  return `${uploadDir}/${uuid}${ext}`
}

export async function uploadToDashScopeTempOss(opts: {
  filePath: string
  model: string
  apiKey: string
  uploadBase?: string
  signal: AbortSignal
  fetchImpl?: FetchLike
  uploadBaseFetchTimeoutMs?: number
}): Promise<string> {
  const policy = await getDashScopeUploadPolicy({ apiKey: opts.apiKey, model: opts.model, uploadBase: opts.uploadBase, signal: opts.signal, fetchImpl: opts.fetchImpl })
  const key = buildOssObjectKey(policy.uploadDir, opts.filePath)
  const form = new FormData()
  form.append('key', key)
  form.append('policy', policy.policy)
  form.append('OSSAccessKeyId', policy.ossAccessKeyId)
  form.append('signature', policy.signature)
  form.append('x-oss-object-acl', policy.objectAcl)
  form.append('x-oss-forbid-overwrite', policy.forbidOverwrite)
  form.append('success_action_status', '200')
  const fileSize = fs.statSync(opts.filePath).size
  const mime = opts.filePath.toLowerCase().endsWith('.wav') ? 'audio/wav' : 'audio/mpeg'
  // 优先用 openAsBlob 基于磁盘流式上传，避免 5 小时（约 300MB）音频整块读入 JS 堆内存
  const rawBlob = typeof (fs as unknown as { openAsBlob?: unknown }).openAsBlob === 'function'
    ? await (fs as unknown as { openAsBlob: (p: string, o?: { type: string }) => Promise<unknown> }).openAsBlob(opts.filePath, { type: mime })
    : null
  const fileBlob = rawBlob instanceof Blob ? rawBlob : new Blob([fs.readFileSync(opts.filePath)], { type: mime })
  form.append('file', fileBlob, path.basename(opts.filePath))

  // 长录音上传窗口按慢上行（150KB/s 起）预留，最低 20 分钟，不再用 180 秒误杀大文件上传
  const defaultUploadTimeout = Math.max(20 * 60_000, Math.ceil(fileSize / (150 * 1024)) * 1000)
  const linked = combineSignal(opts.signal, opts.uploadBaseFetchTimeoutMs ?? defaultUploadTimeout)
  try {
    const res = await (opts.fetchImpl ?? fetch)(policy.uploadHost, { method: 'POST', body: form, signal: linked.signal })
    if (!res.ok) {
      const t = await res.text()
      throw new Error(`上传到百炼临时存储失败（HTTP ${res.status}）：${t.slice(0, 200)}`)
    }
  } catch (err) {
    if (opts.signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
    if ((err as Error)?.name === 'AbortError') throw new Error('上传到百炼临时存储超时')
    throw err
  } finally {
    linked.cleanup()
  }
  return `oss://${key}`
}

/** 百炼即时热词 parameters.vocabulary：仅 dashscope、未配置预编译 vocabulary_id 且人名表非空时启用。 */
export function buildDashScopeExtraParameters(
  settings: { asrProvider?: string; asrVocabularyId?: string },
  people: Array<{ name?: unknown }>,
  ownerAliases?: unknown,
): Record<string, unknown> {
  if (settings.asrProvider !== 'dashscope') return {}
  const vocabId = settings.asrVocabularyId?.trim()
  if (vocabId) return { vocabulary_id: vocabId }
  const vocabulary: Record<string, number> = {}
  const candidates: unknown[] = [
    ...(Array.isArray(ownerAliases) ? ownerAliases : []),
    ...(Array.isArray(people) ? people.map(p => p?.name) : []),
  ]
  for (const item of candidates) {
    const name = typeof item === 'string' ? item.trim() : ''
    if (!name || Object.prototype.hasOwnProperty.call(vocabulary, name)) continue
    vocabulary[name] = 4
    if (Object.keys(vocabulary).length >= 50) break
  }
  return Object.keys(vocabulary).length ? { vocabulary } : {}
}

export async function submitDashScopeAsrTask(opts: {
  fileUrls: string[]
  model: string
  apiKey: string
  apiBase?: string
  speakerCount?: number
  extraParameters?: Record<string, unknown>
  /** 百炼 input 层额外字段（如 Qwen-Audio-ASR-Filetrans 官方文档的 input.context 上下文增强数组），file_urls 固定不被覆盖 */
  extraInput?: Record<string, unknown>
  signal: AbortSignal
  fetchImpl?: FetchLike
}): Promise<string> {
  const apiBase = (opts.apiBase || DASHSCOPE_DEFAULT_API_BASE).replace(/\/+$/, '')
  const parameters: Record<string, unknown> = {
    diarization_enabled: true,
    ...(opts.speakerCount && opts.speakerCount >= 2 && opts.speakerCount <= 100 ? { speaker_count: opts.speakerCount } : {}),
    ...(opts.extraParameters || {}),
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${opts.apiKey}`,
    'Content-Type': 'application/json',
    'X-DashScope-Async': 'enable',
  }
  if (opts.fileUrls.some(u => u.startsWith('oss://'))) headers['X-DashScope-OssResourceResolve'] = 'enable'
  const j = await requestJson({
    url: `${apiBase}/services/audio/asr/transcription`,
    method: 'POST',
    headers,
    body: JSON.stringify({ model: opts.model, input: { ...(opts.extraInput || {}), file_urls: opts.fileUrls }, parameters }),
    timeoutMs: 30_000,
    signal: opts.signal,
    fetchImpl: opts.fetchImpl ?? fetch,
    label: '提交百炼转写任务',
  })
  const taskId = j?.output?.task_id
  if (!taskId) throw new Error(`百炼转写任务未返回 task_id：${JSON.stringify(j?.output || j).slice(0, 200)}`)
  return String(taskId)
}

export function speakerIdToLabel(speakerId: unknown): string | undefined {
  if (speakerId === undefined || speakerId === null || speakerId === '') return undefined
  const s = String(speakerId).trim()
  if (/^\d+$/.test(s)) return `说话人${Number(s) + 1}`
  return s.startsWith('说话人') ? s : `说话人${s}`
}

export function parseDashScopeTranscriptJson(data: any, model = DASHSCOPE_DEFAULT_ASR_MODEL): RawAsrResult {
  const blocks: any[] = Array.isArray(data)
    ? data.flatMap(b => (Array.isArray(b?.transcripts) ? b.transcripts : b ? [b] : []))
    : Array.isArray(data?.transcripts) ? data.transcripts
      : Array.isArray(data?.output?.transcripts) ? data.output.transcripts
        : data?.sentences ? [data] : []
  const segs: TranscriptSegment[] = []
  let maxEndMs = 0
  let maxDurationMs = 0
  let hasRealTimestamps = false
  for (const b of blocks) {
    if (Number(b?.content_duration_in_milliseconds) > maxDurationMs) maxDurationMs = Number(b.content_duration_in_milliseconds)
    const sentences = Array.isArray(b?.sentences) ? b.sentences : []
    if (sentences.length) {
      for (const s of sentences) {
        const startMs = Number(s.begin_time ?? 0)
        const endMs = Number(s.end_time ?? startMs)
        maxEndMs = Math.max(maxEndMs, endMs)
        if (typeof s.begin_time === 'number' || typeof s.end_time === 'number') hasRealTimestamps = true
        const text = String(s.text ?? '').trim()
        if (!text) continue
        const speaker = speakerIdToLabel(s.speaker_id)
        // 官方结果 JSON 中 words 的 begin_time/end_time 为毫秒（ms），原样以毫秒保留
        const words = Array.isArray(s.words) && s.words.length
          ? s.words.map((w: any) => ({
              ...(w?.begin_time !== undefined ? { beginTime: Number(w.begin_time) } : {}),
              ...(w?.end_time !== undefined ? { endTime: Number(w.end_time) } : {}),
              text: String(w?.text ?? ''),
            }))
          : undefined
        const sentenceId = s.sentence_id !== undefined && s.sentence_id !== null ? String(s.sentence_id) : undefined
        segs.push({
          index: segs.length + 1,
          startSec: Math.round((startMs / 1000) * 10) / 10,
          endSec: Math.round((endMs / 1000) * 10) / 10,
          text,
          ...(speaker ? { speaker } : {}),
          ...(words ? { words } : {}),
          ...(sentenceId !== undefined ? { sentenceId } : {}),
        })
      }
    }
  }
  if (!segs.length) {
    const fallbackText = blocks.map(b => String(b?.text ?? '').trim()).filter(Boolean).join('\n')
    const dur = Math.round((maxDurationMs || maxEndMs || 10_000) / 1000)
    if (!fallbackText) throw new Error('百炼识别完成但未返回有效文字（可能是纯音乐/静音音频，或开启了说话人分离但未检出清晰人声）')
    return {
      text: fallbackText,
      segments: buildSegmentsFromText(fallbackText, dur),
      durationSec: dur,
      estimatedTimestamps: true,
      provider: 'dashscope-filetrans',
      model,
    }
  }
  const durationSec = Math.max(1, Math.round(Math.max(maxDurationMs, maxEndMs) / 1000))
  return {
    text: segs.map(s => s.text).join(''),
    segments: segs,
    durationSec,
    estimatedTimestamps: !hasRealTimestamps,
    provider: 'dashscope-filetrans',
    model,
  }
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(Object.assign(new Error('已取消'), { name: 'AbortError' })); return }
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve() }, ms)
    const onAbort = () => { clearTimeout(timer); reject(Object.assign(new Error('已取消'), { name: 'AbortError' })) }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

export async function transcribeDashScopeFile(opts: {
  filePath?: string
  fileUrl?: string
  apiKey: string
  model?: string
  baseUrl?: string
  workspaceId?: string
  speakerCount?: number
  extraParameters?: Record<string, unknown>
  extraInput?: Record<string, unknown>
  resultDownloadTimeoutMs?: number
  downloadRetryDelayMs?: number
  signal: AbortSignal
  fetchImpl?: FetchLike
  pollIntervalMs?: number
  /** 仅供测试显式注入的小额上限；生产默认不设总轮询时长硬上限（0/未传=不限时） */
  maxPollMs?: number
  /** 断点续查已有的百炼 taskId（跳过重新上传与提交） */
  taskId?: string
  onTaskSubmitted?: (taskId: string) => void
  /** 连续轮询网络失败多少次才判定断网失联（默认 10 次） */
  maxConsecutivePollErrors?: number
  onProgress?: (text: string) => void
}): Promise<RawAsrResult> {
  const model = opts.model?.trim() || DASHSCOPE_DEFAULT_ASR_MODEL
  const fetchImpl = opts.fetchImpl ?? fetch
  const { apiBase, uploadBase } = resolveDashScopeEndpoints({ baseUrl: opts.baseUrl, workspaceId: opts.workspaceId })

  const submitNewTask = async (): Promise<string> => {
    const fileUrl = opts.fileUrl || (opts.filePath
      ? await uploadToDashScopeTempOss({ filePath: opts.filePath, model, apiKey: opts.apiKey, uploadBase, signal: opts.signal, fetchImpl })
      : '')
    if (!fileUrl) throw new Error('未提供音频文件路径或文件 URL')
    const tid = await submitDashScopeAsrTask({
      fileUrls: [fileUrl], model, apiKey: opts.apiKey, apiBase, speakerCount: opts.speakerCount, extraParameters: opts.extraParameters, extraInput: opts.extraInput, signal: opts.signal, fetchImpl,
    })
    opts.onTaskSubmitted?.(tid)
    return tid
  }

  let taskId = opts.taskId?.trim() || ''
  if (taskId) opts.onProgress?.('已找到上次提交的百炼任务，直接续查进度…')
  else {
    taskId = await submitNewTask()
    opts.onProgress?.('已提交百炼任务，排队识别中…')
  }
  const started = Date.now()
  const maxMs = opts.maxPollMs && opts.maxPollMs > 0 ? opts.maxPollMs : Infinity
  const interval = opts.pollIntervalMs ?? 3000
  const maxConsecErrors = opts.maxConsecutivePollErrors ?? 10
  let consecutiveUnknownStatus = 0
  let consecutivePollErrors = 0
  let canFallbackFreshOnUnknown = Boolean(opts.taskId?.trim())
  let lastProgressBase = ''
  let lastProgressEmitAt = 0
  const emitElapsedProgress = (base: string) => {
    const now = Date.now()
    if (base !== lastProgressBase || now - lastProgressEmitAt >= 15_000) {
      lastProgressBase = base
      lastProgressEmitAt = now
      const sec = Math.floor((now - started) / 1000)
      const durText = sec >= 60 ? `${Math.floor(sec / 60)} 分 ${sec % 60} 秒` : `${sec} 秒`
      const suffix = sec >= 5 ? `（已用时 ${durText}，长录音自动跑完无需守着）` : ''
      opts.onProgress?.(base + suffix)
    }
  }

  while (true) {
    if (opts.signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
    if (Date.now() - started > maxMs) throw new Error(`百炼语音识别超时（超过 ${Math.round(maxMs / 60_000)} 分钟未完成），可稍后重试`)
    await sleepAbortable(interval, opts.signal)
    let j: any
    try {
      j = await requestJson({
        url: `${apiBase}/tasks/${encodeURIComponent(taskId)}`,
        method: 'GET',
        headers: { Authorization: `Bearer ${opts.apiKey}` },
        timeoutMs: 30_000,
        signal: opts.signal,
        fetchImpl,
        label: '查询百炼转写进度',
      })
      consecutivePollErrors = 0
    } catch (pollErr) {
      if (opts.signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
      const pmsg = (pollErr as Error)?.message || String(pollErr)
      if (/401|403|InvalidApiKey|unauthorized|forbidden|鉴权|密钥无效/i.test(pmsg) && !/429/.test(pmsg)) throw pollErr
      consecutivePollErrors += 1
      if (consecutivePollErrors >= maxConsecErrors) {
        throw new Error(`查询百炼进度连续 ${consecutivePollErrors} 次失败（网络中断）：${pmsg}（任务已提交，重试可继续查询）`)
      }
      opts.onProgress?.(`网络抖动，正在重连百炼查询进度（第 ${consecutivePollErrors}/${maxConsecErrors} 次）…`)
      continue
    }
    const status = String(j?.output?.task_status || '')
    if (status === 'PENDING' || status === 'RUNNING' || status === '') {
      consecutiveUnknownStatus = 0
      emitElapsedProgress(status === 'RUNNING' ? '百炼说话人转写中…' : '百炼任务排队中…')
      continue
    }
    if (status === 'UNKNOWN' && canFallbackFreshOnUnknown) {
      canFallbackFreshOnUnknown = false
      taskId = await submitNewTask()
      consecutiveUnknownStatus = 0
      opts.onProgress?.('上次任务在云端已过期，已重新提交百炼识别任务…')
      continue
    }
    if (status === 'FAILED' || status === 'CANCELED' || status === 'UNKNOWN') {
      const msg = j?.output?.message || j?.message || ''
      throw new Error(`百炼转写失败（${status}）${msg ? `：${msg}` : ''}`)
    }
    if (status === 'SUCCEEDED') {
      const results: any[] = Array.isArray(j?.output?.results) ? j.output.results : []
      const failedSub = results.find(r => r?.subtask_status && r.subtask_status !== 'SUCCEEDED')
      if (failedSub) {
        throw new Error(`百炼转写子任务失败（${failedSub.code || '未知错误码'}）：${failedSub.message || '请检查音频内容是否有人声'}`)
      }
      const transcriptionUrl = results.find(r => r?.transcription_url)?.transcription_url || j?.output?.transcription_url || j?.output?.result?.transcription_url
      if (!transcriptionUrl) throw new Error('百炼任务成功但未返回结果文件地址')
      opts.onProgress?.('正在下载并解析逐字稿…')
      // 长录音逐字稿 JSON 可达数十 MB，下载放宽到 5 分钟并在函数内部重试最多 3 次（只重下结果不重跑转写）
      const maxDownloadAttempts = 3
      let lastDownloadErr: unknown = null
      for (let attempt = 1; attempt <= maxDownloadAttempts; attempt++) {
        if (opts.signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
        const downloadCtl = new AbortController()
        const onOuterAbort = () => downloadCtl.abort()
        if (opts.signal.aborted) downloadCtl.abort()
        else opts.signal.addEventListener('abort', onOuterAbort, { once: true })
        let downloadTimedOut = false
        const downloadTimer = setTimeout(() => { downloadTimedOut = true; downloadCtl.abort() }, opts.resultDownloadTimeoutMs ?? 300_000)
        try {
          const res = await fetchImpl(transcriptionUrl, { signal: downloadCtl.signal })
          if (!res.ok) throw new Error(`下载百炼转写结果失败（HTTP ${res.status}）`)
          const data = await res.json()
          return { ...parseDashScopeTranscriptJson(data, model), rawAsrJson: data }
        } catch (err) {
          if (opts.signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
          lastDownloadErr = downloadTimedOut || (err as Error)?.name === 'AbortError'
            ? new Error('下载百炼转写结果超时（已重试）')
            : err
        } finally {
          clearTimeout(downloadTimer)
          opts.signal.removeEventListener('abort', onOuterAbort)
        }
        if (attempt < maxDownloadAttempts) await sleepAbortable((opts.downloadRetryDelayMs ?? 300) * attempt, opts.signal)
      }
      throw lastDownloadErr instanceof Error ? lastDownloadErr : new Error('下载百炼转写结果失败')
    }
    consecutiveUnknownStatus += 1
    if (consecutiveUnknownStatus > 10) {
      throw new Error(`百炼转写任务返回未知状态：${status || '(空)'}（连续出现超过 10 次，已停止轮询）`)
    }
  }
}

export async function probeDashScopeApiKey(opts: {
  apiKey: string
  model?: string
  baseUrl?: string
  workspaceId?: string
  signal?: AbortSignal
  fetchImpl?: FetchLike
}): Promise<{ ok: boolean; message: string }> {
  try {
    const { uploadBase } = resolveDashScopeEndpoints({ baseUrl: opts.baseUrl, workspaceId: opts.workspaceId })
    await getDashScopeUploadPolicy({
      apiKey: opts.apiKey,
      model: opts.model?.trim() || DASHSCOPE_DEFAULT_ASR_MODEL,
      uploadBase,
      signal: opts.signal ?? new AbortController().signal,
      fetchImpl: opts.fetchImpl,
    })
    return { ok: true, message: '百炼鉴权与模型权限校验通过（同一个 Key 可同时用于说话人转写与语音理解）' }
  } catch (err) {
    return { ok: false, message: (err as Error)?.message || '百炼连接测试失败' }
  }
}

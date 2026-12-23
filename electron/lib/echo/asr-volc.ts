import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import type { TranscriptSegment } from '@shared/echo'
import { buildSegmentsFromText, defaultFindFfmpeg, type RawAsrResult } from './asr'

function safeHeaderMsg(s: string | null): string {
  if (!s) return '未知错误'
  try { return decodeURIComponent(s) } catch { return s }
}

export type VolcHeaderInput = {
  apiKey?: string
  appId?: string
  accessKey?: string
  resourceId?: string
  taskId: string
  sequence?: string
}

export function buildVolcHeaders(h: VolcHeaderInput): Record<string, string> {
  const out: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Api-Resource-Id': h.resourceId || 'volc.seedasr.auc',
    'X-Api-Request-Id': h.taskId,
  }
  // 新版控制台优先单 X-Api-Key；若提供旧版 AppID 则走旧版双头
  if (h.appId && h.accessKey) {
    out['X-Api-App-Key'] = h.appId
    out['X-Api-Access-Key'] = h.accessKey
  } else if (h.apiKey) {
    out['X-Api-Key'] = h.apiKey
  }
  if (h.sequence) out['X-Api-Sequence'] = h.sequence
  return out
}

function withAbortSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(Object.assign(new Error('已取消'), { name: 'AbortError' })); return }
    const t = setTimeout(() => { cleanup(); resolve() }, ms)
    const onAbort = () => { clearTimeout(t); reject(Object.assign(new Error('已取消'), { name: 'AbortError' })) }
    const cleanup = () => signal.removeEventListener('abort', onAbort)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

export async function transcribeVolcOpenspeech(opts: {
  audioUrl: string
  apiKey?: string
  appId?: string
  accessKey?: string
  resourceId?: string
  format?: string
  enableSpeakerInfo?: boolean
  signal: AbortSignal
  fetchImpl?: typeof fetch
  pollIntervalMs?: number
  maxPollMs?: number
  sleepImpl?: (ms: number) => Promise<void>
}): Promise<RawAsrResult> {
  const doFetch = opts.fetchImpl ?? fetch
  const sleep = opts.sleepImpl ?? ((ms: number) => withAbortSleep(ms, opts.signal))
  const taskId = crypto.randomUUID()
  const base = 'https://openspeech.bytedance.com/api/v3/auc/bigmodel'
  const fmt = (opts.format || opts.audioUrl.split('?')[0].split('.').pop() || 'mp3').toLowerCase()
  const submitHeaders = buildVolcHeaders({ apiKey: opts.apiKey, appId: opts.appId, accessKey: opts.accessKey, resourceId: opts.resourceId, taskId, sequence: '-1' })
  const submitBody = {
    user: { uid: 'study-parlor-echo' },
    audio: { url: opts.audioUrl, format: fmt },
    request: {
      model_name: 'bigmodel', enable_itn: true, enable_punc: true, enable_ddc: true, show_utterances: true,
      ...(opts.enableSpeakerInfo ? { enable_speaker_info: true, ssd_version: '200' } : {}),
    },
  }
  const sRes = await doFetch(`${base}/submit`, { method: 'POST', headers: submitHeaders, body: JSON.stringify(submitBody), signal: opts.signal })
  const sCode = sRes.headers.get('x-api-status-code') || ''
  if (sCode !== '20000000') {
    throw new Error(`火山任务提交失败（状态码 ${sCode || sRes.status}）：${safeHeaderMsg(sRes.headers.get('x-api-message'))}（请检查 APP Key / AppID / 模型资源权限）`)
  }

  const started = Date.now()
  const maxMs = opts.maxPollMs ?? 15 * 60 * 1000
  const qHeaders = buildVolcHeaders({ apiKey: opts.apiKey, appId: opts.appId, accessKey: opts.accessKey, resourceId: opts.resourceId, taskId, sequence: '-1' })
  while (true) {
    if (opts.signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
    if (Date.now() - started > maxMs) throw new Error('火山语音识别查询超时，任务长时间未完成')
    await sleep(opts.pollIntervalMs ?? 2000)
    const qRes = await doFetch(`${base}/query`, { method: 'POST', headers: qHeaders, body: '{}', signal: opts.signal })
    const code = qRes.headers.get('x-api-status-code') || ''
    if (code === '20000001' || code === '20000002') continue
    if (code === '20000003') throw new Error('火山语音识别未检测到人声（静音或纯噪音音频，20000003）')
    if (code !== '20000000') {
      throw new Error(`火山识别查询失败（${code}）：${safeHeaderMsg(qRes.headers.get('x-api-message'))}`)
    }
    const data = await qRes.json() as { audio_info?: { duration?: number }; result?: { text?: string; utterances?: { text?: string; start_time?: number; end_time?: number }[] } }
    const text = (data.result?.text ?? '').trim()
    const utts = data.result?.utterances ?? []
    const segs: TranscriptSegment[] = utts.filter(u => u.text?.trim()).map((u, i) => ({
      index: i + 1, startSec: Number(u.start_time ?? 0) / 1000, endSec: Number(u.end_time ?? 0) / 1000, text: String(u.text).trim(),
    }))
    const dur = Math.round((Number(data.audio_info?.duration) || (segs.length ? segs[segs.length - 1].endSec * 1000 : 0)) / 1000)
    return {
      text: text || segs.map(s => s.text).join(''),
      segments: segs.length ? segs : buildSegmentsFromText(text, dur),
      durationSec: dur || Math.max(1, Math.round(text.length / 4)),
      estimatedTimestamps: segs.length === 0,
      provider: 'volcengine-openspeech',
      model: opts.resourceId || 'volc.seedasr.auc',
    }
  }
}

export type AudioChunk = { path: string; format: string }

export function defaultSplitAudioForVolc(filePath: string, signal: AbortSignal, segmentSec = 420): Promise<AudioChunk[]> {
  const bin = defaultFindFfmpeg()
  if (!bin) return Promise.reject(new Error('未找到 ffmpeg，无法切分长音频；请安装 ffmpeg 或设置 FFMPEG_PATH'))
  const outDir = path.join(path.dirname(filePath), `volc-chunks-${Date.now()}`)
  fs.mkdirSync(outDir, { recursive: true })
  const pattern = path.join(outDir, 'part_%03d.mp3')
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['-y', '-i', filePath, '-f', 'segment', '-segment_time', String(segmentSec), '-reset_timestamps', '1', '-ac', '1', '-ar', '16000', '-b:a', '64k', pattern], { stdio: ['ignore', 'ignore', 'pipe'] })
    let errText = ''
    child.stderr.on('data', d => { errText += String(d).slice(-1500) })
    signal.addEventListener('abort', () => { try { child.kill('SIGKILL') } catch { /* ignore */ } }, { once: true })
    child.on('close', code => {
      if (code !== 0) { reject(new Error(`火山模式音频切片失败：${errText.slice(-200)}`)); return }
      const files = fs.readdirSync(outDir).filter(f => f.endsWith('.mp3')).sort().map(f => ({ path: path.join(outDir, f), format: 'mp3' }))
      resolve(files.length ? files : [{ path: filePath, format: path.extname(filePath).slice(1).toLowerCase() || 'mp3' }])
    })
    child.on('error', err => reject(err))
  })
}

export async function transcribeVolcArk(opts: {
  filePath: string
  apiKey: string
  model: string
  baseUrl?: string
  signal: AbortSignal
  fetchImpl?: typeof fetch
  splitFn?: (filePath: string) => Promise<AudioChunk[]>
}): Promise<RawAsrResult> {
  const doFetch = opts.fetchImpl ?? fetch
  const base = (opts.baseUrl?.trim() || 'https://ark.cn-beijing.volces.com/api/v3').replace(/\/+$/, '')
  const chunks = opts.splitFn ? await opts.splitFn(opts.filePath) : await defaultSplitAudioForVolc(opts.filePath, opts.signal)
  const parts: string[] = []
  try {
    for (const chunk of chunks) {
      if (opts.signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
      const b64 = fs.readFileSync(chunk.path).toString('base64')
      const body = {
        model: opts.model,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'input_audio', input_audio: { data: b64, format: chunk.format } },
              { type: 'text', text: '请将这段录音逐字转写成文字，保留真实原话内容，不要总结、不要解释、不要添加编号或时间戳。只输出纯转写文本。' },
            ],
          },
        ],
      }
      const res = await doFetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${opts.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: opts.signal,
      })
      const rawText = await res.text()
      if (!res.ok) throw new Error(`火山方舟转写接口 HTTP ${res.status}：${rawText.slice(0, 200)}`)
      let textOut = ''
      try {
        const data = JSON.parse(rawText) as { choices?: { message?: { content?: string | { type?: string; text?: string }[] } }[] }
        const c = data.choices?.[0]?.message?.content
        textOut = typeof c === 'string' ? c : Array.isArray(c) ? c.map(x => x.text || '').join('') : ''
      } catch { textOut = rawText }
      parts.push(textOut.trim())
    }
  } finally {
    // 清理自动切片的临时目录（测试注入路径不是自动切片目录，仅当目录名匹配 volc-chunks- 时清理）
    const tempDirs = new Set(chunks.map(c => path.dirname(c.path)).filter(d => path.basename(d).startsWith('volc-chunks-')))
    for (const d of tempDirs) { try { fs.rmSync(d, { recursive: true, force: true }) } catch { /* ignore */ } }
  }
  const full = parts.join('')
  return {
    text: full,
    segments: buildSegmentsFromText(full, Math.max(10, full.length / 4)),
    durationSec: Math.max(10, Math.round(full.length / 4)),
    estimatedTimestamps: true,
    provider: 'volcengine-ark',
    model: opts.model,
  }
}
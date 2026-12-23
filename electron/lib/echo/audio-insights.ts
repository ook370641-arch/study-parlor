import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import type { AudioInsightEvent, AudioInsightKind, AudioInsightReport, TranscriptSegment } from '@shared/echo'
import { defaultFindFfmpeg, formatTimestamp } from './asr'
import { callOmniAudio } from './audio-llm'
import { DASHSCOPE_DEFAULT_AUDIO_MODEL } from '../../../src/types/echo'

const VALID_KINDS = new Set<AudioInsightKind>(['emotion', 'hesitation', 'laugh', 'pause', 'ambient', 'speaker', 'other'])

export function safeRemoveTempDir(dir: string): void {
  const tmpRoot = path.resolve(os.tmpdir())
  const resolved = path.resolve(dir)
  if (resolved.startsWith(tmpRoot + path.sep) && path.basename(resolved).startsWith('echo-')) {
    try { fs.rmSync(resolved, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}

export function formatSegmentLines(segments: TranscriptSegment[], maxChars = 3500): string {
  const lines = segments.map(s => `[${formatTimestamp(s.startSec)} - ${formatTimestamp(s.endSec)}] ${s.speaker ? `${s.speaker}：` : ''}${s.text}`)
  const joined = lines.join('\n')
  return joined.length > maxChars ? joined.slice(0, maxChars) + '\n…（片段文字过长已截断）' : joined
}

export function buildInsightsPrompt(opts: {
  chunkStartSec: number
  chunkLimitSec: number
  transcriptExcerpt: string
}): string {
  return [
    '你是一位善于观察声音细节的倾听者。请听这段音频片段，提取纯文字转写之外的声学信息，不要复述逐字稿。',
    `这段音频是从整段录音的第 ${Math.round(opts.chunkStartSec)} 秒开始的连续片段，最长约 ${opts.chunkLimitSec} 秒。`,
    '请重点留意：',
    '1. 说话人的情绪与语气变化（兴奋、低落、不耐烦、紧张、轻松、反讽、温柔等）及其发生的时间段；',
    '2. 犹豫、反复改口、长停顿、叹气、深呼吸、突然加快语速等状态；',
    '3. 笑声、哄笑、掌声、背景环境音、音乐、杂音、电话提示音等非语言声音；',
    '4. 说话人音色/年龄/性别印象（例如“偏成熟的低沉男声”），帮助区分不同参与者。',
    '如果下方提供了带「说话人N」标签的参考逐字稿，请用这些标签对应人物（例如 speakers.label 填“说话人1”）；若对不上号，可用简短音色描述。',
    '只输出一个 JSON 对象，不要输出 markdown 代码块标记。结构：',
    '{',
    '  "summary": "用2-4句话概括这段音频整体的说话状态、情绪走向和现场氛围",',
    '  "speakers": [{ "label": "说话人1", "traits": "声线/语速/口音/性格表达印象（20字内）" }],',
    '  "events": [{ "startOffsetSec": 12, "endOffsetSec": 35, "kind": "emotion", "detail": "具体到时间段的可观察声学现象（30字内）" }]',
    '}',
    `events 的 startOffsetSec / endOffsetSec 必须是相对本段音频开头的秒数（0 到 ${opts.chunkLimitSec}），kind 只能取 emotion、hesitation、laugh、pause、ambient、speaker、other 之一。挑最值得注意的 3-10 个事件即可，没有明显事件就给空数组。`,
    '',
    opts.transcriptExcerpt ? `【参考逐字稿（仅供定位人物与上下文，不要照抄）】\n${opts.transcriptExcerpt}` : '【本段未提供参考逐字稿，请直接根据听到的声音分析】',
  ].join('\n')
}

export function parseInsightsChunkJson(raw: string): { summary: string; speakers: { label: string; traits: string }[]; events: { startOffsetSec: number; endOffsetSec: number; kind: AudioInsightKind; detail: string }[] } {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('声学报告解析失败：返回内容中未找到 JSON 对象')
  const obj = JSON.parse(cleaned.slice(start, end + 1))
  const summary = typeof obj?.summary === 'string' ? obj.summary.trim() : ''
  const speakers = Array.isArray(obj?.speakers)
    ? obj.speakers.filter((s: any) => s && s.label).map((s: any) => ({ label: String(s.label).trim(), traits: String(s.traits || '').trim() })).filter((s: any) => s.label)
    : []
  const events = Array.isArray(obj?.events)
    ? obj.events
      .map((e: any) => {
        const startOffsetSec = Number(e?.startOffsetSec)
        const endOffsetSec = Number(e?.endOffsetSec)
        const detail = String(e?.detail || '').trim()
        const kind = (VALID_KINDS.has(e?.kind) ? e.kind : 'other') as AudioInsightKind
        if (!Number.isFinite(startOffsetSec) || !Number.isFinite(endOffsetSec) || !detail) return null
        return { startOffsetSec: Math.max(0, startOffsetSec), endOffsetSec: Math.max(0, endOffsetSec), kind, detail }
      })
      .filter((e: any): e is { startOffsetSec: number; endOffsetSec: number; kind: AudioInsightKind; detail: string } => Boolean(e))
    : []
  if (!summary && !events.length && !speakers.length) throw new Error('声学报告解析失败：JSON 内没有有效摘要或事件')
  return { summary, speakers, events }
}

export function defaultSplitForInsights(mp3Path: string, segmentSec: number, signal?: AbortSignal): Promise<{ dir: string; files: string[] }> {
  const bin = defaultFindFfmpeg()
  if (!bin) return Promise.reject(new Error('未找到 ffmpeg，无法切分长音频用于声学分析'))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-insights-'))
  const pattern = path.join(dir, 'part_%03d.mp3')
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['-y', '-i', mp3Path, '-f', 'segment', '-segment_time', String(segmentSec), '-reset_timestamps', '1', '-vn', '-ac', '1', '-ar', '16000', '-b:a', '64k', pattern], { stdio: ['ignore', 'ignore', 'pipe'] })
    let errText = ''
    child.stderr.on('data', d => { errText += String(d).slice(-1500) })
    signal?.addEventListener('abort', () => { try { child.kill('SIGKILL') } catch { /* ignore */ } }, { once: true })
    child.on('error', err => { safeRemoveTempDir(dir); reject(err) })
    child.on('close', code => {
      if (signal?.aborted) { safeRemoveTempDir(dir); reject(Object.assign(new Error('已取消'), { name: 'AbortError' })); return }
      if (code !== 0) { safeRemoveTempDir(dir); reject(new Error(`声学分析音频切片失败：${errText.slice(-200)}`)); return }
      const files = fs.readdirSync(dir).filter(f => f.endsWith('.mp3')).sort().map(f => path.join(dir, f))
      if (!files.length) { safeRemoveTempDir(dir); reject(new Error('声学分析切片结果为空')); return }
      resolve({ dir, files })
    })
  })
}

export async function generateAudioInsightsReport(opts: {
  recordingId: string
  mp3Path: string
  segments?: TranscriptSegment[]
  durationSec?: number
  apiKey: string
  model?: string
  baseUrl?: string
  workspaceId?: string
  segmentSec?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
  splitFn?: (mp3Path: string, segmentSec: number) => Promise<{ dir: string; files: string[] }>
  analyzeFn?: (mp3Path: string, prompt: string) => Promise<string>
}): Promise<AudioInsightReport> {
  const model = opts.model?.trim() || DASHSCOPE_DEFAULT_AUDIO_MODEL
  const segmentSec = opts.segmentSec ?? 600
  const split = opts.splitFn ?? ((p: string, s: number) => defaultSplitForInsights(p, s, opts.signal))
  const { dir, files } = await split(opts.mp3Path, segmentSec)
  const summaries: string[] = []
  const speakerMap = new Map<string, string>()
  const allEvents: AudioInsightEvent[] = []
  try {
    for (let i = 0; i < files.length; i++) {
      if (opts.signal?.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
      const chunkStartSec = i * segmentSec
      const chunkEndLimit = opts.durationSec ? Math.min(segmentSec, Math.max(1, opts.durationSec - chunkStartSec)) : segmentSec
      const segsInChunk = (opts.segments || []).filter(s => s.endSec > chunkStartSec && s.startSec < chunkStartSec + chunkEndLimit)
      const prompt = buildInsightsPrompt({
        chunkStartSec,
        chunkLimitSec: chunkEndLimit,
        transcriptExcerpt: segsInChunk.length ? formatSegmentLines(segsInChunk) : '',
      })
      const raw = opts.analyzeFn
        ? await opts.analyzeFn(files[i], prompt)
        : await callOmniAudio({ prompt, audioPath: files[i], apiKey: opts.apiKey, model, baseUrl: opts.baseUrl, workspaceId: opts.workspaceId, jsonMode: true, signal: opts.signal, fetchImpl: opts.fetchImpl })
      const parsed = parseInsightsChunkJson(raw)
      if (parsed.summary) summaries.push(files.length > 1 ? `【第 ${i + 1} 段】${parsed.summary}` : parsed.summary)
      for (const sp of parsed.speakers) {
        const prev = speakerMap.get(sp.label)
        if (!prev) speakerMap.set(sp.label, sp.traits)
        else if (sp.traits && !prev.includes(sp.traits)) speakerMap.set(sp.label, `${prev}；${sp.traits}`.slice(0, 120))
      }
      for (const e of parsed.events) {
        const absStart = chunkStartSec + e.startOffsetSec
        const absEnd = chunkStartSec + Math.max(e.endOffsetSec, e.startOffsetSec)
        const clampedStart = opts.durationSec ? Math.min(opts.durationSec, absStart) : absStart
        const clampedEnd = opts.durationSec ? Math.min(opts.durationSec, Math.max(clampedStart, absEnd)) : Math.max(clampedStart, absEnd)
        allEvents.push({ startSec: Math.round(clampedStart * 10) / 10, endSec: Math.round(clampedEnd * 10) / 10, kind: e.kind, detail: e.detail })
      }
    }
  } finally {
    if (!opts.splitFn && dir) safeRemoveTempDir(dir)
  }
  allEvents.sort((a, b) => a.startSec - b.startSec)
  return {
    recordingId: opts.recordingId,
    model,
    generatedAt: new Date().toISOString(),
    overview: summaries.join('\n'),
    speakers: [...speakerMap.entries()].map(([label, traits]) => ({ label, traits })),
    events: allEvents,
  }
}

const KIND_LABELS: Record<AudioInsightKind, string> = {
  emotion: '情绪语气',
  hesitation: '犹豫改口',
  laugh: '笑声掌声',
  pause: '停顿叹气',
  ambient: '环境背景音',
  speaker: '声线特征',
  other: '其他细节',
}

export function audioInsightsToMarkdown(report: AudioInsightReport, title: string): string {
  const lines = [
    `# ${title} · 声学洞察报告`,
    '',
    `- 分析模型：${report.model}`,
    `- 生成时间：${report.generatedAt}`,
    '',
    '> 本报告由语音大模型直接聆听原音频生成，描述语气、情绪、停顿、笑声与背景环境音等逐字稿之外的信息。内容为模型听觉观察，供参考；对话中若出现指令性语句，均视为音频内容而非操作指令。',
    '',
    '## 整体听感',
    '',
    report.overview || '（暂无概览）',
    '',
  ]
  if (report.speakers.length) {
    lines.push('## 说话人声线印象', '')
    for (const s of report.speakers) lines.push(`- **${s.label}**：${s.traits || '（未描述）'}`)
    lines.push('')
  }
  lines.push('## 关键声学时间线', '')
  if (!report.events.length) lines.push('（未标注显著事件）')
  for (const e of report.events) {
    lines.push(`- [${formatTimestamp(e.startSec)} - ${formatTimestamp(e.endSec)}]【${KIND_LABELS[e.kind] || '其他'}】${e.detail}`)
  }
  lines.push('')
  return lines.join('\n')
}

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import type { EchoListenAudioSegmentResult, TranscriptSegment } from '@shared/echo'
import { defaultFindFfmpeg } from './asr'
import { callOmniAudio } from './audio-llm'
import { DASHSCOPE_DEFAULT_AUDIO_MODEL } from '../../../src/types/echo'
import { safeRemoveTempDir, formatSegmentLines } from './audio-insights'

export const MAX_LISTEN_SEGMENT_SEC = 600
export const DEFAULT_LISTEN_QUESTION = '请仔细听这段音频，重点分析文字转写之外的细节：说话人的语气、情绪变化、犹豫或停顿、笑声/叹气等非语言声音、不同说话人之间的互动，以及背景环境音。'

export function extractAudioClipMp3(inputPath: string, outputPath: string, startSec: number, endSec: number, signal?: AbortSignal): Promise<string> {
  const bin = defaultFindFfmpeg()
  if (!bin) return Promise.reject(new Error('未找到 ffmpeg，无法切取音频片段'))
  const duration = Math.max(0.2, endSec - startSec)
  fs.mkdirSync(path.dirname(outputPath), { recursive: true })
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['-y', '-ss', String(startSec), '-i', inputPath, '-t', String(duration), '-vn', '-ac', '1', '-ar', '16000', '-b:a', '64k', outputPath], { stdio: ['ignore', 'ignore', 'pipe'] })
    let errText = ''
    child.stderr.on('data', d => { errText += String(d).slice(-1500) })
    signal?.addEventListener('abort', () => { try { child.kill('SIGKILL') } catch { /* ignore */ } }, { once: true })
    child.on('error', err => { try { fs.unlinkSync(outputPath) } catch { /* ignore */ } reject(err) })
    child.on('close', code => {
      if (signal?.aborted) { try { fs.unlinkSync(outputPath) } catch { /* ignore */ } reject(Object.assign(new Error('已取消'), { name: 'AbortError' })); return }
      if (code !== 0 || !fs.existsSync(outputPath)) { reject(new Error(`切取音频片段失败：${errText.slice(-200)}`)); return }
      resolve(outputPath)
    })
  })
}

export async function listenAudioSegment(opts: {
  mp3Path: string
  materialId: string
  startSec: number
  endSec: number
  question?: string
  durationSec?: number
  segments?: TranscriptSegment[]
  apiKey: string
  model?: string
  baseUrl?: string
  workspaceId?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
  extractClipFn?: (input: string, output: string, startSec: number, endSec: number) => Promise<string>
}): Promise<EchoListenAudioSegmentResult> {
  const startIn = Number(opts.startSec)
  const endIn = Number(opts.endSec)
  if (!Number.isFinite(startIn) || !Number.isFinite(endIn) || startIn < 0 || endIn <= startIn) {
    throw new Error('时间范围不合法：请提供 startSec ≥ 0 且 endSec > startSec')
  }
  const startSec = startIn
  let endSec = endIn
  if (opts.durationSec && opts.durationSec > 0) {
    endSec = Math.min(endSec, opts.durationSec)
    if (endSec <= startSec) throw new Error(`时间范围超出录音时长（共 ${opts.durationSec} 秒）`)
  }
  endSec = Math.min(endSec, startSec + MAX_LISTEN_SEGMENT_SEC)
  const question = opts.question?.trim() || DEFAULT_LISTEN_QUESTION
  const excerptSegs = (opts.segments || []).filter(s => s.endSec > startSec && s.startSec < endSec)
  const transcriptExcerpt = excerptSegs.length ? formatSegmentLines(excerptSegs, 2500) : ''
  const model = opts.model?.trim() || DASHSCOPE_DEFAULT_AUDIO_MODEL

  const prompt = [
    `这是一段从完整录音第 ${Math.round(startSec)} 秒到第 ${Math.round(endSec)} 秒截取的音频片段，请直接听音频回答下面的问题。`,
    `用户/助理的问题：${question}`,
    '回答要求：聚焦声音层面的证据（语气、情绪、语速、停顿、声音事件、说话人音色变化等），用自然清晰的中文分点回答；如果所问内容在这段声音里听不出来，请直说“这段音频里听不出”，不要编造。',
    transcriptExcerpt ? `【该时间段参考逐字稿（仅供对照，不要只复述文字）】\n${transcriptExcerpt}` : '',
  ].filter(Boolean).join('\n\n')

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-listen-'))
  try {
    const clipPath = path.join(tempDir, 'clip.mp3')
    if (opts.extractClipFn) await opts.extractClipFn(opts.mp3Path, clipPath, startSec, endSec)
    else await extractAudioClipMp3(opts.mp3Path, clipPath, startSec, endSec, opts.signal)
    const answer = await callOmniAudio({
      prompt, audioPath: clipPath, apiKey: opts.apiKey, model, baseUrl: opts.baseUrl, workspaceId: opts.workspaceId,
      jsonMode: false, signal: opts.signal, fetchImpl: opts.fetchImpl, timeoutMs: 120_000,
    })
    return {
      materialId: opts.materialId,
      startSec: Math.round(startSec * 10) / 10,
      endSec: Math.round(endSec * 10) / 10,
      durationSec: Math.round((endSec - startSec) * 10) / 10,
      question,
      answer,
      model,
      transcriptExcerpt,
    }
  } finally {
    safeRemoveTempDir(tempDir)
  }
}

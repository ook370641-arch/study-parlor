import fs from 'node:fs'
import path from 'node:path'
import type { AudioInsightReport, EchoListenAudioSegmentResult, RecordingMaterial, TranscriptData } from '@shared/echo'
import { assertInsideEchoDir, getEchoDir, readJsonSafe, writeJsonAtomic } from './storage'
import { generateAudioInsightsReport, audioInsightsToMarkdown } from './audio-insights'
import { listenAudioSegment } from './listen-segment'
import { findOriginalAudioPath, getRecordingDir } from './recording-store'
import { getEchoResetEpoch } from './reset-state'

export function assertSafeMaterialId(materialId: string): string {
  const id = String(materialId || '').trim()
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('素材 ID 格式不合法')
  return id
}

function insightsPaths(libraryPath: string, materialId: string): { jsonPath: string; mdPath: string } {
  const id = assertSafeMaterialId(materialId)
  const dir = path.join(getEchoDir(libraryPath), 'audio-insights')
  return {
    jsonPath: assertInsideEchoDir(libraryPath, path.join(dir, `${id}.json`)),
    mdPath: assertInsideEchoDir(libraryPath, path.join(dir, `${id}.md`)),
  }
}

export function readAudioInsights(libraryPath: string, materialId: string): AudioInsightReport | null {
  const { jsonPath } = insightsPaths(libraryPath, materialId)
  const legacy = readJsonSafe<AudioInsightReport | null>(jsonPath, null)
  if (legacy) return legacy
  try {
    const mirror = path.join(getRecordingDir(libraryPath, materialId), 'insights.json')
    return readJsonSafe<AudioInsightReport | null>(mirror, null)
  } catch { return null }
}

export function writeAudioInsights(libraryPath: string, report: AudioInsightReport, title: string, expectedEpoch?: number): AudioInsightReport {
  if (expectedEpoch !== undefined && expectedEpoch !== getEchoResetEpoch()) return report
  const { jsonPath, mdPath } = insightsPaths(libraryPath, report.recordingId)
  writeJsonAtomic(jsonPath, report)
  fs.writeFileSync(mdPath, audioInsightsToMarkdown(report, title), 'utf8')
  const recDir = getRecordingDir(libraryPath, report.recordingId)
  if (fs.existsSync(recDir)) {
    writeJsonAtomic(path.join(recDir, 'insights.json'), report)
    fs.writeFileSync(path.join(recDir, 'insights.md'), audioInsightsToMarkdown(report, title), 'utf8')
  }
  return report
}

export function findMaterialAudioPath(libraryPath: string, material: RecordingMaterial): string {
  const audioDir = assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'audio'))
  const recMp3 = path.join(getRecordingDir(libraryPath, material.id), 'audio-16k.mp3')
  if (fs.existsSync(recMp3)) return recMp3
  const mp3 = assertInsideEchoDir(libraryPath, path.join(audioDir, `${material.id}-16k.mp3`))
  if (fs.existsSync(mp3)) return mp3
  const original = findOriginalAudioPath(libraryPath, material)
  if (original) return original
  throw new Error('找不到该素材的原始音频文件（示例录音或纯文本导入没有可复听的音频）')
}

export async function generateAndStoreAudioInsights(opts: {
  libraryPath: string
  material: RecordingMaterial
  transcript: TranscriptData | null
  apiKey: string
  model: string
  baseUrl?: string
  workspaceId?: string
  signal?: AbortSignal
  expectedEpoch?: number
  fetchImpl?: typeof fetch
  splitFn?: (mp3Path: string, segmentSec: number) => Promise<{ dir: string; files: string[] }>
  analyzeFn?: (mp3Path: string, prompt: string) => Promise<string>
}): Promise<AudioInsightReport> {
  const audioPath = findMaterialAudioPath(opts.libraryPath, opts.material)
  const report = await generateAudioInsightsReport({
    recordingId: opts.material.id,
    mp3Path: audioPath,
    segments: opts.transcript?.segments || [],
    durationSec: opts.transcript?.durationSec || opts.material.durationSec || undefined,
    apiKey: opts.apiKey,
    model: opts.model,
    baseUrl: opts.baseUrl,
    workspaceId: opts.workspaceId,
    signal: opts.signal,
    fetchImpl: opts.fetchImpl,
    splitFn: opts.splitFn,
    analyzeFn: opts.analyzeFn,
  })
  return writeAudioInsights(opts.libraryPath, report, opts.material.title, opts.expectedEpoch)
}

export async function runListenOnMaterial(opts: {
  libraryPath: string
  material: RecordingMaterial
  transcript: TranscriptData | null
  startSec: number
  endSec: number
  question?: string
  apiKey: string
  model: string
  baseUrl?: string
  workspaceId?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
  extractClipFn?: (input: string, output: string, startSec: number, endSec: number) => Promise<string>
}): Promise<EchoListenAudioSegmentResult> {
  const audioPath = findMaterialAudioPath(opts.libraryPath, opts.material)
  return listenAudioSegment({
    mp3Path: audioPath,
    materialId: opts.material.id,
    startSec: opts.startSec,
    endSec: opts.endSec,
    question: opts.question,
    durationSec: opts.transcript?.durationSec || opts.material.durationSec || undefined,
    segments: opts.transcript?.segments || [],
    apiKey: opts.apiKey,
    model: opts.model,
    baseUrl: opts.baseUrl,
    workspaceId: opts.workspaceId,
    signal: opts.signal,
    fetchImpl: opts.fetchImpl,
    extractClipFn: opts.extractClipFn,
  })
}

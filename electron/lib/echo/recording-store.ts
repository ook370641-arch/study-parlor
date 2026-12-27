import fs from 'node:fs'
import path from 'node:path'
import type { RecordingMaterial, RecordingParseRun, TranscriptData } from '@shared/echo'
import { assertInsideEchoDir, getEchoDir, readJsonSafe, writeJsonAtomic } from './storage'
import { transcriptToMarkdown } from './asr'

export function assertSafeRecordingId(materialId: string): string {
  const id = String(materialId || '').trim()
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) throw new Error('录音素材 ID 格式不合法')
  return id
}

export function getRecordingsRoot(libraryPath: string): string {
  return assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'recordings'))
}

export function getRecordingDir(libraryPath: string, materialId: string): string {
  const id = assertSafeRecordingId(materialId)
  return assertInsideEchoDir(libraryPath, path.join(getRecordingsRoot(libraryPath), id))
}

export function ensureRecordingDir(libraryPath: string, materialId: string): string {
  const dir = getRecordingDir(libraryPath, materialId)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function getRecordingTranscodePath(libraryPath: string, materialId: string): string {
  return path.join(ensureRecordingDir(libraryPath, materialId), 'audio-16k.mp3')
}

function materialsFile(libraryPath: string): string {
  return assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'materials.json'))
}

export function readMaterialRecords(libraryPath: string): RecordingMaterial[] {
  return readJsonSafe<RecordingMaterial[]>(materialsFile(libraryPath), [])
}

export function writeMaterialRecords(libraryPath: string, list: RecordingMaterial[]): void {
  writeJsonAtomic(materialsFile(libraryPath), list)
}

export function patchMaterialRecord(
  libraryPath: string,
  materialId: string,
  partial: Partial<RecordingMaterial>,
): RecordingMaterial | null {
  const id = assertSafeRecordingId(materialId)
  const list = readMaterialRecords(libraryPath)
  const idx = list.findIndex(m => m.id === id)
  if (idx < 0) return null
  const next = { ...list[idx], ...partial }
  list[idx] = next
  writeMaterialRecords(libraryPath, list)
  if (next.parseRuns) writeRecordingRuns(libraryPath, id, next.parseRuns)
  return next
}

export function writeRecordingRuns(libraryPath: string, materialId: string, runs: RecordingParseRun[]): void {
  const dir = getRecordingDir(libraryPath, materialId)
  if (!fs.existsSync(dir)) return
  writeJsonAtomic(path.join(dir, 'runs.json'), runs)
}

export function findOriginalAudioPath(libraryPath: string, materialOrId: RecordingMaterial | string): string | null {
  const material = typeof materialOrId === 'string' ? undefined : materialOrId
  const id = assertSafeRecordingId(typeof materialOrId === 'string' ? materialOrId : materialOrId.id)
  const dir = getRecordingDir(libraryPath, id)
  if (fs.existsSync(dir)) {
    const original = fs.readdirSync(dir).filter(f => /^original\.[a-z0-9]+$/i.test(f)).sort()[0]
    if (original) return path.join(dir, original)
  }
  const audioDir = assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'audio'))
  const ext = material?.fileName ? path.extname(material.fileName) : ''
  if (ext) {
    const named = assertInsideEchoDir(libraryPath, path.join(audioDir, `${id}${ext}`))
    if (fs.existsSync(named)) return named
  }
  if (fs.existsSync(audioDir)) {
    const legacy = fs.readdirSync(audioDir).find(f => f.startsWith(`${id}.`) && !f.startsWith(`${id}-`))
    if (legacy) return assertInsideEchoDir(libraryPath, path.join(audioDir, legacy))
  }
  const candidate = material?.audioPath || ''
  if (candidate) {
    try {
      const safe = assertInsideEchoDir(libraryPath, candidate)
      if (fs.existsSync(safe) && !safe.endsWith('-16k.mp3')) return safe
    } catch { /* ignore external or invalid cached path */ }
  }
  return null
}

export function writeRecordingTranscript(libraryPath: string, transcript: TranscriptData): TranscriptData {
  const id = assertSafeRecordingId(transcript.recordingId)
  const dir = ensureRecordingDir(libraryPath, id)
  const audioPath = transcript.audioPath || findOriginalAudioPath(libraryPath, id) || undefined
  const stored: TranscriptData = { ...transcript, ...(audioPath ? { audioPath } : {}) }
  writeJsonAtomic(path.join(dir, 'transcript.json'), stored)
  fs.writeFileSync(path.join(dir, 'transcript.md'), transcriptToMarkdown(stored), 'utf8')
  const legacyDir = assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'transcripts'))
  fs.mkdirSync(legacyDir, { recursive: true })
  writeJsonAtomic(path.join(legacyDir, `${id}.json`), stored)
  fs.writeFileSync(path.join(legacyDir, `${id}.md`), transcriptToMarkdown(stored), 'utf8')
  return stored
}

export function readRecordingTranscript(libraryPath: string, materialId: string): TranscriptData | null {
  const id = assertSafeRecordingId(materialId)
  const canonical = path.join(getRecordingDir(libraryPath, id), 'transcript.json')
  if (fs.existsSync(canonical)) return readJsonSafe<TranscriptData | null>(canonical, null)
  const legacy = assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'transcripts', `${id}.json`))
  return readJsonSafe<TranscriptData | null>(legacy, null)
}

export function deleteRecordingFiles(libraryPath: string, materialId: string): void {
  const id = assertSafeRecordingId(materialId)
  const dir = getRecordingDir(libraryPath, id)
  if (path.dirname(path.resolve(dir)) !== path.resolve(getRecordingsRoot(libraryPath))) {
    throw new Error('录音目录越界')
  }
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true })

  const echoDir = getEchoDir(libraryPath)
  const audioDir = assertInsideEchoDir(libraryPath, path.join(echoDir, 'audio'))
  if (fs.existsSync(audioDir)) {
    for (const file of fs.readdirSync(audioDir)) {
      if (!file.startsWith(`${id}.`) && !file.startsWith(`${id}-`)) continue
      fs.rmSync(assertInsideEchoDir(libraryPath, path.join(audioDir, file)), { force: true })
    }
  }
  for (const ext of ['.json', '.md']) {
    fs.rmSync(assertInsideEchoDir(libraryPath, path.join(echoDir, 'transcripts', `${id}${ext}`)), { force: true })
    fs.rmSync(assertInsideEchoDir(libraryPath, path.join(echoDir, 'audio-insights', `${id}${ext}`)), { force: true })
  }
}


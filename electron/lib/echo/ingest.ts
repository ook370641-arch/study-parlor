import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { RecordingMaterial, TranscriptData, TranscriptSegment } from '@shared/echo'
import { assertInsideEchoDir, getEchoDir, ensureEchoWorkspace, readJsonSafe, writeJsonAtomic } from './storage'
import { buildSegmentsFromText, cleanSegments, transcriptToMarkdown, type RawAsrResult } from './asr'
import { getFixtureData } from './fixtures'
import { classifyIngestFailure } from './ingest-error'

type JobKind = 'audio' | 'fixture' | 'text'
type QueueJob = { materialId: string; kind: JobKind; fixtureKind?: 'meeting' | 'cafe'; presetText?: string; sourcePath?: string }
type SummaryOut = { title: string; summary: string; tags: string[] }

export type IngestDeps = {
  libraryPath: string
  transcribe: (filePath: string, signal: AbortSignal, onProgress?: (progressText: string) => void) => Promise<RawAsrResult>
  convert: (inputPath: string, outputPath: string, signal: AbortSignal) => Promise<string>
  summarize: (text: string) => Promise<SummaryOut>
  emit?: (materials: RecordingMaterial[]) => void
  sizeThresholdBytes?: number
  splitAsr?: (mp3Path: string, signal: AbortSignal) => Promise<{ path: string }[]>
  audioLimits?: () => { maxInputBytes?: number; splitLongAudio?: boolean; stepTimeoutMs?: number }
  summaryTimeoutMs?: number
  afterTranscript?: (material: RecordingMaterial, transcript: TranscriptData, signal: AbortSignal) => Promise<void>
  onMaterialReady?: (material: RecordingMaterial, transcript: TranscriptData) => void | Promise<void>
}

const ALLOWED_AUDIO_EXTS = new Set(['.mp3', '.m4a', '.wav', '.webm', '.ogg', '.mp4', '.aac', '.flac'])
const FINGERPRINT_TTL_MS = 10 * 60_000
const ACTIVE_MATERIAL_STATUSES = new Set<RecordingMaterial['status']>(['queued', 'transcoding', 'transcribing', 'summarizing'])

export function firstSentencesSummary(text: string): string {
  const parts = text.split(/(?<=[。！？!?])/).map(s => s.trim()).filter(Boolean)
  const joined = parts.slice(0, 2).join('') || text.slice(0, 100)
  return joined.length > 100 ? joined.slice(0, 100) : joined
}

export class IngestEngine {
  private queue: QueueJob[] = []
  private meta = new Map<string, QueueJob>()
  private activeCtl: AbortController | null = null
  private activeId: string | null = null
  private working = false
  private waiters: (() => void)[] = []
  private recentFingerprints = new Map<string, { materialId: string; at: number }>()

  constructor(private deps: IngestDeps) {
    ensureEchoWorkspace(deps.libraryPath)
  }

  private materialsFile(): string {
    return assertInsideEchoDir(this.deps.libraryPath, path.join(getEchoDir(this.deps.libraryPath), 'materials.json'))
  }

  listMaterials(): RecordingMaterial[] {
    return readJsonSafe<RecordingMaterial[]>(this.materialsFile(), [])
  }

  private saveMaterials(list: RecordingMaterial[]): void {
    writeJsonAtomic(this.materialsFile(), list)
    this.deps.emit?.(list)
  }

  private upsert(item: RecordingMaterial): void {
    const list = this.listMaterials()
    const i = list.findIndex(m => m.id === item.id)
    if (i >= 0) list[i] = item
    else list.unshift(item)
    this.saveMaterials(list)
  }

  private patch(id: string, patch: Partial<RecordingMaterial>): RecordingMaterial | null {
    const list = this.listMaterials()
    const idx = list.findIndex(m => m.id === id)
    if (idx < 0) return null
    const next = { ...list[idx], ...patch }
    list[idx] = next
    this.saveMaterials(list)
    return next
  }

  updateMaterialMeta(id: string, partial: Partial<RecordingMaterial>): RecordingMaterial | null {
    return this.patch(id, partial)
  }

  enqueuePaths(paths: string[], sourceType: RecordingMaterial['sourceType'] = 'pick'): RecordingMaterial[] {
    const report = this.enqueuePathsWithReport(paths, sourceType)
    if (paths.length === 1 && !report.added.length && report.failed.length) {
      throw new Error(report.failed[0].reason)
    }
    return report.added
  }

  enqueuePathsWithReport(paths: string[], sourceType: RecordingMaterial['sourceType'] = 'pick'): {
    added: RecordingMaterial[]
    failed: { path: string; reason: string }[]
  } {
    const out: RecordingMaterial[] = []
    const failed: { path: string; reason: string }[] = []
    const maxBytes = this.deps.audioLimits?.().maxInputBytes ?? 60 * 1024 * 1024
    const now = Date.now()
    for (const [key, entry] of this.recentFingerprints) {
      if (now - entry.at > FINGERPRINT_TTL_MS) this.recentFingerprints.delete(key)
    }
    const existingMaterials = this.listMaterials()
    const seenPaths = new Set<string>()
    const candidates: { src: string; ext: string; size: number; fileName: string; fingerprint: string }[] = []

    for (const src of paths) {
      const label = typeof src === 'string' ? src : String(src)
      try {
        if (!src || !fs.existsSync(src) || !fs.statSync(src).isFile()) throw new Error(`文件不存在：${label}`)
        const ext = path.extname(src).toLowerCase()
        if (!ALLOWED_AUDIO_EXTS.has(ext)) throw new Error(`不支持的音频格式 ${ext}（支持 mp3 / m4a / wav / webm / ogg 等）`)
        const stat = fs.statSync(src)
        if (stat.size > maxBytes) throw new Error(`文件超过 ${Math.round(maxBytes / 1024 / 1024)}MB 上限（当前文件 ${(stat.size / 1024 / 1024).toFixed(1)}MB），建议先切分成较短片段再导入`)
        const realSrc = fs.realpathSync(src)
        const fingerprint = `${realSrc}|${stat.size}|${Math.round(stat.mtimeMs)}`
        const fileName = path.basename(src)
        if (seenPaths.has(realSrc) || this.recentFingerprints.has(fingerprint)) continue
        if (existingMaterials.some(m => m.fileName === fileName && m.sizeBytes === stat.size && ACTIVE_MATERIAL_STATUSES.has(m.status))) continue
        seenPaths.add(realSrc)
        candidates.push({ src, ext, size: stat.size, fileName, fingerprint })
      } catch (err) {
        failed.push({ path: label, reason: (err as Error)?.message || '文件读取失败' })
      }
    }

    for (const c of candidates) {
      const id = crypto.randomUUID()
      const dst = assertInsideEchoDir(this.deps.libraryPath, path.join(getEchoDir(this.deps.libraryPath), 'audio', `${id}${c.ext}`))
      try {
        fs.copyFileSync(c.src, dst)
        const m: RecordingMaterial = {
          id, title: c.fileName.replace(/\.[^.]+$/, ''), fileName: c.fileName, format: c.ext.replace('.', ''),
          sizeBytes: c.size, durationSec: 0, sourceType: sourceType === 'drop' || sourceType === 'pick' ? sourceType : 'pick',
          status: 'queued', progressText: '已加入转写队列', provider: 'asr', model: '', tags: [], cardIds: [], createdAt: new Date().toISOString(),
        }
        this.upsert(m)
        const job: QueueJob = { materialId: id, kind: 'audio', sourcePath: dst }
        this.meta.set(id, job)
        this.queue.push(job)
        this.recentFingerprints.set(c.fingerprint, { materialId: id, at: Date.now() })
        out.push(m)
      } catch (err) {
        try { fs.rmSync(dst, { force: true }) } catch { /* ignore partial copy cleanup */ }
        failed.push({ path: c.src, reason: (err as Error)?.message || '音频复制失败' })
      }
    }
    if (candidates.length) this.pump()
    return { added: out, failed }
  }

  enqueueBytes(bytes: Uint8Array, ext: string, title?: string): RecordingMaterial {
    const normExt = (ext.startsWith('.') ? ext : '.' + ext).toLowerCase()
    if (!ALLOWED_AUDIO_EXTS.has(normExt)) throw new Error(`不支持的录音格式：${normExt}`)
    const id = crypto.randomUUID()
    const fileName = `${title?.trim() || '现场录音'}${normExt}`
    const dst = assertInsideEchoDir(this.deps.libraryPath, path.join(getEchoDir(this.deps.libraryPath), 'audio', `${id}${normExt}`))
    fs.writeFileSync(dst, bytes)
    const m: RecordingMaterial = {
      id, title: title?.trim() || `现场录音 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`,
      fileName, format: normExt.slice(1), sizeBytes: bytes.length, durationSec: 0, sourceType: 'mic',
      status: 'queued', progressText: '已加入转写队列', provider: 'asr', model: '', tags: [], cardIds: [], createdAt: new Date().toISOString(),
    }
    this.upsert(m)
    const job: QueueJob = { materialId: id, kind: 'audio', sourcePath: dst }
    this.meta.set(id, job)
    this.queue.push(job)
    this.pump()
    return m
  }

  useFixture(kind: 'meeting' | 'cafe'): RecordingMaterial {
    const data = getFixtureData(kind)
    const id = crypto.randomUUID()
    const m: RecordingMaterial = {
      id, title: data.title, fileName: `${data.title}.txt`, format: 'txt', sizeBytes: JSON.stringify(data).length,
      durationSec: data.durationSec, sourceType: 'fixture', status: 'queued', progressText: '准备载入示例转写',
      provider: 'fixture', model: 'builtin-fixture', tags: [], cardIds: [], createdAt: new Date().toISOString(),
    }
    this.upsert(m)
    const job: QueueJob = { materialId: id, kind: 'fixture', fixtureKind: kind }
    this.meta.set(id, job)
    this.queue.push(job)
    this.pump()
    return m
  }

  importText(text: string, title?: string): RecordingMaterial {
    if (!text.trim()) throw new Error('转写文本不能为空')
    const id = crypto.randomUUID()
    const name = title?.trim() || `导入转写 ${new Date().toLocaleString('zh-CN', { hour12: false })}`
    const m: RecordingMaterial = {
      id, title: name, fileName: `${name}.md`, format: 'txt', sizeBytes: Buffer.byteLength(text, 'utf8'),
      durationSec: 0, sourceType: 'text', status: 'queued', progressText: '准备导入文本',
      provider: 'text', model: '', tags: [], cardIds: [], createdAt: new Date().toISOString(),
    }
    this.upsert(m)
    const job: QueueJob = { materialId: id, kind: 'text', presetText: text }
    this.meta.set(id, job)
    this.queue.push(job)
    this.pump()
    return m
  }

  cancel(id: string): void {
    const idx = this.queue.findIndex(j => j.materialId === id)
    if (idx >= 0) {
      this.queue.splice(idx, 1)
      this.patch(id, { status: 'canceled', progressText: '已取消' })
      this.checkIdle()
      return
    }
    if (this.activeId === id && this.activeCtl) this.activeCtl.abort()
  }

  deleteMaterial(id: string): { ok: boolean; error?: string } {
    if (typeof id !== 'string' || !id) return { ok: false, error: '素材不存在或已删除' }
    const list = this.listMaterials()
    if (!list.some(m => m.id === id)) return { ok: false, error: '素材不存在或已删除' }

    this.queue = this.queue.filter(j => j.materialId !== id)
    this.meta.delete(id)
    if (this.activeId === id && this.activeCtl) this.activeCtl.abort()
    for (const [key, entry] of this.recentFingerprints) {
      if (entry.materialId === id) this.recentFingerprints.delete(key)
    }
    this.saveMaterials(list.filter(m => m.id !== id))

    const echoDir = getEchoDir(this.deps.libraryPath)
    const audioDir = assertInsideEchoDir(this.deps.libraryPath, path.join(echoDir, 'audio'))
    if (fs.existsSync(audioDir)) {
      for (const file of fs.readdirSync(audioDir)) {
        if (!file.startsWith(`${id}.`) && !file.startsWith(`${id}-`)) continue
        const target = assertInsideEchoDir(this.deps.libraryPath, path.join(audioDir, file))
        fs.rmSync(target, { force: true })
      }
    }
    for (const ext of ['.json', '.md']) {
      const target = assertInsideEchoDir(this.deps.libraryPath, path.join(echoDir, 'transcripts', `${id}${ext}`))
      fs.rmSync(target, { force: true })
    }
    this.checkIdle()
    return { ok: true }
  }

  retry(id: string): void {
    const m = this.listMaterials().find(x => x.id === id)
    const job = this.meta.get(id)
    if (!m || !job) throw new Error('找不到可重试的任务记录（重启后的音频任务请重新拖入原文件）')
    if (this.queue.some(j => j.materialId === id) || this.activeId === id) return
    this.patch(id, { status: 'queued', errorMessage: undefined, errorDetail: undefined, progressText: '重新排队中' })
    this.queue.push(job)
    this.pump()
  }

  private async pump(): Promise<void> {
    if (this.working) return
    const job = this.queue.shift()
    if (!job) { this.checkIdle(); return }
    this.working = true
    this.activeId = job.materialId
    const ctl = new AbortController()
    this.activeCtl = ctl
    try {
      const limits = this.deps.audioLimits?.() ?? {}
      const m = this.listMaterials().find(x => x.id === job.materialId)
      if (!m) throw new Error('素材记录不存在')
      let raw: RawAsrResult
      let provider = m.provider || 'asr'
      let model = ''
      let mp3Path = ''
      if (job.kind === 'audio') {
        this.patch(m.id, { status: 'transcoding', progressText: '音频转码中（16kHz 单声道）', errorMessage: undefined, errorDetail: undefined })
        mp3Path = assertInsideEchoDir(this.deps.libraryPath, path.join(getEchoDir(this.deps.libraryPath), 'audio', `${m.id}-16k.mp3`))
        const converted = await this.deps.convert(job.sourcePath!, mp3Path, ctl.signal)
        const mp3Final = converted || mp3Path
        const threshold = this.deps.sizeThresholdBytes ?? 16 * 1024 * 1024
        const fsize = fs.existsSync(mp3Final) ? fs.statSync(mp3Final).size : 0
        if ((limits.splitLongAudio ?? true) && fsize > threshold) {
          this.patch(m.id, { status: 'transcribing', progressText: '正在切分长音频为多个片段…' })
          const chunks = this.deps.splitAsr ? await this.deps.splitAsr(mp3Final, ctl.signal) : [{ path: mp3Final }]
          const mergedSegs: TranscriptSegment[] = []
          const textParts: string[] = []
          let estTotal = false
          let timeOffset = 0
          let totalDur = 0
          let mergedProvider = ''
          let mergedModel = ''
          for (let ci = 0; ci < chunks.length; ci++) {
            this.patch(m.id, { status: 'transcribing', progressText: `语音识别中（第 ${ci + 1}/${chunks.length} 段）` })
            const r = await this.deps.transcribe(chunks[ci].path, ctl.signal)
            if (!mergedProvider && r.provider) mergedProvider = r.provider
            if (!mergedModel && r.model) mergedModel = r.model
            const localSegs = r.segments.length ? r.segments : buildSegmentsFromText(r.text, r.durationSec)
            for (const sg of localSegs) {
              mergedSegs.push({ index: mergedSegs.length + 1, startSec: Math.round((sg.startSec + timeOffset) * 10) / 10, endSec: Math.round((sg.endSec + timeOffset) * 10) / 10, text: sg.text, ...(sg.speaker ? { speaker: sg.speaker } : {}) })
            }
            textParts.push(r.text || localSegs.map(x => x.text).join(''))
            estTotal = estTotal || r.estimatedTimestamps
            timeOffset += Math.max(r.durationSec || 0, localSegs.length ? localSegs[localSegs.length - 1].endSec : 0)
            totalDur += r.durationSec || 0
          }
          raw = { text: textParts.join('\n'), segments: mergedSegs, durationSec: Math.round(totalDur) || Math.round(timeOffset), estimatedTimestamps: estTotal, ...(mergedProvider ? { provider: mergedProvider } : {}), ...(mergedModel ? { model: mergedModel } : {}) }
        } else {
          raw = await this.step(m.id, 'transcribing', '语音识别中（可离开本页）', () => this.deps.transcribe(mp3Final, ctl.signal, text => this.patch(m.id, { progressText: text })), ctl, limits.stepTimeoutMs)
        }
        provider = raw.provider || provider
        model = raw.model || model
      } else if (job.kind === 'fixture') {
        const data = getFixtureData(job.fixtureKind ?? 'meeting')
        raw = { text: data.segments.map(s => s.text).join(''), segments: data.segments, durationSec: data.durationSec, estimatedTimestamps: false }
        provider = 'fixture'
        model = 'builtin-fixture'
      } else {
        raw = { text: job.presetText ?? '', segments: buildSegmentsFromText(job.presetText ?? '', 0), durationSec: 0, estimatedTimestamps: true }
        provider = 'text'
        model = ''
      }

      const baseSegs = raw.segments.length ? raw.segments : buildSegmentsFromText(raw.text, raw.durationSec)
      if (ctl.signal.aborted || !this.listMaterials().some(x => x.id === m.id)) return
      const segments = cleanSegments(baseSegs)
      const plainText = segments.map(s => s.text).join('')
      const durationSec = Math.round(m.durationSec || raw.durationSec || (segments.length ? segments[segments.length - 1].endSec : 0))
      const transcript: TranscriptData = {
        recordingId: m.id, title: m.title, sourceType: m.sourceType, provider, model, durationSec,
        createdAt: new Date().toISOString(), estimatedTimestamps: raw.estimatedTimestamps, rawText: raw.text, segments,
      }
      this.writeTranscript(transcript)

      this.patch(m.id, { status: 'summarizing', progressText: '生成概览摘要中…', provider, model, durationSec })
      let summaryOut: SummaryOut = { title: '', summary: firstSentencesSummary(plainText), tags: [] }
      try {
        const s = await Promise.race([
          this.deps.summarize(plainText.slice(0, 6000)),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error('概览摘要超时')), this.deps.summaryTimeoutMs ?? 30_000)),
        ])
        if (s && s.summary) summaryOut = { title: s.title || m.title, summary: String(s.summary).slice(0, 160), tags: Array.isArray(s.tags) ? s.tags.map(String).slice(0, 4) : [] }
      } catch {
        // 降级保留默认概览，不阻塞 ready
      }
      this.patch(m.id, { status: 'ready', progressText: undefined, title: summaryOut.title || m.title, summary: summaryOut.summary, tags: summaryOut.tags, errorMessage: undefined, errorDetail: undefined })
      if (job.kind === 'audio' && this.deps.afterTranscript) {
        const current = this.listMaterials().find(x => x.id === m.id)
        if (current && !ctl.signal.aborted) {
          try { await this.deps.afterTranscript(current, transcript, ctl.signal) } catch { /* 声学洞察失败不影响已完成的转写 */ }
        }
      }
      if (job.kind === 'audio' && this.deps.onMaterialReady) {
        const current = this.listMaterials().find(x => x.id === m.id)
        if (current && current.status === 'ready' && !current.agentEventAt) {
          const marked = this.patch(current.id, { agentEventAt: new Date().toISOString() }) || current
          try { await this.deps.onMaterialReady(marked, transcript) } catch { /* 事件投递失败不回滚已完成的录音 */ }
        }
      }
    } catch (err) {
      const aborted = ctl.signal.aborted || (err as Error)?.name === 'AbortError'
      if (aborted) {
        this.patch(job.materialId, { status: 'canceled', progressText: '已取消', errorMessage: undefined, errorDetail: undefined })
      } else {
        const f = classifyIngestFailure(err)
        this.patch(job.materialId, { status: 'failed', progressText: f.message, errorMessage: f.message, errorDetail: f.detail })
      }
    } finally {
      this.activeCtl = null
      this.activeId = null
      this.working = false
      this.pump()
    }
  }

  private async step<T>(_id: string, status: RecordingMaterial['status'], progressText: string, fn: () => Promise<T>, ctl: AbortController, timeoutMs?: number): Promise<T> {
    this.patch(_id, { status, progressText })
    const ms = timeoutMs ?? 180_000
    const timer = ms > 0 ? setTimeout(() => ctl.abort(), ms) : null
    try { return await fn() } finally { if (timer) clearTimeout(timer) }
  }

  private writeTranscript(t: TranscriptData): void {
    const dir = path.join(getEchoDir(this.deps.libraryPath), 'transcripts')
    const jsonPath = assertInsideEchoDir(this.deps.libraryPath, path.join(dir, `${t.recordingId}.json`))
    const mdPath = assertInsideEchoDir(this.deps.libraryPath, path.join(dir, `${t.recordingId}.md`))
    writeJsonAtomic(jsonPath, t)
    fs.writeFileSync(mdPath, transcriptToMarkdown(t), 'utf8')
  }

  getTranscript(materialId: string): TranscriptData | null {
    const p = assertInsideEchoDir(this.deps.libraryPath, path.join(getEchoDir(this.deps.libraryPath), 'transcripts', `${materialId}.json`))
    return readJsonSafe<TranscriptData | null>(p, null)
  }

  private checkIdle(): void {
    if (!this.working && this.queue.length === 0) {
      const ws = this.waiters.splice(0)
      for (const w of ws) w()
    }
  }

  waitForIdle(): Promise<void> {
    if (!this.working && this.queue.length === 0) return Promise.resolve()
    return new Promise(resolve => this.waiters.push(resolve))
  }
}

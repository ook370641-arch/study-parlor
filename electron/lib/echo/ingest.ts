import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { EchoAsrProvider, MaterialStatus, RecordingMaterial, RecordingParseRun, TranscriptData, TranscriptSegment } from '@shared/echo'
import { assertInsideEchoDir, getEchoDir, ensureEchoWorkspace, readEchoSettings, readJsonSafe, writeJsonAtomic } from './storage'
import { buildSegmentsFromText, cleanSegments, type RawAsrResult } from './asr'
import { getFixtureData } from './fixtures'
import { classifyIngestFailure, isRetryableIngestError } from './ingest-error'
import { getEchoResetEpoch } from './reset-state'
import {
  deleteRecordingFiles, ensureRecordingDir, findOriginalAudioPath, getRecordingTranscodePath,
  patchMaterialRecord, readRecordingTranscript, writeRecordingRuns, writeRecordingTranscript,
} from './recording-store'

type JobKind = 'audio' | 'fixture' | 'text'
type QueueJob = { materialId: string; kind: JobKind; fixtureKind?: 'meeting' | 'cafe'; presetText?: string; sourcePath?: string; asrProvider?: EchoAsrProvider }
type SummaryOut = { title: string; summary: string; tags: string[] }

export type IngestDeps = {
  libraryPath: string
  transcribe: (filePath: string, signal: AbortSignal, onProgress?: (progressText: string) => void, asrProvider?: EchoAsrProvider, extra?: { resumeTaskId?: string; onTaskSubmitted?: (taskId: string) => void }) => Promise<RawAsrResult>
  convert: (inputPath: string, outputPath: string, signal: AbortSignal, asrProvider?: EchoAsrProvider) => Promise<string>
  resolveAsrProvider?: () => EchoAsrProvider
  resolveScanDir?: () => string
  summarize: (text: string) => Promise<SummaryOut>
  emit?: (materials: RecordingMaterial[]) => void
  sizeThresholdBytes?: number
  splitAsr?: (mp3Path: string, signal: AbortSignal) => Promise<{ path: string; durationSec?: number }[]>
  audioLimits?: (asrProvider?: EchoAsrProvider) => { maxInputBytes?: number; splitLongAudio?: boolean; stepTimeoutMs?: number; convertTimeoutMs?: number }
  summaryTimeoutMs?: number
  retryDelaysMs?: number[]
  insightsTimeoutMs?: number
  afterTranscript?: (material: RecordingMaterial, transcript: TranscriptData, signal: AbortSignal) => Promise<void>
  onMaterialReady?: (material: RecordingMaterial, transcript: TranscriptData, opts?: { forceNewEventId?: boolean }) => void | boolean | Promise<void | boolean>
}

export const ALLOWED_AUDIO_EXTS = new Set(['.mp3', '.m4a', '.wav', '.webm', '.ogg', '.mp4', '.aac', '.flac'])
const FINGERPRINT_TTL_MS = 10 * 60_000
const REUSE_DEBOUNCE_MS = 5_000
const ACTIVE_MATERIAL_STATUSES = new Set<RecordingMaterial['status']>(['queued', 'transcoding', 'transcribing', 'summarizing'])
const SUMMARY_FULL_LIMIT = 80_000

export function isCloudFileLimitError(err: unknown): boolean {
  const t = err instanceof Error ? err.message : String(err ?? '')
  if (/401|403|余额|欠费|api[ _-]?key/i.test(t)) return false
  return /duration.{0,30}(?:limit|exceed|maximum|too long)|file.{0,15}(?:size|duration).{0,20}(?:limit|exceed)|时长.{0,12}(?:超过|超限|限制|上限)|超出.{0,8}(?:时长|大小|限制)|单文件.{0,12}(?:限制|上限)|audio.{0,10}too long/i.test(t)
}
const SUMMARY_CHUNK_LIMIT = 60_000

export function firstSentencesSummary(text: string): string {
  const parts = text.split(/(?<=[。！？!?])/).map(s => s.trim()).filter(Boolean)
  return parts.slice(0, 3).join('') || text.trim()
}

export function isPathInsideDir(dir: string, target: string): boolean {
  if (!dir || !target) return false
  const root = path.resolve(dir)
  const full = path.resolve(target)
  const rel = path.relative(root, full)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(Object.assign(new Error('已取消'), { name: 'AbortError' })); return }
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve() }, Math.max(0, ms))
    const onAbort = () => { clearTimeout(timer); reject(Object.assign(new Error('已取消'), { name: 'AbortError' })) }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  if (!(ms > 0)) return p
  let timer: ReturnType<typeof setTimeout> | null = null
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('概览摘要超时')), ms)
  })
  return Promise.race([p, timeout]).finally(() => { if (timer) clearTimeout(timer) })
}

export function splitTextBySentence(text: string, maxChars: number): string[] {
  const units = text.split(/(?<=[。！？!?\n])/).filter(Boolean)
  const chunks: string[] = []
  let cur = ''
  for (const u of units) {
    if (u.length > maxChars) {
      if (cur) { chunks.push(cur); cur = '' }
      for (let i = 0; i < u.length; i += maxChars) chunks.push(u.slice(i, i + maxChars))
      continue
    }
    if (cur.length + u.length > maxChars && cur) { chunks.push(cur); cur = '' }
    cur += u
  }
  if (cur) chunks.push(cur)
  return chunks.length ? chunks : [text.slice(0, maxChars)]
}

export class IngestEngine {
  private queue: QueueJob[] = []
  private meta = new Map<string, QueueJob>()
  private activeCtl: AbortController | null = null
  private activeId: string | null = null
  private working = false
  private waiters: (() => void)[] = []
  private recentFingerprints = new Map<string, { materialId: string; at: number }>()
  private recentReuseFingerprints = new Map<string, number>()
  private insightsJobs = new Map<string, { ctl: AbortController; timer: ReturnType<typeof setTimeout> }>()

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
    const next = patchMaterialRecord(this.deps.libraryPath, id, patch)
    if (next) this.deps.emit?.(this.listMaterials())
    return next
  }

  private currentAsrProvider(): EchoAsrProvider {
    return this.deps.resolveAsrProvider?.() ?? 'dashscope'
  }

  private patchRun(id: string, runId: string, patch: Partial<RecordingParseRun>): void {
    const current = this.listMaterials().find(m => m.id === id)
    if (!current?.parseRuns) return
    const runs = current.parseRuns.map(r => r.id === runId ? { ...r, ...patch } : r)
    this.patch(id, { parseRuns: runs })
    writeRecordingRuns(this.deps.libraryPath, id, runs)
  }

  updateMaterialMeta(id: string, partial: Partial<RecordingMaterial>): RecordingMaterial | null {
    return this.patch(id, partial)
  }

  enqueuePaths(paths: string[], sourceType: RecordingMaterial['sourceType'] = 'pick'): RecordingMaterial[] {
    const report = this.enqueuePathsWithReport(paths, sourceType)
    if (paths.length === 1 && !report.added.length && !report.reusedMaterialIds?.length && report.failed.length) {
      throw new Error(report.failed[0].reason)
    }
    return report.added
  }

  enqueuePathsWithReport(paths: string[], sourceType: RecordingMaterial['sourceType'] = 'pick', opts?: { scanDir?: string }): {
    added: RecordingMaterial[]
    reusedMaterialIds?: string[]
    failed: { path: string; reason: string }[]
    warnings?: string[]
  } {
    const out: RecordingMaterial[] = []
    const reusedIds: string[] = []
    const reusedJobs: { material: RecordingMaterial; transcript: TranscriptData }[] = []
    const failed: { path: string; reason: string }[] = []
    const warnings: string[] = []
    const asrProvider = this.currentAsrProvider()
    const maxBytes = this.deps.audioLimits?.(asrProvider).maxInputBytes ?? 2 * 1024 * 1024 * 1024
    const now = Date.now()
    for (const [key, entry] of this.recentFingerprints) {
      if (now - entry.at > FINGERPRINT_TTL_MS) this.recentFingerprints.delete(key)
    }
    for (const [key, at] of this.recentReuseFingerprints) {
      if (now - at > REUSE_DEBOUNCE_MS) this.recentReuseFingerprints.delete(key)
    }
    const existingMaterials = this.listMaterials()
    const seenPaths = new Set<string>()
    const candidates: { src: string; ext: string; size: number; fileName: string; fingerprint: string }[] = []
    const scanDir = opts?.scanDir ?? this.deps.resolveScanDir?.() ?? ''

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
        if (seenPaths.has(realSrc)) continue
        if (existingMaterials.some(m => m.fileName === fileName && m.sizeBytes === stat.size && ACTIVE_MATERIAL_STATUSES.has(m.status))) continue
        // 已有 ready 同文件名+同大小且本地有非空 transcript.json 时，直接复用本地转写重跑主助理 LLM，不再调 ASR、不新建素材。
        // 仅对复用做短窗口防抖（防连点排两次重跑），不复用新建素材的 10 分钟指纹 TTL（首次转写完即可立即复用重跑）。
        const readyMatch = existingMaterials.find(m => m.fileName === fileName && m.sizeBytes === stat.size && m.status === 'ready')
        if (readyMatch) {
          if (now - (this.recentReuseFingerprints.get(fingerprint) ?? 0) < REUSE_DEBOUNCE_MS) continue
          const transcript = readRecordingTranscript(this.deps.libraryPath, readyMatch.id)
          if (transcript?.segments?.length) {
            seenPaths.add(realSrc)
            this.recentReuseFingerprints.set(fingerprint, now)
            if (!reusedIds.includes(readyMatch.id)) {
              reusedIds.push(readyMatch.id)
              reusedJobs.push({ material: readyMatch, transcript })
            }
            // 扫描目录内文件复用成功同样移走源文件，避免定时扫描每轮反复触发重跑
            if (scanDir && isPathInsideDir(scanDir, src)) {
              try {
                fs.unlinkSync(src)
              } catch (err) {
                warnings.push(`${fileName} 已复用本地转写，但源文件移出失败，请手动删除：${(err as Error)?.message || '文件被占用'}`)
              }
            }
            continue
          }
        }
        if (this.recentFingerprints.has(fingerprint)) continue
        seenPaths.add(realSrc)
        candidates.push({ src, ext, size: stat.size, fileName, fingerprint })
      } catch (err) {
        failed.push({ path: label, reason: (err as Error)?.message || '文件读取失败' })
      }
    }

    for (const c of candidates) {
      const id = crypto.randomUUID()
      const dst = path.join(ensureRecordingDir(this.deps.libraryPath, id), `original${c.ext}`)
      try {
        fs.copyFileSync(c.src, dst)
        if (fs.statSync(dst).size !== c.size) throw new Error('音频复制校验失败：目标文件大小与源文件不一致')
        const m: RecordingMaterial = {
          id, title: c.fileName.replace(/\.[^.]+$/, ''), fileName: c.fileName, format: c.ext.replace('.', ''),
          sizeBytes: c.size, durationSec: 0,
          sourceType: sourceType === 'drop' || sourceType === 'pick' || sourceType === 'scan' ? sourceType : 'pick',
          status: 'queued', progressText: '已加入转写队列', provider: 'asr', model: '', tags: [], cardIds: [], createdAt: new Date().toISOString(),
          asrProvider, audioPath: dst,
          ingestJob: { kind: 'audio', sourcePath: dst, asrProvider },
        }
        this.upsert(m)
        const job: QueueJob = { materialId: id, kind: 'audio', sourcePath: dst, asrProvider }
        this.meta.set(id, job)
        this.queue.push(job)
        this.recentFingerprints.set(c.fingerprint, { materialId: id, at: Date.now() })
        out.push(m)
        // 统一规则：源路径在扫描目录内则复制校验成功后移走，扫描目录外只复制不删原文件
        if (scanDir && isPathInsideDir(scanDir, c.src)) {
          try {
            if (fs.realpathSync(dst) !== fs.realpathSync(c.src)) fs.unlinkSync(c.src)
          } catch (err) {
            const w = `${path.basename(c.src)} 已入库，但源文件移出失败，请手动删除：${(err as Error)?.message || '文件被占用'}`
            warnings.push(w)
          }
        }
      } catch (err) {
        try { fs.rmSync(path.dirname(dst), { recursive: true, force: true }) } catch { /* ignore partial copy cleanup */ }
        failed.push({ path: c.src, reason: (err as Error)?.message || '音频复制失败' })
      }
    }
    if (candidates.length) this.pump()
    if (reusedJobs.length) this.dispatchReusedMaterials(reusedJobs)
    return {
      added: out,
      ...(reusedIds.length ? { reusedMaterialIds: reusedIds } : {}),
      failed,
      ...(warnings.length ? { warnings } : {}),
    }
  }

  /** 复用本地逐字稿只重跑主助理 LLM：尊重主动事件开关，传 forceNewEventId 保证不被 recording:<id> 幂等去重吞掉 */
  private dispatchReusedMaterials(jobs: { material: RecordingMaterial; transcript: TranscriptData }[]): void {
    if (!this.deps.onMaterialReady || !jobs.length) return
    if (readEchoSettings(this.deps.libraryPath).recordingEventTriggerEnabled === false) return
    const epoch = getEchoResetEpoch()
    void (async () => {
      for (const { material, transcript } of jobs) {
        if (epoch !== getEchoResetEpoch()) return
        const marked = this.patch(material.id, {
          agentEventAt: new Date().toISOString(), agentEventStatus: 'queued', agentEventError: undefined,
        }) || material
        try {
          const dispatched = await this.deps.onMaterialReady!(marked, transcript, { forceNewEventId: true })
          if (epoch !== getEchoResetEpoch()) return
          if (dispatched === false) this.patch(material.id, { agentEventAt: undefined, agentEventStatus: undefined })
        } catch {
          if (epoch !== getEchoResetEpoch()) return
          this.patch(material.id, { agentEventStatus: 'error', agentEventError: '主动事件投递失败，可稍后重试' })
        }
      }
    })().catch(() => {})
  }

  enqueueBytes(bytes: Uint8Array, ext: string, title?: string): RecordingMaterial {
    const normExt = (ext.startsWith('.') ? ext : '.' + ext).toLowerCase()
    if (!ALLOWED_AUDIO_EXTS.has(normExt)) throw new Error(`不支持的录音格式：${normExt}`)
    const id = crypto.randomUUID()
    const fileName = `${title?.trim() || '现场录音'}${normExt}`
    const dst = path.join(ensureRecordingDir(this.deps.libraryPath, id), `original${normExt}`)
    fs.writeFileSync(dst, bytes)
    const asrProvider = this.currentAsrProvider()
    const m: RecordingMaterial = {
      id, title: title?.trim() || `现场录音 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`,
      fileName, format: normExt.slice(1), sizeBytes: bytes.length, durationSec: 0, sourceType: 'mic',
      status: 'queued', progressText: '已加入转写队列', provider: 'asr', model: '', tags: [], cardIds: [], createdAt: new Date().toISOString(),
      asrProvider, audioPath: dst,
      ingestJob: { kind: 'audio', sourcePath: dst, asrProvider },
    }
    this.upsert(m)
    const job: QueueJob = { materialId: id, kind: 'audio', sourcePath: dst, asrProvider }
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
      ingestJob: { kind: 'fixture', fixtureKind: kind },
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
      ingestJob: { kind: 'text', presetText: text },
    }
    this.upsert(m)
    const job: QueueJob = { materialId: id, kind: 'text', presetText: text }
    this.meta.set(id, job)
    this.queue.push(job)
    this.pump()
    return m
  }

  /**
   * 应用重启后恢复 materials.json 中停留在活跃状态的记录。
   * 以「进程内当前无运行/排队任务」为准，不重复复制 original 文件。
   */
  recoverInterruptedJobs(): number {
    const inMemory = new Set<string>(this.queue.map(j => j.materialId))
    if (this.activeId) inMemory.add(this.activeId)
    const stale = this.listMaterials()
      .filter(m => ACTIVE_MATERIAL_STATUSES.has(m.status) && !inMemory.has(m.id))
      .sort((a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0))

    let recovered = 0
    for (const m of stale) {
      const ij = m.ingestJob
      if (ij?.kind === 'text' || (!ij && (m.sourceType === 'text' || m.provider === 'text'))) {
        if (ij?.presetText?.trim()) {
          this.enqueueRecoveredJob(m.id, { materialId: m.id, kind: 'text', presetText: ij.presetText })
          recovered++
        } else {
          this.patch(m.id, { status: 'failed', progressText: '重启后缺少原始导入文本，请重新导入', errorMessage: '重启后缺少原始导入文本，请重新导入' })
        }
        continue
      }
      if (ij?.kind === 'fixture' || (!ij && (m.sourceType === 'fixture' || m.provider === 'fixture'))) {
        const fixtureKind = ij?.fixtureKind ?? 'meeting'
        this.enqueueRecoveredJob(m.id, { materialId: m.id, kind: 'fixture', fixtureKind })
        recovered++
        continue
      }
      const internalOriginal = findOriginalAudioPath(this.deps.libraryPath, m)
      const externalCandidate = ij?.sourcePath && fs.existsSync(ij.sourcePath) ? ij.sourcePath : null
      const audioPath = internalOriginal || externalCandidate
      if (!audioPath) {
        this.patch(m.id, { status: 'failed', progressText: '原音频文件已不存在，请重新导入', errorMessage: '原音频文件已不存在，请重新导入' })
        continue
      }
      this.enqueueRecoveredJob(m.id, { materialId: m.id, kind: 'audio', sourcePath: audioPath, asrProvider: ij?.asrProvider ?? m.asrProvider })
      recovered++
    }
    if (recovered > 0 || stale.length > 0) this.pump()
    return recovered
  }

  private enqueueRecoveredJob(id: string, job: QueueJob): void {
    this.meta.set(id, job)
    this.queue.push(job)
    this.patch(id, { status: 'queued', progressText: '重启后自动恢复排队', errorMessage: undefined, errorDetail: undefined })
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

  /** 清空待处理队列并中止当前任务（用于临时重置点亮灯火测试数据）。keepMaterials 用于保留素材条目的 analysis-only 重置。 */
  cancelAll(opts?: { keepMaterials?: boolean }): void {
    this.queue = []
    this.meta.clear()
    this.recentFingerprints.clear()
    this.recentReuseFingerprints.clear()
    for (const id of Array.from(this.insightsJobs.keys())) this.stopInsights(id)
    if (this.activeCtl) this.activeCtl.abort()
    if (!opts?.keepMaterials) this.saveMaterials([])
    this.checkIdle()
  }

  private stopInsights(id: string): void {
    const entry = this.insightsJobs.get(id)
    if (!entry) return
    this.insightsJobs.delete(id)
    clearTimeout(entry.timer)
    entry.ctl.abort()
  }

  deleteMaterial(id: string): { ok: boolean; error?: string } {
    if (typeof id !== 'string' || !id) return { ok: false, error: '素材不存在或已删除' }
    const list = this.listMaterials()
    if (!list.some(m => m.id === id)) return { ok: false, error: '素材不存在或已删除' }

    this.stopInsights(id)
    this.queue = this.queue.filter(j => j.materialId !== id)
    this.meta.delete(id)
    if (this.activeId === id && this.activeCtl) this.activeCtl.abort()
    for (const [key, entry] of this.recentFingerprints) {
      if (entry.materialId === id) this.recentFingerprints.delete(key)
    }
    this.saveMaterials(list.filter(m => m.id !== id))

    deleteRecordingFiles(this.deps.libraryPath, id)
    this.checkIdle()
    return { ok: true }
  }

  retry(id: string, asrProvider?: EchoAsrProvider): void {
    const m = this.listMaterials().find(x => x.id === id)
    let job = this.meta.get(id)
    if (!job && m?.ingestJob) {
      const ij = m.ingestJob
      if (ij.kind === 'text') {
        if (ij.presetText?.trim()) job = { materialId: id, kind: 'text', presetText: ij.presetText }
      } else if (ij.kind === 'fixture') {
        job = { materialId: id, kind: 'fixture', fixtureKind: ij.fixtureKind ?? 'meeting' }
      } else {
        const original = findOriginalAudioPath(this.deps.libraryPath, m) || (ij.sourcePath && fs.existsSync(ij.sourcePath) ? ij.sourcePath : null)
        if (original) job = { materialId: id, kind: 'audio', sourcePath: original, asrProvider: asrProvider ?? ij.asrProvider ?? m.asrProvider }
      }
    }
    if (!job && m && m.sourceType !== 'text' && m.sourceType !== 'fixture') {
      const original = findOriginalAudioPath(this.deps.libraryPath, m)
      if (original) {
        job = { materialId: id, kind: 'audio', sourcePath: original, asrProvider: asrProvider ?? m.asrProvider }
        this.meta.set(id, job)
      }
    }
    if (!m || !job) throw new Error('找不到可重试的任务记录（缺少原始文件或任务数据，请重新导入）')
    if (this.queue.some(j => j.materialId === id) || this.activeId === id) return
    let sourcePath = job.sourcePath
    if (sourcePath && !fs.existsSync(sourcePath)) sourcePath = undefined
    if (job.kind === 'audio' && !sourcePath) sourcePath = findOriginalAudioPath(this.deps.libraryPath, m) || undefined
    if (job.kind === 'audio' && !sourcePath) throw new Error('原音频文件已不存在，请重新导入')
    const nextProvider = asrProvider ?? job.asrProvider ?? m.asrProvider ?? this.currentAsrProvider()
    job = { ...job, sourcePath: job.kind === 'audio' ? sourcePath : undefined, asrProvider: nextProvider }
    this.meta.set(id, job)
    this.patch(id, { status: 'queued', asrProvider: job.kind === 'audio' ? nextProvider : m.asrProvider, asrTask: undefined, agentEventAt: undefined, agentEventStatus: undefined, agentEventError: undefined, errorMessage: undefined, errorDetail: undefined, progressText: '重新排队中' })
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
    const jobEpoch = getEchoResetEpoch()
    const epochStale = () => jobEpoch !== getEchoResetEpoch()
    let activeRunId = ''
    let stage = 'transcoding'
    try {
      const m = this.listMaterials().find(x => x.id === job.materialId)
      if (!m) throw new Error('素材记录不存在')
      const chosenAsr = job.asrProvider ?? m.asrProvider ?? this.currentAsrProvider()
      const limits = this.deps.audioLimits?.(chosenAsr) ?? {}
      let raw: RawAsrResult
      let provider = m.provider || 'asr'
      let model = ''
      let mp3Path = ''
      if (job.kind === 'audio') {
        const run: RecordingParseRun = {
          id: crypto.randomUUID(), startedAt: new Date().toISOString(), asrProvider: chosenAsr,
          provider: chosenAsr === 'dashscope' ? 'dashscope-filetrans' : 'local-sherpa', model: '', status: 'running',
        }
        activeRunId = run.id
        this.patch(m.id, {
          status: 'transcoding', progressText: chosenAsr === 'local' ? '本地音频解码准备中' : '音频转码中（16kHz 单声道）',
          asrProvider: chosenAsr, parseRuns: [...(m.parseRuns || []), run], errorMessage: undefined, errorDetail: undefined,
        })
        mp3Path = getRecordingTranscodePath(this.deps.libraryPath, m.id)
        const convertBaseProgress = chosenAsr === 'local' ? '本地音频解码准备中' : '音频转码中（16kHz 单声道）'
        stage = 'transcoding'
        const converted = await this.runStageWithRetry(
          m.id, 'transcoding', convertBaseProgress, 'transcoding',
          sig => this.deps.convert(job.sourcePath!, mp3Path, sig, chosenAsr), ctl, limits.convertTimeoutMs ?? 600_000,
        )
        if (epochStale()) return
        const mp3Final = converted || mp3Path
        const threshold = this.deps.sizeThresholdBytes ?? 16 * 1024 * 1024
        const fsize = fs.existsSync(mp3Final) ? fs.statSync(mp3Final).size : 0
        stage = 'transcribing'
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
            const baseProgress = `语音识别中（第 ${ci + 1}/${chunks.length} 段）`
            const r = await this.runStageWithRetry(
              m.id, 'transcribing', baseProgress, 'transcribing',
              sig => this.deps.transcribe(chunks[ci].path, sig, undefined, chosenAsr), ctl, limits.stepTimeoutMs,
            )
            if (ctl.signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
            if (!mergedProvider && r.provider) mergedProvider = r.provider
            if (!mergedModel && r.model) mergedModel = r.model
            const localSegs = r.segments.length ? r.segments : buildSegmentsFromText(r.text, r.durationSec)
            for (const sg of localSegs) {
              mergedSegs.push({
                index: mergedSegs.length + 1, startSec: Math.round((sg.startSec + timeOffset) * 10) / 10,
                endSec: Math.round((sg.endSec + timeOffset) * 10) / 10, text: sg.text,
                ...(sg.speaker ? { speaker: sg.speaker } : {}),
                ...(sg.words ? { words: sg.words } : {}),
                ...(sg.sentenceId ? { sentenceId: sg.sentenceId } : {}),
              })
            }
            textParts.push(r.text || localSegs.map(x => x.text).join(''))
            estTotal = estTotal || r.estimatedTimestamps
            timeOffset += Math.max(r.durationSec || 0, localSegs.length ? localSegs[localSegs.length - 1].endSec : 0)
            totalDur += r.durationSec || 0
          }
          raw = { text: textParts.join('\n'), segments: mergedSegs, durationSec: Math.round(totalDur) || Math.round(timeOffset), estimatedTimestamps: estTotal, ...(mergedProvider ? { provider: mergedProvider } : {}), ...(mergedModel ? { model: mergedModel } : {}) }
        } else {
          // 长录音友好：默认整文件原生转写（保留整场说话人一致性），不限制总轮询时长；
          // 若云端明确返回「单文件时长/大小超限」则自动降级为分片断点转写合并，绝不直接判死
          if (chosenAsr !== 'local') {
            const estDur = Math.max(1, Math.round((fsize || 0) * 8 / 128_000))
            if (estDur > 1) this.patch(m.id, { durationSec: estDur })
          }
          const runWhole = () => this.runStageWithRetry(
            m.id, 'transcribing', '语音识别中（长录音自动跑完，可离开本页）', 'transcribing',
            sig => {
              const liveTaskId = this.listMaterials().find(x => x.id === m.id)?.asrTask?.taskId
              return this.deps.transcribe(mp3Final, sig, text => this.patch(m.id, { progressText: text }), chosenAsr, {
                ...(chosenAsr === 'dashscope' && liveTaskId ? { resumeTaskId: liveTaskId } : {}),
                onTaskSubmitted: taskId => {
                  try { this.patch(m.id, { asrTask: { taskId, submittedAt: new Date().toISOString() } }) } catch { /* ignore */ }
                },
              })
            },
            ctl, limits.stepTimeoutMs ?? 0,
          )
          try {
            raw = await runWhole()
          } catch (wholeErr) {
            if (ctl.signal.aborted || epochStale()) throw wholeErr
            if (!isCloudFileLimitError(wholeErr) || typeof this.deps.splitAsr !== 'function') throw wholeErr
            raw = await this.runChunkedTranscribe(m.id, mp3Final, chosenAsr, ctl.signal)
          }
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
      const speakerText = segments.map(s => `${s.speaker ? `${s.speaker}：` : ''}${s.text}`).join('\n')
      const durationSec = Math.round(raw.durationSec || m.durationSec || (segments.length ? segments[segments.length - 1].endSec : 0))
      const transcript: TranscriptData = {
        recordingId: m.id, title: m.title, sourceType: m.sourceType, provider, model, durationSec,
        createdAt: new Date().toISOString(), estimatedTimestamps: raw.estimatedTimestamps, rawText: raw.text, segments,
        ...(findOriginalAudioPath(this.deps.libraryPath, m) ? { audioPath: findOriginalAudioPath(this.deps.libraryPath, m)! } : {}),
      }
      if (epochStale()) return
      this.writeTranscript(transcript)
      if (job.kind === 'audio' && raw.rawAsrJson !== undefined) {
        try {
          writeJsonAtomic(path.join(ensureRecordingDir(this.deps.libraryPath, m.id), 'asr-raw.json'), raw.rawAsrJson)
        } catch (e) {
          console.warn('[echo] 保存 asr-raw.json 失败（不影响主流程）:', (e as Error)?.message || e)
        }
      }

      if (job.kind === 'audio') {
        // 音频转写落盘后零额外 LLM 调用：标题保留文件名 stem（含时间信息），简介在写事件卡后回填 brief.oneLiner
        this.patch(m.id, {
          status: 'ready', progressText: undefined, title: m.title, summary: '', tags: m.tags || [],
          provider, model, durationSec, summaryError: undefined, asrTask: undefined, errorMessage: undefined, errorDetail: undefined,
        })
      } else {
        stage = 'summarizing'
        this.patch(m.id, { status: 'summarizing', progressText: '生成概览摘要中…', provider, model, durationSec })
        const sumRes = await this.buildSummary(m.title, { speakerText, plainText }, epochStale)
        if (epochStale()) return
        this.patch(m.id, {
          status: 'ready', progressText: undefined, title: sumRes.out.title || m.title, summary: sumRes.out.summary, tags: sumRes.out.tags,
          summaryError: sumRes.error || undefined, errorMessage: undefined, errorDetail: undefined,
        })
      }

      // 先立即执行主助理通知，听感报告独立后台生成不阻塞队列
      if (job.kind === 'audio' && this.deps.onMaterialReady) {
        const current = this.listMaterials().find(x => x.id === m.id)
        if (current && current.status === 'ready' && !current.agentEventAt && !ctl.signal.aborted) {
          const marked = this.patch(current.id, { agentEventAt: new Date().toISOString(), agentEventStatus: 'queued', agentEventError: undefined }) || current
          try {
            const dispatched = await this.deps.onMaterialReady(marked, transcript)
            if (dispatched === false) this.patch(current.id, { agentEventAt: undefined, agentEventStatus: undefined })
          } catch {
            this.patch(current.id, { agentEventAt: undefined, agentEventStatus: 'error', agentEventError: '主动事件投递失败，可稍后重试' })
          }
        }
      }
      if (job.kind === 'audio' && this.deps.afterTranscript) {
        const current = this.listMaterials().find(x => x.id === m.id)
        if (current && current.status === 'ready' && !epochStale() && !ctl.signal.aborted) {
          this.startBackgroundInsights(current, transcript, jobEpoch)
        }
      }
      if (job.kind === 'audio' && activeRunId) {
        const after = this.listMaterials().find(x => x.id === m.id)
        if (after) {
          this.patchRun(after.id, activeRunId, {
            finishedAt: new Date().toISOString(), status: 'ready', provider, model,
            durationSec, segmentCount: segments.length,
            speakerCount: new Set(segments.map(s => s.speaker).filter(Boolean)).size,
            ...(after.audioInsightsStatus ? { audioInsightsStatus: after.audioInsightsStatus } : {}),
          })
        }
      }
    } catch (err) {
      if (epochStale()) return
      // 只有父级控制器取消（用户取消/删除/重置）才算 canceled，阶段子超时算 failed
      const aborted = ctl.signal.aborted
      if (aborted) {
        this.patch(job.materialId, { status: 'canceled', progressText: '已取消', errorMessage: undefined, errorDetail: undefined })
        if (activeRunId) this.patchRun(job.materialId, activeRunId, { finishedAt: new Date().toISOString(), status: 'canceled' })
      } else {
        const isTimeout = Boolean((err as { isIngestTimeout?: boolean } | null)?.isIngestTimeout)
        const f = classifyIngestFailure(err, { stage, ...(isTimeout ? { timeout: true } : {}) })
        this.patch(job.materialId, { status: 'failed', progressText: f.message, errorMessage: f.message, errorDetail: f.detail })
        if (activeRunId) this.patchRun(job.materialId, activeRunId, { finishedAt: new Date().toISOString(), status: 'failed', errorMessage: f.message })
      }
    } finally {
      this.activeCtl = null
      this.activeId = null
      this.working = false
      this.pump()
    }
  }

  /** 云端单文件超限兜底：按真实分片时长累加时间偏移合并，每片结果落盘缓存防中断重跑 */
  private parentLikeController(signal: AbortSignal): AbortController {
    const ctl = new AbortController()
    if (signal.aborted) ctl.abort()
    else signal.addEventListener('abort', () => ctl.abort(), { once: true })
    return ctl
  }

  private async runChunkedTranscribe(materialId: string, mp3Final: string, chosenAsr: EchoAsrProvider, signal: AbortSignal): Promise<RawAsrResult> {
    const baseProgress = '长音频自动分片识别中'
    this.patch(materialId, { status: 'transcribing', progressText: '正在切分长音频为多个片段…' })
    const chunks = (this.deps.splitAsr ? await this.deps.splitAsr(mp3Final, signal) : [{ path: mp3Final }])
    const cacheDir = path.join(path.dirname(mp3Final), 'asr-chunks')
    fs.mkdirSync(cacheDir, { recursive: true })
    const mergedSegs: TranscriptSegment[] = []
    const textParts: string[] = []
    let estTotal = false
    let timeOffset = 0
    let totalDur = 0
    let mergedProvider = ''
    let mergedModel = ''
    for (let ci = 0; ci < chunks.length; ci++) {
      if (signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
      const ch = chunks[ci]
      const csize = fs.existsSync(ch.path) ? fs.statSync(ch.path).size : 0
      const chunkDur = ch.durationSec && ch.durationSec > 0 ? ch.durationSec : Math.max(1, csize * 8 / 128_000)
      const cacheFile = path.join(cacheDir, `result-${ci}-${csize}.json`)
      let r: RawAsrResult | null = null
      if (chunks.length > 1 && fs.existsSync(cacheFile)) {
        try { r = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as RawAsrResult } catch { r = null }
      }
      if (!r) {
        const baseText = `长音频分片识别中（第 ${ci + 1}/${chunks.length} 段，已完成 ${ci} 段）`
        r = await this.runStageWithRetry(
          materialId, 'transcribing', baseText, 'transcribing',
          sig => this.deps.transcribe(ch.path, sig, undefined, chosenAsr),
          this.parentLikeController(signal), 0,
        )
        if (signal.aborted) throw Object.assign(new Error('已取消'), { name: 'AbortError' })
        if (chunks.length > 1) {
          try { fs.writeFileSync(cacheFile, JSON.stringify(r), 'utf8') } catch { /* 缓存写失败不阻塞 */ }
        }
      }
      if (!mergedProvider && r.provider) mergedProvider = r.provider
      if (!mergedModel && r.model) mergedModel = r.model
      const localSegs = r.segments.length ? r.segments : buildSegmentsFromText(r.text, r.durationSec)
      for (const sg of localSegs) {
        mergedSegs.push({
          index: mergedSegs.length + 1, startSec: Math.round((sg.startSec + timeOffset) * 10) / 10,
          endSec: Math.round((sg.endSec + timeOffset) * 10) / 10, text: sg.text,
          ...(sg.speaker ? { speaker: sg.speaker } : {}),
          ...(sg.words ? { words: sg.words } : {}),
          ...(sg.sentenceId ? { sentenceId: sg.sentenceId } : {}),
        })
      }
      textParts.push(r.text || localSegs.map(x => x.text).join(''))
      estTotal = estTotal || r.estimatedTimestamps
      timeOffset += chunkDur
      totalDur += chunkDur
      this.patch(materialId, { status: 'transcribing', progressText: `已完成第 ${ci + 1}/${chunks.length} 段识别，继续整理中…` })
    }
    return { text: textParts.join('\n'), segments: mergedSegs, durationSec: Math.round(totalDur) || Math.round(timeOffset), estimatedTimestamps: estTotal, ...(mergedProvider ? { provider: mergedProvider } : {}), ...(mergedModel ? { model: mergedModel } : {}) }
  }

  private async buildSummary(
    fallbackTitle: string,
    input: { speakerText: string; plainText: string },
    epochStale: () => boolean,
  ): Promise<{ out: SummaryOut; error?: string }> {
    const summaryTimeout = this.deps.summaryTimeoutMs ?? 120_000
    const speakerText = input.speakerText.trim() ? input.speakerText : input.plainText
    const fallback: SummaryOut = { title: '', summary: firstSentencesSummary(input.plainText), tags: [] }
    const errText = (e: unknown) => ((e as Error)?.message || String(e || '')).trim() || '概览摘要失败'
    const normalize = (s: SummaryOut | undefined | null): SummaryOut | null => {
      if (!s || !s.summary) return null
      return {
        title: s.title || fallbackTitle,
        summary: String(s.summary),
        tags: Array.isArray(s.tags) ? s.tags.map(String).filter(Boolean) : [],
      }
    }
    try {
      if (speakerText.length <= SUMMARY_FULL_LIMIT) {
        const rawOut = await withTimeout(this.deps.summarize(speakerText), summaryTimeout)
        const out = normalize(rawOut)
        return out ? { out } : { out: fallback, error: '概览模型返回了空摘要或非预期格式，已用原文前几句兜底' }
      }
      const chunks = splitTextBySentence(speakerText, SUMMARY_CHUNK_LIMIT)
      const partials: string[] = []
      let lastErr = ''
      for (const chunk of chunks) {
        if (epochStale()) return { out: fallback }
        let part = ''
        try {
          const cs = await withTimeout(this.deps.summarize(chunk), summaryTimeout)
          part = cs?.summary ? String(cs.summary) : firstSentencesSummary(chunk)
          if (!cs?.summary) lastErr = '分块概览返回空摘要'
        } catch (e) {
          lastErr = errText(e)
          part = firstSentencesSummary(chunk)
        }
        partials.push(part)
      }
      try {
        const mergedRaw = await withTimeout(this.deps.summarize(partials.join('\n')), summaryTimeout)
        const merged = normalize(mergedRaw)
        if (merged) return { out: merged, ...(lastErr ? { error: lastErr } : {}) }
        lastErr = lastErr || '合并概览返回空摘要'
      } catch (e) { lastErr = errText(e) }
      return { out: { title: '', summary: partials[0] || fallback.summary, tags: [] }, error: lastErr || '概览合并失败，取第一块摘要兜底' }
    } catch (e) {
      return { out: fallback, error: errText(e) }
    }
  }

  private async runStageWithRetry<T>(
    id: string, status: MaterialStatus, baseProgress: string, stage: string,
    fn: (signal: AbortSignal) => Promise<T>, parentCtl: AbortController, timeoutMs: number | undefined,
  ): Promise<T> {
    const delays = this.deps.retryDelaysMs ?? [3000, 10_000]
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await this.step(id, status, baseProgress, fn, parentCtl, timeoutMs)
        if (attempt > 0) this.patch(id, { status, progressText: baseProgress })
        return result
      } catch (err) {
        if (parentCtl.signal.aborted) throw err
        const isTimeout = Boolean((err as { isIngestTimeout?: boolean } | null)?.isIngestTimeout)
        if (isTimeout || attempt >= delays.length || !isRetryableIngestError(err, { stage })) throw err
        this.patch(id, { status, progressText: `网络或服务波动，正在进行第 ${attempt + 1} 次自动重试…` })
        await sleepAbortable(delays[attempt], parentCtl.signal)
      }
    }
  }

  private step<T>(_id: string, status: RecordingMaterial['status'], progressText: string, fn: (signal: AbortSignal) => Promise<T>, parentCtl: AbortController, timeoutMs?: number): Promise<T> {
    this.patch(_id, { status, progressText })
    const ms = timeoutMs ?? 180_000
    const child = new AbortController()
    let timer: ReturnType<typeof setTimeout> | null = null
    let onParentAbort: (() => void) | null = null
    const abortPromise = new Promise<never>((_, reject) => {
      onParentAbort = () => {
        child.abort()
        reject(Object.assign(new Error('已取消'), { name: 'AbortError' }))
      }
      if (parentCtl.signal.aborted) onParentAbort()
      else parentCtl.signal.addEventListener('abort', onParentAbort, { once: true })
    })
    const timeoutPromise = ms > 0
      ? new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            child.abort()
            reject(Object.assign(new Error('处理超时，可点击重试'), { name: 'TimeoutError', isIngestTimeout: true }))
          }, ms)
        })
      : new Promise<never>(() => {})
    return Promise.race([Promise.resolve().then(() => fn(child.signal)), timeoutPromise, abortPromise]).finally(() => {
      if (timer) clearTimeout(timer)
      if (onParentAbort) parentCtl.signal.removeEventListener('abort', onParentAbort)
    })
  }

  private startBackgroundInsights(m: RecordingMaterial, transcript: TranscriptData, epoch: number): void {
    this.stopInsights(m.id)
    const ctl = new AbortController()
    const timeoutMs = this.deps.insightsTimeoutMs ?? 1_200_000
    const timer = setTimeout(() => {
      if (this.insightsJobs.get(m.id)?.ctl !== ctl) return
      this.insightsJobs.delete(m.id)
      this.markInsightsFailedIfCurrent(m.id, ctl, epoch, '听感报告生成超时（后台处理超过设定时限）', true)
      ctl.abort()
    }, timeoutMs)
    if (typeof timer === 'object' && 'unref' in timer) timer.unref()
    this.insightsJobs.set(m.id, { ctl, timer })

    Promise.resolve()
      .then(() => this.deps.afterTranscript!(m, transcript, ctl.signal))
      .catch(err => {
        if (ctl.signal.aborted) return
        this.markInsightsFailedIfCurrent(m.id, ctl, epoch, (err as Error)?.message || '听感报告生成失败', false)
      })
      .finally(() => {
        const cur = this.insightsJobs.get(m.id)
        if (cur?.ctl === ctl) {
          clearTimeout(cur.timer)
          this.insightsJobs.delete(m.id)
        }
      })
  }

  private markInsightsFailedIfCurrent(id: string, ctl: AbortController, epoch: number, message: string, fromTimer: boolean): void {
    if (!fromTimer && this.insightsJobs.get(id)?.ctl !== ctl) return
    if (epoch !== getEchoResetEpoch()) return
    const cur = this.listMaterials().find(x => x.id === id)
    if (!cur || cur.audioInsightsStatus === 'ready') return
    this.patch(id, { audioInsightsStatus: 'failed', audioInsightsError: message.slice(0, 300) })
  }

  private writeTranscript(t: TranscriptData): void {
    writeRecordingTranscript(this.deps.libraryPath, t)
  }

  getTranscript(materialId: string): TranscriptData | null {
    return readRecordingTranscript(this.deps.libraryPath, materialId)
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

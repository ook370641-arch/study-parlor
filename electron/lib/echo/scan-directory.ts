import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { RecordingScanReport } from '@shared/echo'
import { ALLOWED_AUDIO_EXTS, type IngestEngine } from './ingest'
import { assertInsideEchoDir, getEchoDir, readJsonSafe, writeJsonAtomic } from './storage'

const STABILITY_WINDOW_MS = 5000
const MAX_TRACKED_HASHES = 5000
const SCAN_STATE_FILE = 'recording-scan-state.json'
const TEMP_SUFFIX_RE = /\.(?:tmp|crdownload|part|partial)$/i

type StabilityEntry = { size: number; mtimeMs: number; since: number }
const stabilityCandidates = new Map<string, StabilityEntry>()

export function resetRecordingScanStability(): void {
  stabilityCandidates.clear()
}

function normPath(p: string): string {
  const resolved = path.resolve(p)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/** 判断 target 是否在 dir 内部（不含等于自身，防 /a/dir2 被 /a/dir 前缀误判）。 */
export function isFileInsideDirectory(dir: string, target: string): boolean {
  const root = normPath(dir)
  const full = normPath(target)
  const rel = path.relative(root, full)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

export function isSameOrInsideDirectory(dir: string, target: string): boolean {
  return normPath(dir) === normPath(target) || isFileInsideDirectory(dir, target)
}

export function validateScanDirectory(libraryPath: string, scanDir: string): { ok: true; resolved: string } | { ok: false; error: string } {
  const raw = String(scanDir || '').trim()
  if (!raw) return { ok: false, error: '未设置录音扫描目录，请先选择录音保存文件夹' }
  const resolved = path.resolve(raw)
  const libRoot = path.resolve(libraryPath)
  const echoDir = path.resolve(getEchoDir(libraryPath))
  const protectedRoots = [
    { label: '学习库根目录', p: libRoot },
    { label: '学习库 notes 目录', p: path.join(libRoot, 'notes') },
    { label: '点亮灯火目录', p: echoDir },
    { label: '录音库 recordings 目录', p: path.join(echoDir, 'recordings') },
  ]
  for (const { label, p } of protectedRoots) {
    if (isSameOrInsideDirectory(p, resolved)) {
      return { ok: false, error: `扫描目录不能位于${label}之内（${p}），请选择独立的录音保存文件夹` }
    }
    if (isSameOrInsideDirectory(resolved, p) || normPath(resolved) === normPath(p)) {
      return { ok: false, error: `扫描目录不能包含${label}（${p}）的上级目录，以免误移动学习库文件` }
    }
  }
  try {
    if (!fs.existsSync(resolved)) return { ok: false, error: `扫描目录不存在：${resolved}` }
    if (!fs.statSync(resolved).isDirectory()) return { ok: false, error: `扫描路径不是文件夹：${resolved}` }
  } catch (err) {
    return { ok: false, error: `无法访问扫描目录：${(err as Error)?.message || resolved}` }
  }
  return { ok: true, resolved }
}

function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(filePath)
    stream.on('data', chunk => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

function scanStatePath(libraryPath: string): string {
  return assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), SCAN_STATE_FILE))
}

function readScanState(libraryPath: string): { hashes: Record<string, string>; updatedAt: string } {
  const raw = readJsonSafe<{ hashes?: unknown; updatedAt?: unknown }>(scanStatePath(libraryPath), {})
  const hashes: Record<string, string> = {}
  if (raw && typeof raw.hashes === 'object' && raw.hashes !== null) {
    for (const [k, v] of Object.entries(raw.hashes as Record<string, unknown>)) {
      if (typeof v === 'string') hashes[k] = v
    }
  }
  return { hashes, updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '' }
}

function writeScanState(libraryPath: string, state: { hashes: Record<string, string> }): void {
  const keys = Object.keys(state.hashes)
  if (keys.length > MAX_TRACKED_HASHES) {
    for (const k of keys.slice(0, keys.length - MAX_TRACKED_HASHES)) delete state.hashes[k]
  }
  writeJsonAtomic(scanStatePath(libraryPath), { hashes: state.hashes, updatedAt: new Date().toISOString() })
}

export type ScanDirectoryOptions = {
  libraryPath: string
  scanDir: string
  stabilityWindowMs?: number
  now?: number
}

/**
 * 扫描目录顶层音频文件：稳定窗口拦截写入中文件 → sha256 持久化去重 →
 * 复制校验入 recordings/<id>/ 成功后移走扫描目录内源文件。
 */
export async function scanRecordingDirectory(engine: IngestEngine, opts: ScanDirectoryOptions): Promise<RecordingScanReport> {
  const report: RecordingScanReport = { ok: true, found: 0, ingested: 0, moved: 0, skipped: 0, failed: [] }
  const valid = validateScanDirectory(opts.libraryPath, opts.scanDir)
  if (!valid.ok) return { ...report, ok: false, error: valid.error }

  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(valid.resolved, { withFileTypes: true })
  } catch (err) {
    return { ...report, ok: false, error: `读取扫描目录失败：${(err as Error)?.message || '未知错误'}` }
  }

  const candidates: { path: string; name: string; size: number; mtimeMs: number }[] = []
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const name = entry.name
    if (name.startsWith('.') || TEMP_SUFFIX_RE.test(name)) continue
    const ext = path.extname(name).toLowerCase()
    if (!ALLOWED_AUDIO_EXTS.has(ext)) continue
    const fullPath = path.join(valid.resolved, name)
    try {
      const st = fs.statSync(fullPath)
      candidates.push({ path: fullPath, name, size: st.size, mtimeMs: st.mtimeMs })
    } catch { /* 文件在扫描瞬间消失，忽略 */ }
  }
  report.found = candidates.length

  const state = readScanState(opts.libraryPath)
  const windowMs = opts.stabilityWindowMs ?? STABILITY_WINDOW_MS
  const now = opts.now ?? Date.now()
  const runHashes = new Set<string>()
  const currentKeys = new Set(candidates.map(c => normPath(c.path)))
  for (const key of Array.from(stabilityCandidates.keys())) {
    if (!currentKeys.has(key)) stabilityCandidates.delete(key)
  }

  for (const c of candidates) {
    try {
      if (c.size <= 0) { report.skipped++; continue }
      const key = normPath(c.path)
      const prev = stabilityCandidates.get(key)
      if (!prev || prev.size !== c.size || prev.mtimeMs !== c.mtimeMs) {
        stabilityCandidates.set(key, { size: c.size, mtimeMs: c.mtimeMs, since: now })
        if (windowMs > 0) { report.skipped++; continue }
      } else if (now - prev.since < windowMs) {
        report.skipped++
        continue
      }

      const sha = await sha256File(c.path)
      if (runHashes.has(sha) || state.hashes[sha]) { report.skipped++; continue }

      const ing = engine.enqueuePathsWithReport([c.path], 'scan', { scanDir: valid.resolved })
      if (ing.added.length > 0) {
        report.ingested++
        runHashes.add(sha)
        state.hashes[sha] = ing.added[0].id
        if (!fs.existsSync(c.path)) report.moved++
        if (ing.warnings?.length) report.warnings = [...(report.warnings || []), ...ing.warnings]
      } else if (ing.reusedMaterialIds?.length) {
        // 复用已有本地转写（未新建素材）：同样记录 sha256 防下一轮重复扫描，源文件移出失败仅记 warning
        runHashes.add(sha)
        state.hashes[sha] = ing.reusedMaterialIds[0]
        if (!fs.existsSync(c.path)) report.moved++
        report.skipped++
        if (ing.warnings?.length) report.warnings = [...(report.warnings || []), ...ing.warnings]
      } else if (ing.failed.length > 0) {
        for (const f of ing.failed) report.failed.push(f)
      } else {
        // 队列内同名同大小去重，下一轮仍会按状态处理
        report.skipped++
      }
      stabilityCandidates.delete(key)
    } catch (err) {
      report.failed.push({ path: c.path, reason: (err as Error)?.message || '扫描入库失败' })
    }
  }

  try { writeScanState(opts.libraryPath, state) } catch (err) {
    report.warnings = [...(report.warnings || []), `扫描去重记录写入失败：${(err as Error)?.message || '未知错误'}`]
  }
  return report
}

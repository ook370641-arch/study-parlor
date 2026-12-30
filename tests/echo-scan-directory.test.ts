import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { IngestEngine } from '@electron/lib/echo/ingest'
import { ensureEchoWorkspace, getEchoDir, readEchoSettings, saveEchoSettings } from '@electron/lib/echo/storage'
import { scanRecordingDirectory, validateScanDirectory, isFileInsideDirectory, resetRecordingScanStability } from '@electron/lib/echo/scan-directory'

let lib: string
let scanDir: string
let outsideDir: string
let engines: IngestEngine[]

beforeEach(() => {
  lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-scan-lib-'))
  scanDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-scan-dir-'))
  outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-scan-out-'))
  ensureEchoWorkspace(lib)
  resetRecordingScanStability()
  engines = []
})
afterEach(() => {
  for (const e of engines) e.cancelAll()
  fs.rmSync(lib, { recursive: true, force: true })
  fs.rmSync(scanDir, { recursive: true, force: true })
  fs.rmSync(outsideDir, { recursive: true, force: true })
})

function makeEngine(extra: Record<string, unknown> = {}): IngestEngine {
  const e = new IngestEngine({
    libraryPath: lib,
    resolveAsrProvider: () => 'dashscope',
    resolveScanDir: () => readEchoSettings(lib).recordingScanDir || '',
    convert: async (_s, dst) => { fs.writeFileSync(dst, 'mp3'); return dst },
    transcribe: async () => ({ text: '扫描录音转写完成。', segments: [{ index: 1, startSec: 0, endSec: 3, text: '扫描录音转写完成。' }], durationSec: 3, estimatedTimestamps: false }),
    summarize: async () => ({ title: '扫描录音', summary: '扫描摘要', tags: [] }),
    ...extra,
  })
  engines.push(e)
  return e
}

function writeFile(dir: string, name: string, content: string | Buffer = 'bytes'): string {
  const p = path.join(dir, name)
  fs.writeFileSync(p, content)
  return p
}

describe('扫描目录路径安全边界与设置', () => {
  it('拒绝学习库根、notes、点亮灯火（含子目录）、包含学习库的上级目录与不存在目录', async () => {
    const libRoot = lib
    const notesDir = path.join(lib, 'notes')
    const echoDir = getEchoDir(lib)
    fs.mkdirSync(notesDir, { recursive: true })
    fs.mkdirSync(path.join(echoDir, 'recordings', 'r1'), { recursive: true })
    writeFile(notesDir, 'note-audio.mp3', 'note-data')
    writeFile(path.join(echoDir, 'recordings', 'r1'), 'orig.mp3', 'rec-data')

    for (const bad of [
      libRoot, notesDir, path.join(notesDir, 'sub'), echoDir, path.join(echoDir, 'recordings'), path.dirname(libRoot),
      path.join(scanDir, 'not-exist'), '',
    ]) {
      const res = await scanRecordingDirectory(makeEngine(), { libraryPath: lib, scanDir: bad, stabilityWindowMs: 0 })
      expect(res.ok).toBe(false)
      expect(res.error).toBeTruthy()
      expect(res.ingested).toBe(0)
    }
    expect(fs.existsSync(path.join(notesDir, 'note-audio.mp3'))).toBe(true)
    expect(fs.existsSync(path.join(echoDir, 'recordings', 'r1', 'orig.mp3'))).toBe(true)

    // path.relative 前缀边界：scanDir 与 scanDir-other 不能互相误判
    expect(isFileInsideDirectory('/a/scan', '/a/scan/a.mp3')).toBe(true)
    expect(isFileInsideDirectory('/a/scan', '/a/scan2/a.mp3')).toBe(false)
    expect(isFileInsideDirectory('/a/scan', '/a/scan')).toBe(false)
  })

  it('EchoSettings 新增扫描字段默认值与归一化持久化', () => {
    expect(readEchoSettings(lib).recordingScanDir).toBe('')
    expect(readEchoSettings(lib).recordingScanAutoEnabled).toBe(false)
    const saved = saveEchoSettings(lib, { recordingScanDir: scanDir, recordingScanAutoEnabled: true, asrSpeakerCount: 4 })
    expect(saved.recordingScanDir).toBe(scanDir)
    expect(saved.recordingScanAutoEnabled).toBe(true)
    expect(saved.asrSpeakerCount).toBe(4)
    saveEchoSettings(lib, { asrSpeakerCount: 99 })
    expect(readEchoSettings(lib).asrSpeakerCount).toBeUndefined()
  })
})

describe('扫描目录稳定性、只移扫描目录与 sha256 去重', () => {
  it('稳定性窗口拦截仍在写入/变化的文件，稳定满窗口后才复制并移走源文件', async () => {
    const engine = makeEngine()
    const p = writeFile(scanDir, 'recording.m4a', Buffer.alloc(100, 1))
    const s1 = await scanRecordingDirectory(engine, { libraryPath: lib, scanDir, stabilityWindowMs: 5000, now: 1000 })
    expect(s1).toMatchObject({ ok: true, found: 1, ingested: 0, skipped: 1 })
    expect(fs.existsSync(p)).toBe(true)

    // 文件继续增长，窗口重新计时
    fs.writeFileSync(p, Buffer.alloc(200, 2))
    const st = fs.statSync(p)
    fs.utimesSync(p, new Date(st.atimeMs), new Date(st.mtimeMs + 10))
    const s2 = await scanRecordingDirectory(engine, { libraryPath: lib, scanDir, stabilityWindowMs: 5000, now: 7000 })
    expect(s2.ingested).toBe(0)
    expect(fs.existsSync(p)).toBe(true)

    const s3 = await scanRecordingDirectory(engine, { libraryPath: lib, scanDir, stabilityWindowMs: 5000, now: 11000 })
    expect(s3.ingested).toBe(0)

    const s4 = await scanRecordingDirectory(engine, { libraryPath: lib, scanDir, stabilityWindowMs: 5000, now: 12600 })
    expect(s4).toMatchObject({ ok: true, found: 1, ingested: 1, moved: 1 })
    expect(fs.existsSync(p)).toBe(false)
    const [m] = engine.listMaterials()
    expect(m.sourceType).toBe('scan')
    expect(fs.existsSync(path.join(getEchoDir(lib), 'recordings', m.id, 'original.m4a'))).toBe(true)
  })

  it('统一规则：凡源文件在扫描目录内即使手动 pick 也移走；扫描目录外的 pick/drop 只复制不删源', async () => {
    saveEchoSettings(lib, { recordingScanDir: scanDir })
    const engine = makeEngine()
    const outside1 = writeFile(outsideDir, '桌面会议.mp3', 'desktop-bytes')
    const outside2 = writeFile(outsideDir, '下载课程.m4a', 'course-bytes')
    engine.enqueuePaths([outside1], 'pick')
    engine.enqueuePaths([outside2], 'drop')
    await engine.waitForIdle()
    expect(fs.existsSync(outside1)).toBe(true)
    expect(fs.existsSync(outside2)).toBe(true)
    expect(engine.listMaterials().every(m => m.sourceType === 'pick' || m.sourceType === 'drop')).toBe(true)

    const inScan = writeFile(scanDir, '手动选中的扫描目录文件.wav', 'in-scan-bytes')
    engine.enqueuePaths([inScan], 'pick')
    await engine.waitForIdle()
    expect(fs.existsSync(inScan)).toBe(false)
    const movedMat = engine.listMaterials().find(m => m.fileName === '手动选中的扫描目录文件.wav')!
    expect(movedMat.sourceType).toBe('pick')
    expect(fs.existsSync(path.join(getEchoDir(lib), 'recordings', movedMat.id, 'original.wav'))).toBe(true)
  })

  it('目标复制失败绝不删除源文件；源删失败保留已入库素材并给 warning', async () => {
    const spy = vi.spyOn(fs, 'copyFileSync').mockImplementationOnce(() => { throw new Error('ENOSPC: no space left on device') })
    try {
      const src = writeFile(scanDir, 'will-fail-copy.mp3', 'abc')
      const r = await scanRecordingDirectory(makeEngine(), { libraryPath: lib, scanDir, stabilityWindowMs: 0 })
      expect(r.ingested).toBe(0)
      expect(r.failed.length).toBe(1)
      expect(fs.existsSync(src)).toBe(true)
      fs.rmSync(src, { force: true })
    } finally { spy.mockRestore() }

    // unlink 失败模拟
    const unlinkSpy = vi.spyOn(fs, 'unlinkSync').mockImplementation(() => { throw new Error('EBUSY file locked') })
    try {
      writeFile(scanDir, 'locked-src.mp3', 'locked-bytes')
      const r = await scanRecordingDirectory(makeEngine(), { libraryPath: lib, scanDir, stabilityWindowMs: 0 })
      expect(r.ingested).toBe(1)
      expect(r.moved).toBe(0)
      expect(r.warnings?.[0]).toContain('手动删除')
      expect(makeEngine().listMaterials().length).toBeGreaterThan(0)
    } finally { unlinkSpy.mockRestore() }
  })

  it('sha256 去重状态持久化到 recording-scan-state.json，跨重启不重复搬同一内容', async () => {
    const content = Buffer.from('identical-audio-content-v1')
    writeFile(scanDir, 'first-name.m4a', content)
    const e1 = makeEngine()
    const r1 = await scanRecordingDirectory(e1, { libraryPath: lib, scanDir, stabilityWindowMs: 0 })
    expect(r1.ingested).toBe(1)
    const stateFile = path.join(getEchoDir(lib), 'recording-scan-state.json')
    expect(fs.existsSync(stateFile)).toBe(true)
    const st = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    expect(Object.keys(st.hashes)).toHaveLength(1)
    expect(st.updatedAt).toBeTruthy()

    // 不同文件名相同内容被复制回扫描目录，且重启了新引擎（内存指纹清空）
    writeFile(scanDir, 'second-copy.m4a', content)
    const e2 = makeEngine()
    const r2 = await scanRecordingDirectory(e2, { libraryPath: lib, scanDir, stabilityWindowMs: 0 })
    expect(r2).toMatchObject({ ok: true, found: 1, ingested: 0, skipped: 1, moved: 0 })
    expect(e2.listMaterials()).toHaveLength(1)
  })

  it('只扫顶层音频，忽略非音频、隐藏文件、临时后缀和子目录文件', async () => {
    writeFile(scanDir, 'good.mp3', 'good-audio')
    writeFile(scanDir, 'notes.txt', 'text')
    writeFile(scanDir, '.hidden.mp3', 'hidden')
    writeFile(scanDir, 'recording.m4a.crdownload', 'part')
    writeFile(scanDir, 'recording.mp3.part', 'part')
    writeFile(scanDir, 'upload.tmp', 'tmp')
    const sub = path.join(scanDir, 'subdir')
    fs.mkdirSync(sub)
    writeFile(sub, 'nested.mp3', 'nested')

    const r = await scanRecordingDirectory(makeEngine(), { libraryPath: lib, scanDir, stabilityWindowMs: 0 })
    expect(r).toMatchObject({ ok: true, found: 1, ingested: 1, failed: [] })
    expect(fs.existsSync(path.join(scanDir, 'notes.txt'))).toBe(true)
    expect(fs.existsSync(path.join(scanDir, '.hidden.mp3'))).toBe(true)
    expect(fs.existsSync(path.join(scanDir, 'recording.m4a.crdownload'))).toBe(true)
    expect(fs.existsSync(path.join(sub, 'nested.mp3'))).toBe(true)
  })
})

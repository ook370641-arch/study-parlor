import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { IngestEngine } from '@electron/lib/echo/ingest'
import { ensureEchoWorkspace } from '@electron/lib/echo/storage'

describe('长录音分段转写与引擎可用性', () => {
  let lib: string
  beforeEach(() => { lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-long-')); ensureEchoWorkspace(lib) })
  afterEach(() => { fs.rmSync(lib, { recursive: true, force: true }) })

  it('超过体积阈值时切分成多段分别转写，合并时间戳偏移并显示分段进度', async () => {
    const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-long-src-'))
    const src = path.join(srcDir, 'long.wav')
    fs.writeFileSync(src, Buffer.alloc(2048, 1)) // 大于测试阈值 100 字节
    const progress: string[] = []
    const engine = new IngestEngine({
      libraryPath: lib,
      sizeThresholdBytes: 100,
      convert: vi.fn(async (input: string, output: string) => { fs.copyFileSync(input, output); return output }),
      splitAsr: vi.fn(async (mp3: string) => [{ path: mp3 + '.p0' }, { path: mp3 + '.p1' }]),
      transcribe: vi.fn(async (f: string) => ({
        text: f.includes('p0') ? '前半段结论。' : '后半段结论。',
        segments: [{ index: 1, startSec: 0, endSec: 4, text: f.includes('p0') ? '前半段结论。' : '后半段结论。' }],
        durationSec: 4, estimatedTimestamps: false,
        provider: 'local-whisper-mlx', model: 'mlx-test-model',
      })),
      summarize: vi.fn(async () => ({ title: '长录音', summary: '两段合并。', tags: [] })),
      emit: list => { for (const m of list) if (m.progressText) progress.push(m.progressText) },
    })
    engine.enqueuePaths([src], 'drop')
    await engine.waitForIdle()
    fs.rmSync(srcDir, { recursive: true, force: true })
    const [m] = engine.listMaterials()
    expect(m.status).toBe('ready')
    expect(progress.some(p => p.includes('1/2') || p.includes('第 1'))).toBe(true)
    const t = engine.getTranscript(m.id)!
    expect(t.segments.map(s => s.text)).toEqual(['前半段结论。', '后半段结论。'])
    expect(t.segments[1].startSec).toBeGreaterThanOrEqual(4)
    expect(t.segments[1].endSec).toBeGreaterThan(t.segments[0].endSec)
    expect(t.provider).toBe('local-whisper-mlx')
    expect(t.model).toBe('mlx-test-model')
    expect(m.provider).toBe('local-whisper-mlx')
  })
})

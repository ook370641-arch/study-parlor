import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { IngestEngine } from '@electron/lib/echo/ingest'
import { ensureEchoWorkspace } from '@electron/lib/echo/storage'

describe('IngestEngine 百炼说话人转写通道适配', () => {
  let lib: string
  let srcDir: string
  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-ingest-ds-'))
    srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-ingest-src-'))
    ensureEchoWorkspace(lib)
  })
  afterEach(() => {
    fs.rmSync(lib, { recursive: true, force: true })
    fs.rmSync(srcDir, { recursive: true, force: true })
  })

  it('splitLongAudio=false 时大文件保持整段一次转写（保住全局说话人编号）', async () => {
    const src = path.join(srcDir, 'long-meeting.mp3')
    fs.writeFileSync(src, Buffer.alloc(2048, 1))
    const splitAsr = vi.fn(async (p: string) => [{ path: p + '.p0' }, { path: p + '.p1' }])
    const transcribe = vi.fn(async () => ({
      text: '完整内容。', segments: [{ index: 1, startSec: 0, endSec: 5, speaker: '说话人1', text: '完整内容。' }],
      durationSec: 5, estimatedTimestamps: false, provider: 'dashscope-filetrans',
    }))
    const engine = new IngestEngine({
      libraryPath: lib,
      sizeThresholdBytes: 100,
      audioLimits: () => ({ splitLongAudio: false, stepTimeoutMs: 5000 }),
      convert: vi.fn(async (_i: string, out: string) => { fs.copyFileSync(src, out); return out }),
      splitAsr,
      transcribe,
      summarize: vi.fn(async () => ({ title: '会议', summary: '摘要', tags: [] })),
    })
    engine.enqueuePaths([src], 'drop')
    await engine.waitForIdle()
    expect(splitAsr).not.toHaveBeenCalled()
    expect(transcribe).toHaveBeenCalledTimes(1)
    const [m] = engine.listMaterials()
    expect(m.status).toBe('ready')
    expect(m.provider).toBe('dashscope-filetrans')
    expect(engine.getTranscript(m.id)?.segments[0].speaker).toBe('说话人1')
  })

  it('afterTranscript 钩子被调用且失败不影响已落盘的 ready 转写', async () => {
    const src = path.join(srcDir, 'a.mp3')
    fs.writeFileSync(src, Buffer.from('small audio'))
    const hook = vi.fn(async () => { throw new Error('Omni 声学分析服务暂不可用') })
    const engine = new IngestEngine({
      libraryPath: lib,
      convert: vi.fn(async (_i: string, out: string) => { fs.copyFileSync(src, out); return out }),
      transcribe: vi.fn(async () => ({
        text: '一段对话。', segments: [{ index: 1, startSec: 0, endSec: 2, text: '一段对话。' }], durationSec: 2, estimatedTimestamps: false,
      })),
      summarize: vi.fn(async () => ({ title: '对话', summary: '摘要', tags: [] })),
      afterTranscript: hook,
    })
    engine.enqueuePaths([src], 'pick')
    await engine.waitForIdle()
    expect(hook).toHaveBeenCalledTimes(1)
    const [m] = engine.listMaterials()
    expect(m.status).toBe('ready')
    expect(m.errorMessage).toBeUndefined()
  })

  it('自定义 maxInputBytes 只对开启它的通道生效', () => {
    const src = path.join(srcDir, 'fake-large.mp3')
    fs.writeFileSync(src, Buffer.alloc(1024, 1))
    const strict = new IngestEngine({
      libraryPath: lib,
      audioLimits: () => ({ maxInputBytes: 100 }),
      convert: vi.fn(), transcribe: vi.fn(), summarize: vi.fn(),
    })
    expect(() => strict.enqueuePaths([src])).toThrow(/超过 1MB|上限/)
  })
})

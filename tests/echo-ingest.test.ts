import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { IngestEngine } from '@electron/lib/echo/ingest'
import { getEchoDir, ensureEchoWorkspace } from '@electron/lib/echo/storage'

function fallbackSummary(text: string) {
  return { title: '', summary: text.slice(0, 40), tags: [] }
}

describe('独立录音引擎（串行队列与隔离）', () => {
  it('summarize 超时按 summaryTimeoutMs 降级保留首句概览，素材照常 ready', async () => {
    const transcribe = vi.fn(async () => ({ text: '第一句重要内容。第二句补充。', segments: [{ index: 1, startSec: 0, endSec: 2, text: '第一句重要内容。' }], durationSec: 2, estimatedTimestamps: false }))
    const summarize = vi.fn(() => new Promise<never>(() => {}))
    const engine = new IngestEngine({ libraryPath: lib, transcribe, convert: vi.fn(async (s: string) => s), summarize, summaryTimeoutMs: 60 })
    engine.enqueuePaths([makeAudio('慢摘要.m4a')])
    await engine.waitForIdle()
    const [m] = engine.listMaterials()
    expect(m.status).toBe('ready')
    expect(m.summary).toContain('第一句重要内容')
  })

  let lib: string
  let audioDir: string
  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-ingest-lib-'))
    audioDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-ingest-src-'))
    ensureEchoWorkspace(lib)
    fs.mkdirSync(path.join(lib, 'notes'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'notes', 'orig.md'), '不要动我')
  })
  afterEach(() => {
    fs.rmSync(lib, { recursive: true, force: true })
    fs.rmSync(audioDir, { recursive: true, force: true })
  })

  function makeAudio(name: string) {
    const p = path.join(audioDir, name)
    fs.writeFileSync(p, Buffer.from('audio-bytes'))
    return p
  }

  it('串行队列同时只处理 1 段录音，转写落盘到专属目录，默认不触发整理卡', async () => {
    let active = 0
    let maxActive = 0
    const transcribe = vi.fn(async () => {
      active++; maxActive = Math.max(maxActive, active)
      await new Promise(r => setTimeout(r, 60))
      active--
      return { text: '周五前交报告。周六体验会。', segments: [], durationSec: 20, estimatedTimestamps: true }
    })
    const convert = vi.fn(async (src: string) => src)
    const summarize = vi.fn(async () => ({ title: '排期小会', summary: '定了周五交报告和周六体验会。', tags: ['会议'] }))
    const engine = new IngestEngine({ libraryPath: lib, transcribe, convert, summarize })
    const f1 = makeAudio('会议A.m4a')
    const f2 = makeAudio('灵感B.m4a')
    engine.enqueuePaths([f1, f2], 'pick')
    await engine.waitForIdle()

    expect(maxActive).toBe(1)
    expect(transcribe).toHaveBeenCalledTimes(2)
    const materials = engine.listMaterials()
    expect(materials.every(m => m.status === 'ready')).toBe(true)
    expect(materials.some(m => m.title === '排期小会')).toBe(true)
    // 检查转写 json + md 写入专属目录
    const m0 = materials[0]
    expect(fs.existsSync(path.join(getEchoDir(lib), 'transcripts', m0.id + '.json'))).toBe(true)
    expect(fs.existsSync(path.join(getEchoDir(lib), 'transcripts', m0.id + '.md'))).toBe(true)
    // 原有目录零写入、没有自动产卡
    expect(fs.readdirSync(path.join(lib, 'notes'))).toEqual(['orig.md'])
    expect(fs.existsSync(path.join(getEchoDir(lib), 'cards'))).toBe(true)
    expect(fs.readdirSync(path.join(getEchoDir(lib), 'cards'))).toHaveLength(0)
  })

  it('轻量摘要失败时降级为文件名标题与前两句原文，不阻塞 ready', async () => {
    const transcribe = vi.fn(async () => ({ text: '第一句说明事情。第二句给出结论。第三句闲聊。', segments: [], durationSec: 12, estimatedTimestamps: true }))
    const convert = vi.fn(async (src: string) => src)
    const summarize = vi.fn(async () => { throw new Error('LLM 402') })
    const engine = new IngestEngine({ libraryPath: lib, transcribe, convert, summarize })
    engine.enqueuePaths([makeAudio('日常录音.mp3')], 'drop')
    await engine.waitForIdle()
    const [m] = engine.listMaterials()
    expect(m.status).toBe('ready')
    expect(m.title).toBe('日常录音')
    expect(m.summary).toContain('第一句说明事情')
    expect(m.summaryError).toContain('LLM 402')
  })

  it('summarize 输入带 speaker 标签行，成功清 summaryError，原始 ASR JSON 落盘 asr-raw.json 且 words 保留进 transcript.json', async () => {
    const rawAsrJson = { transcripts: [{ sentences: [{ text: '首句带原话。', words: [{ begin_time: 0, end_time: 400, text: '首句' }], sentence_id: 3 }] }], custom: 1 }
    const transcribe = vi.fn(async () => ({
      text: '首句带原话。次句补充。',
      segments: [
        { index: 1, startSec: 0, endSec: 2, speaker: '说话人1', text: '首句带原话。', words: [{ beginTime: 0, endTime: 400, text: '首句' }], sentenceId: '3' },
        { index: 2, startSec: 2, endSec: 4, speaker: '说话人2', text: '次句补充。' },
      ],
      durationSec: 4, estimatedTimestamps: false, rawAsrJson,
    } as any))
    const summarize = vi.fn(async (_t: string) => ({ title: '说话人测试', summary: '两人简短讨论。', tags: [] }))
    const engine = new IngestEngine({ libraryPath: lib, transcribe, convert: vi.fn(async (s: string) => s), summarize })
    engine.enqueuePaths([makeAudio('带标签.m4a')])
    await engine.waitForIdle()
    const [m] = engine.listMaterials()
    expect(m.status).toBe('ready')
    expect(m.summaryError).toBeUndefined()
    const sentText = summarize.mock.calls[0][0]
    expect(sentText).toContain('说话人1：首句带原话。')
    expect(sentText).toContain('说话人2：次句补充。')

    const recDir = path.join(getEchoDir(lib), 'recordings', m.id)
    expect(JSON.parse(fs.readFileSync(path.join(recDir, 'asr-raw.json'), 'utf8'))).toEqual(rawAsrJson)
    const tr = engine.getTranscript(m.id)!
    expect(tr.segments[0].words).toEqual([{ beginTime: 0, endTime: 400, text: '首句' }])
    expect(tr.segments[0].sentenceId).toBe('3')

    // 先失败再成功 -> summaryError 被清除
    const failSummarize = vi.fn(async () => { throw new Error('Kimi non-stream HTTP 400: only 1 is allowed') })
    const engine2 = new IngestEngine({ libraryPath: lib, transcribe: vi.fn(async () => ({ text: '新句。', segments: [{ index: 1, startSec: 0, endSec: 1, text: '新句。' }], durationSec: 1, estimatedTimestamps: true })), convert: vi.fn(async (s: string) => s), summarize: failSummarize })
    engine2.enqueuePaths([makeAudio('会恢复.m4a')])
    await engine2.waitForIdle()
    const failedSumMat = engine2.listMaterials().find(x => x.title === '会恢复') || engine2.listMaterials()[0]
    expect(failedSumMat.status).toBe('ready')
    expect(failedSumMat.summaryError).toContain('HTTP 400')

    failSummarize.mockImplementationOnce(async () => ({ title: '恢复了', summary: '好的概要。', tags: [] }))
    engine2.retry(failedSumMat.id)
    await engine2.waitForIdle()
    expect(engine2.listMaterials().find(x => x.id === failedSumMat.id)?.summaryError).toBeUndefined()
  })

  it('取消队列中的任务与失败后重试', async () => {
    let failFirst = true
    const transcribe = vi.fn(async () => {
      await new Promise(r => setTimeout(r, 20))
      if (failFirst) { failFirst = false; throw new Error('ASR 网络超时') }
      return { text: '转写成功。', segments: [], durationSec: 5, estimatedTimestamps: true }
    })
    const engine = new IngestEngine({ libraryPath: lib, transcribe, convert: vi.fn(async (s: string) => s), summarize: vi.fn(async () => fallbackSummary('转写成功。')) })
    engine.enqueuePaths([makeAudio('重试.mp3')], 'pick')
    await engine.waitForIdle()
    const failed = engine.listMaterials().find(m => m.status === 'failed')
    expect(failed).toBeTruthy()
    expect(failed?.errorMessage).toContain('网络超时')
    engine.retry(failed!.id)
    await engine.waitForIdle()
    expect(engine.listMaterials().find(m => m.id === failed!.id)?.status).toBe('ready')
  })

  it('载入示例转写包不调用 ASR 接口也能产出分段原文与概览', async () => {
    const transcribe = vi.fn()
    const summarize = vi.fn(async () => ({ title: '体验会三议题', summary: '排期、摄影预算与官网改版。', tags: ['会议'] }))
    const engine = new IngestEngine({ libraryPath: lib, transcribe, convert: vi.fn(), summarize })
    engine.useFixture('meeting')
    await engine.waitForIdle()
    expect(transcribe).not.toHaveBeenCalled()
    const [m] = engine.listMaterials()
    expect(m.status).toBe('ready')
    expect(m.provider).toBe('fixture')
    const t = engine.getTranscript(m.id)
    expect(t?.segments.length).toBeGreaterThan(20)
    expect(t?.segments.some(s => s.text.includes('纳瓦尔') || s.text.includes('体验会') || s.text.includes('预算'))).toBe(true)
  })
})
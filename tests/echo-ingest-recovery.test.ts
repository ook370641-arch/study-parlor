import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { RecordingMaterial } from '@shared/echo'
import { IngestEngine } from '@electron/lib/echo/ingest'
import { ensureEchoWorkspace, getEchoDir } from '@electron/lib/echo/storage'
import { patchMaterialRecord } from '@electron/lib/echo/recording-store'
import { classifyIngestFailure, isRetryableIngestError } from '@electron/lib/echo/ingest-error'

const okAsr = (text = '转写成功内容。') => ({
  text, segments: [{ index: 1, startSec: 0, endSec: 2, text }], durationSec: 2, estimatedTimestamps: false,
})

let lib: string
let srcDir: string
let cleanupFns: (() => void)[]

beforeEach(() => {
  lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-rec-lib-'))
  srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-rec-src-'))
  ensureEchoWorkspace(lib)
  cleanupFns = []
})
afterEach(async () => {
  for (const fn of cleanupFns) fn()
  fs.rmSync(lib, { recursive: true, force: true })
  fs.rmSync(srcDir, { recursive: true, force: true })
})

function makeAudio(name: string): string {
  const p = path.join(srcDir, name)
  fs.writeFileSync(p, Buffer.from(`audio-${name}`))
  return p
}

async function waitFor(cond: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor 超时')
    await new Promise(r => setTimeout(r, 10))
  }
}

function baseDeps(overrides: Record<string, unknown> = {}) {
  return {
    libraryPath: lib,
    convert: vi.fn(async (_src: string, dst: string) => { fs.writeFileSync(dst, 'mp3'); return dst }),
    transcribe: vi.fn(async () => okAsr()),
    summarize: vi.fn(async () => ({ title: '自动标题', summary: '自动摘要', tags: ['标签'] })),
    retryDelaysMs: [1, 1],
    ...overrides,
  }
}

describe('队列持久化与应用重启恢复', () => {
  it('入队即持久化 ingestJob；重启后 transcribing 的音频用内部 original 副本续跑且不重复复制', async () => {
    let release1!: () => void
    const transcribe1 = vi.fn(() => new Promise<ReturnType<typeof okAsr>>(resolve => { release1 = () => resolve(okAsr('旧进程')) }))
    const engine1 = new IngestEngine(baseDeps({ transcribe: transcribe1 }))
    const src = makeAudio('重启前.mp3')
    const [m1] = engine1.enqueuePaths([src], 'pick')
    await waitFor(() => engine1.listMaterials().find(m => m.id === m1.id)?.status === 'transcribing')

    const disk = JSON.parse(fs.readFileSync(path.join(getEchoDir(lib), 'materials.json'), 'utf8')) as RecordingMaterial[]
    expect(disk[0].ingestJob?.kind).toBe('audio')
    const internalOriginal = path.join(getEchoDir(lib), 'recordings', m1.id, 'original.mp3')
    expect(fs.existsSync(internalOriginal)).toBe(true)
    // 外部原文件已被移走，内部副本仍在
    fs.unlinkSync(src)
    expect(fs.existsSync(src)).toBe(false)

    // 模拟重启：新引擎实例恢复（旧引擎保持挂起永不返回）
    const progressSeen: string[] = []
    const engine2 = new IngestEngine(baseDeps({
      emit: (list: RecordingMaterial[]) => { for (const m of list) if (m.progressText) progressSeen.push(m.progressText) },
    }))
    const n = engine2.recoverInterruptedJobs()
    expect(n).toBe(1)
    expect(progressSeen).toContain('重启后自动恢复排队')
    await engine2.waitForIdle()
    expect(engine2.listMaterials().find(m => m.id === m1.id)?.status).toBe('ready')
    expect(fs.existsSync(internalOriginal)).toBe(true)
    expect(fs.readFileSync(internalOriginal, 'utf8')).toBe('audio-重启前.mp3')
    // 再次调用恢复不会重复入队 ready 记录
    expect(engine2.recoverInterruptedJobs()).toBe(0)
    void release1
  })

  it('重启恢复 text（依赖持久化 presetText）与 fixture 任务，按 createdAt 升序恢复', async () => {
    const now = Date.now()
    const seed: RecordingMaterial[] = [
      {
        id: 'm-txt', title: '文本任务', fileName: 't.md', format: 'txt', sizeBytes: 10, durationSec: 0, sourceType: 'text',
        status: 'queued', provider: 'text', model: '', tags: [], cardIds: [], createdAt: new Date(now).toISOString(),
        ingestJob: { kind: 'text', presetText: '重启后的文本恢复内容第一句。' },
      },
      {
        id: 'm-fix', title: '示例任务', fileName: 'f.txt', format: 'txt', sizeBytes: 10, durationSec: 60, sourceType: 'fixture',
        status: 'transcribing', provider: 'fixture', model: '', tags: [], cardIds: [], createdAt: new Date(now - 5000).toISOString(),
        ingestJob: { kind: 'fixture', fixtureKind: 'cafe' },
      },
    ]
    fs.writeFileSync(path.join(getEchoDir(lib), 'materials.json'), JSON.stringify(seed, null, 2))
    const engine = new IngestEngine(baseDeps())
    expect(engine.recoverInterruptedJobs()).toBe(2)
    await engine.waitForIdle()
    const after = engine.listMaterials()
    expect(after.find(m => m.id === 'm-txt')?.status).toBe('ready')
    expect(after.find(m => m.id === 'm-fix')?.status).toBe('ready')
    expect(engine.getTranscript('m-txt')?.rawText).toContain('重启后的文本恢复内容')
    // fixture 早于 text 创建，先恢复完成
    expect(engine.getTranscript('m-fix')).toBeTruthy()
  })

  it('重启后原音频彻底不存在则标 failed「原音频文件已不存在，请重新导入」', async () => {
    fs.writeFileSync(path.join(getEchoDir(lib), 'materials.json'), JSON.stringify([{
      id: 'm-gone', title: '丢失', fileName: 'gone.mp3', format: 'mp3', sizeBytes: 5, durationSec: 0, sourceType: 'pick',
      status: 'transcribing', provider: 'asr', model: '', tags: [], cardIds: [], createdAt: new Date().toISOString(),
      ingestJob: { kind: 'audio', sourcePath: path.join(srcDir, 'not-there.mp3') },
    }]))
    const transcribe = vi.fn(async () => okAsr())
    const engine = new IngestEngine(baseDeps({ transcribe }))
    expect(engine.recoverInterruptedJobs()).toBe(0)
    await engine.waitForIdle()
    const m = engine.listMaterials().find(x => x.id === 'm-gone')!
    expect(m.status).toBe('failed')
    expect(m.errorMessage).toBe('原音频文件已不存在，请重新导入')
    expect(transcribe).not.toHaveBeenCalled()
  })

  it('重启后 retry() 也能靠持久化的 presetText / fixtureKind 重试 text 与 fixture', async () => {
    const engine = new IngestEngine(baseDeps())
    const m = engine.importText('持久化文本可用于失败重试。', '文试')
    await engine.waitForIdle()
    patchMaterialRecord(lib, m.id, { status: 'failed' })
    // 新实例无内存 meta，仅靠 ingestJob 重试
    const restarted = new IngestEngine(baseDeps())
    restarted.retry(m.id)
    await restarted.waitForIdle()
    expect(restarted.listMaterials().find(x => x.id === m.id)?.status).toBe('ready')
  })
})

describe('超时与取消分离、瞬时错误自动重试', () => {
  it('阶段子超时记 failed 且文案为处理超时可点击重试，不冒充 canceled', async () => {
    const transcribe = vi.fn((_f: string, sig: AbortSignal) => new Promise<ReturnType<typeof okAsr>>((_res, reject) => {
      sig.addEventListener('abort', () => reject(Object.assign(new Error('已取消'), { name: 'AbortError' })))
    }))
    const engine = new IngestEngine(baseDeps({
      transcribe,
      audioLimits: () => ({ splitLongAudio: false, stepTimeoutMs: 40 }),
    }))
    engine.enqueuePaths([makeAudio('超时.m4a')], 'pick')
    await engine.waitForIdle()
    const [m] = engine.listMaterials()
    expect(m.status).toBe('failed')
    expect(m.errorMessage).toBe('处理超时，可点击重试')
    expect(transcribe).toHaveBeenCalledTimes(1) // 整体步骤超时不自动重跑
  })

  it('用户主动取消仍记 canceled', async () => {
    let started = false
    const transcribe = vi.fn((_f: string, sig: AbortSignal) => new Promise<ReturnType<typeof okAsr>>(() => {
      started = true
      sig.addEventListener('abort', () => {})
    }))
    const engine = new IngestEngine(baseDeps({ transcribe, audioLimits: () => ({ splitLongAudio: false, stepTimeoutMs: 5000 }) }))
    const [m] = engine.enqueuePaths([makeAudio('取消.m4a')], 'pick')
    await waitFor(() => started)
    engine.cancel(m.id)
    await engine.waitForIdle()
    expect(engine.listMaterials().find(x => x.id === m.id)?.status).toBe('canceled')
  })

  it('429 / 5xx / 网络抖动在 transcribe 阶段内自动重试最多 2 次（第 3 次成功）并透出重试进度', async () => {
    const errs = [
      new Error('提交百炼转写任务 HTTP 429（Throttling）：rate limit'),
      new Error('百炼转写进度 HTTP 503：Service Unavailable ECONNRESET'),
    ]
    const transcribe = vi.fn(async () => { const e = errs.shift(); if (e) throw e; return okAsr('重试后成功。') })
    const progress: string[] = []
    const engine = new IngestEngine(baseDeps({
      transcribe,
      emit: (list: RecordingMaterial[]) => { for (const m of list) if (m.progressText) progress.push(m.progressText) },
    }))
    engine.enqueuePaths([makeAudio('重试429.mp3')], 'pick')
    await engine.waitForIdle()
    expect(transcribe).toHaveBeenCalledTimes(3)
    expect(engine.listMaterials()[0].status).toBe('ready')
    expect(progress.some(p => p.includes('自动重试'))).toBe(true)
  })

  it('transcribe 连续网络错误最多尝试 3 次后落 failed', async () => {
    const transcribe = vi.fn(async () => { throw new Error('fetch failed ECONNRESET') })
    const engine = new IngestEngine(baseDeps({ transcribe }))
    engine.enqueuePaths([makeAudio('连续失败.mp3')], 'pick')
    await engine.waitForIdle()
    expect(transcribe).toHaveBeenCalledTimes(3)
    expect(engine.listMaterials()[0].status).toBe('failed')
  })

  it('401 / 429 余额欠费 / 长轮询 15 分钟整体超时不做自动重试', async () => {
    for (const msg of [
      '提交百炼转写任务失败（401）：API Key 无效',
      'HTTP 429 余额不足，请充值后再试',
      '百炼语音识别超时（超过 15 分钟未完成），可稍后重试',
    ]) {
      const transcribe = vi.fn(async () => { throw new Error(msg) })
      const e2 = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-nr-lib-'))
      cleanupFns.push(() => fs.rmSync(e2, { recursive: true, force: true }))
      ensureEchoWorkspace(e2)
      const engine = new IngestEngine(baseDeps({ libraryPath: e2, transcribe }))
      const f = path.join(srcDir, `case-${Math.random()}.mp3`)
      fs.writeFileSync(f, 'x')
      engine.enqueuePaths([f], 'pick')
      await engine.waitForIdle()
      expect(transcribe).toHaveBeenCalledTimes(1)
      expect(engine.listMaterials()[0].status).toBe('failed')
    }
  })

  it('isRetryableIngestError 与 classifyIngestFailure timeout 标记符合规则', () => {
    expect(isRetryableIngestError(new Error('HTTP 500'), { stage: 'transcribing' })).toBe(true)
    expect(isRetryableIngestError(new Error('HTTP 429 余额不足'), { stage: 'transcribing' })).toBe(false)
    expect(isRetryableIngestError(new Error('ffmpeg 转码失败（code=1）'), { stage: 'transcoding' })).toBe(false)
    expect(classifyIngestFailure(new Error('x'), { timeout: true }).message).toBe('处理超时，可点击重试')
  })
})

describe('摘要全文送审与超长分块合并', () => {
  it('默认全文 summarize 不截断前 6000 字', async () => {
    const sentence = '这是一段用于检验摘要输入完整性的句子内容。'
    const text = sentence.repeat(400) // 8400 字 > 6000
    expect(text.length).toBeGreaterThan(6000)
    const summarize = vi.fn(async (t: string) => ({ title: '全文', summary: `长度${t.length}`, tags: [] }))
    const engine = new IngestEngine(baseDeps({ summarize }))
    engine.importText(text, '长文本')
    await engine.waitForIdle()
    expect(summarize).toHaveBeenCalledTimes(1)
    const sent = summarize.mock.calls[0][0]
    expect(sent.length).toBeGreaterThan(6000)
    expect(engine.listMaterials()[0].summary).toBe(`长度${sent.length}`)
  })

  it('>80,000 字按句界切成每段 ≤60,000 多块逐块摘要后再合并；合并失败取第一块', async () => {
    // 单句 900 字 × 200 句 = 180,000 字，切成 4 块
    const unit = '字'.repeat(898) + '。'
    const text = unit.repeat(200)
    const calls: string[] = []
    let failMerge = false
    const summarize = vi.fn(async (t: string) => {
      calls.push(t)
      if (calls.length > 4 && t.includes('分块摘要')) {
        if (failMerge) throw new Error('合并超时')
        return { title: '合并标题', summary: '合并后的总结', tags: ['综合'] }
      }
      return { title: `分块${calls.length}`, summary: `分块摘要${calls.length}`, tags: ['块'] }
    })
    const engine = new IngestEngine(baseDeps({ summarize }))
    engine.importText(text, '超长文')
    await engine.waitForIdle()
    expect(summarize).toHaveBeenCalledTimes(5) // 4 块 + 1 合并
    expect(calls.slice(0, 4).every(c => c.length <= 60_000)).toBe(true)
    expect(calls.slice(0, 4).join('').replace(/\n/g, '')).toBe(text)
    expect(calls[4]).toContain('分块摘要1')
    expect(calls[4]).toContain('分块摘要4')
    expect(engine.listMaterials()[0]).toMatchObject({ status: 'ready', title: '合并标题', summary: '合并后的总结', tags: ['综合'] })

    // 合并调用失败 → 取第一块摘要，素材仍 ready
    failMerge = true
    calls.length = 0
    summarize.mockClear()
    engine.importText(text, '超长文二')
    await engine.waitForIdle()
    const created = engine.listMaterials().find(m => m.title === '超长文二')
    expect(created?.status).toBe('ready')
    expect(created?.summary).toBe('分块摘要1')
  })
})

describe('听感报告后台异步解耦与生命周期管理', () => {
  it('afterTranscript 永不 resolve 也不阻塞 onMaterialReady 与下一段录音，且先通知主助理再启动听感', async () => {
    const order: string[] = []
    const afterTranscript = vi.fn(() => { order.push('insights'); return new Promise<void>(() => {}) })
    const onMaterialReady = vi.fn(() => { order.push('agent'); return true })
    const transcribe = vi.fn(async () => okAsr('完整段落。'))
    const engine = new IngestEngine(baseDeps({
      afterTranscript, onMaterialReady, transcribe,
      insightsTimeoutMs: 60_000,
    }))
    engine.enqueuePaths([makeAudio('第一段.mp3'), makeAudio('第二段.mp3')], 'pick')
    await engine.waitForIdle()
    const all = engine.listMaterials()
    expect(all.every(m => m.status === 'ready')).toBe(true)
    expect(onMaterialReady).toHaveBeenCalledTimes(2)
    expect(afterTranscript).toHaveBeenCalledTimes(2)
    expect(order[0]).toBe('agent')
    expect(order.indexOf('agent')).toBeLessThan(order.indexOf('insights'))
  })

  it('cancelAll 与 deleteMaterial abort 后台听感信号，迟到回调不写回 materials.json', async () => {
    const signals: AbortSignal[] = []
    let rejectLate!: (e: Error) => void
    const afterTranscript = vi.fn((_m: RecordingMaterial, _t: unknown, sig: AbortSignal) => {
      signals.push(sig)
      return new Promise<void>((_res, rej) => { rejectLate = rej })
    })
    const engine = new IngestEngine(baseDeps({ afterTranscript, insightsTimeoutMs: 60_000 }))
    const [m] = engine.enqueuePaths([makeAudio('听感删除.mp3')], 'pick')
    await engine.waitForIdle()
    await waitFor(() => afterTranscript.mock.calls.length === 1)
    expect(signals[0].aborted).toBe(false)

    expect(engine.deleteMaterial(m.id).ok).toBe(true)
    expect(signals[0].aborted).toBe(true)
    rejectLate(new Error('迟到的听感失败'))
    await new Promise(r => setTimeout(r, 30))
    expect(fs.existsSync(path.join(getEchoDir(lib), 'materials.json'))).toBe(true)
    expect(engine.listMaterials()).toEqual([])
    expect(fs.existsSync(path.join(getEchoDir(lib), 'recordings', m.id))).toBe(false)

    // cancelAll 同样中止
    const [m2] = engine.enqueuePaths([makeAudio('听感重置.mp3')], 'pick')
    await engine.waitForIdle()
    await waitFor(() => afterTranscript.mock.calls.length === 2)
    engine.cancelAll()
    expect(signals[1].aborted).toBe(true)
    rejectLate(new Error('迟到'))
    await new Promise(r => setTimeout(r, 20))
    expect(engine.listMaterials()).toEqual([])
    void m2
  })

  it('听感后台失败或总超时仅标 audioInsightsStatus=failed 且不破坏 ready 转写', async () => {
    const afterTranscript = vi.fn(async () => { throw new Error('Omni 服务超时') })
    const engine = new IngestEngine(baseDeps({ afterTranscript, insightsTimeoutMs: 1000 }))
    engine.enqueuePaths([makeAudio('听感失败.mp3')], 'pick')
    await engine.waitForIdle()
    await waitFor(() => engine.listMaterials()[0]?.audioInsightsStatus === 'failed')
    expect(engine.listMaterials()[0].audioInsightsError).toContain('Omni 服务超时')
    expect(engine.listMaterials()[0].status).toBe('ready')

    const lib2 = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-ins-to-'))
    cleanupFns.push(() => fs.rmSync(lib2, { recursive: true, force: true }))
    ensureEchoWorkspace(lib2)
    const neverEngine = new IngestEngine(baseDeps({
      libraryPath: lib2,
      afterTranscript: vi.fn(() => new Promise<void>(() => {})),
      insightsTimeoutMs: 30,
    }))
    neverEngine.enqueuePaths([makeAudio('听感超时.mp3')], 'pick')
    await neverEngine.waitForIdle()
    await waitFor(() => neverEngine.listMaterials()[0]?.audioInsightsStatus === 'failed')
    expect(neverEngine.listMaterials()[0].audioInsightsError).toContain('超时')
  })
})

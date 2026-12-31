// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { IngestEngine } from '@electron/lib/echo/ingest'
import { ensureEchoWorkspace } from '@electron/lib/echo/storage'
import { transcribeDashScopeFile } from '@electron/lib/echo/asr-dashscope'

const jsonRes = (obj: unknown, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } })

describe('5 小时以下长录音：不限总轮询时长、taskId 续查与分片兜底', () => {
  let lib: string
  let srcDir: string
  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-long-lib-'))
    srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-long-src-'))
    ensureEchoWorkspace(lib)
  })
  afterEach(() => {
    fs.rmSync(lib, { recursive: true, force: true })
    fs.rmSync(srcDir, { recursive: true, force: true })
  })

  function makeFakeMp3(name = 'long.m4a', mb = 76) {
    const p = path.join(srcDir, name)
    // 稀疏文件不占真实磁盘块（只设置逻辑长度），用于模拟 76MB（约80分钟）大文件
    const fd = fs.openSync(p, 'w')
    fs.ftruncateSync(fd, Math.floor(mb * 1024 * 1024))
    fs.closeSync(fd)
    return p
  }

  it('transcribeDashScopeFile 默认无总时长上限：超过旧 15 分钟墙钟的轮询仍能跑完', async () => {
    const baseNow = Date.now()
    const realNow = Date.now
    let pollCalls = 0
    let simulatedNow = baseNow
    vi.spyOn(Date, 'now').mockImplementation(() => simulatedNow)
    try {
      const fetchImpl = vi.fn(async (input: any, init?: any) => {
        const url = String(input)
        if (url.includes('/uploads?action=getPolicy')) {
          const policy = Buffer.from(JSON.stringify({ conditions: [['eq', '$key', 'u/'], ['eq', '$x-oss-object-acl', 'private']] })).toString('base64')
          return jsonRes({ data: { policy, signature: 's', upload_host: 'https://oss.example', upload_dir: 'u', oss_access_key_id: 'ak' } })
        }
        if (url === 'https://oss.example') return new Response('', { status: 200 })
        if (url.includes('/services/audio/asr/transcription')) return jsonRes({ output: { task_id: 't-5h' } })
        if (url.includes('/tasks/t-5h')) {
          pollCalls++
          // 每次轮询模拟推进 2 分钟，20 次轮询就是 40 分钟 > 旧 15/30 分钟限制
          simulatedNow += 120_000
          if (pollCalls <= 20) return jsonRes({ output: { task_status: pollCalls % 2 ? 'PENDING' : 'RUNNING' } })
          return jsonRes({ output: { task_status: 'SUCCEEDED', results: [{ subtask_status: 'SUCCEEDED', transcription_url: 'https://res.example/out.json' }] } })
        }
        if (url === 'https://res.example/out.json') {
          return jsonRes({ transcripts: [{ text: '整场内容', sentences: [
            { begin_time: 0, end_time: 2000, text: '开场第一句话', speaker_id: '0' },
            { begin_time: 17_995_000, end_time: 18_000_000, text: '五小时后的最后一句话', speaker_id: '1' },
          ] }] })
        }
        throw new Error('unexpected url ' + url)
      })
      const r = await transcribeDashScopeFile({
        filePath: makeFakeMp3('5h.mp3', 10), apiKey: 'sk-test', fetchImpl: fetchImpl as any,
        signal: new AbortController().signal, pollIntervalMs: 1,
      })
      expect(pollCalls).toBe(21)
      expect(r.durationSec).toBe(18000)
      expect(r.segments).toHaveLength(2)
      expect(r.segments[1].startSec).toBe(17995)
      expect(r.segments[1].text).toContain('五小时后的最后一句话')
    } finally {
      Date.now = realNow
      vi.restoreAllMocks()
    }
  })

  it('轮询遭遇 9 次连续网络失败后恢复：不判死且连续计数清零；断点 taskId 重启后免重传续查成功', async () => {
    let phase: 'fail-network' | 'success' = 'fail-network'
    let pollErrors = 0
    const fetchImpl = vi.fn(async (input: any) => {
      const url = String(input)
      if (url.includes('/uploads?action=getPolicy')) {
        const policy = Buffer.from(JSON.stringify({ conditions: [] })).toString('base64')
        return jsonRes({ data: { policy, signature: 's', upload_host: 'https://oss.example', upload_dir: 'u', oss_access_key_id: 'ak' } })
      }
      if (url === 'https://oss.example') return new Response('', { status: 200 })
      if (url.includes('/services/audio/asr/transcription')) return jsonRes({ output: { task_id: 'task-resume-1' } })
      if (url.includes('/tasks/task-resume-1')) {
        if (phase === 'fail-network') {
          // 连续 10 次失败触发网络中断
          pollErrors++
          throw new TypeError('fetch failed ECONNRESET')
        }
        return jsonRes({ output: { task_status: 'SUCCEEDED', results: [{ subtask_status: 'SUCCEEDED', transcription_url: 'https://res.example/r.json' }] } })
      }
      if (url === 'https://res.example/r.json') {
        return jsonRes({ transcripts: [{ sentences: [{ begin_time: 0, end_time: 5000, text: '续查拿到的逐字稿' }] }] })
      }
      return jsonRes({})
    })
    // 第一轮：提交后连续网络失败
    const ctl1 = new AbortController()
    await expect(transcribeDashScopeFile({
      filePath: makeFakeMp3('a.mp3', 5), apiKey: 'k', fetchImpl: fetchImpl as any, signal: ctl1.signal,
      pollIntervalMs: 1, maxConsecutivePollErrors: 10,
    })).rejects.toThrow(/网络中断/)
    expect(pollErrors).toBe(10)
    const uploadsBefore = fetchImpl.mock.calls.filter(c => String(c[0]).includes('/services/audio/asr/transcription')).length
    expect(uploadsBefore).toBe(1)

    // 第二轮：模拟重启带 resumeTaskId，直接 GET 查询老任务直到 SUCCEEDED，0 次重新上传
    phase = 'success'
    const submitted: string[] = []
    const r2 = await transcribeDashScopeFile({
      filePath: makeFakeMp3('a.mp3', 5), apiKey: 'k', fetchImpl: fetchImpl as any, signal: new AbortController().signal,
      taskId: 'task-resume-1', pollIntervalMs: 1, onTaskSubmitted: id => submitted.push(id),
    })
    expect(r2.text).toContain('续查拿到的逐字稿')
    expect(submitted).toEqual([])
    expect(fetchImpl.mock.calls.filter(c => String(c[0]).includes('/services/audio/asr/transcription')).length).toBe(1)
  })

  it('续查任务云端已过期 UNKNOWN 时自动重新提交一次新任务并成功', async () => {
    let submittedCount = 0
    const fetchImpl = vi.fn(async (input: any) => {
      const url = String(input)
      if (url.includes('/uploads?action=getPolicy')) {
        const policy = Buffer.from(JSON.stringify({ conditions: [] })).toString('base64')
        return jsonRes({ data: { policy, signature: 's', upload_host: 'https://oss.example', upload_dir: 'u', oss_access_key_id: 'ak' } })
      }
      if (url === 'https://oss.example') return new Response('', { status: 200 })
      if (url.includes('/services/audio/asr/transcription')) { submittedCount++; return jsonRes({ output: { task_id: 'fresh-task-' + submittedCount } }) }
      if (url.includes('/tasks/old-expired')) return jsonRes({ output: { task_status: 'UNKNOWN', message: 'task expired' } })
      if (url.includes('/tasks/fresh-task-1')) return jsonRes({ output: { task_status: 'SUCCEEDED', results: [{ transcription_url: 'https://res.example/fresh.json' }] } })
      if (url === 'https://res.example/fresh.json') return jsonRes({ transcripts: [{ sentences: [{ begin_time: 0, end_time: 1000, text: '新任务逐字稿' }] }] })
      return jsonRes({})
    })
    const r = await transcribeDashScopeFile({ filePath: makeFakeMp3('b.mp3', 2), apiKey: 'k', fetchImpl: fetchImpl as any, signal: new AbortController().signal, taskId: 'old-expired', pollIntervalMs: 1 })
    expect(r.text).toContain('新任务逐字稿')
    expect(submittedCount).toBe(1)
  })

  it('IngestEngine 全链路：taskId 落盘重启续查（不重传）+ 音频不调 summarize 保留文件名标题 + 手动 retry 提交全新任务', async () => {
    const filePath = makeFakeMp3('meeting.m4a', 76)
    let callsMode: 'hang-after-submit' | 'resume-success' | 'fresh-submit' = 'hang-after-submit'
    const uploadedUrls: string[] = []
    const fetchImpl = vi.fn(async (input: any) => {
      const url = String(input)
      if (url.includes('/uploads?action=getPolicy')) {
        const policy = Buffer.from(JSON.stringify({ conditions: [] })).toString('base64')
        return jsonRes({ data: { policy, signature: 's', upload_host: 'https://oss.example', upload_dir: 'u', oss_access_key_id: 'ak' } })
      }
      if (url === 'https://oss.example') return new Response('', { status: 200 })
      if (url.includes('/services/audio/asr/transcription')) {
        const idx = uploadedUrls.length + 1
        uploadedUrls.push(url)
        return jsonRes({ output: { task_id: 'task-gen-' + idx } })
      }
      if (url.includes('/tasks/task-gen-1')) {
        if (callsMode === 'hang-after-submit') return jsonRes({ output: { task_status: 'RUNNING' } })
        return jsonRes({ output: { task_status: 'SUCCEEDED', results: [{ transcription_url: 'https://res.example/t1.json' }] } })
      }
      if (url.includes('/tasks/task-gen-2')) return jsonRes({ output: { task_status: 'SUCCEEDED', results: [{ transcription_url: 'https://res.example/t2.json' }] } })
      if (url.endsWith('.json')) return jsonRes({ transcripts: [{ sentences: [{ begin_time: 0, end_time: 600_000, text: '完整会议内容第一句。第二句决定事项。' }] }] })
      return jsonRes({})
    })

    const origTranscribe = async (fp: string, signal: AbortSignal, onProgress?: (t: string) => void, asrProvider?: any, extra?: any) => transcribeDashScopeFile({
      filePath: fp, apiKey: 'k', fetchImpl: fetchImpl as any, signal, pollIntervalMs: 5,
      taskId: extra?.resumeTaskId, onTaskSubmitted: extra?.onTaskSubmitted, onProgress,
    })
    const longSummary = '这是一段超过两百字限制的详细会议纪要，'.repeat(40) + '完整保留结尾。'
    const baseDeps = () => ({
      libraryPath: lib,
      convert: vi.fn(async (src: string, dst: string) => { fs.copyFileSync(src, dst); return dst }),
      transcribe: origTranscribe as any,
      summarize: vi.fn(async () => ({ title: '长会议纪要', summary: longSummary, tags: ['预算', '排期', '人事', '合同', '复盘', '风险'] })),
      audioLimits: () => ({ maxInputBytes: 2 * 1024 * 1024 * 1024, stepTimeoutMs: 0, convertTimeoutMs: 600_000, splitLongAudio: false }),
      retryDelaysMs: [5, 10],
      onMaterialReady: vi.fn(async () => true),
    })

    // 引擎 1：轮询 RUNNING 永不完成（长任务一直跑不被超时杀），外部取消模拟进程退出
    const e1 = new IngestEngine(baseDeps() as any)
    // 用未 abort 的有限任务模拟：提交后等 asrTask 持久化后直接模拟进程销毁（新建引擎 2 自动恢复）
    e1.enqueuePaths([filePath])
    await vi.waitFor(() => {
      const m = e1.listMaterials()[0]
      expect(m?.asrTask?.taskId).toBeTruthy()
    }, { timeout: 5000, interval: 20 })
    expect(e1.listMaterials()[0].status).toBe('transcribing')
    expect(e1.listMaterials()[0].durationSec).toBeGreaterThan(4500) // 76MB 估算时长已写入非 0

    // 引擎 2 模拟重启：从同一学习库恢复中断任务，resume 原 taskId，不重新提交上传
    callsMode = 'resume-success'
    const e2 = new IngestEngine(baseDeps() as any)
    const recovered = e2.recoverInterruptedJobs()
    expect(recovered).toBe(1)
    await e2.waitForIdle()
    const doneM = e2.listMaterials()[0]
    expect(doneM.status).toBe('ready')
    expect(doneM.asrTask).toBeUndefined()
    expect(doneM.title).toBe('meeting')
    expect(doneM.summary).toBe('')
    expect(uploadedUrls.length).toBe(1) // 全程只提交过 1 次百炼任务（重启续查没重传）

    // 手动 retry → 提交新任务 task-gen-2
    callsMode = 'fresh-submit'
    e2.retry(doneM.id)
    await e2.waitForIdle()
    expect(uploadedUrls.length).toBe(2) // 手动 retry 走全新任务
  })

  it('云端拒绝单文件时长超限时自动分片断点转写：已成功的分片缓存复用、偏移准确合并满 5 小时', async () => {
    const filePath = makeFakeMp3('five-hour.mp3', 300)
    const realChunks: string[] = []
    for (let i = 0; i < 5; i++) {
      const p = path.join(srcDir, `chunk-${i}.mp3`)
      fs.writeFileSync(p, Buffer.alloc(1024))
      realChunks.push(p)
    }
    const transcribe = vi.fn(async (fp: string) => {
      if (fp === filePath || fp.endsWith('audio-16k.mp3')) throw new Error('HTTP 400 InvalidParameter: audio duration exceeds limit')
      const idx = realChunks.indexOf(fp)
      if (idx === 4) return { text: `第${idx}段结论内容。`, segments: [{ index: 1, startSec: 0, endSec: 100, text: `第${idx}段结论内容。` }], durationSec: 1200, estimatedTimestamps: false }
      return { text: `第${idx}段内容。`, segments: [{ index: 1, startSec: 0, endSec: 2400, text: `第${idx}段内容。` }], durationSec: 2400, estimatedTimestamps: false }
    })
    // convert 直接把稀疏大文件复制成假 mp3
    let failChunk2Once = true
    const flakyTranscribe = vi.fn(async (fp: string) => {
      if (realChunks[2] === fp && failChunk2Once) { failChunk2Once = false; throw new Error('HTTP 400 duration exceeds limit') }
      return transcribe(fp)
    })
    const deps: any = {
      libraryPath: lib,
      convert: vi.fn(async (src: string, dst: string) => { fs.copyFileSync(src, dst); return dst }),
      transcribe: flakyTranscribe,
      splitAsr: vi.fn(async () => realChunks.map((p, i) => ({ path: p, durationSec: i < 4 ? 3600 : 3600 }))),
      summarize: vi.fn(async () => ({ title: '五小时完整汇总', summary: '五小时概览全文，'.repeat(50), tags: ['A'] })),
      audioLimits: () => ({ maxInputBytes: 2 * 1024 * 1024 * 1024, stepTimeoutMs: 0, splitLongAudio: false }),
      retryDelaysMs: [],
    }
    // 第 1 轮：整文件超限 → 自动分片 → 第 3 片(chunk index 2)抛错失败（注意分片抛错非网络错误不会自动重试本段）
    const e1 = new IngestEngine(deps)
    e1.enqueuePaths([filePath])
    await e1.waitForIdle()
    expect(e1.listMaterials()[0].status).toBe('failed')
    const cacheFiles = fs.readdirSync(path.join(path.dirname(e1.listMaterials()[0].audioPath!), 'asr-chunks')).filter(f => f.startsWith('result-'))
    expect(cacheFiles.length).toBe(2) // 第 0、1 片已落盘缓存

    // 第 2 轮：手动重试（flakyTranscribe 对已缓存 0、1 片不再调用）
    e1.retry(e1.listMaterials()[0].id)
    await e1.waitForIdle()
    const m = e1.listMaterials()[0]
    expect(m.status).toBe('ready')
    // 缓存生效：非片文件转写调用次数 = 第1轮 0,1,2 三次 + 第2轮仅 2,3,4 三次 = 6 次（其中失败那次第1轮 chunk2 抛过，第2轮重试 chunk2 通过）
    const chunkCalls = flakyTranscribe.mock.calls.filter(c => realChunks.includes(c[0] as string)).map(c => realChunks.indexOf(c[0] as string))
    expect(chunkCalls.filter(i => i === 0)).toHaveLength(1) // chunk 0 只跑过一次
    expect(chunkCalls.filter(i => i === 1)).toHaveLength(1) // chunk 1 只跑过一次
    const tr = e1.getTranscript(m.id)!
    expect(tr.segments.length).toBe(5)
    // 偏移按分片真实时长 3600 累加：第 4 片（index=4）startSec = 4*3600 = 14400 秒（4 小时），总时长 = 5*3600 = 18000 秒（5 小时）
    expect(tr.segments[4].startSec).toBe(14400)
    expect(m.durationSec).toBe(18000)
    expect(m.title).toBe('five-hour')
    expect(m.summary).toBe('') // 音频转写后不单独调 LLM summarize，简介由事件卡 brief.oneLiner 回填
  })
})

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'

const spawnMock = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => {
  const mod = {
    spawn: spawnMock,
    spawnSync: vi.fn(() => ({ stdout: '' })),
  }
  return { ...mod, default: mod }
})

import { convertAudioToMp3, defaultFindFfmpeg, bundledFfmpegCandidates } from '@electron/lib/echo/asr'
import { transcribeDashScopeFile } from '@electron/lib/echo/asr-dashscope'

const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('convertAudioToMp3 码率与内置 ffmpeg 查找', () => {
  it('转码参数使用 16kHz 单声道 128k 码率', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-conv-test-'))
    const out = path.join(dir, 'out.mp3')
    try {
      spawnMock.mockImplementationOnce(() => {
        const child = new EventEmitter() as EventEmitter & { stderr: EventEmitter; kill: () => void }
        child.stderr = new EventEmitter()
        child.kill = vi.fn()
        setTimeout(() => { fs.writeFileSync(out, 'mp3'); child.emit('close', 0) }, 5)
        return child
      })
      const got = await convertAudioToMp3('in.m4a', out, new AbortController().signal, () => '/fake/ffmpeg')
      expect(got).toBe(out)
      const args = spawnMock.mock.calls[0][1] as string[]
      expect(args).toContain('128k')
      expect(args).not.toContain('64k')
      expect(args.join(' ')).toContain('-ac 1 -ar 16000')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('bundledFfmpegCandidates 覆盖 resourcesPath 与开发 resources/asr-bin 目录', () => {
    const list = bundledFfmpegCandidates()
    expect(list.some(p => p.includes('asr-bin') && p.endsWith(process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'))).toBe(true)
    // defaultFindFfmpeg 在显式 FFMPEG_PATH 存在时优先返回
    const tmp = path.join(os.tmpdir(), `ffmpeg-exe-${Date.now()}.exe`)
    fs.writeFileSync(tmp, '')
    const prev = process.env.FFMPEG_PATH
    try {
      process.env.FFMPEG_PATH = tmp
      expect(defaultFindFfmpeg()).toBe(tmp)
    } finally {
      if (prev !== undefined) process.env.FFMPEG_PATH = prev
      else delete process.env.FFMPEG_PATH
      fs.rmSync(tmp, { force: true })
    }
  })
})

describe('百炼 extraParameters 透传、结果下载超时与未知状态保护', () => {
  it('extraParameters 与 speakerCount 透传到提交参数 parameters', async () => {
    let postedBody: any = null
    const mockFetch = vi.fn(async (url: any, init: any) => {
      const u = String(url)
      if (u.endsWith('/services/audio/asr/transcription')) {
        postedBody = JSON.parse(String(init.body))
        return jsonRes({ output: { task_id: 't-extra' } })
      }
      if (u.endsWith('/tasks/t-extra')) {
        return jsonRes({ output: { task_status: 'SUCCEEDED', results: [{ transcription_url: 'https://res.example.com/a.json' }] } })
      }
      if (u === 'https://res.example.com/a.json') {
        return jsonRes({ transcripts: [{ sentences: [{ begin_time: 0, end_time: 1000, text: '好。', speaker_id: 0 }] }] })
      }
      throw new Error('unexpected ' + u)
    }) as unknown as typeof fetch

    const r = await transcribeDashScopeFile({
      fileUrl: 'oss://dir/a.mp3', apiKey: 'k', speakerCount: 5,
      extraParameters: { disfluency_removal_enabled: true },
      pollIntervalMs: 1, signal: new AbortController().signal, fetchImpl: mockFetch,
    })
    expect(r.text).toContain('好')
    expect(postedBody.parameters.speaker_count).toBe(5)
    expect(postedBody.parameters.disfluency_removal_enabled).toBe(true)
    expect(postedBody.parameters.diarization_enabled).toBe(true)
  })

  it('下载 transcriptionUrl 非 2xx 带 HTTP 状态码，下载超时单独中止并可被识别为超时', async () => {
    const makeFetch = (dl: (url: string, init: any) => Promise<Response>) => vi.fn(async (url: any, init: any) => {
      const u = String(url)
      if (u.endsWith('/services/audio/asr/transcription')) return jsonRes({ output: { task_id: 't-dl' } })
      if (u.endsWith('/tasks/t-dl')) return jsonRes({ output: { task_status: 'SUCCEEDED', results: [{ transcription_url: 'https://res.example.com/slow.json' }] } })
      return dl(u, init)
    }) as unknown as typeof fetch

    await expect(transcribeDashScopeFile({
      fileUrl: 'oss://a', apiKey: 'k', pollIntervalMs: 1,
      signal: new AbortController().signal,
      fetchImpl: makeFetch(async () => jsonRes({ message: 'server error' }, 502)),
    })).rejects.toThrow(/下载百炼转写结果失败（HTTP 502）/)

    let downloadSignal: AbortSignal | undefined
    await expect(transcribeDashScopeFile({
      fileUrl: 'oss://a', apiKey: 'k', pollIntervalMs: 1, resultDownloadTimeoutMs: 20,
      signal: new AbortController().signal,
      fetchImpl: makeFetch((_u, init) => {
        downloadSignal = init.signal
        return new Promise<Response>((_res, rej) => {
          init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))
        })
      }),
    })).rejects.toThrow(/下载百炼转写结果超时/)
    expect(downloadSignal?.aborted).toBe(true)
  })

  it('连续出现超过 10 次未知轮询状态即抛出带原始状态值的错误，中途恢复正常状态重置计数', async () => {
    let polls = 0
    const f1 = vi.fn(async (url: any) => {
      const u = String(url)
      if (u.endsWith('/services/audio/asr/transcription')) return jsonRes({ output: { task_id: 't-u1' } })
      polls++
      return jsonRes({ output: { task_status: polls % 2 === 1 ? 'QUEUED_WEIRD' : 'RUNNING' } })
    }) as unknown as typeof fetch
    await expect(transcribeDashScopeFile({
      fileUrl: 'oss://a', apiKey: 'k', pollIntervalMs: 1, maxPollMs: 120,
      signal: new AbortController().signal, fetchImpl: f1,
    })).rejects.toThrow(/百炼语音识别超时/) // 交替 RUNNING 时永远不会因未知状态中断

    const f2 = vi.fn(async (url: any) => {
      const u = String(url)
      if (u.endsWith('/services/audio/asr/transcription')) return jsonRes({ output: { task_id: 't-u2' } })
      return jsonRes({ output: { task_status: 'MYSTERY_STATE_X' } })
    }) as unknown as typeof fetch
    await expect(transcribeDashScopeFile({
      fileUrl: 'oss://a', apiKey: 'k', pollIntervalMs: 0,
      signal: new AbortController().signal, fetchImpl: f2,
    })).rejects.toThrow(/MYSTERY_STATE_X/)
    expect(f2.mock.calls.filter(c => String(c[0]).includes('/tasks/t-u2')).length).toBe(11)
  })
})

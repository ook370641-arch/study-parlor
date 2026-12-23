import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildVolcHeaders, transcribeVolcArk, transcribeVolcOpenspeech } from '@electron/lib/echo/asr-volc'

describe('火山引擎 ASR 双模式支持', () => {
  let dir: string
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'volc-asr-')) })
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

  it('新版控制台用 X-Api-Key 单头鉴权，旧版支持 App-Key + Access-Key', () => {
    const h1 = buildVolcHeaders({ apiKey: 'ak-new', resourceId: 'volc.seedasr.auc', taskId: 't-1', sequence: '-1' })
    expect(h1['X-Api-Key']).toBe('ak-new')
    expect(h1['X-Api-Resource-Id']).toBe('volc.seedasr.auc')
    expect(h1['X-Api-Request-Id']).toBe('t-1')
    const h2 = buildVolcHeaders({ appId: 'app-1', accessKey: 'tok-1', resourceId: 'volc.bigasr.auc', taskId: 't-2' })
    expect(h2['X-Api-App-Key']).toBe('app-1')
    expect(h2['X-Api-Access-Key']).toBe('tok-1')
  })

  it('openspeech 模式：submit 成功（20000000）后轮询至成功并解析毫秒 utterances 为秒级时间戳', async () => {
    const calls: { url: string; body: string; headers: Record<string, string> }[] = []
    let queryCount = 0
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), body: String(init.body), headers: init.headers as Record<string, string> })
      if (String(url).endsWith('/submit')) {
        return new Response('', { status: 200, headers: { 'X-Api-Status-Code': '20000000', 'X-Api-Message': 'OK' } })
      }
      queryCount++
      if (queryCount < 3) {
        return new Response('{}', { status: 200, headers: { 'X-Api-Status-Code': '20000001', 'X-Api-Message': 'processing' } })
      }
      return new Response(JSON.stringify({
        audio_info: { duration: 5200 },
        result: { text: '你好世界我们开会。', utterances: [{ text: '你好世界', start_time: 0, end_time: 1800 }, { text: '我们开会。', start_time: 1900, end_time: 5200 }] },
      }), { status: 200, headers: { 'X-Api-Status-Code': '20000000' } })
    }) as unknown as typeof fetch

    const res = await transcribeVolcOpenspeech({
      audioUrl: 'https://tos.example.com/audio/a.mp3', apiKey: 'k', resourceId: 'volc.seedasr.auc',
      signal: new AbortController().signal, fetchImpl: fetchMock, pollIntervalMs: 5,
      sleepImpl: async () => {},
    })
    expect(queryCount).toBe(3)
    expect(res.text).toContain('你好世界')
    expect(res.segments).toHaveLength(2)
    expect(res.segments[0].startSec).toBe(0)
    expect(res.segments[1].endSec).toBe(5.2)
    expect(res.estimatedTimestamps).toBe(false)
    const submitBody = JSON.parse(calls[0].body)
    expect(submitBody.audio.url).toBe('https://tos.example.com/audio/a.mp3')
    expect(submitBody.request.show_utterances).toBe(true)
  })

  it('openspeech 静音状态码 20000003 给出清晰未检测到人声错误，submit 非 20000000 抛服务端 message', async () => {
    const silentFetch = vi.fn(async (url: string) => String(url).endsWith('/submit')
      ? new Response('', { headers: { 'X-Api-Status-Code': '20000000' } })
      : new Response('{}', { headers: { 'X-Api-Status-Code': '20000003' } })) as unknown as typeof fetch
    await expect(transcribeVolcOpenspeech({ audioUrl: 'https://x/a.mp3', apiKey: 'k', signal: new AbortController().signal, fetchImpl: silentFetch, sleepImpl: async () => {} })).rejects.toThrow(/人声|静音/)

    const failFetch = vi.fn(async () => new Response('', { headers: { 'X-Api-Status-Code': '45000001', 'X-Api-Message': 'InvalidParam' } })) as unknown as typeof fetch
    await expect(transcribeVolcOpenspeech({ audioUrl: 'bad', apiKey: 'k', signal: new AbortController().signal, fetchImpl: failFetch })).rejects.toThrow(/45000001|InvalidParam/)
  })

  it('火山方舟模式：本地音频切分成多段后用 input_audio base64 调 chat/completions 并拼接全文', async () => {
    const f1 = path.join(dir, 'part0.mp3')
    const f2 = path.join(dir, 'part1.mp3')
    fs.writeFileSync(f1, Buffer.from('chunk-zero'))
    fs.writeFileSync(f2, Buffer.from('chunk-one'))
    const bodies: Record<string, unknown>[] = []
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const b = JSON.parse(String(init.body))
      bodies.push(b)
      const chunkIdx = bodies.length - 1
      return new Response(JSON.stringify({ choices: [{ message: { content: chunkIdx === 0 ? '第一段转写内容。' : '第二段转写内容。' } }] }), { status: 200 })
    }) as unknown as typeof fetch

    const res = await transcribeVolcArk({
      filePath: path.join(dir, 'raw.m4a'), apiKey: 'ark-key', model: 'doubao-seed-2-2-turbo-261215',
      signal: new AbortController().signal, fetchImpl: fetchMock,
      splitFn: async () => [{ path: f1, format: 'mp3' }, { path: f2, format: 'mp3' }],
    })
    expect(bodies).toHaveLength(2)
    expect(res.text).toBe('第一段转写内容。第二段转写内容。')
    expect(res.estimatedTimestamps).toBe(true)
    const firstContent = (bodies[0].messages as { content: { type: string; input_audio?: { data: string; format: string } }[] }[])[0].content
    const audioItem = firstContent.find(c => c.type === 'input_audio')!
    expect(audioItem.input_audio?.data).toBe(Buffer.from('chunk-zero').toString('base64'))
    expect(audioItem.input_audio?.format).toBe('mp3')
  })
})
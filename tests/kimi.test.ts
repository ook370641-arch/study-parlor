import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { probeModel, chatNonStream, chatStream, parseSseChunk, buildChatBody } from '@electron/lib/kimi'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const cfg = {
  apiKey: 'sk-test',
  baseUrl: 'https://api.kimi.com/coding/v1',
  model: 'kimi-k2.6',
  libraryPath: '/'
}

describe('probeModel', () => {
  beforeEach(() => { vi.restoreAllMocks() })

  it('returns ok=true on HTTP 200', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: [{ id: 'kimi-k2.6' }, { id: 'kimi-other' }] })
    })) as any)
    const r = await probeModel(cfg)
    expect(r.ok).toBe(true)
  })

  it('returns ok=true even when configured model is missing from /v1/models list', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: [{ id: 'kimi-other' }] })
    })) as any)
    const r = await probeModel(cfg)
    expect(r.ok).toBe(true)
  })

  it('returns ok=false with HTTP reason on non-2xx', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({})
    })) as any)
    const r = await probeModel(cfg)
    expect(r.ok).toBe(false)
    expect(r.reason).toMatch(/401/)
  })

  it('uses Bearer auth header', async () => {
    const fetchSpy = vi.fn(async () => ({ ok: true, json: async () => ({ data: [{ id: 'kimi-k2.6' }] }) }))
    vi.stubGlobal('fetch', fetchSpy as any)
    await probeModel(cfg)
    const headers = (fetchSpy.mock.calls[0][1] as RequestInit).headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer sk-test')
  })
})

describe('listModelsWithCredentials', () => {
  beforeEach(() => { vi.restoreAllMocks() })

  it('returns sorted unique model ids and ignores malformed entries', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ object: 'list', data: [
        { id: 'kimi-k3', object: 'model' },
        { id: 'kimi-k2.6', object: 'model' },
        { id: 'kimi-k3', object: 'model' },
        { object: 'model' },
        null,
      ] })
    })) as any)

    const { listModelsWithCredentials } = await import('@electron/lib/kimi')
    const result = await listModelsWithCredentials(cfg)

    expect(result).toEqual({ ok: true, models: ['kimi-k2.6', 'kimi-k3'] })
  })

  it('returns the HTTP error without exposing response secrets', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: { message: 'secret response' } })
    })) as any)

    const { listModelsWithCredentials } = await import('@electron/lib/kimi')
    const result = await listModelsWithCredentials(cfg)

    expect(result).toEqual({ ok: false, reason: 'HTTP 401' })
  })
})

describe('chatNonStream', () => {
  it('posts to chat/completions with stream:false', async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'hi' } }] })
    }))
    vi.stubGlobal('fetch', fetchSpy as any)

    const r = await chatNonStream(cfg, {
      messages: [{ role: 'user', content: 'q' }],
      temperature: 0.3
    })
    expect(r).toBe('hi')

    const url = fetchSpy.mock.calls[0][0] as string
    expect(url).toBe('https://api.kimi.com/coding/v1/chat/completions')
    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string)
    expect(body.stream).toBe(false)
    expect(body.model).toBe('kimi-k2.6')
    // kimi-k2.6 在 thinking disabled 下也只接受 temperature=1（真实 API 400）
    expect(body.temperature).toBe(1)
    expect(body.thinking).toEqual({ type: 'disabled' })
  })

  it('forces temperature=1 when thinking is enabled for Kimi models', async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'hi' } }] })
    }))
    vi.stubGlobal('fetch', fetchSpy as any)

    await chatNonStream(cfg, {
      messages: [{ role: 'user', content: 'q' }],
      temperature: 0.5,
      thinking: { type: 'enabled', reasoning_effort: 'high' }
    })

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string)
    expect(body.thinking).toEqual({ type: 'enabled' })
    expect(body.reasoning_effort).toBe('high')
    // kimi-k2.x / kimi-for-coding 在 thinking enabled 时只接受 temperature=1
    expect(body.temperature).toBe(1)
  })

  it('aborts when external signal is triggered', async () => {
    const fetchSpy = vi.fn(async (_url, init) => {
      await new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('AbortError')))
      })
      return { ok: true, json: async () => ({ choices: [{ message: { content: 'hi' } }] }) }
    })
    vi.stubGlobal('fetch', fetchSpy as any)

    const ctl = new AbortController()
    const promise = chatNonStream(cfg, {
      messages: [{ role: 'user', content: 'q' }],
      temperature: 0.3,
      signal: ctl.signal
    })
    ctl.abort()

    await expect(promise).rejects.toThrow('AbortError')
  })

  it('keeps temperature for non-kimi models', async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'hi' } }] })
    }))
    vi.stubGlobal('fetch', fetchSpy as any)

    await chatNonStream({ ...cfg, model: 'deepseek-chat' }, {
      messages: [{ role: 'user', content: 'q' }],
      temperature: 0.7
    })

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string)
    expect(body.temperature).toBe(0.7)
  })

  it('disables thinking for DeepSeek by default', async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'hi' } }] })
    }))
    vi.stubGlobal('fetch', fetchSpy as any)

    await chatNonStream({ ...cfg, baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-v4-pro' }, {
      messages: [{ role: 'user', content: 'q' }],
      temperature: 0.7
    })

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string)
    expect(body.thinking).toEqual({ type: 'disabled' })
    expect(body.reasoning_effort).toBeUndefined()
    expect(body.temperature).toBe(0.7)
  })

  it('enables DeepSeek thinking with high effort when requested', async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'hi' } }] })
    }))
    vi.stubGlobal('fetch', fetchSpy as any)

    await chatNonStream({ ...cfg, baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-v4-pro' }, {
      messages: [{ role: 'user', content: 'q' }],
      temperature: 0.3,
      thinking: { type: 'enabled', reasoning_effort: 'high' }
    } as any)

    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string)
    expect(body.thinking).toEqual({ type: 'enabled' })
    expect(body.reasoning_effort).toBe('high')
    expect(body.temperature).toBe(0.3)
  })
})

describe('parseSseChunk', () => {
  it('extracts delta content from data line', () => {
    const out = parseSseChunk('data: {"choices":[{"delta":{"content":"你好"}}]}\n')
    expect(out).toEqual({ kind: 'chunk', text: '你好' })
  })

  it('detects [DONE]', () => {
    expect(parseSseChunk('data: [DONE]\n')).toEqual({ kind: 'done' })
  })

  it('ignores empty / non-data lines', () => {
    expect(parseSseChunk(': keepalive\n')).toEqual({ kind: 'noop' })
    expect(parseSseChunk('\n')).toEqual({ kind: 'noop' })
  })
})

describe('parseSseChunk reasoning', () => {
  it('parses reasoning_content delta into a reasoning event', () => {
    const line = 'data: {"choices":[{"delta":{"reasoning_content":"让我想想"}}]}'
    expect(parseSseChunk(line)).toEqual({ kind: 'reasoning', text: '让我想想' })
  })

  it('still parses content delta into a chunk event', () => {
    const line = 'data: {"choices":[{"delta":{"content":"你好"}}]}'
    expect(parseSseChunk(line)).toEqual({ kind: 'chunk', text: '你好' })
  })

  it('carries content alongside reasoning when both fields present in same delta', () => {
    const line = 'data: {"choices":[{"delta":{"reasoning_content":"思考","content":"回答"}}]}'
    expect(parseSseChunk(line)).toEqual({ kind: 'reasoning', text: '思考', content: '回答' })
  })

  it('ignores [DONE] and malformed lines', () => {
    expect(parseSseChunk('data: [DONE]')).toEqual({ kind: 'done' })
    expect(parseSseChunk('data: {not json')).toEqual({ kind: 'noop' })
  })

  it('parses tool_call deltas with partial function args', () => {
    const line1 = 'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"read_local","arguments":"{\\"ids\\":"}}]}}]}'
    const line2 = 'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"[\\"writing:a.md\\"]"}}]}}]}'
    expect(parseSseChunk(line1)).toEqual({ kind: 'tool_call', index: 0, id: 'call_1', name: 'read_local', args: '{"ids":' })
    expect(parseSseChunk(line2)).toEqual({ kind: 'tool_call', index: 0, args: '["writing:a.md"]' })
  })

  it('attaches finish_reason when present on chunk', () => {
    const line = 'data: {"choices":[{"delta":{"content":"答"},"finish_reason":"stop"}]}'
    expect(parseSseChunk(line)).toEqual({ kind: 'chunk', text: '答', finishReason: 'stop' })
  })
})

describe('chatStream reasoning dispatch', () => {
  function sseBody(lines: string[]): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder()
    return new ReadableStream<Uint8Array>({
      start(controller) {
        for (const l of lines) controller.enqueue(encoder.encode(l + '\n'))
        controller.close()
      },
    })
  }

  it('dispatches each reasoning delta exactly once', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      body: sseBody([
        'data: {"choices":[{"delta":{"reasoning_content":"先想"}}]}',
        'data: {"choices":[{"delta":{"reasoning_content":"再想"}}]}',
        'data: {"choices":[{"delta":{"content":"答"}}]}',
        'data: [DONE]',
      ]),
    })) as any)

    const reasoning: string[] = []
    const chunks: string[] = []
    await chatStream(
      cfg,
      { messages: [{ role: 'user', content: 'q' }], temperature: 0.7, signal: new AbortController().signal },
      (t) => chunks.push(t),
      (t) => reasoning.push(t),
    )
    expect(reasoning).toEqual(['先想', '再想'])
    expect(chunks.join('')).toBe('答')
  })

  it('accumulates native tool_calls and finish_reason across deltas', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true, status: 200,
      body: sseBody([
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"read_local","arguments":"{\\"ids\\":"}}]}}]}',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"[\\"writing:a.md\\"]"}}]}}]}',
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
        'data: [DONE]',
      ]),
    })) as any)

    const chunks: string[] = []
    const result = await chatStream(
      cfg,
      { messages: [{ role: 'user', content: 'q' }], temperature: 0.7, signal: new AbortController().signal },
      (t) => chunks.push(t),
    )
    expect(result.content).toBe('')
    expect(result.toolCalls).toEqual([{ id: 'call_1', name: 'read_local', arguments: '{"ids":["writing:a.md"]' }])
    expect(result.finishReason).toBe('tool_calls')
  })

  it('forwards tools to the fetch body when provided', async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true, status: 200,
      body: sseBody(['data: {"choices":[{"delta":{"content":"答"}}]}', 'data: [DONE]']),
    }))
    vi.stubGlobal('fetch', fetchSpy as any)

    const tools = [{
      type: 'function' as const,
      function: { name: 'read_local', description: 'd', parameters: {} },
    }]
    await chatStream(
      cfg,
      { messages: [{ role: 'user', content: 'q' }], temperature: 0.7, signal: new AbortController().signal, tools },
      () => {},
    )
    const body = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string)
    expect(body.tools).toEqual(tools)
  })
})

describe('buildChatBody Kimi disabled temperature', () => {
  const msgs = [{ role: 'user' as const, content: 'hi' }]

  it('kimi-k2.6 在 thinking disabled 下也固定 1', () => {
    const body = buildChatBody(cfg, { messages: msgs, temperature: 0.3, stream: false, thinking: { type: 'disabled' } })
    expect(body.temperature).toBe(1)
  })

  it('其他 Kimi 模型 thinking disabled 仍用 0.6', () => {
    const body = buildChatBody(
      { ...cfg, model: 'kimi-for-coding' },
      { messages: msgs, temperature: 0.3, stream: false, thinking: { type: 'disabled' } }
    )
    expect(body.temperature).toBe(0.6)
  })
})

describe('buildChatBody profile injection', () => {
  let libraryPath: string

  beforeEach(() => {
    libraryPath = fs.mkdtempSync(path.join(os.tmpdir(), 'study-parlor-profile-'))
  })

  afterEach(() => {
    fs.rmSync(libraryPath, { recursive: true, force: true })
  })

  it('流式与非流式 article-assistant 请求注入相同卷宗', () => {
    fs.writeFileSync(path.join(libraryPath, '.profile.json'), JSON.stringify({
      name: '夜读者',
      profile_text: '偏直觉理解',
      preferred_topics: ['心理', '数学']
    }), 'utf8')
    const messages = [
      { role: 'system' as const, content: '你是文章助手' },
      { role: 'user' as const, content: '生成导读' }
    ]
    const profileCfg = { ...cfg, libraryPath }

    const nonStream = buildChatBody(profileCfg, { messages, temperature: 0.7, stream: false })
    const stream = buildChatBody(profileCfg, { messages, temperature: 0.7, stream: true })

    expect(nonStream.stream).toBe(false)
    expect(stream.stream).toBe(true)
    expect(nonStream.messages).toEqual(stream.messages)
    expect(nonStream.messages[0].content).toBe('你是文章助手\n\n---\n\n# 学习者卷宗\n姓名:夜读者\n画像:偏直觉理解\n偏好领域:心理 / 数学')
    expect(nonStream.messages[1]).toEqual(messages[1])
  })

  it('空卷宗不增加 system 消息', () => {
    const messages = [{ role: 'user' as const, content: '生成导读' }]
    const body = buildChatBody({ ...cfg, libraryPath }, { messages, temperature: 0.7, stream: false })
    expect(body.messages).toBe(messages)
  })
})

describe('buildChatBody kimi-k3 effort', () => {
  const k3Cfg = { apiKey: 'sk-test', baseUrl: 'https://api.kimi.com/coding/v1', model: 'kimi-k3', libraryPath: '/' }
  const msgs = [{ role: 'user' as const, content: 'hi' }]

  it('off → 无 thinking 字段，reasoning_effort low', () => {
    const body = buildChatBody(k3Cfg, { messages: msgs, temperature: 0.7, stream: true, thinking: { type: 'disabled' } })
    expect(body.thinking).toBeUndefined()
    expect(body.reasoning_effort).toBe('low')
    expect(body.temperature).toBe(1) // k3 只允许 temperature=1
  })

  it('high → reasoning_effort high，无 thinking 字段', () => {
    const body = buildChatBody(k3Cfg, { messages: msgs, temperature: 0.7, stream: true, thinking: { type: 'enabled', reasoning_effort: 'high' } })
    expect(body.thinking).toBeUndefined()
    expect(body.reasoning_effort).toBe('high')
  })

  it('max → reasoning_effort max', () => {
    const body = buildChatBody(k3Cfg, { messages: msgs, temperature: 0.7, stream: true, thinking: { type: 'enabled', reasoning_effort: 'max' } })
    expect(body.reasoning_effort).toBe('max')
  })

  it('omitting thinking defaults to low', () => {
    const body = buildChatBody(k3Cfg, { messages: msgs, temperature: 0.7, stream: true })
    expect(body.thinking).toBeUndefined()
    expect(body.reasoning_effort).toBe('low')
  })
})

describe('buildChatBody k3.* 前缀 K3 系模型识别（修复 k3.2-flash 落普通分支发 temperature:0.2）', () => {
  const msgs = [{ role: 'user' as const, content: '概括录音' }]

  it('k3.2-flash 识别为 K3 系：temperature=1、无 thinking 字段、带 reasoning_effort', () => {
    const body = buildChatBody({ ...cfg, model: 'k3.2-flash' }, { messages: msgs, temperature: 0.2, stream: false })
    expect(body.temperature).toBe(1)
    expect(body.thinking).toBeUndefined()
    expect(['low', 'high', 'max']).toContain(body.reasoning_effort)

    const enabled = buildChatBody({ ...cfg, model: 'k3.2-flash' }, { messages: msgs, temperature: 0.2, stream: false, thinking: { type: 'enabled', reasoning_effort: 'high' } })
    expect(enabled.temperature).toBe(1)
    expect(enabled.reasoning_effort).toBe('high')
  })

  it('kimi-k3 与 k3-256k 同为 K3 系；非 K3 模型保持原 temperature', () => {
    for (const m of ['kimi-k3', 'kimi-k3.1-pro', 'k3-256k']) {
      const body = buildChatBody({ ...cfg, model: m }, { messages: msgs, temperature: 0.2, stream: false })
      expect(body.temperature).toBe(1)
      expect(body.thinking).toBeUndefined()
    }
    const ds = buildChatBody({ ...cfg, model: 'deepseek-chat' }, { messages: msgs, temperature: 0.2, stream: false })
    expect(ds.temperature).toBe(0.2)
    expect(ds.reasoning_effort).toBeUndefined()
  })
})

describe('buildChatBody deepseek effort', () => {
  const dsCfg = { apiKey: 'sk-test', baseUrl: 'https://api.deepseek.com', model: 'deepseek-v4-pro', libraryPath: '/' }
  const msgs = [{ role: 'user' as const, content: 'hi' }]

  it('off → thinking disabled, no reasoning_effort', () => {
    const body = buildChatBody(dsCfg, { messages: msgs, temperature: 0.7, stream: true, thinking: { type: 'disabled' } })
    expect(body.thinking).toEqual({ type: 'disabled' })
    expect(body.reasoning_effort).toBeUndefined()
  })

  it('high → enabled + reasoning_effort high', () => {
    const body = buildChatBody(dsCfg, { messages: msgs, temperature: 0.7, stream: true, thinking: { type: 'enabled', reasoning_effort: 'high' } })
    expect(body.thinking).toEqual({ type: 'enabled' })
    expect(body.reasoning_effort).toBe('high')
  })

  it('max → enabled + reasoning_effort max', () => {
    const body = buildChatBody(dsCfg, { messages: msgs, temperature: 0.7, stream: true, thinking: { type: 'enabled', reasoning_effort: 'max' } })
    expect(body.reasoning_effort).toBe('max')
  })

  it('omitting thinking defaults to disabled', () => {
    const body = buildChatBody(dsCfg, { messages: msgs, temperature: 0.7, stream: true })
    expect(body.thinking).toEqual({ type: 'disabled' })
  })
})

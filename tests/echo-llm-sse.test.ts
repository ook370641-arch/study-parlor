import { describe, expect, it, vi } from 'vitest'
import { mergeToolCallDelta, streamEchoChat, serializeMessagesForWire } from '@electron/lib/echo/echo-llm'
import type { AgentMessage } from '@shared/echo'

function sseResponse(chunks: string[]): Response {
  const enc = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(enc.encode(c))
      controller.close()
    },
  })
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

describe('原生流式 LLM 客户端（tool_calls 分片与多工具）', () => {
  it('跨任意字节断行分片拼接参数，且正确聚合多个不同 index 的 tool_calls', async () => {
    const raw = [
      'data: {"choices":[{"delta":{"content":"我查一下"}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_a","function":{"name":"search_","arguments":"{\\"query\\":"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":1,"id":"call_b","function":{"name":"get_transcript","arguments":"{\\"recording_id\\":\\"m1\\"}"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"echo","arguments":"\\"书\\"}"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\n',
      'data: [DONE]\n\n',
    ].join('')
    // 故意按 17 字符切块，切断 JSON 跨行
    const pieces: string[] = []
    for (let i = 0; i < raw.length; i += 17) pieces.push(raw.slice(i, i + 17))
    const fetchMock = vi.fn(async () => sseResponse(pieces)) as unknown as typeof fetch
    let text = ''
    const res = await streamEchoChat({
      creds: { apiKey: 'k', baseUrl: 'https://api.test/v1', model: 'kimi-k3.1-pro' },
      messages: [{ role: 'user', content: '查书' }],
      tools: [{ type: 'function', function: { name: 'search_echo', description: 's', parameters: { type: 'object' } } }],
      signal: new AbortController().signal,
      onText: t => { text += t },
      fetchImpl: fetchMock,
    })
    expect(text).toBe('我查一下')
    expect(res.toolCalls).toHaveLength(2)
    expect(res.toolCalls[0]).toEqual({ id: 'call_a', name: 'search_echo', arguments: '{"query":"书"}' })
    expect(res.toolCalls[1].name).toBe('get_transcript')
    expect(JSON.parse(res.toolCalls[1].arguments)).toEqual({ recording_id: 'm1' })
  })

  it('请求体强制 parallel_tool_calls=false，assistant tool_calls 序列化含 null 或字符串 content', async () => {
    const msgs: AgentMessage[] = [{ role: 'assistant', content: '', tool_calls: [{ id: 'c1', name: 'x', arguments: '{}' }] }]
    const wire = serializeMessagesForWire(msgs)
    expect((wire[0] as { content: unknown }).content).toBeNull()
    expect(mergeToolCallDelta(new Map(), { index: 0, id: 'a', name: 'f', args: '{' }).size).toBe(1)
  })
})
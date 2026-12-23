import type { AgentMessage, EchoToolCall } from '@shared/echo'
import type { EchoReasoningEffort } from '@shared/echo'
import { isKimiK3Family, normalizeReasoningEffort } from '../../../src/lib/echo-model'

export type LlmCreds = { apiKey: string; baseUrl: string; model: string; reasoningEffort?: EchoReasoningEffort | null }
type ToolSpec = { type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }

export function serializeMessagesForWire(messages: AgentMessage[]): Record<string, unknown>[] {
  return messages.map(m => {
    if (m.role === 'assistant' && m.tool_calls?.length) {
      return { role: 'assistant', content: m.content ? m.content : null, tool_calls: m.tool_calls.map(tc => ({ id: tc.id, type: 'function', function: { name: tc.name, arguments: tc.arguments } })) }
    }
    if (m.role === 'tool') return { role: 'tool', tool_call_id: m.tool_call_id, content: m.content }
    return { role: m.role, content: m.content }
  })
}

export function mergeToolCallDelta(
  map: Map<number, { id: string; name: string; args: string }>,
  delta: { index?: number; id?: string; name?: string; args?: string },
): Map<number, { id: string; name: string; args: string }> {
  const idx = delta.index ?? 0
  const cur = map.get(idx) ?? { id: '', name: '', args: '' }
  if (delta.id) cur.id = delta.id
  if (delta.name) cur.name += delta.name
  if (delta.args) cur.args += delta.args
  map.set(idx, cur)
  return map
}

export function buildEchoChatBody(creds: LlmCreds, messages: AgentMessage[], tools?: ToolSpec[]): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: creds.model, stream: true, messages: serializeMessagesForWire(messages),
  }
  const m = creds.model.toLowerCase()
  if (isKimiK3Family(m)) {
    body.temperature = 1
    body.reasoning_effort = normalizeReasoningEffort(creds.reasoningEffort, creds.model)
  } else if (m === 'kimi-for-coding') {
    body.temperature = 1
    body.reasoning_effort = normalizeReasoningEffort(creds.reasoningEffort, creds.model)
  } else if (m === 'kimi-for-coding-highspeed') {
    body.temperature = 1
    body.thinking = { type: 'enabled' }
  } else if (m.startsWith('kimi-')) {
    body.temperature = 0.6
    body.thinking = { type: 'disabled' }
  } else if (m.startsWith('deepseek-')) {
    body.temperature = 0.3
  }
  if (tools && tools.length) {
    body.tools = tools
    body.parallel_tool_calls = false
  }
  return body
}

export type StreamChatOptions = {
  creds: LlmCreds
  messages: AgentMessage[]
  tools?: ToolSpec[]
  signal: AbortSignal
  onText: (t: string) => void
  onReasoning?: (t: string) => void
  fetchImpl?: typeof fetch
}

export type StreamChatResult = { content: string; reasoning: string; toolCalls: EchoToolCall[]; finishReason: string | null }

export async function streamEchoChat(opts: StreamChatOptions): Promise<StreamChatResult> {
  const doFetch = opts.fetchImpl ?? fetch
  const internal = new AbortController()
  const onAbort = () => internal.abort()
  if (opts.signal.aborted) internal.abort()
  else opts.signal.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => internal.abort(), 120_000)

  try {
    const res = await doFetch(`${opts.creds.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${opts.creds.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildEchoChatBody(opts.creds, opts.messages, opts.tools)),
      signal: internal.signal,
    })
    if (!res.ok || !res.body) {
      const bodyText = await res.text().catch(() => '')
      const e: Error & { code?: string } = new Error(
        res.status === 402 ? '402 账户余额不足，请到 设置 → 点亮灯火 切换模型' :
        res.status === 401 ? '401 API Key 无效或未授权，请检查模型服务配置' :
        `LLM 请求失败 HTTP ${res.status}：${bodyText.slice(0, 200)}`,
      )
      e.code = res.status === 429 ? 'RATE_LIMIT' : res.status >= 500 ? 'SERVER_ERROR' : 'LLM_ERROR'
      throw e
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let content = ''
    let reasoning = ''
    let finishReason: string | null = null
    const toolMap = new Map<number, { id: string; name: string; args: string }>()

    const handleLine = (line: string) => {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) return
      const payload = trimmed.slice(5).trim()
      if (!payload || payload === '[DONE]') return
      try {
        const json = JSON.parse(payload) as { choices?: { delta?: { content?: string; reasoning_content?: string; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string | null }[] }
        const choice = json.choices?.[0]
        if (!choice) return
        const delta = choice.delta
        if (delta?.reasoning_content) { reasoning += delta.reasoning_content; opts.onReasoning?.(delta.reasoning_content) }
        if (delta?.content) { content += delta.content; opts.onText(delta.content) }
        if (Array.isArray(delta?.tool_calls)) {
          for (const tc of delta.tool_calls) {
            mergeToolCallDelta(toolMap, { index: tc.index, id: tc.id, name: tc.function?.name, args: tc.function?.arguments })
          }
        }
        if (choice.finish_reason) finishReason = choice.finish_reason
      } catch { /* 忽略半包解析异常（由外层 buffer 处理） */ }
    }

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let idx = buffer.indexOf('\n')
      while (idx !== -1) {
        handleLine(buffer.slice(0, idx))
        buffer = buffer.slice(idx + 1)
        idx = buffer.indexOf('\n')
      }
    }
    if (buffer.trim()) handleLine(buffer)

    const toolCalls: EchoToolCall[] = [...toolMap.keys()].sort((a, b) => a - b).map(k => {
      const t = toolMap.get(k)!
      return { id: t.id || `call_${k}_${Date.now()}`, name: t.name, arguments: t.args }
    })
    return { content, reasoning, toolCalls, finishReason }
  } catch (err) {
    const e = err as Error & { name?: string }
    if (opts.signal.aborted) throw Object.assign(new Error('用户中止'), { name: 'AbortError', code: 'ABORTED' })
    if (e.name === 'AbortError') throw Object.assign(new Error('LLM 响应超时（120秒）'), { code: 'TIMEOUT' })
    if (e instanceof TypeError) throw Object.assign(new Error(`网络连接失败：${e.message}`), { code: 'NETWORK_ERROR' })
    throw err
  } finally {
    clearTimeout(timer)
    opts.signal.removeEventListener('abort', onAbort)
  }
}

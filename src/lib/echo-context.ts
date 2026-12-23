import type { AgentMessage, EchoPlanItem, EchoPlanItemStatus, EchoSession, EchoSessionPlan, EchoTurn } from '../types/echo'

export function estimateTextTokens(text: string): number {
  let cjk = 0
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    if (code >= 0x3000 && code <= 0x9fff) cjk++
  }
  const other = Math.max(0, text.length - cjk)
  return Math.ceil(cjk * 1.05 + other / 3.5)
}

export function estimateMessagesTokens(messages: AgentMessage[]): number {
  let total = 0
  for (const m of messages) {
    total += estimateTextTokens(m.content || '') + 4
    if (m.role === 'assistant' && m.tool_calls?.length) {
      for (const tc of m.tool_calls) total += estimateTextTokens(tc.name + tc.arguments) + 6
    }
  }
  return total
}

export function estimateSessionTokens(session: Pick<EchoSession, 'history' | 'contextSummary'>): number {
  return estimateMessagesTokens(session.history) + (session.contextSummary ? estimateTextTokens(session.contextSummary) : 0)
}

/**
 * 选择压缩切点：返回 history 中从哪个下标开始保留。
 * 只在 user 消息边界切分，绝不把 assistant.tool_calls 和它的 role:'tool' 拆散。
 * 至少保留最后一个 user turn；返回 0 表示没有可安全压缩的早期轮次。
 */
export function findCompactionCutIndex(history: AgentMessage[], maxTailTokens = 12_000): number {
  const userIndices = history.map((m, i) => (m.role === 'user' ? i : -1)).filter(i => i >= 0)
  if (userIndices.length < 2) return 0
  const lastUser = userIndices[userIndices.length - 1]
  const tailTokensFrom = (idx: number) => estimateMessagesTokens(history.slice(idx))
  if (tailTokensFrom(lastUser) <= maxTailTokens) return lastUser
  for (let k = userIndices.length - 2; k >= 0; k--) {
    if (tailTokensFrom(userIndices[k]) <= maxTailTokens) return userIndices[k]
  }
  return lastUser
}

/**
 * 发送给模型前清洗历史协议：
 * - 丢弃没有对应 tool_call 的孤儿 role:'tool'
 * - 为 assistant.tool_calls 中缺失应答的 id 补齐紧随其后的 role:'tool'
 * - 删除无 tool_calls 的空 assistant 消息（规避部分中继 text content is empty 报错）
 */
export function sanitizeAgentHistory(history: AgentMessage[]): AgentMessage[] {
  const out: AgentMessage[] = []
  for (let i = 0; i < history.length; i++) {
    const m = history[i]
    if (m.role === 'tool') continue
    if (m.role === 'assistant') {
      const validCalls = (m.tool_calls ?? []).filter(tc => tc && tc.id && tc.name)
      if (!m.content?.trim() && validCalls.length === 0) continue
      if (validCalls.length === 0) {
        out.push({ role: 'assistant', content: m.content })
        continue
      }
      out.push({ role: 'assistant', content: m.content || '', tool_calls: validCalls })
      const answered = new Set<string>()
      const wanted = new Set(validCalls.map(tc => tc.id))
      while (i + 1 < history.length && history[i + 1].role === 'tool') {
        i++
        const tm = history[i] as Extract<AgentMessage, { role: 'tool' }>
        if (wanted.has(tm.tool_call_id) && !answered.has(tm.tool_call_id)) {
          out.push(tm)
          answered.add(tm.tool_call_id)
        }
      }
      for (const tc of validCalls) {
        if (!answered.has(tc.id)) out.push({ role: 'tool', tool_call_id: tc.id, name: tc.name, content: '（该工具调用未返回结果，请据此判断是否需要重试）' })
      }
      continue
    }
    out.push(m)
  }
  return out
}

export function upsertTurn(session: EchoSession, incoming: EchoTurn): EchoSession {
  const turns = session.turns.slice()
  const idx = turns.findIndex(t => t.id === incoming.id)
  if (idx < 0) {
    turns.push(incoming)
    return { ...session, turns }
  }
  const prev = turns[idx]
  // 终态不被迟到的 running 快照回退；空 userMessage / 空 blocks 不覆盖已有内容。
  if (prev.status !== 'running' && incoming.status === 'running') return session
  turns[idx] = {
    ...incoming,
    userMessage: incoming.userMessage || prev.userMessage,
    blocks: incoming.blocks.length >= prev.blocks.length ? incoming.blocks : prev.blocks,
  }
  return { ...session, turns }
}

export function parseEchoPlanArgs(args: Record<string, unknown>, now = Date.now()): EchoSessionPlan | null {
  if (!Array.isArray(args.plan)) return null
  const statusOf = (raw: unknown): EchoPlanItemStatus => {
    const s = String(raw ?? '').toLowerCase()
    if (s === 'completed' || s === 'done') return 'completed'
    if (s === 'in_progress' || s === 'in-progress' || s === 'doing') return 'in_progress'
    return 'pending'
  }
  const items: EchoPlanItem[] = []
  for (const raw of args.plan.slice(0, 20)) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const text = String(r.text ?? r.step ?? r.content ?? '').trim()
    if (text) items.push({ id: `plan-${items.length + 1}`, text: text.slice(0, 200), status: statusOf(r.status) })
  }
  const explanation = typeof args.explanation === 'string' && args.explanation.trim() ? args.explanation.trim() : undefined
  return { ...(explanation ? { explanation } : {}), items, updatedAt: now }
}

export function formatTokenCount(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)
}

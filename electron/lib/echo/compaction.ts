import crypto from 'node:crypto'
import type { AgentMessage, EchoCompactionRecord, EchoSession } from '../../../src/types/echo'
import { estimateMessagesTokens, findCompactionCutIndex } from '../../../src/lib/echo-context'
import type { LlmCreds } from './echo-llm'

type CompactChatResult = { content: string; reasoning?: string; toolCalls?: unknown[] }
export type CompactChatFn = (opts: {
  creds?: LlmCreds
  messages: AgentMessage[]
  signal: AbortSignal
  onText: (t: string) => void
}) => Promise<CompactChatResult>

export const DEFAULT_COMPACT_THRESHOLD_TOKENS = 90_000
export const DEFAULT_COMPACT_KEEP_TAIL_TOKENS = 12_000

export function getAutoCompactThreshold(): number {
  const raw = Number(process.env.ECHO_COMPACT_TOKEN_THRESHOLD)
  return Number.isFinite(raw) && raw >= 100 ? raw : DEFAULT_COMPACT_THRESHOLD_TOKENS
}

const SUMMARY_SYSTEM = [
  '你是会话上下文压缩器。请把早期对话浓缩成供后续模型直接接续工作的上下文摘要，用中文 Markdown 输出，控制在 1200 字以内。',
  '必须包含：1) 用户目标与明确约束；2) 已确认结论、关键事实与决定；3) 关键资源标识（逐字保留 recording_id、item_id、文件名等精确 ID，禁止改写）；4) 已完成的整理/保存动作；5) 尚未完成的待办、待确认问题与用户最新意图。',
  '如果提供了「上一版摘要」，请把它与新增早期对话合并成一份新摘要，不要简单拼接。只输出摘要正文，不要客套话。',
].join('\n')

function serializeTranscript(messages: AgentMessage[]): string {
  const lines: string[] = []
  for (const m of messages) {
    if (m.role === 'tool') {
      lines.push(`[工具结果 ${m.name}] ${m.content.slice(0, 4000)}`)
    } else if (m.role === 'assistant') {
      const calls = m.tool_calls?.length ? `\n调用工具：${m.tool_calls.map(t => `${t.name}(${t.arguments.slice(0, 500)})`).join('；')}` : ''
      lines.push(`[助手] ${m.content}${calls}`)
    } else {
      lines.push(`[${m.role === 'user' ? '用户' : '系统'}] ${m.content.slice(0, 8000)}`)
    }
  }
  const joined = lines.join('\n\n')
  return joined.length > 120_000 ? joined.slice(0, 120_000) + '\n（早期超长内容已截断）' : joined
}

export type CompactHistoryArgs = {
  session: EchoSession
  creds: LlmCreds
  signal: AbortSignal
  afterTurnIndex: number
  keepTailTokens?: number
  chat: CompactChatFn
}

export async function compactEchoSessionHistory(args: CompactHistoryArgs): Promise<{
  session: EchoSession
  compacted: boolean
  beforeTokens: number
  afterTokens: number
  error?: string
}> {
  const { session, signal, chat, creds } = args
  const cut = findCompactionCutIndex(session.history, args.keepTailTokens ?? DEFAULT_COMPACT_KEEP_TAIL_TOKENS)
  const beforeTokens = estimateMessagesTokens(session.history) + (session.contextSummary ? estimateMessagesTokens([{ role: 'user', content: session.contextSummary }]) : 0)
  if (cut <= 0) {
    return { session, compacted: false, beforeTokens, afterTokens: beforeTokens, error: '当前对话较短，暂无可压缩的早期轮次' }
  }
  const older = session.history.slice(0, cut)
  const tail = session.history.slice(cut)
  const promptText = [
    session.contextSummary ? `# 上一版摘要\n${session.contextSummary}` : '',
    `# 待压缩的早期对话\n${serializeTranscript(older)}`,
  ].filter(Boolean).join('\n\n')

  let summary = ''
  try {
    const res = await chat({
      creds,
      signal,
      onText: () => {},
      messages: [
        { role: 'system', content: SUMMARY_SYSTEM },
        { role: 'user', content: promptText },
      ],
    })
    summary = (res.content || '').trim()
    if (!summary) throw new Error('模型返回了空的压缩摘要')
  } catch (err) {
    const msg = (err as Error)?.message || '上下文压缩失败'
    return { session, compacted: false, beforeTokens, afterTokens: beforeTokens, error: `上下文压缩未完成，已保留原对话：${msg}` }
  }

  const nextTokens = estimateMessagesTokens(tail) + estimateMessagesTokens([{ role: 'user', content: summary }])
  const record: EchoCompactionRecord = {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    afterTurnIndex: Math.max(0, args.afterTurnIndex),
    beforeTokens,
    afterTokens: nextTokens,
  }
  const next: EchoSession = {
    ...structuredClone(session),
    contextSummary: summary,
    history: structuredClone(tail),
    compactions: [...(session.compactions ?? []), record],
  }
  return { session: next, compacted: true, beforeTokens, afterTokens: nextTokens }
}

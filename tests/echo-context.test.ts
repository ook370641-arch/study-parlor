import { describe, expect, it } from 'vitest'
import { estimateMessagesTokens, estimateTextTokens, findCompactionCutIndex, parseEchoPlanArgs, sanitizeAgentHistory, upsertTurn } from '@/lib/echo-context'
import type { AgentMessage, EchoSession, EchoTurn } from '@shared/echo'

describe('Echo 上下文与历史协议纯函数', () => {
  it('中文 token 估算高于纯空格且全历史非负', () => {
    expect(estimateTextTokens('你好世界，这是一段中文上下文')).toBeGreaterThan(8)
    expect(estimateMessagesTokens([{ role: 'user', content: 'hello world' }])).toBeGreaterThan(2)
  })

  it('findCompactionCutIndex 只在 user 边界切分，绝不拆散 tool_calls 与 role:tool', () => {
    const history: AgentMessage[] = [
      { role: 'user', content: '第一轮'.repeat(200) },
      { role: 'assistant', content: '', tool_calls: [{ id: 'c1', name: 'get_transcript', arguments: '{}' }] },
      { role: 'tool', tool_call_id: 'c1', name: 'get_transcript', content: '原文'.repeat(500) },
      { role: 'assistant', content: '第一轮结论' },
      { role: 'user', content: '第二轮问题' },
      { role: 'assistant', content: '第二轮回答' },
    ]
    const cut = findCompactionCutIndex(history, 200)
    expect(cut).toBe(4)
    expect(history.slice(cut)[0].role).toBe('user')
    // 即使尾部预算极小，至少保留最后一个 user turn
    expect(findCompactionCutIndex(history, 1)).toBe(4)
    // 只有一个 user turn 时无早期轮可压，返回 0
    expect(findCompactionCutIndex(history.slice(4), 1)).toBe(0)
  })

  it('sanitizeAgentHistory 清理孤儿 tool、补齐缺失 tool 应答并丢弃无工具的空 assistant', () => {
    const history: AgentMessage[] = [
      { role: 'tool', tool_call_id: 'orphan', name: 'x', content: '孤儿结果' },
      { role: 'assistant', content: '' },
      { role: 'user', content: '查两个' },
      { role: 'assistant', content: '', tool_calls: [{ id: 'a', name: 't1', arguments: '{}' }, { id: 'b', name: 't2', arguments: '{}' }] },
      { role: 'tool', tool_call_id: 'a', name: 't1', content: 'ok' },
      { role: 'tool', tool_call_id: 'a', name: 't1', content: '重复结果' },
    ]
    const clean = sanitizeAgentHistory(history)
    expect(clean.some(m => m.role === 'assistant' && m.content === '' && !m.tool_calls?.length)).toBe(false)
    expect(clean.some(m => m.role === 'tool' && m.tool_call_id === 'orphan')).toBe(false)
    const asstIdx = clean.findIndex(m => m.role === 'assistant')
    expect(asstIdx).toBe(1) // user 在最前
    expect(clean[asstIdx + 1]).toMatchObject({ role: 'tool', tool_call_id: 'a' })
    expect(clean[asstIdx + 2]).toMatchObject({ role: 'tool', tool_call_id: 'b' })
    expect(clean.filter(m => m.role === 'tool')).toHaveLength(2)
  })

  it('parseEchoPlanArgs 归一化 step/text 与状态别名', () => {
    const plan = parseEchoPlanArgs({ explanation: '先查再写', plan: [{ step: '查原文', status: 'in-progress' }, { text: '写总结', status: 'done' }, { step: '', status: 'pending' }] }, 100)
    expect(plan).toMatchObject({ explanation: '先查再写', updatedAt: 100 })
    expect(plan?.items).toEqual([
      { id: 'plan-1', text: '查原文', status: 'in_progress' },
      { id: 'plan-2', text: '写总结', status: 'completed' },
    ])
    expect(parseEchoPlanArgs({})).toBeNull()
  })

  it('upsertTurn 同 id 合并不用空 userMessage 覆盖已有气泡，终态不被迟到 running 回退', () => {
    const baseTurn: EchoTurn = { id: 't1', userMessage: '你好', startedAt: 1000, status: 'running', blocks: [{ kind: 'assistant_text', text: '你' }] }
    const s: EchoSession = { id: 's', title: 's', createdAt: 'x', updatedAt: 'x', history: [], turns: [baseTurn] }
    const merged = upsertTurn(s, { ...baseTurn, userMessage: '', blocks: [] })
    expect(merged.turns[0].userMessage).toBe('你好')
    expect(merged.turns[0].blocks).toHaveLength(1)
    const done = upsertTurn(merged, { ...baseTurn, status: 'done' })
    expect(done.turns[0].status).toBe('done')
    expect(upsertTurn(done, { ...baseTurn, status: 'running' }).turns[0].status).toBe('done')
  })
})

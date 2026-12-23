import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runEchoTurn } from '@electron/lib/echo/loop'
import { executeEchoTool } from '@electron/lib/echo/tools'
import { createSession, getSession } from '@electron/lib/echo/session-store'
import { ensureEchoWorkspace } from '@electron/lib/echo/storage'
import type { AgentMessage, EchoStreamPayload, EchoToolCall } from '@shared/echo'

const creds = { apiKey: 'k', baseUrl: 'https://api.test/v1', model: 'm' }

describe('Echo 会话流 loop：update_plan / 自动压缩 / 澄清中止', () => {
  let lib: string
  beforeEach(() => { lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-flow-')); ensureEchoWorkspace(lib) })
  afterEach(() => { delete process.env.ECHO_COMPACT_TOKEN_THRESHOLD; fs.rmSync(lib, { recursive: true, force: true }) })

  it('turn_start 携带完整用户气泡；update_plan 更新 session.plan 并原生回传 role:tool', async () => {
    const s = createSession(lib, { title: '计划测试' })
    const events: EchoStreamPayload[] = []
    let round = 0
    const chat = vi.fn(async () => {
      round++
      if (round === 1) return {
        content: '', reasoning: '',
        toolCalls: [{ id: 'tp1', name: 'update_plan', arguments: JSON.stringify({ explanation: '分三步查', plan: [{ step: '检索笔记', status: 'in_progress' }, { step: '核对原文', status: 'pending' }, { step: '输出结论', status: 'pending' }] }) }] as EchoToolCall[],
      }
      return { content: '已按清单完成检索。', reasoning: '', toolCalls: [] }
    })
    await runEchoTurn({
      libraryPath: lib, session: s, userText: '帮我查一个复杂问题', creds, turnId: 'turn-fixed-1',
      signal: new AbortController().signal, onEvent: e => events.push(e),
      deps: { chat: chat as never, executeTool: (call, ctx) => executeEchoTool(call, { libraryPath: ctx.libraryPath, signal: ctx.signal }) },
    })
    expect(events[0]).toMatchObject({ type: 'turn_start', turnId: 'turn-fixed-1', turn: { userMessage: '帮我查一个复杂问题' } })
    expect(events.some(e => e.type === 'turn_update' && e.plan?.items.length === 3)).toBe(true)
    const saved = getSession(lib, s.id)!
    expect(saved.plan?.items[0]).toMatchObject({ text: '检索笔记', status: 'in_progress' })
    expect(saved.history.some(m => m.role === 'tool' && m.name === 'update_plan' && m.tool_call_id === 'tp1')).toBe(true)
    expect(saved.turns[0].status).toBe('done')
  })

  it('达到阈值自动压缩早期轮次：摘要注入系统上下文、保留当前 user 尾部、可见 turns 不丢', async () => {
    process.env.ECHO_COMPACT_TOKEN_THRESHOLD = '300'
    const s = createSession(lib, { title: '压缩测试' })
    s.history = [
      { role: 'user', content: '旧背景资料。'.repeat(100) },
      { role: 'assistant', content: '早期结论 A' },
    ]
    s.turns = [{ id: 'old-turn', userMessage: s.history[0].content, startedAt: Date.now() - 1000, status: 'done', blocks: [{ kind: 'assistant_text', text: '早期结论 A' }] }]
    const events: EchoStreamPayload[] = []
    let sawSummaryInSystem = false
    const chat = vi.fn(async (opts: { messages: AgentMessage[] }) => {
      const sys = String(opts.messages[0]?.content ?? '')
      if (sys.includes('会话上下文压缩器')) {
        return { content: '早期摘要：用户讨论过旧背景资料，结论 A。', reasoning: '', toolCalls: [] }
      }
      if (sys.includes('<conversation_summary>') && sys.includes('早期摘要：用户讨论过')) sawSummaryInSystem = true
      return { content: '基于早期摘要继续回答。', reasoning: '', toolCalls: [] }
    })
    await runEchoTurn({
      libraryPath: lib, session: s, userText: '第二轮继续追问', creds, signal: new AbortController().signal,
      onEvent: e => events.push(e), deps: { chat: chat as never },
    })
    expect(events.some(e => e.type === 'context_compaction' && e.phase === 'start')).toBe(true)
    expect(events.some(e => e.type === 'context_compaction' && e.phase === 'done')).toBe(true)
    expect(sawSummaryInSystem).toBe(true)
    const saved = getSession(lib, s.id)!
    expect(saved.contextSummary).toContain('早期摘要')
    expect(saved.compactions).toHaveLength(1)
    expect(saved.compactions?.[0].afterTurnIndex).toBe(0)
    expect(saved.history[0]).toMatchObject({ role: 'user', content: '第二轮继续追问' })
    expect(saved.history[0].content).not.toContain('旧背景资料'.repeat(10)) // 早期原文已从模型 history 替换为摘要
    expect(saved.turns).toHaveLength(2) // 用户可见对话原样保留两轮
  })

  it('压缩摘要失败时保留原历史并继续本轮对话，只发 context_compaction error', async () => {
    process.env.ECHO_COMPACT_TOKEN_THRESHOLD = '200'
    const s = createSession(lib, { title: '压缩失败保护' })
    s.history = [{ role: 'user', content: '重要背景'.repeat(100) }, { role: 'assistant', content: '重要结论' }]
    const events: EchoStreamPayload[] = []
    const chat = vi.fn(async (opts: { messages: AgentMessage[] }) => {
      const sys = String(opts.messages[0]?.content ?? '')
      if (sys.includes('会话上下文压缩器')) throw new Error('summary provider down')
      return { content: '未压缩也能正常回答。', reasoning: '', toolCalls: [] }
    })
    await runEchoTurn({
      libraryPath: lib, session: s, userText: '继续', creds, signal: new AbortController().signal,
      onEvent: e => events.push(e), deps: { chat: chat as never },
    })
    expect(events.some(e => e.type === 'context_compaction' && e.phase === 'error')).toBe(true)
    const saved = getSession(lib, s.id)!
    expect(saved.contextSummary).toBeUndefined()
    expect(saved.history.some(m => m.role === 'user' && m.content.includes('重要背景'))).toBe(true)
    expect(saved.turns.at(-1)?.status).toBe('done')
  })

  it('澄清等待中被中止：澄清块标 canceled、状态 stopped、补齐 tool 响应，下一轮历史可安全回放', async () => {
    const s = createSession(lib, { title: '澄清中止' })
    const ctl = new AbortController()
    const chat = vi.fn(async (opts: { messages: AgentMessage[] }) => {
      if (chat.mock.calls.length === 1) {
        return { content: '', reasoning: '', toolCalls: [{ id: 'ask-1', name: 'ask_user_question', arguments: JSON.stringify({ question: '整理哪段？', options: [{ label: '会议' }] }) }] }
      }
      const asst = opts.messages.find(m => m.role === 'assistant' && m.tool_calls?.length)
      if (asst) {
        const ids = (asst.tool_calls ?? []).map(t => t.id)
        for (const id of ids) {
          if (!opts.messages.some(m => m.role === 'tool' && m.tool_call_id === id)) throw new Error('缺少 tool_call_id 应答: ' + id)
        }
      }
      return { content: '已恢复并回答。', reasoning: '', toolCalls: [] }
    })
    await runEchoTurn({
      libraryPath: lib, session: s, userText: '帮我整理一下', creds, signal: ctl.signal,
      onEvent: () => {},
      deps: {
        chat: chat as never,
        requestClarify: async () => {
          ctl.abort()
          throw Object.assign(new Error('用户中止'), { name: 'AbortError' })
        },
      },
    })
    const stopped = getSession(lib, s.id)!
    expect(stopped.turns[0].status).toBe('stopped')
    expect(stopped.turns[0].blocks[0]).toMatchObject({ kind: 'clarify', canceled: true })
    expect(stopped.history.some(m => m.role === 'tool' && m.tool_call_id === 'ask-1')).toBe(true)

    // 下一轮续聊正常回放不抛错
    await runEchoTurn({
      libraryPath: lib, session: stopped, userText: '不用问了，直接回答吧', creds, signal: new AbortController().signal,
      onEvent: () => {}, deps: { chat: chat as never },
    })
    expect(getSession(lib, s.id)?.turns.at(-1)?.status).toBe('done')
  })
})

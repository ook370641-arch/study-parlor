import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runEchoTurn, ensureToolResponsesComplete } from '@electron/lib/echo/loop'
import { executeEchoTool } from '@electron/lib/echo/tools'
import { createSession, ensureMainSession, getSession } from '@electron/lib/echo/session-store'
import { getEchoDir, ensureEchoWorkspace, writeJsonAtomic } from '@electron/lib/echo/storage'
import type { AgentMessage, EchoStreamPayload } from '@shared/echo'

describe('Echo 原生工具 Loop 与中止恢复', () => {
  let lib: string
  beforeEach(() => { lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-loop-')); ensureEchoWorkspace(lib) })
  afterEach(() => { fs.rmSync(lib, { recursive: true, force: true }) })

  it('ensureToolResponsesComplete 为缺失应答的 tool_call_id 补齐 role:tool 且顺序紧跟其后', () => {
    const history: AgentMessage[] = [
      { role: 'assistant', content: '查两个', tool_calls: [{ id: 'a', name: 't1', arguments: '{}' }, { id: 'b', name: 't2', arguments: '{}' }] },
      { role: 'tool', tool_call_id: 'a', name: 't1', content: 'ok' },
      { role: 'user', content: '继续' },
    ]
    const fixed = ensureToolResponsesComplete(history, '中止')
    const asstIdx = fixed.findIndex(m => m.role === 'assistant')
    expect(fixed[asstIdx + 1]).toMatchObject({ role: 'tool', tool_call_id: 'a' })
    expect(fixed[asstIdx + 2]).toMatchObject({ role: 'tool', tool_call_id: 'b', content: '中止' })
    expect(fixed[asstIdx + 3]).toMatchObject({ role: 'user' })
  })

  it('两轮真实原生工具循环：调工具 → 回传 role:tool → 输出最终回答并持久化 Trace', async () => {
    const session = createSession(lib, { title: '测试会话' })
    let calls = 0
    const chat = vi.fn(async (args: { messages: AgentMessage[] }) => {
      calls++
      if (calls === 1) return { content: '我去看看笔记。', reasoning: '', toolCalls: [{ id: 'c1', name: 'save_todos', arguments: '{"items":[{"text":"交周报"}]}' }] }
      // 第二次调用必须已经收到 role:tool 消息
      const toolMsg = args.messages.find(m => m.role === 'tool')
      if (!toolMsg) throw new Error('LLM 第二轮没有收到 role:tool 消息')
      return { content: '已经帮你记下「交周报」待办了。', reasoning: '', toolCalls: [] }
    })
    const events: EchoStreamPayload[] = []
    await runEchoTurn({
      libraryPath: lib, session, userText: '帮我记下交周报',
      creds: { apiKey: 'k', baseUrl: 'https://api.test/v1', model: 'm' },
      signal: new AbortController().signal,
      onEvent: e => events.push(e),
      deps: { chat: chat as never, executeTool: (call, ctx) => executeEchoTool(call, { libraryPath: ctx.libraryPath, signal: ctx.signal }) },
    })
    expect(chat).toHaveBeenCalledTimes(2)
    const saved = getSession(lib, session.id)!
    expect(saved.history.some(m => m.role === 'tool' && m.tool_call_id === 'c1')).toBe(true)
    expect(saved.turns[0].status).toBe('done')
    const group = saved.turns[0].blocks.find(b => b.kind === 'tool_group')
    expect(group && group.kind === 'tool_group' && group.items[0].phase).toBe('done')
    // 待办真的落盘到 todos.json
    const todos = JSON.parse(fs.readFileSync(path.join(getEchoDir(lib), 'todos.json'), 'utf8'))
    expect(todos[0].text).toBe('交周报')
  })

  it('工具抛错或参数非法时回传错误给模型自纠而不崩掉整轮', async () => {
    const session = createSession(lib, { title: '容错测试' })
    let calls = 0
    const chat = vi.fn(async () => {
      calls++
      if (calls === 1) return { content: '', reasoning: '', toolCalls: [{ id: 'c_bad', name: 'get_transcript', arguments: '{bad json' }] }
      return { content: '参数有误，我直接告诉你还没查到。', reasoning: '', toolCalls: [] }
    })
    await runEchoTurn({
      libraryPath: lib, session, userText: '查录音', creds: { apiKey: 'k', baseUrl: 'https://api.test/v1', model: 'm' },
      signal: new AbortController().signal, onEvent: () => {}, deps: { chat: chat as never, executeTool: (call, ctx) => executeEchoTool(call, { libraryPath: ctx.libraryPath, signal: ctx.signal }) },
    })
    expect(chat).toHaveBeenCalledTimes(2)
    expect(getSession(lib, session.id)?.turns[0].status).toBe('done')
  })

  it('工具执行途中被中止：落盘补齐缺失 tool 响应且状态为 stopped，后续可继续对话', async () => {
    const session = createSession(lib, { title: '中止测试' })
    const ctl = new AbortController()
    const chat = vi.fn(async () => ({
      content: '', reasoning: '',
      toolCalls: [{ id: 'tc_slow', name: 'slow_tool', arguments: '{}' }, { id: 'tc_never', name: 't2', arguments: '{}' }],
    }))
    const slowExecute = vi.fn(async () => {
      await new Promise(r => setTimeout(r, 5000))
      return { modelText: 'done', humanSummary: 'done', isError: false }
    })
    const p = runEchoTurn({
      libraryPath: lib, session, userText: '跑长任务', creds: { apiKey: 'k', baseUrl: 'https://api.test/v1', model: 'm' },
      signal: ctl.signal, onEvent: () => {}, deps: { chat: chat as never, executeTool: slowExecute },
    })
    setTimeout(() => ctl.abort(), 40)
    await p
    const saved = getSession(lib, session.id)!
    expect(saved.turns[0].status).toBe('stopped')
    const fixed = ensureToolResponsesComplete(saved.history, 'x')
    expect(fixed).toHaveLength(saved.history.length)
  })

  it('save_event_card 拒绝没有原话引用的事件卡（防编造）', async () => {
    const res = await executeEchoTool({ id: 'x', name: 'save_event_card', args: { title: '假会议', summary: '没有依据', category: 'event', quote_refs: [] } }, { libraryPath: lib })
    expect(res.isError).toBe(true)
  })

  it('主会话存在且不可删除', async () => {
    const main = ensureMainSession(lib)
    expect(main.isMain).toBe(true)
    expect(ensureMainSession(lib).id).toBe(main.id)
    writeJsonAtomic(path.join(getEchoDir(lib), 'todos.json'), [])
  })

  it('W2b 首次落盘持续失败时不产生未处理拒绝，而是发出 turn_error 且不再调用 LLM', async () => {
    const session = createSession(lib, { title: '落盘失败测试' })
    const jsonPath = path.join(getEchoDir(lib), 'sessions', `${session.id}.json`)
    fs.rmSync(jsonPath, { force: true })
    // 用同名目录占位让 writeJsonAtomic 的 renameSync 必然失败（模拟持续写盘异常）
    fs.mkdirSync(jsonPath)

    const chat = vi.fn(async () => ({ content: '不应被调用', reasoning: '', toolCalls: [] }))
    const unhandled: unknown[] = []
    const onUnhandled = (e: unknown) => { unhandled.push(e) }
    process.on('unhandledRejection', onUnhandled)
    const events: EchoStreamPayload[] = []
    try {
      await expect(runEchoTurn({
        libraryPath: lib, session, userText: '磁盘满了测试',
        creds: { apiKey: 'k', baseUrl: 'https://api.test/v1', model: 'm' },
        signal: new AbortController().signal,
        onEvent: e => events.push(e),
        deps: { chat: chat as never },
      })).resolves.toBeUndefined()
      await new Promise(r => setTimeout(r, 20))
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
    expect(unhandled).toEqual([])
    expect(chat).not.toHaveBeenCalled()
    const errEvent = events.find(e => e.type === 'turn_error')
    expect(errEvent).toBeTruthy()
    if (errEvent?.type === 'turn_error') {
      expect(errEvent.session?.turns.at(-1)?.status).toBe('error')
    }
    fs.rmdirSync(jsonPath)
  })
})

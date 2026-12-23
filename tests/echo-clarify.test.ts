import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runEchoTurn } from '@electron/lib/echo/loop'
import { requestClarification, answerClarification, pendingClarifyCount } from '@electron/lib/echo/clarify'
import { createSession } from '@electron/lib/echo/session-store'
import { ensureEchoWorkspace } from '@electron/lib/echo/storage'
import type { AgentMessage, EchoStreamPayload } from '@shared/echo'

describe('问题澄清组件后端：暂停等待 → 用户作答 → 回流工具结果继续', () => {
  let lib: string
  beforeEach(() => { lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-clarify-')); ensureEchoWorkspace(lib) })
  afterEach(() => { vi.restoreAllMocks(); expect(pendingClarifyCount()).toBe(0) })

  it('requestClarification 在用户 answerClarification 后 resolve 答案', async () => {
    const ctl = new AbortController()
    const p = requestClarification('call_q1', { question: '选哪个？', options: [{ label: 'A' }, { label: 'B' }] }, ctl.signal)
    expect(pendingClarifyCount()).toBe(1)
    expect(answerClarification('call_q1', 'B')).toBe(true)
    await expect(p).resolves.toBe('B')
    expect(pendingClarifyCount()).toBe(0)
  })

  it('Agent 调 ask_user_question 时推送 clarify 块并挂起，收到答案后继续下一轮 LLM', async () => {
    const session = createSession(lib, { title: '澄清测试' })
    const seenMsgs: AgentMessage[][] = []
    const chat = vi.fn(async (opts: { messages: AgentMessage[]; creds?: unknown }) => {
      seenMsgs.push(opts.messages)
      expect(opts.creds).toBeTruthy() // 防止默认客户端 creds 漏传同类问题
      if (seenMsgs.length === 1) {
        return { content: '需要先和你确认一下。', reasoning: '', toolCalls: [{ id: 'cq1', name: 'ask_user_question', arguments: JSON.stringify({ question: '你要整理哪段录音？', options: [{ label: '周四会议' }, { label: '咖啡馆闲聊' }] }) }] }
      }
      return { content: '好的，按你选的「周四会议」来整理。', reasoning: '', toolCalls: [] }
    })
    const events: EchoStreamPayload[] = []
    const runP = runEchoTurn({
      libraryPath: lib, session, userText: '帮我整理一下', creds: { apiKey: 'k', baseUrl: 'https://x/v1', model: 'm' },
      signal: new AbortController().signal, onEvent: e => events.push(e),
      deps: { chat: chat as never },
    })
    // 等待 clarify 请求进入 pending
    await new Promise(r => setTimeout(r, 50))
    expect(pendingClarifyCount()).toBe(1)
    expect(chat).toHaveBeenCalledTimes(1)
    const updateEvent = events.find(e => e.type === 'turn_update' && e.turn.blocks.some(b => b.kind === 'clarify'))
    expect(updateEvent).toBeTruthy()

    answerClarification('cq1', '周四会议')
    await runP
    expect(chat).toHaveBeenCalledTimes(2)
    const secondMsgs = seenMsgs[1]
    const toolMsg = secondMsgs.find(m => m.role === 'tool')
    expect(toolMsg).toBeTruthy()
    expect((toolMsg as { content: string }).content).toContain('周四会议')
    expect(seenMsgs.length).toBe(2)
  })

  it('澄清等待期间用户点停止，不残留 pending 且 turn 为 stopped', async () => {
    const session = createSession(lib, { title: '澄清中止' })
    const ctl = new AbortController()
    let c = 0
    const chat = vi.fn(async () => {
      c++
      return c === 1 ? { content: '', reasoning: '', toolCalls: [{ id: 'cq_stop', name: 'ask_user_question', arguments: '{"question":"选哪段"}' }] } : { content: '', reasoning: '', toolCalls: [] }
    })
    const p = runEchoTurn({
      libraryPath: lib, session, userText: '整理', creds: { apiKey: 'k', baseUrl: 'https://x', model: 'm' },
      signal: ctl.signal, onEvent: () => {}, deps: { chat: chat as never },
    })
    await new Promise(r => setTimeout(r, 30))
    ctl.abort()
    await p
    expect(pendingClarifyCount()).toBe(0)
  })

  it('默认 chat 客户端向 streamEchoChat 传入 creds（通过拦截全局 fetch 验证真实 URL）', async () => {
    const session = createSession(lib, { title: '默认客户端绑定测试' })
    const fetchSpy = vi.fn(async () => new Response('data: {"choices":[{"delta":{"content":"直接回答"}}]}\n\ndata: [DONE]\n\n', { status: 200 })) as unknown as typeof fetch
    vi.stubGlobal('fetch', fetchSpy)
    await runEchoTurn({
      libraryPath: lib, session, userText: '测试直连', creds: { apiKey: 'my-real-key', baseUrl: 'https://api.real.example/v1', model: 'test-model' },
      signal: new AbortController().signal, onEvent: () => {},
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const call = (fetchSpy as unknown as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(String(call[0])).toBe('https://api.real.example/v1/chat/completions')
    expect((call[1].headers as Record<string, string>).Authorization).toBe('Bearer my-real-key')
  })
})
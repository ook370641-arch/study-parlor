import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { McpSessionContext } from '@electron/lib/echo/team/mcp/mcp-bridge'

const { runCodexTurnMock } = vi.hoisted(() => ({ runCodexTurnMock: vi.fn() }))
vi.mock('@electron/lib/echo/team/turn-runner', async importOriginal => {
  const actual = await importOriginal<typeof import('@electron/lib/echo/team/turn-runner')>()
  return { ...actual, runCodexTurn: runCodexTurnMock }
})

import { toolsForRole } from '@electron/lib/echo/team/mcp/tools-defs'
import { EchoTeamEngine } from '@electron/lib/echo/team/team-engine'
import { appendRoomItem, getTeamThread, listRoomItems } from '@electron/lib/echo/team/team-storage'
import { getAgent, listAgents, MAIN_AGENT_ID } from '@electron/lib/echo/team/agent-store'
import { applyOnboardingUpdate, readEchoOnboarding } from '@electron/lib/echo/onboarding'

const tempDirs: string[] = []
let prevMcpScript: string | undefined
const makeLib = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-onb-tool-'))
  tempDirs.push(d)
  return d
}
const ctx = (over?: Partial<McpSessionContext>): McpSessionContext => ({
  role: 'main', agentId: MAIN_AGENT_ID, threadKey: 'thread-room', scopeKey: 'room',
  rootTurnId: 'root-1', disabledTools: [], ...over,
})

const engines: EchoTeamEngine[] = []
function makeEngine(lib: string) {
  const events: unknown[] = []
  const engine = new EchoTeamEngine({ libraryPath: lib, emit: e => events.push(e) })
  engines.push(engine)
  return { engine, events }
}

beforeEach(() => {
  prevMcpScript = process.env.ECHO_MCP_SERVER_SCRIPT
  const dummyScript = path.join(makeLib(), 'echo-mcp-server.js')
  fs.writeFileSync(dummyScript, 'module.exports = {}')
  process.env.ECHO_MCP_SERVER_SCRIPT = dummyScript
  runCodexTurnMock.mockReset()
  runCodexTurnMock.mockImplementation(async (args: { thread: { id: string } }) => {
    const now = Date.now()
    return {
      turn: { id: `turn-${now}`, userMessage: 'hi', startedAt: now, durationMs: 5, status: 'done', blocks: [{ kind: 'assistant_text', text: '收到' }] },
      externalThreadId: 'ext-thread-1',
      finalText: '收到',
      status: 'done',
    }
  })
})

afterEach(async () => {
  if (prevMcpScript === undefined) delete process.env.ECHO_MCP_SERVER_SCRIPT
  else process.env.ECHO_MCP_SERVER_SCRIPT = prevMcpScript
  for (const e of engines.splice(0)) await e.close()
  for (const d of tempDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 30 })
})

describe('update_onboarding MCP 工具注册与门控', () => {
  it('onboarding_state 提示词引用的 update_people_glossary 字段在真实 schema 中存在', () => {
    const glossaryTool = toolsForRole('main').find(t => t.name === 'update_people_glossary')!
    expect(glossaryTool).toBeTruthy()
    const props = Object.keys(glossaryTool.inputSchema.properties as object)
    for (const field of ['action', 'name', 'aliases', 'note', 'entries', 'from', 'to']) expect(props).toContain(field)
  })

  it('合并后 update_onboarding 与 update_people_glossary 分支互不覆盖，三类前缀并存且各一次', async () => {
    const lib = makeLib()
    const { engine } = makeEngine(lib)
    const call = (name: string, args: Record<string, unknown>) =>
      (engine as unknown as { handleMcpCall: (c: McpSessionContext, n: string, a: Record<string, unknown>) => Promise<{ content: { text: string }[] }> }).handleMcpCall(ctx(), name, args)

    const onb = await call('update_onboarding', { userName: '阿澈', assistantName: '灯芯' })
    expect(JSON.parse(onb.content[0].text).ok).toBe(true)
    const p1 = await call('update_people_glossary', { action: 'upsert', name: '洛柯', aliases: ['罗柯'], note: '老板的技术合伙人' })
    expect(JSON.parse(p1.content[0].text).ok).toBe(true)
    await call('update_onboarding', { peopleOffered: true })

    expect(readEchoOnboarding(lib).userConfirmed).toBe(true)
    expect(readEchoOnboarding(lib).peopleOffered).toBe(true)
    const { listPeople } = await import('@electron/lib/echo/people-store')
    expect(listPeople(lib).some(p => p.name === '洛柯' && p.note === '老板的技术合伙人' && p.aliases?.includes('罗柯'))).toBe(true)

    const prompt = await (async () => {
      const agent = getAgent(lib, MAIN_AGENT_ID)!
      const threadRecord = getTeamThread(lib, 'room-people', { agentId: MAIN_AGENT_ID, scope: 'room', title: '主群' })
      ;(engine as unknown as { getClientHolder: unknown }).getClientHolder = async () => ({
        client: { close: () => {} }, runningCount: 0, lastUsedAt: Date.now(), skillRoot: lib, serverHandlers: new Map(),
      })
      ;(engine as unknown as { bridge: { start: () => Promise<string> } }).bridge.start = async () => 'http://127.0.0.1:1'
      await (engine as unknown as { runThreadTurn: (o: unknown) => Promise<unknown> }).runThreadTurn({
        threadRecord, agent, scopeKey: 'room', displayText: '聊熟人', promptText: '聊熟人',
        callbacks: { onUpdate: () => {} }, nonInteractive: false,
      })
      return String((runCodexTurnMock.mock.calls.at(-1)?.[0] as { promptText: string }).promptText)
    })()
    for (const tag of ['<identity_context>', '<onboarding_state>', '<people_glossary>']) {
      expect(prompt.split(tag)).toHaveLength(2)
    }
    expect(prompt).toContain('洛柯')
    expect(prompt).toContain('老板的技术合伙人')
  })

  it('仅对 main 常驻且恰好一个，schema additionalProperties=false 且字段精确', () => {
    for (const tools of [toolsForRole('main', []), toolsForRole('main', ['invoke_agent'])]) {
      const found = tools.filter(t => t.name === 'update_onboarding')
      expect(found).toHaveLength(1)
      expect(found[0].inputSchema.additionalProperties).toBe(false)
      expect(Object.keys(found[0].inputSchema.properties as object).sort()).toEqual(
        ['assistantName', 'avatarConfirmed', 'avatarId', 'avatarPath', 'complete', 'ownerAliases', 'peopleOffered', 'userName'].sort(),
      )
      expect(found[0].inputSchema.required).toBeUndefined()
    }
    expect(toolsForRole('member').some(t => t.name === 'update_onboarding')).toBe(false)
  })

  it('handleMcpCall 拒绝非 main role 与非交互轮，交互 main 返回最新快照 JSON', async () => {
    const lib = makeLib()
    const { engine } = makeEngine(lib)
    const call = (c: McpSessionContext, args: Record<string, unknown>) =>
      (engine as unknown as { handleMcpCall: (c: McpSessionContext, n: string, a: Record<string, unknown>) => Promise<{ content: { text: string }[]; isError?: boolean }> }).handleMcpCall(c, 'update_onboarding', args)

    const deniedRole = await call(ctx({ role: 'member' }), { userName: '阿澈' })
    expect(deniedRole.isError).toBe(true)
    ;(engine as unknown as { nonInteractiveThreadIds: Set<string> }).nonInteractiveThreadIds.add('thread-room')
    const deniedNi = await call(ctx(), { userName: '阿澈' })
    expect(deniedNi.isError).toBe(true)
    ;(engine as unknown as { nonInteractiveThreadIds: Set<string> }).nonInteractiveThreadIds.delete('thread-room')

    const ok = await call(ctx(), { userName: '阿澈', assistantName: '灯芯', ownerAliases: ['许总'] })
    expect(ok.isError).toBeUndefined()
    const parsed = JSON.parse(ok.content[0].text)
    expect(parsed.ok).toBe(true)
    expect(parsed.userName).toBe('阿澈')
    expect(parsed.assistantName).toBe('灯芯')
    expect(readEchoOnboarding(lib).userConfirmed).toBe(true)
    expect(readEchoOnboarding(lib).ownerAliasesConfirmed).toBe(true)
    const { loadProfile } = await import('@electron/lib/library-data')
    expect(loadProfile(lib).aliases).toEqual(['许总'])
  })
})

describe('<identity_context> 与 <onboarding_state> 每轮 prompt 前缀', () => {
  async function runCapturedTurn(engine: EchoTeamEngine, lib: string, opts: { text: string; nonInteractive?: boolean; threadId?: string }) {
    const agent = getAgent(lib, MAIN_AGENT_ID)!
    const threadRecord = getTeamThread(lib, opts.threadId || 'room-main', { agentId: MAIN_AGENT_ID, scope: 'room', title: '主群' })
    const fakeClient = { close: () => {}, request: vi.fn() }
    ;(engine as unknown as { getClientHolder: unknown }).getClientHolder = async () => ({
      client: fakeClient, runningCount: 0, lastUsedAt: Date.now(), skillRoot: lib, serverHandlers: new Map(),
    })
    ;(engine as unknown as { bridge: { start: () => Promise<string> } }).bridge.start = async () => 'http://127.0.0.1:1'
    await (engine as unknown as { runThreadTurn: (o: unknown) => Promise<unknown> }).runThreadTurn({
      threadRecord, agent, scopeKey: 'room', displayText: opts.text, promptText: opts.text,
      callbacks: { onUpdate: () => {} }, nonInteractive: opts.nonInteractive,
    })
    const calls = runCodexTurnMock.mock.calls.map(c => String((c[0] as { promptText: string }).promptText))
    return calls[calls.length - 1]
  }

  it('两轮 turn 都带最新 <identity_context>；<onboarding_state> 仅 pending 交互轮出现，完成后消失', async () => {
    const lib = makeLib()
    const { engine } = makeEngine(lib)
    const p1 = await runCapturedTurn(engine, lib, { text: '第一轮', threadId: 'room-main' })
    expect(p1).toContain('<identity_context>')
    expect(p1).toContain('老板希望你称呼 TA 为：尚未确认')
    expect(p1).toContain('<onboarding_state>')
    expect(p1).toContain('update_people_glossary')
    expect(p1).toContain('action')
    expect(p1).toContain('aliases')

    applyOnboardingUpdate(lib, { userName: '阿澈', assistantName: '灯芯', ownerAliases: ['许总', '老许'] })
    const p2 = await runCapturedTurn(engine, lib, { text: '第二轮', threadId: 'room-main' })
    expect(p2).toContain('老板希望你称呼 TA 为：阿澈')
    expect(p2).toContain('你的当前名字：灯芯')
    expect(p2).toContain('老板在录音里被他人称呼为：许总、老许')
    // 第二轮复用同一外部 Codex 会话（thread/resume 路径）也拿到了新别名
    expect((runCodexTurnMock.mock.calls.at(-1)?.[0] as { thread: { externalThreadId?: string } }).thread.externalThreadId).toBe('ext-thread-1')
    expect(p2).toContain('<onboarding_state>')

    applyOnboardingUpdate(lib, { avatarId: 'dodo', peopleOffered: true, complete: true })
    const p3 = await runCapturedTurn(engine, lib, { text: '第三轮', threadId: 'room-main' })
    expect(p3).toContain('老板希望你称呼 TA 为：阿澈')
    expect(p3).toContain('你的当前名字：灯芯')
    expect(p3).not.toContain('<onboarding_state>')

    const ni = await runCapturedTurn(engine, lib, { text: '主动事件', nonInteractive: true, threadId: 'room-main' })
    // ni runs after completion; also check non-interactive while pending in another library
    expect(ni).not.toContain('<onboarding_state>')
    expect(ni).toContain('老板在录音里被他人称呼为：许总、老许')
    applyOnboardingUpdate(lib, { userName: '新老板' })
    expect(readEchoOnboarding(lib).status).toBe('completed')
  })

  it('pending 状态下非交互轮不注入 <onboarding_state>，但仍注入简短 <identity_context>', async () => {
    const lib = makeLib()
    const { engine } = makeEngine(lib)
    applyOnboardingUpdate(lib, { userName: '阿澈' })
    const p = await runCapturedTurn(engine, lib, { text: '事件轮', nonInteractive: true })
    expect(p).toContain('<identity_context>')
    expect(p).toContain('老板希望你称呼 TA 为：阿澈')
    expect(p).not.toContain('<onboarding_state>')
  })
})

describe('开场白幂等与房间历史保留', () => {
  it('连续 ensure 两次只追加一条指定开场 agent 消息、保留原有历史并更新 openingMessageId', () => {
    const lib = makeLib()
    appendRoomItem(lib, { id: 'hist-1', createdAt: 1, kind: 'user', authorId: 'user', authorName: '你', text: '之前聊过的历史' })
    const { engine, events } = makeEngine(lib)
    const ensure = () => (engine as unknown as { ensureOnboardingOpening: () => { created: boolean; item?: { id: string; text?: string } } }).ensureOnboardingOpening()
    const first = ensure()
    const second = ensure()
    expect(first.created).toBe(true)
    expect(second.created).toBe(false)
    const list = listRoomItems(lib)
    expect(list).toHaveLength(2)
    expect(list[0].id).toBe('hist-1')
    expect(list[1].kind).toBe('agent')
    expect(list[1].status).toBe('done')
    expect(list[1].childTurn).toBeUndefined()
    expect(list[1].text).toBe('嗨，我醒过来了。咱们还不认识——你希望我平时怎么称呼你？也顺手给我起个名字吧。')
    expect(readEchoOnboarding(lib).openingMessageId).toBe(list[1].id)
    expect(events.filter((e: unknown) => (e as { type?: string }).type === 'room_item')).toHaveLength(1)

    applyOnboardingUpdate(lib, { avatarId: 'yier', peopleOffered: true, userName: '阿', assistantName: '灯', ownerAliases: [], complete: true })
    expect(ensure().created).toBe(false)
    expect(listRoomItems(lib)).toHaveLength(2)
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EchoTeamEngine } from '@electron/lib/echo/team/team-engine'
import { listRoomItems } from '@electron/lib/echo/team/team-storage'
import { listAgents, getAgentMemoryBundle } from '@electron/lib/echo/team/agent-store'
import { writeMaterialRecords, readMaterialRecords } from '@electron/lib/echo/recording-store'
import { getAgentPaths } from '@electron/lib/echo/team/paths'

describe('主动事件重试、非交互委派与子 Agent @ 记忆', () => {
  let lib: string
  beforeEach(() => { lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-route-')) })
  afterEach(() => { vi.restoreAllMocks(); fs.rmSync(lib, { recursive: true, force: true }) })

  it('失败事件可手动重试，并同步更新录音素材的 agentEventStatus；同 eventId 不再因 duplicate 吞掉失败卡', async () => {
    writeMaterialRecords(lib, [{
      id: 'm-rec-1', title: '短录音', fileName: 'a.wav', format: 'wav', sizeBytes: 10, durationSec: 3,
      sourceType: 'pick', status: 'ready', provider: 'dashscope-filetrans', model: 'm', tags: [], cardIds: [], createdAt: new Date().toISOString(),
    }])
    const engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
    let fail = true
    vi.spyOn(engine as any, 'runMainAssistantRoomTurn').mockImplementation(async () => {
      if (fail) throw new Error('mock handshake fail')
      return { status: 'done', finalText: '已研判 @某成员', turn: { id: 't', status: 'done', startedAt: 1, blocks: [] } }
    })

    await engine.emitAgentEvent({ eventId: 'recording:m-rec-1', type: 'recording.ready', title: '录音就绪', summary: 's', occurredAt: new Date().toISOString(), materialId: 'm-rec-1' })
    await engine.waitForIdleEvents()
    let card = listRoomItems(lib).find(i => i.kind === 'event')!
    expect(card.eventStatus).toBe('error')
    expect(readMaterialRecords(lib)[0].agentEventStatus).toBe('error')

    fail = false
    const dupRetry = await engine.emitAgentEvent({ eventId: 'recording:m-rec-1', type: 'recording.ready', title: '录音就绪', summary: 's', occurredAt: new Date().toISOString(), materialId: 'm-rec-1' })
    expect(dupRetry.ok).toBe(true)
    await engine.waitForIdleEvents()
    card = listRoomItems(lib).find(i => i.kind === 'event')!
    expect(card.eventStatus).toBe('done')
    expect(readMaterialRecords(lib)[0].agentEventStatus).toBe('done')
    await engine.close()
  })

  it('非交互主动轮里 invoke_agent 向成员传递 nonInteractive 并记录委派记忆', async () => {
    const engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
    const member = await engine.upsertAgent({ name: '写作搭档', specialty: '写作与内容结构' })
    const ctx = { role: 'main' as const, agentId: 'main-assistant', threadKey: 'main-thread-1', scopeKey: 'room' }
    ;(engine as any).nonInteractiveThreadIds.add(ctx.threadKey)
    const spy = vi.spyOn(engine as any, 'runThreadTurn').mockImplementation(async (opts: any) => {
      opts.callbacks.onStart?.({} as any)
      const turn = { id: 't', status: 'done', startedAt: 1, durationMs: 10, blocks: [] }
      opts.callbacks.onDone?.(turn, '成员结论')
      return { status: 'done', finalText: '成员结论', turn }
    })

    const res = await (engine as any).handleMcpCall(ctx, 'invoke_agent', { agentId: '写作搭档', task: '请从写作角度点评这段录音' })
    expect(res.isError).toBe(false)
    expect(spy.mock.calls[0][0].nonInteractive).toBe(true)
    const memberId = listAgents(lib).find(a => a.name === '写作搭档')!.id
    const logFile = path.join(getAgentPaths(lib, memberId).memoryDir, 'room-mentions.md')
    expect(fs.readFileSync(logFile, 'utf8')).toContain('请从写作角度点评这段录音')
    expect(getAgentMemoryBundle(lib, memberId)).toContain('请从写作角度点评这段录音')
    expect(member.ok).toBe(true)
    await engine.close()
  })

  it('主助理回复正文中的 @成员名 会写入结构化 mentionAgentIds', async () => {
    const engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
    await engine.upsertAgent({ name: '结构专家', specialty: '文章结构' })
    const agents = listAgents(lib)
    const member = agents.find(a => a.name === '结构专家')!
    const main = agents.find(a => a.isMain)!
    vi.spyOn(engine as any, 'runThreadTurn').mockImplementation(async (opts: any) => {
      opts.callbacks.onStart?.({} as any)
      const text = '我结合了 @结构专家 的建议。'
      const turn = { id: 't2', status: 'done', startedAt: 1, durationMs: 5, blocks: [{ kind: 'assistant_text', text }] }
      opts.callbacks.onUpdate(turn)
      opts.callbacks.onDone(turn, text)
      return { status: 'done', finalText: text, turn }
    })
    await (engine as any).runMainAssistantRoomTurn(main, { id: 'thread-main', agentId: main.id, scope: 'room', title: 'main', turns: [], lastRoomSeqDelivered: 0, updatedAt: '' }, 'prompt', 'disp', new AbortController(), true)
    const reply = listRoomItems(lib).filter(i => i.kind === 'agent').at(-1)!
    expect(reply.mentionAgentIds).toContain(member.id)
    await engine.close()
  })

  it('用户在主群 @ 子 Agent 的记录持久化到其记忆目录并进入长期记忆包', async () => {
    const engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
    await engine.upsertAgent({ name: '学习助手', specialty: '学习复盘' })
    const agents = listAgents(lib)
    const member = agents.find(a => a.name === '学习助手')!
    const spy = vi.spyOn(engine as any, 'runRoomMemberCard').mockResolvedValue({ status: 'done', finalText: '记住了', turn: { id: 't', status: 'done', startedAt: 1, blocks: [] } })
    await (engine as any).runUserTurnWorkflow(
      { target: 'room', text: `@学习助手 我定的长期方向是优先做底层产品思维训练，记住这个。`, mentionAgentIds: [member.id] },
      'room', agents, new AbortController(),
    )
    expect(spy).toHaveBeenCalledTimes(1)
    expect(getAgentMemoryBundle(lib, member.id)).toContain('优先做底层产品思维训练')

    const prompt = (engine as any).buildAgentEventPrompt({
      eventId: 'recording:x', type: 'recording.ready', title: 't', summary: 's', occurredAt: new Date().toISOString(), materialId: 'm-1',
    }, '')
    expect(prompt).toContain('tag_recording_areas')
    expect(prompt).toContain('invoke_agent')
    expect(prompt).toContain('propose_agent')
    expect(prompt).toContain('needs_user')
    expect(prompt).not.toContain('工作 / 学习 / 写作 / 生活')
    await engine.close()
  })
})

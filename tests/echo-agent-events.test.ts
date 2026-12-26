import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EchoTeamEngine } from '@electron/lib/echo/team/team-engine'
import { listRoomItems } from '@electron/lib/echo/team/team-storage'
import { respondNonInteractiveRequest } from '@electron/lib/echo/team/turn-runner'

describe('主群聊主动 Agent 事件（Q3=B）', () => {
  let lib: string
  beforeEach(() => { lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-ev-')) })
  afterEach(() => { vi.restoreAllMocks(); fs.rmSync(lib, { recursive: true, force: true }) })

  it('以 kind=event 卡片进入主群聊并依次唤起主助理回复；同 eventId 幂等不重复执行', async () => {
    const engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
    const prompts: string[] = []
    let concurrent = 0
    let maxConcurrent = 0
    vi.spyOn(engine as any, 'runMainAssistantRoomTurn').mockImplementation(async (_a: any, _t: any, prompt: string) => {
      concurrent++; maxConcurrent = Math.max(maxConcurrent, concurrent)
      prompts.push(prompt)
      await new Promise(r => setTimeout(r, 20))
      concurrent--
    })

    const a = await engine.emitAgentEvent({ eventId: 'recording:m1', type: 'recording.ready', title: '录音就绪 A', summary: '摘要A', occurredAt: new Date().toISOString(), materialId: 'm1' })
    const b = await engine.emitAgentEvent({ eventId: 'briefing:b1', type: 'briefing.poll.changed', title: '简报更新 B', summary: '变更1篇', occurredAt: new Date().toISOString(), batchId: 'b1', changeCount: 1 })
    expect(a.ok).toBe(true)
    expect(b.ok).toBe(true)
    const dup = await engine.emitAgentEvent({ eventId: 'recording:m1', type: 'recording.ready', title: '重复', summary: '重复', occurredAt: new Date().toISOString() })
    expect(dup.duplicate).toBe(true)

    await engine.waitForIdleEvents()
    const items = listRoomItems(lib)
    const eventCards = items.filter(i => i.kind === 'event')
    expect(eventCards).toHaveLength(2)
    expect(eventCards.every(i => i.eventStatus === 'done')).toBe(true)
    expect(items.some(i => i.kind === 'user')).toBe(false)
    expect(prompts).toHaveLength(2)
    expect(prompts[0]).toContain('echo_agent_event')
    expect(maxConcurrent).toBe(1)
    await engine.close()
  })

  it('无人值守事件轮立即拒绝审批、跳过提问，不进入挂起 broker', async () => {
    expect(respondNonInteractiveRequest('item/commandExecution/requestApproval', { command: 'rm -rf /' })).toEqual({ decision: 'decline' })
    expect(respondNonInteractiveRequest('item/permissions/requestApproval', {})).toEqual({ permissions: {}, scope: 'turn' })
    expect(respondNonInteractiveRequest('item/tool/requestUserInput', { questions: [{ id: 'q1', question: '选啥' }] })).toEqual({ answers: { q1: { answers: ['（主动事件自动处理：跳过追问）'] } } })
  })
})

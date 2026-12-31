import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('@electron/lib/credentials', () => ({
  getSearchApiKey: vi.fn(async () => ''),
  getAsrApiKey: vi.fn(async () => null),
}))

const runCodexTurnMock = vi.hoisted(() => vi.fn())
vi.mock('@electron/lib/echo/team/turn-runner', async importOriginal => {
  const actual = await importOriginal<typeof import('@electron/lib/echo/team/turn-runner')>()
  return { ...actual, runCodexTurn: (...args: unknown[]) => runCodexTurnMock(...args) }
})

import { EchoTeamEngine } from '@electron/lib/echo/team/team-engine'
import { listRoomItems, getTeamThread } from '@electron/lib/echo/team/team-storage'
import { MAIN_AGENT_ID, roomThreadIdFor } from '@electron/lib/echo/team/paths'
import { prepareEchoCodexHome, disableCodexNativeMemoriesInToml } from '@electron/lib/echo/team/codex-home'
import { buildAgentDeveloperInstructions } from '@electron/lib/echo/team/team-instructions'
import { getAgent } from '@electron/lib/echo/team/agent-store'
import { listAgents } from '@electron/lib/echo/team/agent-store'
import { addPendingOwnerFactCandidates, setOwnerFactStatus } from '@electron/lib/echo/owner-facts'
import { writeMaterialRecords, writeRecordingTranscript } from '@electron/lib/echo/recording-store'
import type { EchoTurn } from '@shared/echo'

function makeTurn(text = '已完成整理'): EchoTurn {
  return { id: 'turn-1', userMessage: 'u', startedAt: Date.now(), durationMs: 10, status: 'done', blocks: [{ kind: 'assistant_text', text }] }
}

describe('team-engine 事件卡回链、MCP structuredContent、thread.plan 修复与重跑入口', () => {
  let lib: string
  let prevScriptEnv: string | undefined
  const liveEngines: EchoTeamEngine[] = []
  const track = (e: EchoTeamEngine) => { liveEngines.push(e); return e }
  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-team-fixes-'))
    runCodexTurnMock.mockReset()
    prevScriptEnv = process.env.ECHO_MCP_SERVER_SCRIPT
    const dummyScript = path.join(lib, 'fake-mcp-server.js')
    fs.writeFileSync(dummyScript, '// dummy', 'utf8')
    process.env.ECHO_MCP_SERVER_SCRIPT = dummyScript
  })
  afterEach(async () => {
    for (const e of liveEngines.splice(0)) await e.close().catch(() => {})
    vi.restoreAllMocks()
    if (prevScriptEnv === undefined) delete process.env.ECHO_MCP_SERVER_SCRIPT
    else process.env.ECHO_MCP_SERVER_SCRIPT = prevScriptEnv
    try { fs.rmSync(lib, { recursive: true, force: true }) } catch { /* windows 句柄释放延迟忽略 */ }
  })

  it('save_event_card MCP 成功回传 structuredContent、回填事件卡与助手回复的 resultCardId，并透传 notifyOrganizedChanged', async () => {
    const libPath = lib
    writeMaterialRecords(libPath, [{
      id: 'rec-link-1', title: '回链测试录音', fileName: 'a.m4a', format: 'm4a', sizeBytes: 1, durationSec: 30,
      sourceType: 'pick', status: 'ready', provider: 'dashscope-filetrans', model: 'm', summary: '概要', tags: [], cardIds: [], createdAt: new Date().toISOString(),
    }])
    writeRecordingTranscript(libPath, {
      recordingId: 'rec-link-1', title: '回链测试录音', sourceType: 'pick', provider: 'dashscope-filetrans', model: 'm',
      durationSec: 30, createdAt: new Date().toISOString(),
      segments: [{ index: 1, startSec: 0, endSec: 10, speaker: '说话人1', text: '今天决定原型下周三前做完。' }],
    })

    const organizedEvents: Array<{ cardId?: string; recordingId?: string }> = []
    const engine = new EchoTeamEngine({ libraryPath: libPath, emit: () => {}, onOrganizedChanged: p => organizedEvents.push(p) })
    vi.spyOn(engine as any, 'getClientHolder').mockResolvedValue({ client: {}, runningCount: 0, lastUsedAt: Date.now(), skillRoot: '', serverHandlers: new Map() })
    runCodexTurnMock.mockImplementation(async (args: any) => {
      const ctx = { token: 't', role: 'main', agentId: 'main-assistant', threadKey: args.thread.id, scopeKey: 'room', rootTurnId: 'r', disabledTools: [] }
      const gt = await (engine as any).handleMcpCall(ctx, 'get_transcript', { recording_id: 'rec-link-1' })
      expect(gt.structuredContent).toBeTruthy()
      expect(gt.structuredContent.coverage).toBeTruthy()
      const sr = await (engine as any).handleMcpCall(ctx, 'save_event_card', {
        category: 'event', recording_id: 'rec-link-1', title: '原型排期卡', summary: '周三前出原型',
        quote_refs: [{ quote: '今天决定原型下周三前做完', startSec: 1 }],
        topics: [{ title: '原型', status: 'in_progress', todos: [{ text: '做原型', due: '下周三' }] }],
      })
      expect(sr.isError).toBeFalsy()
      expect(sr.structuredContent).toBeTruthy()
      return { turn: makeTurn('已整理好了'), externalThreadId: 'ext-1', finalText: '已整理好了，详情见卡片', plan: undefined, status: 'done' }
    })

    await engine.emitAgentEvent({
      eventId: 'recording:rec-link-1:rerun:123', type: 'recording.ready', title: '重新解析：《回链测试录音》', summary: '概要',
      occurredAt: new Date().toISOString(), materialId: 'rec-link-1',
    })
    await engine.waitForIdleEvents()

    const items = listRoomItems(libPath)
    const evItem = items.find(i => i.kind === 'event')!
    const agentItem = items.find(i => i.kind === 'agent')!
    const cardId = organizedEvents.find(e => e.cardId)?.cardId!
    expect(cardId).toBeTruthy()
    expect(evItem.eventStatus).toBe('done')
    expect(evItem.resultCardId).toBe(cardId)
    expect(evItem.event?.resultCardId).toBe(cardId)
    expect(agentItem.resultCardId).toBe(cardId)
    expect(organizedEvents.some(e => e.cardId === cardId && e.recordingId === 'rec-link-1')).toBe(true)

    // 持久化到 main-items.json
    const rawFile = JSON.parse(fs.readFileSync(path.join(libPath, '点亮灯火', 'rooms', 'main-items.json'), 'utf8')) as any[]
    expect(rawFile.find(i => i.id === evItem.id).resultCardId).toBe(cardId)
    await engine.close()
  })

  it('threadRecord.plan 正确赋 res.plan，无新 plan 时不覆盖已有值', async () => {
    const engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
    const thread = getTeamThread(lib, roomThreadIdFor(MAIN_AGENT_ID), { agentId: MAIN_AGENT_ID, scope: 'room', title: '主助理群聊' })
    vi.spyOn(engine as any, 'getClientHolder').mockResolvedValue({ client: {}, runningCount: 0, lastUsedAt: Date.now(), skillRoot: '', serverHandlers: new Map() })

    const plan = { items: [{ id: 's1', text: '第一步核对原话', status: 'in_progress' }], updatedAt: 999 }
    runCodexTurnMock.mockImplementationOnce(async (args: any) => {
      args.onUpdate({ ...makeTurn('中途'), status: 'running' }, args.thread)
      return { turn: makeTurn('完成'), externalThreadId: 'ext-plan', finalText: '完成', plan, status: 'done' }
    })
    await (engine as any).runThreadTurn({
      threadRecord: thread, agent: getAgent(lib, MAIN_AGENT_ID) || (await engine.getSnapshot()).agents[0],
      scopeKey: 'room', displayText: '测试计划', promptText: '测试计划',
      callbacks: { onUpdate: () => {} },
    })
    expect(getTeamThread(lib, thread.id).plan?.items?.[0]?.text).toBe('第一步核对原话')

    runCodexTurnMock.mockImplementationOnce(async () => ({ turn: makeTurn('完成2'), externalThreadId: 'ext-plan', finalText: '完成2', plan: undefined, status: 'done' }))
    await (engine as any).runThreadTurn({
      threadRecord: thread, agent: getAgent(lib, MAIN_AGENT_ID) || (await engine.getSnapshot()).agents[0],
      scopeKey: 'room', displayText: '无计划轮', promptText: '无计划轮',
      callbacks: { onUpdate: () => {} },
    })
    expect(getTeamThread(lib, thread.id).plan?.items?.[0]?.text).toBe('第一步核对原话')
    await engine.close()
  })

  it('organizeMaterialRerun 复用已有转写生成唯一 eventId 的新事件项，不被 agentEventAt 或旧 eventId 去重吞掉', async () => {
    writeMaterialRecords(lib, [{
      id: 'rec-rerun-1', title: '旧录音', fileName: 'a.m4a', format: 'm4a', sizeBytes: 1, durationSec: 10,
      sourceType: 'pick', status: 'ready', provider: 'dashscope-filetrans', model: 'm', summary: '旧概要', tags: [], cardIds: [], createdAt: new Date().toISOString(),
      agentEventAt: '2026-12-31T00:57:00.000Z',
    }])
    writeRecordingTranscript(lib, {
      recordingId: 'rec-rerun-1', title: '旧录音', sourceType: 'pick', provider: 'dashscope-filetrans', model: 'm',
      durationSec: 10, createdAt: new Date().toISOString(), segments: [{ index: 1, startSec: 0, endSec: 5, text: '旧录音原话' }],
    })
    const engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
    const seenPrompts: string[] = []
    vi.spyOn(engine as any, 'runMainAssistantRoomTurn').mockImplementation(async (_a: any, _t: any, prompt: string) => {
      seenPrompts.push(prompt)
      return { status: 'done', finalText: 'ok', turn: makeTurn('ok') }
    })
    // 预先放入一条已完成同 eventId 的旧事件卡
    await engine.emitAgentEvent({ eventId: 'recording:rec-rerun-1', type: 'recording.ready', title: '录音转写就绪：《旧录音》', summary: '旧概要', occurredAt: new Date().toISOString(), materialId: 'rec-rerun-1' })
    await engine.waitForIdleEvents()

    const r = await engine.organizeMaterialRerun('rec-rerun-1')
    expect(r.ok).toBe(true)
    await engine.waitForIdleEvents()
    const evItems = listRoomItems(lib).filter(i => i.kind === 'event')
    expect(evItems.length).toBe(2)
    const rerunItem = evItems[evItems.length - 1]
    expect(rerunItem.event?.eventId).toMatch(/^recording:rec-rerun-1:rerun:/)
    expect(rerunItem.event?.title).toBe('重新解析：《旧录音》')
    expect(rerunItem.eventStatus).toBe('done')
    expect(seenPrompts.length).toBe(2)
    expect(seenPrompts[1]).toContain('<recording_transcript material_id="rec-rerun-1">')
    await engine.close()
  })
})

describe('Codex 原生 memories 关闭 与 老板已确认事实注入', () => {
  let dir: string
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-codex-home-')) })
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

  it('disableCodexNativeMemoriesInToml 强制 memories/generate_memories/use_memories=false 且不破坏其他节', () => {
    const src = [
      'model = "k3.2-flash"',
      '',
      '[features]',
      'memories = true',
      'unified_exec = false',
      '',
      '[memories]',
      'generate_memories = true',
      'use_memories = true',
      '',
      '[mcp_servers.foo]',
      'memories = "keep-this-string"',
      'command = "node"',
    ].join('\n')
    const out = disableCodexNativeMemoriesInToml(src)
    expect(out).toContain('model = "k3.2-flash"')
    expect(out).toContain('unified_exec = false')
    expect(out).toContain('memories = "keep-this-string"')
    const sec = (name: string) => {
      const parts = out.split(/^\[/m)
      return parts.find(p => p.startsWith(name + ']')) || ''
    }
    expect(sec('features')).toContain('memories = false')
    expect(sec('features')).not.toContain('memories = true')
    expect(sec('memories')).toContain('generate_memories = false')
    expect(sec('memories')).toContain('use_memories = false')
    expect(sec('memories')).not.toContain('= true')

    // 空/缺节输入也会补齐
    const emptyOut = disableCodexNativeMemoriesInToml('model = "abc"\n')
    expect(emptyOut).toContain('[features]')
    expect(emptyOut).toContain('memories = false')
    expect(emptyOut).toContain('[memories]')
    expect(emptyOut).toContain('generate_memories = false')
  })

  it('prepareEchoCodexHome 对已有 config.toml 也会幂等关闭原生 memories', () => {
    const srcHome = path.join(dir, 'src-home')
    const dstHome = path.join(dir, 'echo-home')
    fs.mkdirSync(srcHome, { recursive: true })
    fs.writeFileSync(path.join(srcHome, 'config.toml'), '[features]\nmemories = true\n[memories]\ngenerate_memories = true\nuse_memories = true\n[model_providers.x]\nname = "x"\n', 'utf8')
    prepareEchoCodexHome({ codexHome: dstHome, sourceHome: srcHome })
    prepareEchoCodexHome({ codexHome: dstHome, sourceHome: srcHome })
    const written = fs.readFileSync(path.join(dstHome, 'config.toml'), 'utf8')
    expect(written).toContain('name = "x"')
    expect(written).not.toMatch(/memories\s*=\s*true/)
    expect(written).not.toMatch(/generate_memories\s*=\s*true/)
    expect(written).not.toMatch(/use_memories\s*=\s*true/)
  })

  it('buildAgentDeveloperInstructions 只注入 confirmed 老板事实，无已确认事实时不输出空标题', () => {
    const lib = path.join(dir, 'lib')
    fs.mkdirSync(lib, { recursive: true })
    const { added } = addPendingOwnerFactCandidates(lib, 'rec-1', [
      { topicKey: 'identity.role', category: 'identity', fact: '老板负责 AI 录音产品线', evidenceQuote: '我负责录音产品', startSec: 5 },
      { topicKey: 'pref.tea', category: 'preference', fact: '老板喜欢喝乌龙', evidenceQuote: '我喝乌龙', startSec: 30 },
    ])
    setOwnerFactStatus(lib, added[0].id, 'confirmed')
    const agents = listAgents(lib)
    const main = agents.find(a => a.isMain) || agents[0]
    const dev = buildAgentDeveloperInstructions(lib, main, { scope: 'room', allAgents: agents })
    expect(dev).toContain('# 关于老板的已确认事实')
    expect(dev).toContain('老板负责 AI 录音产品线')
    expect(dev).not.toContain('老板喜欢喝乌龙')
    // pending 不等于 Agent 私有记忆
    expect(dev).not.toContain('pref.tea')

    const devClean = buildAgentDeveloperInstructions(path.join(dir, 'empty-lib'), main, { scope: 'room', allAgents: agents })
    expect(devClean).not.toContain('# 关于老板的已确认事实')
  })
})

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
import { upsertAgent } from '@electron/lib/echo/team/agent-store'
import { writeMaterialRecords, writeRecordingTranscript } from '@electron/lib/echo/recording-store'
import { upsertPeople, setSpeakerDisplayName } from '../electron/lib/echo/people-store'
import { listSkills } from '../electron/lib/echo/skills'
import { BUILTIN_SKILL_FILES } from '../electron/lib/echo/builtin-skills'
import type { EchoTurn } from '@shared/echo'

describe('录音 guide 与每轮人名词表/说话人映射注入', () => {
  let lib: string
  let engine: EchoTeamEngine
  let prevScriptEnv: string | undefined

  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-people-prompt-'))
    engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
    runCodexTurnMock.mockReset()
  })
  afterEach(async () => {
    await engine.close().catch(() => {})
    if (prevScriptEnv === undefined) delete process.env.ECHO_MCP_SERVER_SCRIPT
    else process.env.ECHO_MCP_SERVER_SCRIPT = prevScriptEnv
    prevScriptEnv = undefined
    fs.rmSync(lib, { recursive: true, force: true })
  })

  it('录音 guide：去掉身份推断独白/说话人4示例/音近待核括号指令，改为内部消歧 + people_glossary + 禁说话人N', () => {
    const prompt = (engine as any).buildAgentEventPrompt({
      eventId: 'recording:m1', type: 'recording.ready', title: '录音就绪', summary: 's',
      occurredAt: new Date().toISOString(), materialId: 'm1',
    }, '')
    for (const bad of [
      '说话人4 持有录音豆', '说话人4（从录音豆', '说话人4', '承接说话人4', '音近字待核', '音译，具体名称待确认',
      '编号只在首次辨认时用', '很可能就是你',
    ]) {
      expect(prompt).not.toContain(bad)
    }
    for (const kw of [
      '内部', '绝不把身份推断过程', '<people_glossary>', '<speaker_map>',
      '说话人N', 'speaker N', '待核', '音译', '不在气泡里重复堆', '已整理成事件卡', '不设字数上限或下限', '不解释怎么猜出来的',
      '仅当前这一条录音', '不得外推', '老板本人', 'todo.owner', 'quote_refs', 'evidenceQuote', '原话',
    ]) {
      expect(prompt, kw).toContain(kw)
    }
  })

  it('ingest-recording 内置技能正文同步人名与称呼纪律（手动 load_skill 路径一致），含老板本人与 quote 原文保护', () => {
    const raw = BUILTIN_SKILL_FILES.find(s => s.name === 'ingest-recording')!.content
    expect(raw).toContain('说话人N')
    expect(raw).toContain('<people_glossary>')
    expect(raw).toContain('<speaker_map>')
    expect(raw).toContain('内部完成')
    expect(raw).toContain('括号补丁')
    expect(raw).toContain('绝不替换人名')
    expect(raw).toContain('仅当前录音有效')
    const skill = listSkills(lib).find(s => s.name === 'ingest-recording')!
    expect(skill.content).toContain('人名与称呼干净正文')
  })

  it('每轮 turn/start promptText 前缀注入 <people_glossary> 与当前录音 <speaker_map>，空词表不注入空块且不重复', async () => {
    writeMaterialRecords(lib, [{
      id: 'm1', title: '长聊', fileName: 'a.m4a', format: 'm4a', sizeBytes: 10, durationSec: 60,
      sourceType: 'pick', status: 'ready', provider: 'p', model: 'm', summary: '', tags: [], cardIds: [], createdAt: new Date().toISOString(),
    }])
    writeRecordingTranscript(lib, {
      recordingId: 'm1', title: '长聊', sourceType: 'pick', provider: 'p', model: 'm', durationSec: 60, createdAt: new Date().toISOString(),
      segments: [{ index: 1, startSec: 0, endSec: 5, speaker: '说话人4', text: '今天我们把五种卡片方案定了。' }],
    })

    const captured: string[] = []
    runCodexTurnMock.mockImplementation(async (args: any) => {
      captured.push(String(args.promptText))
      const turn: EchoTurn = { id: `turn-${captured.length}`, userMessage: args.displayText, startedAt: Date.now(), status: 'done', blocks: [{ kind: 'assistant_text', text: '摘要回复' }] }
      return { turn, externalThreadId: 'ext-1', finalText: '摘要回复', plan: undefined, status: 'done' }
    })
    vi.spyOn((engine as any).bridge, 'start').mockResolvedValue(undefined)
    vi.spyOn(engine as any, 'getClientHolder').mockResolvedValue({ client: {}, runningCount: 0, lastUsedAt: Date.now(), skillRoot: '', serverHandlers: new Map() })
    prevScriptEnv = process.env.ECHO_MCP_SERVER_SCRIPT
    process.env.ECHO_MCP_SERVER_SCRIPT = path.join(lib, 'fake-mcp.js')
    fs.writeFileSync(process.env.ECHO_MCP_SERVER_SCRIPT, '// dummy', 'utf8')

    // 空词表、无映射：不注入空块
    await engine.emitAgentEvent({
      eventId: 'recording:m1:empty', type: 'recording.ready', title: '录音转写就绪：《长聊》', summary: '',
      occurredAt: new Date().toISOString(), materialId: 'm1',
    })
    await engine.waitForIdleEvents()
    expect(captured).toHaveLength(1)
    expect(captured[0]).not.toContain('</people_glossary>')
    expect(captured[0]).not.toContain('</speaker_map>')

    // 写入词表与说话人映射后重跑同一录音：前缀 + event blocks 合计恰好各出现一次真实标签块
    upsertPeople(lib, [{ name: '洛柯', aliases: ['罗柯'] }])
    setSpeakerDisplayName(lib, 'm1', '说话人4', '我')
    await engine.organizeMaterialRerun('m1')
    await engine.waitForIdleEvents()
    expect(captured).toHaveLength(2)
    expect(captured[1].split('<people_glossary>\n').length - 1).toBe(1)
    expect(captured[1].split('<speaker_map material_id="m1">\n').length - 1).toBe(1)
    expect(captured[1]).toContain('洛柯（易误识为：罗柯）')
    expect(captured[1]).toContain('说话人4 → 老板本人（摘要中自然用「你」指代，无需解释推断依据）')

    // 普通追问轮（用户在主群直接提问并挂载录音）：在 runThreadTurn 层前缀同样带最新 glossary 与 speakerMap
    captured.length = 0
    const { getTeamThread } = await import('../electron/lib/echo/team/team-storage')
    const { MAIN_AGENT_ID, MAIN_ROOM_KEY, roomThreadIdFor } = await import('../electron/lib/echo/team/paths')
    const mainAgent = (await import('../electron/lib/echo/team/agent-store')).listAgents(lib).find(a => a.isMain)!
    const thread = getTeamThread(lib, roomThreadIdFor(MAIN_AGENT_ID), { agentId: MAIN_AGENT_ID, scope: 'room', title: '主助理群聊线程' })
    upsertPeople(lib, [{ name: '方笛' }])
    await (engine as any).runThreadTurn({
      threadRecord: thread,
      agent: mainAgent,
      scopeKey: MAIN_ROOM_KEY,
      displayText: '追问一下',
      promptText: '用户问：刚才录音谁拍板的？',
      materialId: 'm1',
      callbacks: { onUpdate: () => {} },
      nonInteractive: true,
    })
    expect(captured).toHaveLength(1)
    expect(captured[0]).toContain('<people_glossary>')
    expect(captured[0]).toContain('方笛')
    expect(captured[0]).toContain('<speaker_map material_id="m1">')
    delete process.env.ECHO_MCP_SERVER_SCRIPT
  })
})

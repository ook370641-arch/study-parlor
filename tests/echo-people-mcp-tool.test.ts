import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('@electron/lib/credentials', () => ({
  getSearchApiKey: vi.fn(async () => ''),
  getAsrApiKey: vi.fn(async () => null),
}))

import { EchoTeamEngine } from '@electron/lib/echo/team/team-engine'
import { executeEchoTool } from '@electron/lib/echo/tools'
import { toolsForRole, getTeamEchoToolDescriptors, ECHO_MCP_BASE_TOOLS } from '../src/lib/echo-tool-catalog'
import { ensureEchoWorkspace, getEchoDir, writeJsonAtomic } from '../electron/lib/echo/storage'
import { writeRecordingTranscript, writeMaterialRecords } from '../electron/lib/echo/recording-store'
import { upsertPeople, setSpeakerDisplayName, getSpeakerMap, listPeople } from '../electron/lib/echo/people-store'
import { getTeamThread } from '../electron/lib/echo/team/team-storage'
import { getTeamThreadPath } from '../electron/lib/echo/team/paths'
import type { EchoEventCard, EchoTodo } from '@shared/echo'

function parseResText(r: { content: Array<{ text: string }> }) {
  return JSON.parse(r.content[0].text)
}

describe('update_people_glossary MCP 工具、save_event_card 防退化归一与改名持久稳定', () => {
  let lib: string
  let engine: EchoTeamEngine
  let organizedPayloads: Array<{ cardId?: string; recordingId?: string }>
  const ctx = { token: 't', role: 'main', agentId: 'main-assistant', threadKey: 'room-main-assistant', scopeKey: 'room', rootTurnId: 'r', disabledTools: [] as string[] }

  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-mcp-people-'))
    ensureEchoWorkspace(lib)
    organizedPayloads = []
    engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {}, onOrganizedChanged: p => organizedPayloads.push(p) })

    writeMaterialRecords(lib, [{
      id: 'm1', title: '录音', fileName: 'a.m4a', format: 'm4a', sizeBytes: 10, durationSec: 60,
      sourceType: 'pick', status: 'ready', provider: 'p', model: 'm', summary: '', tags: [], cardIds: ['card-1'], createdAt: new Date().toISOString(),
    }])
    writeRecordingTranscript(lib, {
      recordingId: 'm1', title: '录音', sourceType: 'pick', provider: 'p', model: 'm', durationSec: 60, createdAt: new Date().toISOString(),
      segments: [{ index: 1, startSec: 0, endSec: 10, speaker: '说话人4', text: '邦迪说原型下周三前交付，我个人倾向简洁。' }],
    })
    const card: EchoEventCard = {
      id: 'card-1', recordingId: 'm1', title: 'Harver 的方案', summary: 'Harver 讲解', category: 'event', createdAt: new Date().toISOString(),
      brief: { oneLiner: 'Harver 提议', keyPoints: ['Harver 要点'] },
      topics: [{ title: '话题一', startSec: 0, endSec: 20, conclusions: ['Harver 结论'], todos: [{ text: 'Harver 交稿', owner: 'Harver' }] }],
      todos: [{ text: 'Harver 交稿', owner: 'Harver' }],
      quoteRefs: [{ quote: '邦迪说原型下周三前交付', startSec: 1 }],
    }
    writeJsonAtomic(path.join(getEchoDir(lib), 'cards', 'card-1.json'), card)
    writeJsonAtomic(path.join(getEchoDir(lib), 'cards', 'card-1.md'), '# 旧 md Harver\n')
    writeJsonAtomic(path.join(getEchoDir(lib), 'todos.json'), [
      { id: 'td1', text: 'Harver 交稿', done: true, owner: 'Harver', created_at: '2026-12-01T00:00:00.000Z', card_id: 'card-1', source_recording_id: 'm1' },
    ])
    writeJsonAtomic(path.join(getEchoDir(lib), 'rooms', 'main-items.json'), [{
      id: 'b1', seq: 1, createdAt: Date.now(), kind: 'agent', authorId: 'main-assistant', authorName: '主助理',
      text: 'Harver 讲了要点', status: 'done', resultCardId: 'card-1',
      childTurn: {
        id: 't1', userMessage: '', startedAt: Date.now(), status: 'done',
        blocks: [
          { kind: 'assistant_text', text: 'Harver 讲了要点' },
          { kind: 'tool_group', id: 'tg', items: [{ callId: 'c1', name: 'save_event_card', label: '存卡', risk: 'write-own', phase: 'done', args: { recording_id: 'm1', title: 'Harver' }, startedAt: Date.now() }] },
        ],
      },
    }])
    writeJsonAtomic(getTeamThreadPath(lib, 'room-main-assistant'), {
      id: 'room-main-assistant', agentId: 'main-assistant', scope: 'room', title: '主助理群聊线程', lastRoomSeqDelivered: 0,
      history: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      turns: [{ id: 't1', userMessage: '', startedAt: Date.now(), status: 'done', blocks: [{ kind: 'assistant_text', text: 'Harver 讲了要点' }] }],
    })
  })

  afterEach(async () => {
    await engine.close().catch(() => {})
    fs.rmSync(lib, { recursive: true, force: true })
  })

  it('工具目录：ECHO_MCP_BASE_TOOLS 含 update_people_glossary，toolsForRole 双角色可用、停用即过滤、标签与 write-own 标记正确', () => {
    const def = ECHO_MCP_BASE_TOOLS.find(t => t.name === 'update_people_glossary')!
    expect(def).toBeTruthy()
    expect(def.inputSchema.required).toEqual([])
    const props = def.inputSchema.properties as Record<string, any>
    for (const k of ['action', 'from', 'to', 'name', 'aliases', 'note', 'remember_alias', 'material_id', 'card_id', 'names']) expect(props[k]).toBeTruthy()
    expect(props.action.enum).toEqual(['rename', 'upsert', 'remove'])
    expect(def.description).toContain('reference_from_local_history')
    expect(def.description).toContain('save_memory_note')
    expect(def.description).toContain('quoteRefs')
    expect(def.description).toContain('老板的技术合伙人')

    expect(toolsForRole('main').some(t => t.name === 'update_people_glossary')).toBe(true)
    expect(toolsForRole('member').some(t => t.name === 'update_people_glossary')).toBe(true)
    expect(toolsForRole('main', ['update_people_glossary']).some(t => t.name === 'update_people_glossary')).toBe(false)
    expect(toolsForRole('member', ['update_people_glossary']).some(t => t.name === 'update_people_glossary')).toBe(false)

    const desc = getTeamEchoToolDescriptors().find(d => d.name === 'update_people_glossary')!
    expect(desc.label).toBe('修正人名与说话人身份')
    expect(desc.risk).toBe('write-own')
  })

  it('handleMcpCall rename：更新卡片 .json+.md、todos(done 保留)、引擎内存 room item 与 childTurn、线程，广播 organized-changed，原话不变，后续 flush/saveTeamThread 不回退', async () => {
    const ctxObj = { ...ctx, disabledTools: [] }
    const r = await (engine as any).handleMcpCall(ctxObj, 'update_people_glossary', {
      action: 'rename', from: 'Harver', to: '哈珀', note: '老板的技术合伙人', material_id: 'm1', card_id: 'card-1',
    })
    const body = parseResText(r)
    expect(body.ok).toBe(true)
    expect(body.cardUpdated).toBe(true)
    expect(body.replacedCount).toBeGreaterThan(0)
    expect(organizedPayloads).toContainEqual({ cardId: 'card-1', recordingId: 'm1' })

    const cardJson: EchoEventCard = JSON.parse(fs.readFileSync(path.join(getEchoDir(lib), 'cards', 'card-1.json'), 'utf8'))
    const cardMd = fs.readFileSync(path.join(getEchoDir(lib), 'cards', 'card-1.md'), 'utf8')
    expect(cardJson.title).toBe('哈珀 的方案')
    expect(cardMd).toContain('哈珀 的方案')
    expect(cardMd).not.toContain('旧 md')
    expect(cardJson.quoteRefs![0].quote).toBe('邦迪说原型下周三前交付')
    expect(cardJson.topics![0].todos![0].text).toBe('哈珀 交稿')
    const todos: EchoTodo[] = JSON.parse(fs.readFileSync(path.join(getEchoDir(lib), 'todos.json'), 'utf8'))
    expect(todos[0]).toMatchObject({ id: 'td1', done: true, text: '哈珀 交稿', owner: '哈珀' })

    // 引擎内存缓存与 childTurn assistant_text 同步更新、工具 args 不动
    const snap = await engine.getSnapshot()
    const roomItem = snap.roomItems.find(i => i.id === 'b1')!
    expect(roomItem.text).toBe('哈珀 讲了要点')
    expect((roomItem.childTurn!.blocks[0] as any).text).toBe('哈珀 讲了要点')
    expect((roomItem.childTurn!.blocks[1] as any).items[0].args.title).toBe('Harver')

    // 关系备注写进词表，之后触发 flushPersistNow 与 saveTeamThread 不回退改名文本
    expect(listPeople(lib).find(p => p.name === '哈珀')?.note).toBe('老板的技术合伙人')
    ;(engine as any).flushPersistNow()
    const freshThread = getTeamThread(lib, 'room-main-assistant')
    ;(engine as any).saveTeamThread(lib, freshThread)
    const snapAfterFlush = await engine.getSnapshot()
    expect(snapAfterFlush.roomItems.find(i => i.id === 'b1')!.text).toBe('哈珀 讲了要点')
    const threadDisk = JSON.parse(fs.readFileSync(getTeamThreadPath(lib, 'room-main-assistant'), 'utf8'))
    expect(threadDisk.turns[0].blocks[0].text).toBe('哈珀 讲了要点')
  })

  it('handleMcpCall rename/upsert/remove 分支参数推断、说话人标签映射与错误/停用/非交互拒绝', async () => {
    const baseCtx = { ...ctx, disabledTools: [] }
    // action 省略时按 from+to 推断 rename；说话人标签写 speakerMap 不写全局 aliases
    const rRename = await (engine as any).handleMcpCall(baseCtx, 'update_people_glossary', { from: '说话人4', to: '我', material_id: 'm1', card_id: 'card-1' })
    expect(parseResText(rRename).ok).toBe(true)
    expect(getSpeakerMap(lib, 'm1')['说话人4']).toBe('我')
    expect(listPeople(lib).find(p => p.name === '我')?.aliases || []).not.toContain('说话人4')

    // upsert 与自动推断
    const rUp = await (engine as any).handleMcpCall(baseCtx, 'update_people_glossary', { name: '方笛', aliases: ['方迪'], note: '老板的技术合伙人' })
    const upBody = parseResText(rUp)
    expect(upBody.ok).toBe(true)
    expect(upBody.people[0].name).toBe('方笛')

    // remove 别名与 name 单值兼容
    const rRem = await (engine as any).handleMcpCall(baseCtx, 'update_people_glossary', { action: 'remove', names: ['方迪'] })
    expect(parseResText(rRem).ok).toBe(true)
    expect(listPeople(lib).find(p => p.name === '方笛')?.aliases || []).not.toContain('方迪')
    await (engine as any).handleMcpCall(baseCtx, 'update_people_glossary', { names: ['方笛'] })
    expect(listPeople(lib).some(p => p.name === '方笛')).toBe(false)

    // upsert entries 批量兼容（schema 已声明 entries，action 省略也能推断 upsert）
    const defProps = ECHO_MCP_BASE_TOOLS.find(t => t.name === 'update_people_glossary')!.inputSchema.properties as Record<string, any>
    expect(defProps.entries.items.required).toEqual(['name'])
    const rBatch = await (engine as any).handleMcpCall(baseCtx, 'update_people_glossary', {
      entries: [
        { name: '明叔', aliases: ['明书'], note: '老板的投资人' },
        { name: '方笛', aliases: ['方迪'], note: '老板的技术合伙人' },
        { name: '   ', aliases: ['无效'] },
      ],
    })
    const batchBody = parseResText(rBatch)
    expect(batchBody.ok).toBe(true)
    expect(batchBody.message).toBe('已记住 2 个人名/别名')
    expect(listPeople(lib).some(p => p.name === '明叔' && p.aliases?.includes('明书'))).toBe(true)
    expect(listPeople(lib).some(p => p.name === '方笛' && p.note === '老板的技术合伙人')).toBe(true)
    const rEmptyBatch = await (engine as any).handleMcpCall(baseCtx, 'update_people_glossary', { entries: [{ name: ' ' }] })
    expect(rEmptyBatch.isError).toBe(true)

    // 参数错误返回 ok:false / isError:true 不抛异常
    const e1 = await (engine as any).handleMcpCall(baseCtx, 'update_people_glossary', { action: 'rename', from: 'a' })
    expect(e1.isError).toBe(true)
    expect(parseResText(e1).ok).toBe(false)
    expect((await (engine as any).handleMcpCall(baseCtx, 'update_people_glossary', { action: 'upsert' })).isError).toBe(true)
    expect((await (engine as any).handleMcpCall(baseCtx, 'update_people_glossary', { action: 'remove' })).isError).toBe(true)
    expect((await (engine as any).handleMcpCall(baseCtx, 'update_people_glossary', {})).isError).toBe(true)

    // 停用拒绝
    const rDis = await (engine as any).handleMcpCall({ ...baseCtx, disabledTools: ['update_people_glossary'] }, 'update_people_glossary', { name: 'x' })
    expect(rDis.isError).toBe(true)
    expect(rDis.content[0].text).toContain('已被停用')

    // 非交互轮拒绝
    ;(engine as any).nonInteractiveThreadIds.add('room-main-assistant')
    const rNon = await (engine as any).handleMcpCall(baseCtx, 'update_people_glossary', { name: '方笛' })
    expect(rNon.isError).toBe(true)
    expect(rNon.content[0].text).toContain('仅在用户对话轮使用')
    ;(engine as any).nonInteractiveThreadIds.delete('room-main-assistant')
  })

  it('save_event_card 落盘前防退化归一：展示字段与 .md/todos 统一为规范名，quoteRefs 与 transcript.json 原文字节不变且校验通过', async () => {
    upsertPeople(lib, [{ name: '方笛', aliases: ['邦迪'] }])
    setSpeakerDisplayName(lib, 'm1', '说话人4', '我')
    const transcriptPath = path.join(getEchoDir(lib), 'recordings', 'm1', 'transcript.json')
    const tBefore = fs.readFileSync(transcriptPath)

    const r = await executeEchoTool({
      id: 'sv1', name: 'save_event_card',
      args: {
        category: 'event', recording_id: 'm1',
        title: '说话人4 与邦迪的方案讨论', summary: '邦迪 讲解方案',
        brief: { oneLiner: '说话人4 拍板', keyPoints: ['邦迪 提出原型下周三交付'] },
        topics: [{ title: '邦迪 话题', startSec: 0, endSec: 10, conclusions: ['说话人4 支持'], todos: [{ text: '邦迪 出稿', owner: '邦迪' }] }],
        quote_refs: [{ quote: '邦迪说原型下周三前交付，我个人倾向简洁。', startSec: 1 }],
      },
    }, { libraryPath: lib })
    expect(r.isError).toBe(false)

    const card: EchoEventCard = JSON.parse(fs.readFileSync(path.join(getEchoDir(lib), 'cards', `${r.structured && (r.structured as any).id}.json`), 'utf8'))
    expect(card.title).toBe('老板 与方笛的方案讨论')
    expect(card.brief!.oneLiner).toBe('老板 拍板')
    expect(card.brief!.keyPoints[0]).toBe('方笛 提出原型下周三交付')
    expect(card.topics![0].title).toBe('方笛 话题')
    expect(card.topics![0].todos![0]).toMatchObject({ text: '方笛 出稿', owner: '方笛' })
    // quoteRefs 原文保留「邦迪」且字节一致
    expect(card.quoteRefs![0].quote).toBe('邦迪说原型下周三前交付，我个人倾向简洁。')
    expect(fs.readFileSync(transcriptPath).equals(tBefore)).toBe(true)

    const md = fs.readFileSync(path.join(getEchoDir(lib), 'cards', `${card.id}.md`), 'utf8')
    expect(md).toContain('# 老板 与方笛的方案讨论')
    expect(md).toContain('- 待办：方笛 出稿')
    expect(md).toContain('> 邦迪说原型下周三前交付，我个人倾向简洁。')

    const todos: EchoTodo[] = JSON.parse(fs.readFileSync(path.join(getEchoDir(lib), 'todos.json'), 'utf8'))
    const cardTodos = todos.filter(t => t.card_id === card.id)
    expect(cardTodos.length).toBe(1)
    expect(cardTodos[0].text).toBe('方笛 出稿')
  })
})

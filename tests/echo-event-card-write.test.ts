import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('@electron/lib/credentials', () => ({
  getSearchApiKey: vi.fn(async () => ''),
  getAsrApiKey: vi.fn(async () => null),
}))

import { executeEchoTool } from '@electron/lib/echo/tools'
import { getEchoToolDescriptors } from '@electron/lib/echo/tool-defs'
import { ECHO_MCP_BASE_TOOLS } from '@electron/lib/echo/team/mcp/tools-defs'
import { ensureEchoWorkspace, getEchoDir } from '@electron/lib/echo/storage'
import { writeMaterialRecords, writeRecordingTranscript, readMaterialRecords } from '@electron/lib/echo/recording-store'
import { listOwnerFacts } from '@electron/lib/echo/owner-facts'
import type { EchoEventCard, EchoTodo, TranscriptSegment } from '@shared/echo'

const MID = 'rec-card-001'

describe('save_event_card 一处主写、原子副作用与引文护栏', () => {
  let lib: string
  let segments: TranscriptSegment[]

  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-card-write-'))
    ensureEchoWorkspace(lib)
    segments = [
      { index: 1, startSec: 0, endSec: 6, speaker: '说话人1', text: '我们决定先把原型在下周三之前做出来。' },
      { index: 2, startSec: 6, endSec: 12, speaker: '说话人2', text: '预算这块先按五万走，超了再开会。' },
      { index: 3, startSec: 12, endSec: 20, speaker: '说话人1', text: '我习惯晚上十一点之后不看工作消息。' },
    ]
    writeMaterialRecords(lib, [{
      id: MID, title: '产品讨论', fileName: 'a.m4a', format: 'm4a', sizeBytes: 100, durationSec: 20,
      sourceType: 'pick', status: 'ready', provider: 'dashscope-filetrans', model: 'm', tags: [], cardIds: [], createdAt: new Date().toISOString(),
    }])
    writeRecordingTranscript(lib, {
      recordingId: MID, title: '产品讨论', sourceType: 'pick', provider: 'dashscope-filetrans', model: 'm',
      durationSec: 20, createdAt: new Date().toISOString(), segments,
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    fs.rmSync(lib, { recursive: true, force: true })
  })

  it('brief 与 memory_candidates 在 MCP schema 中声明且无 maxLength 字数上限', () => {
    const props = ECHO_MCP_BASE_TOOLS.find(t => t.name === 'save_event_card')!.inputSchema.properties as Record<string, any>
    expect(props.brief).toBeTruthy()
    expect(props.brief.properties).toHaveProperty('oneLiner')
    expect(props.brief.properties).toHaveProperty('keyPoints')
    expect(props.brief.properties).toHaveProperty('decisionsNeeded')
    expect(props.brief.properties).toHaveProperty('suggestedNextStep')
    expect(props.memory_candidates).toBeTruthy()
    expect(props.memory_candidates.items.properties).toHaveProperty('evidenceQuote')
    expect(props.memory_candidates.items.properties).toHaveProperty('startSec')
    expect(JSON.stringify(props.brief)).not.toContain('maxLength')
    expect(JSON.stringify(props.summary)).not.toContain('maxLength')
    const oldProps = (getEchoToolDescriptors().find(t => t.name === 'save_event_card')!.parameters as { properties: Record<string, unknown> }).properties
    expect(oldProps).toHaveProperty('brief')
    expect(oldProps).toHaveProperty('memory_candidates')
  })

  it('编造 quote_refs 拒绝落盘并返回明确 ok:false 错误；真引文（含跨句标点差异）通过', async () => {
    const bad = await executeEchoTool({
      id: 'b1', name: 'save_event_card',
      args: {
        category: 'event', recording_id: MID, title: '假卡', summary: '摘要',
        quote_refs: [{ quote: '我们决定同步杨海洋负责所有采购', startSec: 3 }],
      },
    }, { libraryPath: lib })
    expect(bad.isError).toBe(true)
    expect(JSON.parse(bad.modelText).ok).toBe(false)
    expect(bad.modelText).toContain('quote_refs')
    expect(fs.readdirSync(path.join(getEchoDir(lib), 'cards')).filter(f => f.endsWith('.json'))).toHaveLength(0)

    const good = await executeEchoTool({
      id: 'g1', name: 'save_event_card',
      args: {
        category: 'event', recording_id: MID, title: '真卡', summary: '摘要',
        quote_refs: [{ quote: '决定先把原型在下周三之前做出来', startSec: 3 }],
      },
    }, { libraryPath: lib })
    expect(good.isError).toBe(false)
  })

  it('一次主写完成：写卡+brief、同步 topic.todos 到 todos.json（due 不拼进 text）、回写 cardIds、写 pending 记忆候选并推送通知', async () => {
    const notify = vi.fn()
    const r = await executeEchoTool({
      id: 's1', name: 'save_event_card',
      args: {
        category: 'event', recording_id: MID, title: '原型与预算对齐', summary: '周三前出原型，预算先按五万。',
        brief: { oneLiner: '原型周三前交付', keyPoints: ['预算五万', '周三交原型'], decisionsNeeded: ['是否追加预算'], suggestedNextStep: '确认原型范围' },
        quote_refs: [{ quote: '我们决定先把原型在下周三之前做出来', startSec: 1 }],
        topics: [{
          title: '原型排期', startSec: 0, endSec: 10, status: 'in_progress', ownerName: '主助理',
          conclusions: ['下周三前出原型'],
          todos: [
            { text: '完成原型第一版', due: '下周三', owner: '说话人1' },
            { text: '核对五万预算明细', owner: '待定' },
          ],
        }],
        memory_candidates: [
          { topicKey: 'habit.sleep', category: 'habit', fact: '老板晚上十一点后不看工作消息', evidenceQuote: '我习惯晚上十一点之后不看工作消息', startSec: 15 },
          { topicKey: 'habit.fake', category: 'habit', fact: '老板喜欢晨跑', evidenceQuote: '我每天早上六点起床跑步', startSec: 15 },
        ],
      },
    }, { libraryPath: lib })

    // memory_candidates 含编造证据 -> 整卡拒绝落盘
    expect(r.isError).toBe(true)
    expect(fs.readdirSync(path.join(getEchoDir(lib), 'cards')).filter(f => f.endsWith('.json'))).toHaveLength(0)
    expect(listOwnerFacts(lib)).toHaveLength(0)

    const ok = await executeEchoTool({
      id: 's2', name: 'save_event_card',
      args: {
        category: 'event', recording_id: MID, title: '原型与预算对齐', summary: '周三前出原型，预算先按五万。',
        brief: { oneLiner: '原型周三前交付', keyPoints: ['预算五万', '周三交原型'], decisionsNeeded: ['是否追加预算'], suggestedNextStep: '确认原型范围' },
        quote_refs: [{ quote: '我们决定先把原型在下周三之前做出来', startSec: 1 }],
        topics: [{
          title: '原型排期', startSec: 0, endSec: 10, status: 'in_progress', ownerName: '主助理',
          conclusions: ['下周三前出原型'],
          todos: [
            { text: '完成原型第一版', due: '下周三', owner: '说话人1' },
            { text: '核对五万预算明细', owner: '待定' },
          ],
        }],
        memory_candidates: [
          { topicKey: 'habit.sleep', category: 'habit', fact: '老板晚上十一点后不看工作消息', evidenceQuote: '我习惯晚上十一点之后不看工作消息', startSec: 15 },
        ],
      },
    }, { libraryPath: lib, notifyOrganizedChanged: notify })

    expect(ok.isError).toBe(false)
    const card = ok.structured as EchoEventCard
    expect(card.brief?.oneLiner).toBe('原型周三前交付')
    const todos = JSON.parse(fs.readFileSync(path.join(getEchoDir(lib), 'todos.json'), 'utf8')) as EchoTodo[]
    expect(todos).toHaveLength(2)
    const t0 = todos.find(t => t.text === '完成原型第一版')!
    expect(t0.due).toBe('下周三')
    expect(t0.text).not.toContain('下周三')
    expect(t0.card_id).toBe(card.id)
    expect(t0.topic_title).toBe('原型排期')
    expect(t0.source_recording_id).toBe(MID)

    const mat = readMaterialRecords(lib).find(m => m.id === MID)!
    expect(mat.cardIds).toEqual([card.id])

    const facts = listOwnerFacts(lib)
    expect(facts).toHaveLength(1)
    expect(facts[0].status).toBe('pending')
    expect(facts[0].topicKey).toBe('habit.sleep')

    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ cardId: card.id, recordingId: MID }))

    // 重跑同一录音：复用同一张最新卡（不堆重复卡）、保留 createdAt、待办不翻倍、记忆候选去重
    const rerun = await executeEchoTool({
      id: 's3', name: 'save_event_card',
      args: {
        category: 'event', recording_id: MID, title: '原型与预算对齐（重跑更新）', summary: '更新后的摘要。',
        quote_refs: [{ quote: '预算这块先按五万走', startSec: 8 }],
        topics: [{
          title: '原型排期', status: 'in_progress',
          todos: [{ text: '完成原型第一版', due: '下周四' }],
        }],
        memory_candidates: [
          { topicKey: 'habit.sleep', category: 'habit', fact: '老板晚上十一点后不看工作消息', evidenceQuote: '我习惯晚上十一点之后不看工作消息', startSec: 15 },
        ],
      },
    }, { libraryPath: lib })
    expect(rerun.isError).toBe(false)
    const updated = rerun.structured as EchoEventCard
    expect(updated.id).toBe(card.id)
    expect(updated.createdAt).toBe(card.createdAt)
    expect(updated.updatedAt).toBeTruthy()
    const cardFiles = fs.readdirSync(path.join(getEchoDir(lib), 'cards')).filter(f => f.endsWith('.json'))
    expect(cardFiles).toHaveLength(1)
    const todosAfter = JSON.parse(fs.readFileSync(path.join(getEchoDir(lib), 'todos.json'), 'utf8')) as EchoTodo[]
    expect(todosAfter).toHaveLength(1)
    expect(todosAfter[0].due).toBe('下周四')
    expect(listOwnerFacts(lib)).toHaveLength(1)
  })

  it('save_todos 成功后触发 notifyOrganizedChanged，且保留兼容', async () => {
    const notify = vi.fn()
    const r = await executeEchoTool({
      id: 't1', name: 'save_todos',
      args: { items: [{ text: '单独手动待办' }], source_recording_id: MID },
    }, { libraryPath: lib, notifyOrganizedChanged: notify })
    expect(r.isError).toBe(false)
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ recordingId: MID }))
  })

  it('写事件卡后回填素材 summary 为 brief.oneLiner（无 oneLiner 回退 summary）并触发 notifyMaterialsChanged', async () => {
    const notifyMaterialsChanged = vi.fn()
    const notifyOrganizedChanged = vi.fn()
    const r1 = await executeEchoTool({
      id: 'mc1', name: 'save_event_card',
      args: {
        category: 'event', recording_id: MID, title: '原型与预算', summary: '详细整理摘要正文',
        brief: { oneLiner: '一句话研判：原型周三前交付、预算五万', keyPoints: ['预算五万'] },
        quote_refs: [{ quote: '我们决定先把原型在下周三之前做出来', startSec: 1 }],
      },
    }, { libraryPath: lib, notifyMaterialsChanged, notifyOrganizedChanged })
    expect(r1.isError).toBe(false)
    const m1 = readMaterialRecords(lib).find(m => m.id === MID)!
    expect(m1.summary).toBe('一句话研判：原型周三前交付、预算五万')
    expect(m1.cardIds).toContain((r1.structured as EchoEventCard).id)
    expect(notifyMaterialsChanged).toHaveBeenCalledWith(expect.objectContaining({ id: MID, summary: '一句话研判：原型周三前交付、预算五万' }))
    expect(notifyOrganizedChanged).toHaveBeenCalled()

    notifyMaterialsChanged.mockClear()
    const r2 = await executeEchoTool({
      id: 'mc2', name: 'save_event_card',
      args: {
        category: 'event', recording_id: MID, title: '原型与预算更新', summary: '回退使用的详细摘要正文',
        quote_refs: [{ quote: '我们决定先把原型在下周三之前做出来', startSec: 1 }],
      },
    }, { libraryPath: lib, notifyMaterialsChanged })
    expect(r2.isError).toBe(false)
    expect(readMaterialRecords(lib).find(m => m.id === MID)!.summary).toBe('回退使用的详细摘要正文')
    expect(notifyMaterialsChanged).toHaveBeenCalled()
  })
})

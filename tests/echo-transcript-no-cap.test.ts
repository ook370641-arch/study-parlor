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
import { upsertAgent } from '@electron/lib/echo/team/agent-store'
import type { EchoEventCard, TranscriptSegment } from '@shared/echo'

const MID = 'rec-nocap-001'

describe('get_transcript 去截断 + save_event_card schema 补齐 + tag_recording_areas 成员路由', () => {
  let lib: string
  const segments: TranscriptSegment[] = []

  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-nocap-'))
    ensureEchoWorkspace(lib)
    segments.length = 0
    for (let i = 0; i < 120; i++) {
      segments.push({
        index: i,
        startSec: i * 7,
        endSec: i * 7 + 6,
        speaker: '说话人1',
        text: i === 10 ? 'WeShould UseCaseSensitiveFix 关键预算话题' : `第${i}句：${'详细讨论供应链交付节奏与预算分配方案。'.repeat(4)}`,
      })
    }
    writeMaterialRecords(lib, [{
      id: MID, title: '超长会议录音', fileName: 'a.m4a', format: 'm4a', sizeBytes: 100, durationSec: 840,
      sourceType: 'pick', status: 'ready', provider: 'local', model: 'm', tags: [], cardIds: [], createdAt: new Date().toISOString(),
    }])
    writeRecordingTranscript(lib, {
      recordingId: MID, title: '超长会议录音', sourceType: 'pick', provider: 'local', model: 'm',
      durationSec: 840, createdAt: new Date().toISOString(), segments,
    })
  })

  afterEach(() => {
    fs.rmSync(lib, { recursive: true, force: true })
  })

  it('默认完整返回 >8000 字不截断、structured.segments 超过 50 段也全量返回、coverage 字段正确', async () => {
    const r = await executeEchoTool({ id: 'c1', name: 'get_transcript', args: { recording_id: MID } }, { libraryPath: lib })
    expect(r.isError).toBe(false)
    expect(r.modelText.length).toBeGreaterThan(10000)
    expect(r.modelText).not.toContain('已截断')
    expect(r.modelText).toContain(segments[119].text)
    const st = r.structured as { segments: TranscriptSegment[]; coverage: { returnedCount: number; totalMatched: number; lastEndSec: number; recordingDurationSec: number } }
    expect(st.segments).toHaveLength(120)
    expect(st.coverage).toEqual({ returnedCount: 120, totalMatched: 120, lastEndSec: segments[119].endSec, recordingDurationSec: 840 })

    for (const badMax of [0, -50, Number.NaN, 'abc']) {
      const r2 = await executeEchoTool({ id: 'cx', name: 'get_transcript', args: { recording_id: MID, max_chars: badMax } }, { libraryPath: lib })
      expect(r2.modelText).not.toContain('已截断')
      expect((r2.structured as typeof st).coverage.returnedCount).toBe(120)
    }
  })

  it('显式正数 max_chars 才截断，尾注给出续读 start_sec/next_start_sec 与原文总字数', async () => {
    const r = await executeEchoTool({ id: 'c2', name: 'get_transcript', args: { recording_id: MID, max_chars: 1500 } }, { libraryPath: lib })
    expect(r.isError).toBe(false)
    const st = r.structured as { segments: TranscriptSegment[]; coverage: { returnedCount: number; totalMatched: number; lastEndSec: number; recordingDurationSec: number } }
    expect(st.coverage.totalMatched).toBe(120)
    expect(st.coverage.returnedCount).toBeGreaterThan(0)
    expect(st.coverage.returnedCount).toBeLessThan(120)
    expect(st.coverage.lastEndSec).toBe(segments[st.coverage.returnedCount - 1].endSec)
    expect(r.modelText).toContain('截断')
    expect(r.modelText).toContain('原文总字数')
    expect(r.modelText).toContain(`start_sec=${st.coverage.lastEndSec}`)
    expect(r.modelText).toContain('next_start_sec=')
    // structured.segments 仍给匹配到的全量片段，不被 50 段暗截断
    expect(st.segments).toHaveLength(120)
  })

  it('query_hint 大小写不敏感且保留前后各 2 句；start_sec/end_sec 时间窗过滤保留', async () => {
    const r = await executeEchoTool({ id: 'c3', name: 'get_transcript', args: { recording_id: MID, query_hint: 'weshould' } }, { libraryPath: lib })
    const st = r.structured as { segments: TranscriptSegment[]; coverage: { totalMatched: number } }
    expect(st.coverage.totalMatched).toBe(5)
    expect(st.segments.map(s => s.index)).toEqual([8, 9, 10, 11, 12])

    const tw = await executeEchoTool({ id: 'c4', name: 'get_transcript', args: { recording_id: MID, start_sec: 70, end_sec: 90 } }, { libraryPath: lib })
    const twSt = tw.structured as { segments: TranscriptSegment[] }
    expect(twSt.segments.every(s => s.endSec >= 70 && s.startSec <= 90)).toBe(true)
    expect(twSt.segments.length).toBeGreaterThan(0)
  })

  it('get_transcript 三处 schema description 同步更新为默认完整返回说明', () => {
    const oldDef = getEchoToolDescriptors().find(t => t.name === 'get_transcript')!
    const mcpDef = ECHO_MCP_BASE_TOOLS.find(t => t.name === 'get_transcript')!
    for (const d of [oldDef, mcpDef]) {
      expect(d.description).toContain('默认完整返回所选范围原文')
      expect(d.description).toContain('start_sec/end_sec')
      expect(JSON.stringify(d.parameters ?? d.inputSchema)).not.toContain('默认8000')
    }
  })

  it('save_event_card MCP 与旧 schema 均声明 todos/ignoredSummary/draftMarkdown 与结构化 topics，执行器完整落盘 JSON、.md 与草稿', async () => {
    const mcpProps = ECHO_MCP_BASE_TOOLS.find(t => t.name === 'save_event_card')!.inputSchema.properties as Record<string, { properties?: Record<string, unknown>; items?: { properties?: Record<string, unknown> } }>
    for (const k of ['todos', 'ignoredSummary', 'draftMarkdown', 'topics']) expect(mcpProps[k], k).toBeTruthy()
    expect(mcpProps.todos.items?.properties).toHaveProperty('text')
    expect(mcpProps.todos.items?.properties).toHaveProperty('due')
    expect(mcpProps.todos.items?.properties).toHaveProperty('owner')
    for (const k of ['title', 'startSec', 'endSec', 'status', 'ownerAgentId', 'ownerName', 'collaboratorIds', 'collaboratorNames', 'conclusions', 'pending', 'todos']) {
      expect(mcpProps.topics.items?.properties, `topics.${k}`).toHaveProperty(k)
    }
    const oldProps = (getEchoToolDescriptors().find(t => t.name === 'save_event_card')!.parameters as { properties: Record<string, unknown> }).properties
    for (const k of ['todos', 'ignoredSummary', 'draftMarkdown']) expect(oldProps[k], k).toBeTruthy()

    const r = await executeEchoTool({
      id: 's1', name: 'save_event_card',
      args: {
        category: 'event', recording_id: MID, title: '预算与排期对齐', summary: '确认两阶段推进，预算仍待拍板。',
        quote_refs: [{ quote: '第10句关键预算话题', startSec: 70 }, { quote: '我们先跑第一阶段' }],
        topics: [{
          title: '预算拍板', startSec: 5, endSec: 42, status: 'needs_user',
          ownerAgentId: 'agent-budget', ownerName: '预算专员', collaboratorIds: ['agent-pm'], collaboratorNames: ['产品观察'],
          conclusions: ['暂按十万元预算起算'], pending: ['是否追加二期预算'], todos: [{ text: '整理报价明细', due: '周五', owner: '预算专员' }],
        }],
        todos: [{ text: '周五前确认预算上限', due: '周五', owner: '用户' }],
        ignoredSummary: '开头两分钟点外卖闲聊已忽略',
        draftMarkdown: '# 扩写草稿\n这是草稿正文',
      },
    }, { libraryPath: lib })
    expect(r.isError).toBe(false)
    const card = r.structured as EchoEventCard
    const dir = path.join(getEchoDir(lib), 'cards')
    const saved = JSON.parse(fs.readFileSync(path.join(dir, `${card.id}.json`), 'utf8')) as EchoEventCard
    expect(saved.recordingId).toBe(MID)
    expect(saved.todos).toEqual([{ text: '周五前确认预算上限', due: '周五', owner: '用户' }])
    expect(saved.ignoredSummary).toBe('开头两分钟点外卖闲聊已忽略')
    expect(saved.draftMarkdown).toContain('这是草稿正文')
    expect(saved.topics?.[0]).toMatchObject({ startSec: 5, endSec: 42, status: 'needs_user', ownerAgentId: 'agent-budget', ownerName: '预算专员', collaboratorIds: ['agent-pm'], collaboratorNames: ['产品观察'] })
    expect(saved.topics?.[0].todos?.[0].text).toBe('整理报价明细')

    const md = fs.readFileSync(path.join(dir, `${card.id}.md`), 'utf8')
    expect(md).toContain('00:05–00:42')
    expect(md).toContain('状态：待你确认')
    expect(md).toContain('负责人：@预算专员')
    expect(md).toContain('@产品观察')
    expect(md).toContain('暂按十万元预算起算')
    expect(md).toContain('待办：整理报价明细（截止：周五）')
    expect(md).toContain('忽略说明')
    expect(fs.readFileSync(path.join(getEchoDir(lib), 'drafts', `${card.id}-draft.md`), 'utf8')).toContain('扩写草稿')
  })

  it('tag_recording_areas primary_area 可选且不限四分区，owner_agent_id/collaborator_ids 支持 id 或名字并按成员校验', async () => {
    const b = upsertAgent(lib, { name: '预算专员', specialty: '成本与预算' })
    const c = upsertAgent(lib, { name: '产品观察', specialty: '需求与体验' })

    const r = await executeEchoTool({
      id: 't1', name: 'tag_recording_areas',
      args: { material_id: MID, owner_agent_id: '预算专员', collaborator_ids: [c.id, b.id, '产品观察', b.name] },
    }, { libraryPath: lib })
    expect(r.isError).toBe(false)
    const mat = readMaterialRecords(lib)[0]
    expect(mat.ownerAgentId).toBe(b.id)
    expect(mat.ownerAgentName).toBe('预算专员')
    expect(mat.collaboratorIds).toEqual([c.id])
    expect(mat.primaryArea).toBeUndefined() // 不传 primary_area 不写旧字段

    const longLabel = '育儿与投资复盘交叉领域超长标签测试并且继续加长超过二十个字'
    const freeTag = await executeEchoTool({ id: 't2', name: 'tag_recording_areas', args: { material_id: MID, primary_area: longLabel } }, { libraryPath: lib })
    expect(freeTag.isError).toBe(false)
    expect(longLabel.length).toBeGreaterThan(20)
    expect(readMaterialRecords(lib)[0].primaryArea).toBe(longLabel.slice(0, 20))

    const badOwner = await executeEchoTool({ id: 't3', name: 'tag_recording_areas', args: { material_id: MID, owner_agent_id: '幽灵成员' } }, { libraryPath: lib })
    expect(badOwner.isError).toBe(true)
    expect(badOwner.modelText).toContain(b.id)
    expect(badOwner.modelText).toContain('预算专员')

    // MCP schema 同步
    const tagSchema = ECHO_MCP_BASE_TOOLS.find(t => t.name === 'tag_recording_areas')!.inputSchema
    expect(tagSchema.required).toEqual(['material_id'])
    expect(JSON.stringify(tagSchema)).not.toContain('"enum":["工作"')
  })
})

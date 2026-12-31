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

type TranscriptStructured = {
  text: string
  recordingId: string
  truncated: boolean
  coverage: {
    returnedCount: number
    totalCount: number
    totalMatched: number
    lastEndSec: number
    nextStartSec: number
    recordingDurationSec: number
  }
}

describe('get_transcript 通道安全游标分页（防 Codex MCP 砍中段） + save_event_card schema + tag_recording_areas', () => {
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
        endSec: i * 7 + 6, // 相邻句 endSec 恰等于下一句 startSec-1，另有无缝场景单独测
        speaker: i % 3 === 0 ? '说话人1' : '说话人2',
        text: i === 10 ? 'WeShould UseCaseSensitiveFix 关键预算话题' : `第${i}句：${'详细讨论供应链交付节奏与预算分配方案。'.repeat(3)}`,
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

  it('超过 MCP 通道安全阈值时显式截断并给 nextStartSec 游标与 coverage，无静默中段空洞，无 4500 字话术', async () => {
    const r = await executeEchoTool({ id: 'c1', name: 'get_transcript', args: { recording_id: MID } }, { libraryPath: lib })
    expect(r.isError).toBe(false)
    const st = r.structured as TranscriptStructured
    expect(st.truncated).toBe(true)
    expect(r.modelText.length).toBeLessThanOrEqual(6000)
    expect(r.modelText).toContain('续读')
    expect(r.modelText).toContain('next_start_sec=')
    expect(r.modelText).not.toContain('4500')
    expect(st.coverage.totalCount).toBe(120)
    expect(st.coverage.totalMatched).toBe(120)
    expect(st.coverage.returnedCount).toBeGreaterThan(0)
    expect(st.coverage.returnedCount).toBeLessThan(120)
    expect(st.coverage.recordingDurationSec).toBe(840)
    expect(st.coverage.lastEndSec).toBe(segments[st.coverage.returnedCount - 1].endSec)
    expect(st.coverage.nextStartSec).toBe(segments[st.coverage.returnedCount].startSec)
    expect(st.text).toBe(r.modelText)
  })

  it('游标连续读完等于完整全文（无遗漏无重叠），即使 max_chars 传 50000 也尊重通道安全边界', async () => {
    const lineOf = (s: TranscriptSegment) => {
      const fmt = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`
      return `[${fmt(s.startSec)}-${fmt(s.endSec)}] ${s.speaker ? `${s.speaker}：` : ''}${s.text}`
    }
    const collectedLines: string[] = []
    let cursor: number | undefined = undefined
    let rounds = 0
    while (true) {
      rounds++
      expect(rounds).toBeLessThan(50)
      const args: Record<string, unknown> = { recording_id: MID, max_chars: 50000 }
      if (cursor !== undefined) args.start_sec = cursor
      const r = await executeEchoTool({ id: `p${rounds}`, name: 'get_transcript', args }, { libraryPath: lib })
      const st = r.structured as TranscriptStructured
      const pageLines = r.modelText.split('\n').filter(l => l.startsWith('[') && l.includes('] '))
      expect(pageLines).toHaveLength(st.coverage.returnedCount)
      expect(pageLines.length).toBeGreaterThan(0)
      collectedLines.push(...pageLines)
      if (!st.truncated) break
      cursor = st.coverage.nextStartSec
    }
    expect(collectedLines).toEqual(segments.map(lineOf))
  })

  it('相邻句首尾相接（endSec == next.startSec）时游标续读也不重复不丢句', async () => {
    const tight: TranscriptSegment[] = []
    for (let i = 0; i < 80; i++) {
      tight.push({ index: i + 1, startSec: i * 10, endSec: (i + 1) * 10, speaker: '说话人1', text: `无缝第${i}句内容填充长度测试段落。`.repeat(4) })
    }
    writeRecordingTranscript(lib, {
      recordingId: MID, title: '无缝录音', sourceType: 'pick', provider: 'local', model: 'm',
      durationSec: 800, createdAt: new Date().toISOString(), segments: tight,
    })
    const gotLines: string[] = []
    let cursor: number | undefined = undefined
    for (let guard = 0; guard < 50; guard++) {
      const r = await executeEchoTool({ id: 'q', name: 'get_transcript', args: { recording_id: MID, ...(cursor !== undefined ? { start_sec: cursor } : {}) } }, { libraryPath: lib })
      const st = r.structured as TranscriptStructured
      gotLines.push(...r.modelText.split('\n').filter(l => l.startsWith('[') && l.includes('] ')))
      if (!st.truncated) break
      cursor = st.coverage.nextStartSec
    }
    const fmt = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`
    expect(gotLines).toEqual(tight.map(s => `[${fmt(s.startSec)}-${fmt(s.endSec)}] ${s.speaker}：${s.text}`))
  })

  it('显式正数 max_chars 较小值仍生效并给可续读游标；>60 分钟时间显示为 HH:MM:SS 而非 70:27', async () => {
    const longClock: TranscriptSegment[] = [
      { index: 1, startSec: 4227, endSec: 4233, speaker: '说话人1', text: '一个多小时后的第一句话' },
      { index: 2, startSec: 4233, endSec: 4240, speaker: '说话人1', text: '后续句' },
    ]
    writeRecordingTranscript(lib, {
      recordingId: MID, title: '长录音', sourceType: 'pick', provider: 'local', model: 'm',
      durationSec: 4240, createdAt: new Date().toISOString(), segments: longClock,
    })
    const r = await executeEchoTool({ id: 'lc', name: 'get_transcript', args: { recording_id: MID } }, { libraryPath: lib })
    expect(r.modelText).toContain('[01:10:27-01:10:33] 说话人1：一个多小时后的第一句话')

    writeRecordingTranscript(lib, {
      recordingId: MID, title: '超长会议录音', sourceType: 'pick', provider: 'local', model: 'm',
      durationSec: 840, createdAt: new Date().toISOString(), segments,
    })
    const r2 = await executeEchoTool({ id: 'c2', name: 'get_transcript', args: { recording_id: MID, max_chars: 1500 } }, { libraryPath: lib })
    const st = r2.structured as TranscriptStructured
    expect(st.coverage.returnedCount).toBeGreaterThan(0)
    expect(st.coverage.returnedCount).toBeLessThan(120)
    expect(r2.modelText).toContain('续读')
    expect(st.coverage.nextStartSec).toBe(segments[st.coverage.returnedCount].startSec)
  })

  it('query_hint 大小写不敏感且保留前后各 2 句；start_sec/end_sec 时间窗过滤保留', async () => {
    const r = await executeEchoTool({ id: 'c3', name: 'get_transcript', args: { recording_id: MID, query_hint: 'weshould' } }, { libraryPath: lib })
    const st = r.structured as TranscriptStructured
    expect(st.coverage.totalMatched).toBe(5)
    expect(st.truncated).toBe(false)
    expect(r.modelText).toContain('第8句')
    expect(r.modelText).toContain('第12句')

    const tw = await executeEchoTool({ id: 'c4', name: 'get_transcript', args: { recording_id: MID, start_sec: 70, end_sec: 90 } }, { libraryPath: lib })
    expect(tw.isError).toBe(false)
    expect(tw.modelText).not.toContain('第0句')
  })

  it('get_transcript schema description 说明游标分页且不写死小字数上限', () => {
    const oldDef = getEchoToolDescriptors().find(t => t.name === 'get_transcript')!
    const mcpDef = ECHO_MCP_BASE_TOOLS.find(t => t.name === 'get_transcript')!
    for (const d of [oldDef, mcpDef]) {
      expect(d.description).toContain('start_sec')
      expect(d.description).toContain('next_start_sec')
      expect(d.description).not.toContain('4500')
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
        quote_refs: [{ quote: 'WeShould UseCaseSensitiveFix 关键预算话题', startSec: 70 }, { quote: '详细讨论供应链交付节奏与预算分配方案' }],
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
    expect(mat.primaryArea).toBeUndefined()

    const longLabel = '育儿与投资复盘交叉领域超长标签测试并且继续加长超过二十个字'
    const freeTag = await executeEchoTool({ id: 't2', name: 'tag_recording_areas', args: { material_id: MID, primary_area: longLabel } }, { libraryPath: lib })
    expect(freeTag.isError).toBe(false)
    expect(readMaterialRecords(lib)[0].primaryArea).toBe(longLabel.slice(0, 20))

    const badOwner = await executeEchoTool({ id: 't3', name: 'tag_recording_areas', args: { material_id: MID, owner_agent_id: '幽灵成员' } }, { libraryPath: lib })
    expect(badOwner.isError).toBe(true)
    expect(badOwner.modelText).toContain(b.id)

    const tagSchema = ECHO_MCP_BASE_TOOLS.find(t => t.name === 'tag_recording_areas')!.inputSchema
    expect(tagSchema.required).toEqual(['material_id'])
    expect(JSON.stringify(tagSchema)).not.toContain('"enum":["工作"')
  })
})

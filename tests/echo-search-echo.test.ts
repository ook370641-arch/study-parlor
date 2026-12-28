import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('@electron/lib/credentials', () => ({
  getAsrApiKey: async () => 'test-bailian-key',
  getSearchApiKey: async () => null,
}))

import { executeEchoTool } from '@electron/lib/echo/tools'
import { ensureEchoWorkspace, writeJsonAtomic } from '@electron/lib/echo/storage'
import { writeAudioInsights } from '@electron/lib/echo/audio-service'
import { toolsForRole } from '@electron/lib/echo/team/mcp/tools-defs'
import { getEchoToolDescriptors } from '@electron/lib/echo/tool-defs'

const OLD_ID = 'rec-old-core'
const NEW_ID = 'rec-new-title'

function writeMaterial(lib: string, m: { id: string; title: string; summary: string; createdAt: string }) {
  const p = path.join(lib, '点亮灯火', 'materials.json')
  const list = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : []
  writeJsonAtomic(p, [...list, {
    ...m, fileName: `${m.id}.m4a`, format: 'm4a', sizeBytes: 100, durationSec: 600,
    sourceType: 'pick', status: 'ready', provider: 'local', model: 'sensevoice', tags: [], cardIds: [],
  }])
}

function writeTranscript(lib: string, id: string, title: string, segments: { index: number; startSec: number; endSec: number; speaker?: string; text: string }[]) {
  const dir = path.join(lib, '点亮灯火', 'recordings', id)
  fs.mkdirSync(dir, { recursive: true })
  writeJsonAtomic(path.join(dir, 'transcript.json'), {
    recordingId: id, title, sourceType: 'pick', provider: 'local', model: 'sensevoice',
    durationSec: 600, createdAt: '2026-12-01T00:00:00Z', segments,
  })
}

describe('search_echo 录音上下文统一检索', () => {
  let lib: string

  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-search-echo-'))
    ensureEchoWorkspace(lib)
    writeMaterial(lib, { id: OLD_ID, title: '周一例会', summary: '常规工作同步', createdAt: '2026-12-01T09:00:00Z' })
    writeTranscript(lib, OLD_ID, '周一例会', [
      { index: 0, startSec: 65, endSec: 72, speaker: '说话人1', text: '北极星方向的季度预算要压缩三成，下周复盘渠道投放。' },
      { index: 1, startSec: 90, endSec: 96, speaker: '说话人2', text: '收到，我先核对数字。' },
    ])
    writeMaterial(lib, { id: NEW_ID, title: '预算周报会', summary: '只同步预算进度', createdAt: '2026-12-20T09:00:00Z' })
    writeTranscript(lib, NEW_ID, '预算周报会', [
      { index: 0, startSec: 5, endSec: 10, text: '今天只看预算表。' },
    ])
  })

  afterEach(() => {
    fs.rmSync(lib, { recursive: true, force: true })
  })

  it('搜索逐字稿正文并返回精确时间区间、说话人、双 ID 与接力提示，按命中关键词数优先排序', async () => {
    const res = await executeEchoTool({ id: 's1', name: 'search_echo', args: { query: '北极星 预算 渠道' } }, { libraryPath: lib })
    expect(res.isError).toBe(false)
    const items = JSON.parse(res.modelText)
    expect(Array.isArray(items)).toBe(true)
    expect(items[0].id).toBe(OLD_ID)
    expect(items[0]).toMatchObject({
      type: '录音材料', recording_id: OLD_ID, material_id: OLD_ID, createdAt: '2026-12-01T09:00:00Z',
    })
    expect(items[0].matched_in).toContain('transcript')
    const hit = items[0].matches.find((m: { start_sec?: number }) => m.start_sec === 65)
    expect(hit).toMatchObject({ start_sec: 65, end_sec: 72, speaker: '说话人1' })
    expect(hit.time).toContain('01:05')
    expect(hit.snippet).toContain('北极星')
    expect(items[0].next_step).toContain('get_transcript')
    expect(res.structured).toEqual(items)
  })

  it('from_date / to_date 过滤录音素材，单条转写读取异常不影响其他结果', async () => {
    writeMaterial(lib, { id: 'bad id!', title: '特殊素材北极星', summary: '异常目录名也不炸', createdAt: '2026-12-10T09:00:00Z' })
    const filtered = await executeEchoTool({
      id: 's2', name: 'search_echo',
      args: { query: '北极星', from_date: '2026-12-05', to_date: '2026-12-15' },
    }, { libraryPath: lib })
    const items = JSON.parse(filtered.modelText)
    expect(items.map((i: { id: string }) => i.id)).toEqual(['bad id!'])
  })

  it('搜索声学洞察报告并标注听感来源与时间线索，支持 material_id 提示复听复核', async () => {
    writeAudioInsights(lib, {
      recordingId: OLD_ID, model: 'qwen-omni', generatedAt: '2026-12-02T00:00:00Z',
      overview: '整体语气平静', speakers: [{ label: '说话人1', traits: '声音沙哑偏低' }],
      events: [{ startSec: 88, endSec: 92, kind: 'laugh', detail: '结尾突然大笑鼓掌' }],
    }, '周一例会')

    const res = await executeEchoTool({ id: 's3', name: 'search_echo', args: { query: '大笑鼓掌' } }, { libraryPath: lib })
    const items = JSON.parse(res.modelText)
    expect(items).toHaveLength(1)
    expect(items[0].id).toBe(OLD_ID)
    expect(items[0].matched_in).toContain('audio_insights')
    const hit = items[0].matches.find((m: { start_sec?: number }) => m.start_sec === 88)
    expect(hit.end_sec).toBe(92)
    expect(hit.time).toContain('01:28')
    expect(`${hit.source || ''}${items[0].note || ''}${JSON.stringify(items[0])}`).toContain('听感')
    expect(JSON.stringify(items[0])).toContain('listen_audio_segment')
  })

  it('搜索事件卡内 todos 与 topics 结论，以及长期待办 todos.json', async () => {
    writeJsonAtomic(path.join(lib, '点亮灯火', 'cards', 'card-1.json'), {
      id: 'card-1', recordingId: OLD_ID, title: '复盘整理', summary: '普通摘要', category: 'event',
      createdAt: '2026-12-22T00:00:00Z',
      todos: [{ text: '提交紫苑专项预算表' }],
      topics: [{ title: '渠道策略', conclusions: ['冻结青柠渠道扩张'] }],
    })
    writeJsonAtomic(path.join(lib, '点亮灯火', 'todos.json'), [
      { id: 'todo-1', text: '跟进墨竹渠道复盘材料', done: false, created_at: '2026-12-23T00:00:00Z', source_recording_id: OLD_ID },
    ])

    const cardTodo = await executeEchoTool({ id: 's4', name: 'search_echo', args: { query: '紫苑' } }, { libraryPath: lib })
    const cardTodoItems = JSON.parse(cardTodo.modelText)
    expect(cardTodoItems[0]).toMatchObject({ id: 'card-1', type: '事件卡' })
    expect(cardTodoItems[0].matched_in.length).toBeGreaterThan(0)

    const cardTopic = await executeEchoTool({ id: 's5', name: 'search_echo', args: { query: '冻结青柠' } }, { libraryPath: lib })
    expect(JSON.parse(cardTopic.modelText)[0]).toMatchObject({ id: 'card-1', type: '事件卡' })

    const todo = await executeEchoTool({ id: 's6', name: 'search_echo', args: { query: '墨竹' } }, { libraryPath: lib })
    const todoItems = JSON.parse(todo.modelText)
    expect(todoItems).toHaveLength(1)
    expect(todoItems[0]).toMatchObject({
      id: 'todo-1', type: '待办', done: false, source_recording_id: OLD_ID, recording_id: OLD_ID,
      createdAt: '2026-12-23T00:00:00Z',
    })
    expect(todoItems[0].matched_in.length).toBeGreaterThan(0)
  })

  it('浏览模式（空 query / 全部 / *）保持返回最近录音与事件卡，未命中时返回简短提示且输出受 cap 保护', async () => {
    const browse = await executeEchoTool({ id: 's7', name: 'search_echo', args: { query: '*' } }, { libraryPath: lib })
    const browseItems = JSON.parse(browse.modelText)
    expect(browseItems.map((i: { id: string }) => i.id)).toEqual([NEW_ID, OLD_ID])

    const none = await executeEchoTool({ id: 's8', name: 'search_echo', args: { query: '不存在的关键词xyz' } }, { libraryPath: lib })
    expect(none.isError).toBe(false)
    expect(none.modelText).toContain('没有搜到')
    expect(none.modelText.length).toBeLessThan(200)

    for (let i = 0; i < 30; i++) {
      writeMaterial(lib, { id: `bulk-${i}`, title: `批量标题${i}`, summary: '预算'.repeat(100), createdAt: `2026-12-10T00:00:${String(i).padStart(2, '0')}Z` })
      writeTranscript(lib, `bulk-${i}`, `批量标题${i}`, [
        { index: 0, startSec: 1, endSec: 5, speaker: '甲', text: '预算'.repeat(120) },
      ])
    }
    const bulk = await executeEchoTool({ id: 's9', name: 'search_echo', args: { query: '预算', limit: 30 } }, { libraryPath: lib })
    expect(bulk.modelText.length).toBeLessThanOrEqual(11200)
    expect(bulk.modelText).toContain('已截断')
  })

  it('MCP 与 legacy 的 search_echo 描述口径一致，语音工具 schema 与接力参数说明一致', () => {
    const mcpTools = toolsForRole('main')
    const mcpSearch = mcpTools.find(t => t.name === 'search_echo')!
    const legacySearch = getEchoToolDescriptors().find(t => t.name === 'search_echo')!
    expect(mcpSearch.description).toBe(legacySearch.description)
    for (const phrase of ['逐字稿', '声学洞察', '待办', 'recording_id', 'material_id', 'get_transcript', 'get_audio_insights', 'listen_audio_segment']) {
      expect(mcpSearch.description).toContain(phrase)
    }

    const mcpInsights = mcpTools.find(t => t.name === 'get_audio_insights')!
    const props = mcpInsights.inputSchema.properties as Record<string, { description?: string }>
    expect(props.material_id).toBeTruthy()
    expect(props.recording_id?.description || '').toContain('material_id')

    const mcpListen = mcpTools.find(t => t.name === 'listen_audio_segment')!
    const listenProps = mcpListen.inputSchema.properties as Record<string, { description?: string }>
    expect(listenProps.material_id?.description || '').toContain('search_echo')
    expect(mcpListen.description).toContain('百炼 Key')
    expect(mcpListen.description).not.toContain('切换为百炼')
  })
})

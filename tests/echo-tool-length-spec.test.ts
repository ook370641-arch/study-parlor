import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('@electron/lib/credentials', () => ({
  getSearchApiKey: vi.fn(async () => ''),
  getAsrApiKey: vi.fn(async () => null),
}))

import { ECHO_MCP_BASE_TOOLS, toolsForRole } from '@/lib/echo-tool-catalog'
import { getEchoToolDescriptors, buildLlmToolDefs } from '@electron/lib/echo/tool-defs'
import { BUILTIN_SKILL_FILES } from '@electron/lib/echo/builtin-skills'
import { EchoTeamEngine } from '@electron/lib/echo/team/team-engine'
import { writeMaterialRecords, writeRecordingTranscript } from '@electron/lib/echo/recording-store'

type JsonSchema = { type?: string; description?: string; properties?: Record<string, JsonSchema>; items?: JsonSchema }

function findSaveCardProps(schema: JsonSchema) {
  const props = schema.properties || {}
  const topicsItemProps = props.topics?.items?.properties || {}
  const topicTodosProps = topicsItemProps.todos?.items?.properties || {}
  const cardTodosProps = props.todos?.items?.properties || {}
  const briefProps = props.brief?.properties || {}
  return {
    title: props.title?.description || '',
    topicTitle: topicsItemProps.title?.description || '',
    topicTodoText: topicTodosProps.text?.description || '',
    cardTodoText: cardTodosProps.text?.description || '',
    oneLiner: briefProps.oneLiner?.description || '',
    conclusion: topicsItemProps.conclusions?.items?.description || '',
  }
}

describe('save_event_card 长度与抽象度规范（D50，schema 双声明 + 整理提示词同步，无后端硬截断）', () => {
  it('MCP schema（src/lib/echo-tool-catalog.ts，mcp/tools-defs 直接转发）与主进程工具 schema（electron/lib/echo/tool-defs.ts）字段 description 一致且含长度/反照搬规范', () => {
    const mcpTool = ECHO_MCP_BASE_TOOLS.find(t => t.name === 'save_event_card')!
    const mcpFromToolsForRole = toolsForRole('main').find(t => t.name === 'save_event_card')!
    const localFromDescriptors = getEchoToolDescriptors().find(t => t.name === 'save_event_card')!
    const localFromLlmDefs = buildLlmToolDefs().find(t => t.function.name === 'save_event_card')!
    const localFromLlmParams = localFromLlmDefs.function.parameters as unknown as JsonSchema

    const mcpDesc = findSaveCardProps(mcpTool.inputSchema as JsonSchema)
    expect(findSaveCardProps(mcpFromToolsForRole.inputSchema as JsonSchema)).toEqual(mcpDesc)

    const descA = findSaveCardProps((localFromDescriptors.parameters || localFromDescriptors.inputSchema) as unknown as JsonSchema)
    const descB = findSaveCardProps(localFromLlmParams)
    expect(descA).toEqual(descB)
    // 两套声明所有受规范字段完全一致（共享纯常量防漂移）
    expect(descA).toEqual(mcpDesc)

    expect(mcpDesc.title).toContain('14–22')
    expect(mcpDesc.title).toContain('禁止')
    expect(mcpDesc.topicTitle).toContain('10–18')
    expect(mcpDesc.topicTitle).toContain('22')
    expect(mcpDesc.topicTodoText).toContain('12–22')
    expect(mcpDesc.topicTodoText).toContain('26')
    expect(mcpDesc.topicTodoText).toContain('一个可执行动作')
    expect(mcpDesc.topicTodoText).toContain('禁止整句照搬说话人原话')
    expect(mcpDesc.topicTodoText).toContain('老板实测录音豆长时序识别效果')
    expect(mcpDesc.cardTodoText).toBe(mcpDesc.topicTodoText)
    expect(mcpDesc.oneLiner).toContain('30–50')
    expect(mcpDesc.conclusion).toContain('20–50')
  })

  it('ingest-recording 内联技能与录音主动事件 buildAgentEventPrompt 提示词均包含文案精炼与抽象规范', async () => {
    const skill = BUILTIN_SKILL_FILES.find(s => s.name === 'ingest-recording')!
    expect(skill.content).toContain('文案精炼与抽象规范')
    expect(skill.content).toContain('12–22')
    expect(skill.content).toContain('14–22')
    expect(skill.content).toContain('10–18')

    const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-len-prompt-'))
    const engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
    try {
      writeMaterialRecords(lib, [{
        id: 'rec-len-1', title: '测试长录音', fileName: 'a.m4a', format: 'm4a', sizeBytes: 100, durationSec: 60,
        sourceType: 'pick', status: 'ready', provider: 'dashscope-filetrans', model: 'm', summary: '', tags: [], cardIds: [], createdAt: new Date().toISOString(),
      }])
      writeRecordingTranscript(lib, {
        recordingId: 'rec-len-1', title: '测试长录音', sourceType: 'pick', provider: 'dashscope-filetrans', model: 'm',
        durationSec: 60, createdAt: new Date().toISOString(),
        segments: [{ index: 1, startSec: 0, endSec: 5, text: '测试一句话。', speaker: '说话人1' }],
      })
      const prompt = (engine as unknown as { buildAgentEventPrompt: (ev: unknown, r: string) => string }).buildAgentEventPrompt({
        eventId: 'recording:rec-len-1', type: 'recording.ready', title: '录音转写就绪', summary: '',
        occurredAt: new Date().toISOString(), materialId: 'rec-len-1',
      }, '')
      expect(prompt).toContain('文案精炼与抽象规范')
      expect(prompt).toContain('14–22')
      expect(prompt).toContain('10–18')
      expect(prompt).toContain('12–22')
      expect(prompt).toContain('照搬原话长句')
      expect(prompt).toContain('speaker_map')
    } finally {
      await engine.close()
      fs.rmSync(lib, { recursive: true, force: true })
    }
  })

  it('后端 save_event_card 写卡不做 title/todo 字符硬截断（长字符串原样落盘保留）', async () => {
    const { executeEchoTool } = await import('@electron/lib/echo/tools')
    const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-no-slice-'))
    try {
      const longTodo = '老板在本周五之前完成超长待办描述'.repeat(5)
      const longTitle = '超长标题依然完整保留不截断'.repeat(4)
      const res = await executeEchoTool({ id: 'call-len-1', name: 'save_event_card', args: {
        title: longTitle, summary: 's', category: 'inspiration',
        topics: [{ title: '话题', todos: [{ text: longTodo }] }],
      } }, { libraryPath: lib })
      expect(res.isError).not.toBe(true)
      const cardsDir = path.join(lib, '点亮灯火', 'cards')
      const files = fs.readdirSync(cardsDir).filter(f => f.endsWith('.json'))
      expect(files).toHaveLength(1)
      const saved = JSON.parse(fs.readFileSync(path.join(cardsDir, files[0]), 'utf8'))
      expect(saved.title).toBe(longTitle)
      expect(saved.topics[0].todos[0].text).toBe(longTodo)
    } finally {
      fs.rmSync(lib, { recursive: true, force: true })
    }
  })
})

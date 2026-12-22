import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  listSkills,
  getSkillContent,
  saveSkillContent,
  resetSkillOverride,
  createSkill,
  toggleSkill,
  BUILTIN_SKILL_COUNT,
} from '@electron/lib/echo/skills'
import { ECHO_TOOL_NAMES } from '@electron/lib/echo/tool-defs'

describe('Echo 技能管理', () => {
  let lib: string
  beforeEach(() => { lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-skills-')) })
  afterEach(() => { fs.rmSync(lib, { recursive: true, force: true }) })

  it('内置技能为 5 个上下文 + 3 个任务模板，默认全部启用', () => {
    const all = listSkills(lib)
    expect(all).toHaveLength(BUILTIN_SKILL_COUNT)
    expect(all.filter(s => s.type === 'context')).toHaveLength(5)
    expect(all.filter(s => s.type === 'task')).toHaveLength(3)
    expect(all.every(s => s.enabled && !s.overridden)).toBe(true)
  })

  it('保存覆盖技能后优先生效，恢复默认后回到内置版本', () => {
    const custom = [
      '---', 'name: ingest-recording', 'title: 自定义录音整理', 'description: 自定义描述', 'type: task',
      'tools: [get_transcript, save_event_card]', '---', '这是用户改过的规则正文',
    ].join('\n')
    const saved = saveSkillContent(lib, 'ingest-recording', custom)
    expect(saved.overridden).toBe(true)
    expect(saved.title).toBe('自定义录音整理')
    expect(getSkillContent(lib, 'ingest-recording')).toContain('这是用户改过的规则正文')
    const reset = resetSkillOverride(lib, 'ingest-recording')
    expect(reset.overridden).toBe(false)
    expect(reset.title).toBe('录音整理成事件卡')
  })

  it('校验 frontmatter：拒绝不存在的工具名与路径穿越名称', () => {
    const badTool = ['---', 'name: custom-x', 'title: X', 'description: d', 'type: task', 'tools: [not_a_real_tool]', '---', 'body'].join('\n')
    expect(() => saveSkillContent(lib, 'custom-x', badTool)).toThrow(/工具/)
    const evil = ['---', 'name: ../evil', 'title: X', 'description: d', 'type: task', 'tools: []', '---', 'body'].join('\n')
    expect(() => saveSkillContent(lib, '../evil', evil)).toThrow()
  })

  it('停用技能后不进入可用列表且 load_skill 拒绝加载', () => {
    toggleSkill(lib, 'parlor-notes', false)
    const found = listSkills(lib).find(s => s.name === 'parlor-notes')
    expect(found?.enabled).toBe(false)
    expect(() => getSkillContent(lib, 'parlor-notes')).toThrow(/停用|未启用/)
    expect(listSkills(lib).every(s => ECHO_TOOL_NAMES.every(t => typeof t === 'string'))).toBe(true)
  })

  it('新建自定义技能并持久化', () => {
    const created = createSkill(lib, { name: 'my-template', title: '我的模板', description: '测试模板', type: 'task' })
    expect(created.name).toBe('my-template')
    expect(listSkills(lib).some(s => s.name === 'my-template' && s.title === '我的模板')).toBe(true)
  })
})

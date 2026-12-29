import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ensureTeamSeed, listAgents, upsertAgent, deleteAgent, getAgentMemoryBundle, MAIN_AGENT_ID } from '@electron/lib/echo/team/agent-store'
import { getAgentPaths } from '@electron/lib/echo/team/paths'
import { materializeThreadSkills, teamSkillNamesForAgent } from '@electron/lib/echo/team/skills-mounter'
import { listSkills } from '@electron/lib/echo/skills'

describe('Agent Team 仓库与三空间红线', () => {
  let lib: string, runtimeDir: string, prevRuntime: string | undefined
  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-team-lib-'))
    runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-team-rt-'))
    prevRuntime = process.env.ECHO_TEAM_RUNTIME_DIR
    process.env.ECHO_TEAM_RUNTIME_DIR = runtimeDir
  })
  afterEach(() => {
    if (prevRuntime === undefined) delete process.env.ECHO_TEAM_RUNTIME_DIR
    else process.env.ECHO_TEAM_RUNTIME_DIR = prevRuntime
    fs.rmSync(lib, { recursive: true, force: true })
    fs.rmSync(runtimeDir, { recursive: true, force: true })
  })

  it('首次初始化只有主助理、不预置其他成员，三空间目录齐全且不写学习库原目录', () => {
    fs.mkdirSync(path.join(lib, 'notes'), { recursive: true })
    ensureTeamSeed(lib)
    const agents = listAgents(lib)
    expect(agents[0].id).toBe(MAIN_AGENT_ID)
    expect(agents).toHaveLength(1)
    expect(agents.some(a => a.name === '资料专家' || a.name === '写作专家')).toBe(false)
    for (const a of agents) {
      const p = getAgentPaths(lib, a.id)
      expect(fs.existsSync(p.workspaceDir)).toBe(true)
      expect(fs.existsSync(p.artifactsDir)).toBe(true)
      expect(fs.existsSync(p.memoryIndexPath)).toBe(true)
      expect(fs.existsSync(p.soulPath)).toBe(true)
      expect(p.dir.startsWith(path.join(lib, '点亮灯火') + path.sep)).toBe(true)
    }
    expect(fs.readdirSync(path.join(lib, 'notes'))).toEqual([])
  })

  it('重名拒绝（大小写不敏感）与主助理删除保护', () => {
    ensureTeamSeed(lib)
    upsertAgent(lib, { name: '资料专家' })
    expect(() => upsertAgent(lib, { name: '资料专家' })).toThrow(/已被/)
    expect(() => upsertAgent(lib, { name: '资料专家' })).toThrow()
    expect(() => upsertAgent(lib, { name: ' 资料专家 ' })).toThrow()
    expect(() => upsertAgent(lib, { name: '主助理', isMain: false })).toThrow()
    expect(() => deleteAgent(lib, MAIN_AGENT_ID)).toThrow(/主助理/)
  })

  it('记忆空间按 Agent 隔离；物化技能只包含勾选且启用的技能', () => {
    ensureTeamSeed(lib)
    const custom = upsertAgent(lib, { name: '记账助手', specialty: '整理账目', skillNames: ['parlor-books'], permissionPreset: 'workspace' })
    const p1 = getAgentPaths(lib, custom.id)
    fs.writeFileSync(p1.memoryIndexPath, '# 记账助手记忆\n- 喜欢按周汇总\n', 'utf8')
    const other = upsertAgent(lib, { name: '资料检索员', specialty: '查资料' })
    expect(getAgentMemoryBundle(lib, custom.id)).toContain('喜欢按周汇总')
    expect(getAgentMemoryBundle(lib, other.id)).not.toContain('喜欢按周汇总')

    // 在 skills/ 放一个未勾选技能，确认物化时不包含它
    const unselected = path.join(lib, '点亮灯火', 'skills', 'unselected-skill')
    fs.mkdirSync(unselected, { recursive: true })
    fs.writeFileSync(path.join(unselected, 'SKILL.md'), '---\nname: unselected-skill\ndescription: 不该被挂载\n---\n正文', 'utf8')

    const mat = materializeThreadSkills(lib, `thread-test-1`, ['parlor-books', 'parlor-writing'], {})
    expect(mat.names.sort()).toEqual(['parlor-books', 'parlor-writing'])
    expect(fs.existsSync(path.join(mat.rootDir, 'parlor-books', 'SKILL.md'))).toBe(true)
    expect(fs.existsSync(path.join(mat.rootDir, 'unselected-skill'))).toBe(false)
    expect(fs.existsSync(path.join(mat.rootDir, 'parlor-notes'))).toBe(false)
  })

  it('内置 create-agent 技能通过校验，团队物化辅助函数对所有角色附带且不篡改 skillNames', () => {
    const skill = listSkills(lib).find(s => s.name === 'create-agent')
    expect(skill).toBeTruthy()
    expect(skill?.enabled).toBe(true)
    expect(skill?.tools).toContain('create_agent')

    const input = ['parlor-books']
    expect(teamSkillNamesForAgent(input).sort()).toEqual(['create-agent', 'parlor-books'])
    expect(input).toEqual(['parlor-books'])
  })
})


describe('用户文本 @ 提及解析边界', () => {
  it('支持行首、空格与中文标点后的 @名字，排除 email 与名字前紧挨汉字的情况', async () => {
    const { extractTextMentionIds } = await import('@electron/lib/echo/team/mention-parser')
    const agents = [{ id: 'a1', name: '资料专家' }, { id: 'a2', name: '资料' }]
    expect(extractTextMentionIds('@资料专家 帮我看看', agents)).toEqual(['a1'])
    expect(extractTextMentionIds('请 @资料专家 回答', agents)).toEqual(['a1'])
    expect(extractTextMentionIds('你好，@资料专家！', agents)).toEqual(['a1'])
    expect(extractTextMentionIds('mail@资料.com', agents)).toEqual([])
    // 名字「资料」是「资料专家」前缀，不能误命中
    const r = extractTextMentionIds('@资料专家', agents)
    expect(r).toEqual(['a1'])
  })
})

describe('deleteAgent 路径边界', () => {
  let lib: string
  beforeEach(() => { lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-del-agent-')) })
  afterEach(() => { fs.rmSync(lib, { recursive: true, force: true }) })

  it('非主 Agent 删除成功且目录移除，主助理仍拒绝删除', () => {
    ensureTeamSeed(lib)
    const child = upsertAgent(lib, { name: '临时助手', specialty: '测试' })
    expect(fs.existsSync(getAgentPaths(lib, child.id).dir)).toBe(true)
    expect(() => deleteAgent(lib, child.id)).not.toThrow()
    expect(fs.existsSync(getAgentPaths(lib, child.id).dir)).toBe(false)
    expect(listAgents(lib).some(a => a.id === child.id)).toBe(false)
    expect(() => deleteAgent(lib, MAIN_AGENT_ID)).toThrow(/主助理/)
  })
})

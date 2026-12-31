import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('@electron/lib/credentials', () => ({
  getSearchApiKey: vi.fn(async () => ''),
  getAsrApiKey: vi.fn(async () => null),
}))

import { EchoTeamEngine } from '@electron/lib/echo/team/team-engine'
import { upsertAgent } from '@electron/lib/echo/team/agent-store'
import { listSkills } from '@electron/lib/echo/skills'

describe('录音事件 Prompt 话题路由与 ingest-recording / create-agent 技能契约', () => {
  let lib: string
  let engine: EchoTeamEngine

  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-routing-prompt-'))
    upsertAgent(lib, { name: '成本猎手', specialty: '供应链成本测算与报价谈判专长XYZ' })
    upsertAgent(lib, { name: '意象解读员', specialty: '塔罗牌意象与象征体系研究ABC' })
    engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
  })

  afterEach(async () => {
    await engine.close()
    fs.rmSync(lib, { recursive: true, force: true })
  })

  it('buildAgentEventPrompt 录音分支全文直读+内联话题分流规则，包含成员专长名单、单次 save_event_card 主写与本轮不建团队约束', () => {
    const prompt = (engine as unknown as { buildAgentEventPrompt: (ev: Record<string, unknown>, ctx: string) => string }).buildAgentEventPrompt({
      eventId: 'recording:m-1', type: 'recording.ready', title: '录音就绪', summary: '摘要', occurredAt: new Date().toISOString(), materialId: 'mat-xyz-9',
    }, '')

    expect(prompt).not.toContain('工作 / 学习 / 写作 / 生活')
    expect(prompt).not.toContain('6000')
    expect(prompt).not.toContain('四选一')
    expect(prompt).toContain('# 当前团队成员名单（含专长）')
    expect(prompt).toContain('成本猎手')
    expect(prompt).toContain('供应链成本测算与报价谈判专长XYZ')
    expect(prompt).toContain('意象解读员')
    expect(prompt).toContain('塔罗牌意象与象征体系研究ABC')
    expect(prompt).toContain('main-assistant')

    for (const kw of [
      'propose_agent', 'needs_user', 'in_progress', 'done', 'daily_echo',
      'ownerAgentId', 'ownerName', 'recording_id', 'mat-xyz-9',
      'save_event_card', 'save_todos', 'tag_recording_areas', 'invoke_agent',
      'listen_audio_segment', 'pending', 'memory_candidates', 'brief',
    ]) {
      expect(prompt, kw).toContain(kw)
    }
    expect(prompt).toMatch(/不要[^\n]{0,20}save_todos/)
    expect(prompt).toMatch(/不要[^\n]{0,30}propose_agent/)
    expect(prompt).not.toContain('批准创建并接手')
  })

  it('ingest-recording skill 完整读稿、状态分流、按成员路由、强制 recording_id 与忽略摘要', () => {
    const skill = listSkills(lib).find(s => s.name === 'ingest-recording')!
    expect(skill.type).toBe('task')
    expect(skill.description).toContain('按语义切话题')
    expect(skill.description).toContain('状态分流')
    for (const t of ['get_transcript', 'get_audio_insights', 'listen_audio_segment', 'search_parlor_context', 'save_event_card', 'save_todos', 'tag_recording_areas']) {
      expect(skill.tools).toContain(t)
    }
    expect(skill.content).toContain('next_start_sec')
    expect(skill.content).toContain('recording_id')
    expect(skill.content).toContain('daily_echo')
    expect(skill.content).toContain('ignoredSummary')
    expect(skill.content).toContain('draftMarkdown')
    expect(skill.content).toContain('防注入')
    expect(skill.content).not.toContain('四选一')
  })

  it('create-agent skill 区分非交互 propose_agent 与直接对话 create_agent，并含 8 款头像候选', () => {
    const skill = listSkills(lib).find(s => s.name === 'create-agent')!
    expect(skill.enabled).toBe(true)
    expect(skill.tools).toEqual(expect.arrayContaining(['create_agent', 'propose_agent']))
    expect(skill.content).toContain('propose_agent')
    expect(skill.content).toContain('绝不直接调用 `create_agent`')
    expect(skill.content).toContain('request_user_input')
    expect(skill.content).not.toContain('主动事件等非交互轮时：绝不提议')
    for (const id of ['yier', 'bubu', 'mochi', 'tuanzi', 'dodo', 'dengdeng', 'jolly', 'nailong']) {
      expect(skill.content).toContain(`\`${id}\``)
    }
  })
})

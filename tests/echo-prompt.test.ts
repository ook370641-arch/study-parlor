import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import matter from 'gray-matter'
import { getPromptBundle, buildTurnMessages, SAFETY_PROMPT } from '@electron/lib/echo/prompt-builder'
import type { EchoSession } from '@shared/echo'

describe('Echo 系统提示词分层与卷宗同源', () => {
  let lib: string
  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-prompt-'))
    fs.writeFileSync(path.join(lib, '.profile.json'), JSON.stringify({ name: '阿哲', profile_text: '喜欢海德格尔与卡夫卡，偏好直接说重点', preferred_topics: ['哲学', 'AI'] }))
  })
  afterEach(() => { fs.rmSync(lib, { recursive: true, force: true }) })

  it('包含 4 层提示词，画像层通过 withProfilePrompt 同源注入卷宗', () => {
    const bundle = getPromptBundle(lib)
    expect(bundle.layers.map(l => l.key)).toEqual(['base', 'profile', 'skillIndex', 'safety'])
    expect(bundle.fullSystem).toContain('# 学习者卷宗')
    expect(bundle.fullSystem).toContain('喜欢海德格尔与卡夫卡')
    expect(bundle.fullSystem).toContain(SAFETY_PROMPT)
  })

  it('修改全局卷宗后无需重启立即反映到下一层系统提示词', () => {
    fs.writeFileSync(path.join(lib, '.profile.json'), JSON.stringify({ name: '阿哲', profile_text: '新要求：回答控制在五句话以内', preferred_topics: [] }))
    const b = getPromptBundle(lib)
    expect(b.layers.find(l => l.key === 'profile')?.content).toContain('回答控制在五句话以内')
  })

  it('buildTurnMessages 与预览系统提示词完全一致，并保留原生 tool_calls 消息', () => {
    const session: EchoSession = {
      id: 's1', title: '测试', createdAt: '2026-12-22T00:00:00.000Z', updatedAt: '2026-12-22T00:00:00.000Z',
      turns: [],
      history: [
        { role: 'user', content: '查一下' },
        { role: 'assistant', content: '我查一下', tool_calls: [{ id: 'call_1', name: 'search_echo', arguments: '{"query":"书"}' }] },
        { role: 'tool', tool_call_id: 'call_1', name: 'search_echo', content: '找到 1 条' },
      ],
    }
    const bundle = getPromptBundle(lib)
    const msgs = buildTurnMessages(lib, session, '继续问')
    expect(msgs[0].role).toBe('system')
    expect(msgs[0].content).toBe(bundle.fullSystem)
    const roles = msgs.map(m => m.role)
    expect(roles).toEqual(['system', 'user', 'assistant', 'tool', 'user'])
    expect((msgs[2] as { tool_calls?: unknown }).tool_calls).toBeTruthy()
  })
})

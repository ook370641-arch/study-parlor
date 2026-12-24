import { describe, expect, it, vi, beforeEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('../electron/lib/credentials', () => ({
  getSearchApiKey: vi.fn(async () => ''),
  getAsrApiKey: vi.fn(async () => null),
}))

import { executeEchoTool } from '@electron/lib/echo/tools'
import { ECHO_TOOL_NAMES, getEchoToolDescriptors, buildLlmToolDefs } from '@electron/lib/echo/tool-defs'
import { listSkills } from '@electron/lib/echo/skills'
import { ensureEchoWorkspace, writeJsonAtomic, getEchoDir, saveEchoSettings } from '@electron/lib/echo/storage'
import { writeAudioInsights } from '@electron/lib/echo/audio-service'
import type { TranscriptData } from '@shared/echo'

describe('语音工具与配置页融合后的增量契约（与 T27 echo-audio-tools.test.ts 互补）', () => {
  let lib: string
  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-audio-agent-tools-'))
    ensureEchoWorkspace(lib)
  })

  it('两个语音工具在 tool-defs 中全局唯一注册、默认启用且不被重复列出', () => {
    expect(ECHO_TOOL_NAMES.filter(n => n === 'get_audio_insights')).toHaveLength(1)
    expect(ECHO_TOOL_NAMES.filter(n => n === 'listen_audio_segment')).toHaveLength(1)
    expect(new Set(ECHO_TOOL_NAMES).size).toBe(ECHO_TOOL_NAMES.length)
    expect(buildLlmToolDefs().filter(d => d.function.name === 'get_audio_insights')).toHaveLength(1)
    expect(getEchoToolDescriptors().every(t => t.enabled)).toBe(true)
  })

  it('内置技能 tools 列表全部通过合法性校验，含 get_transcript 的技能同时挂载两个语音工具', () => {
    const skills = listSkills(lib)
    expect(skills.length).toBeGreaterThan(0)
    for (const s of skills.filter(sk => sk.tools.includes('get_transcript'))) {
      expect(s.tools).toContain('get_audio_insights')
      expect(s.tools).toContain('listen_audio_segment')
    }
  })

  it('get_transcript 输出保留说话人标签前缀', async () => {
    const tr: Partial<TranscriptData> = {
      title: '双人录音',
      segments: [{ index: 1, startSec: 0, endSec: 3, text: '我们开始吧', speaker: '说话人1' }],
    }
    fs.writeFileSync(path.join(getEchoDir(lib), 'transcripts', 'abcd1234.json'), JSON.stringify(tr))
    const r = await executeEchoTool({ id: 'c1', name: 'get_transcript', args: { recording_id: 'abcd1234' } }, { libraryPath: lib })
    expect(r.isError).toBe(false)
    expect(r.modelText).toContain('说话人1：我们开始吧')
  })

  it('get_audio_insights 读取本地落盘报告并附带核对逐字稿提醒，不依赖 API Key', async () => {
    writeAudioInsights(lib, {
      recordingId: 'abcd1234', model: 'qwen', generatedAt: '2026-12-24',
      overview: '整体轻松但结尾犹豫', speakers: [{ label: '说话人1', traits: '男声' }],
      events: [{ startSec: 62, endSec: 64, kind: 'hesitation', detail: '停顿两秒' }],
    }, '测试录音')
    const r = await executeEchoTool({ id: 'c2', name: 'get_audio_insights', args: { material_id: 'abcd1234' } }, { libraryPath: lib })
    expect(r.isError).toBe(false)
    expect(r.modelText).toContain('整体轻松但结尾犹豫')
    expect(r.modelText).toContain('get_transcript')
  })

  it('配置页 disabledTools 在工具执行层拦截语音工具', async () => {
    saveEchoSettings(lib, { disabledTools: ['listen_audio_segment'] })
    const r = await executeEchoTool({ id: 'c3', name: 'listen_audio_segment', args: { material_id: 'abcd1234', start_sec: 0, end_sec: 60 } }, { libraryPath: lib })
    expect(r.isError).toBe(true)
    expect(r.modelText).toContain('停用')
  })

  it('非法时间段在 listen_audio_segment 中直接被拒（不消耗 Key 或模型调用）', async () => {
    const r = await executeEchoTool({ id: 'c4', name: 'listen_audio_segment', args: { material_id: 'abcd1234', start_sec: 90, end_sec: 10 } }, { libraryPath: lib })
    expect(r.isError).toBe(true)
    expect(r.modelText).toContain('时间区间无效')
  })
})

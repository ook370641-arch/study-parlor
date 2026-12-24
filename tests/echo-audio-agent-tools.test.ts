import { describe, expect, it, vi, beforeEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

let mockKey: string | null = null
const getAsrApiKeyMock = vi.fn(async () => mockKey)
const generateMock = vi.fn()
const listenMock = vi.fn()

vi.mock('../electron/lib/credentials', () => ({
  getSearchApiKey: vi.fn(async () => ''),
  getAsrApiKey: (...a: unknown[]) => getAsrApiKeyMock(...a),
}))

vi.mock('../electron/lib/echo/audio-service', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../electron/lib/echo/audio-service')>()
  return {
    ...orig,
    generateAndStoreAudioInsights: (...a: unknown[]) => generateMock(...a),
    runListenOnMaterial: (...a: unknown[]) => listenMock(...a),
  }
})

import { executeEchoTool } from '@electron/lib/echo/tools'
import { getEchoToolDescriptors, buildLlmToolDefs } from '@electron/lib/echo/tool-defs'
import { listSkills } from '@electron/lib/echo/skills'
import { ensureEchoWorkspace, saveEchoSettings, writeJsonAtomic, getEchoDir } from '@electron/lib/echo/storage'
import type { TranscriptData } from '@shared/echo'

describe('点亮灯火语音 Agent 工具契约（§7.3–7.4）', () => {
  let lib: string
  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-audio-tools-'))
    ensureEchoWorkspace(lib)
    mockKey = null
    getAsrApiKeyMock.mockClear()
    generateMock.mockReset()
    listenMock.mockReset()
  })

  it('tool-defs 默认启用两个新工具，disabledTools 可屏蔽；内置技能 tools 列表合法且含新工具', () => {
    const descs = getEchoToolDescriptors()
    for (const name of ['get_audio_insights', 'listen_audio_segment']) {
      const d = descs.find(t => t.name === name)
      expect(d).toBeTruthy()
      expect(d!.enabled).toBe(true)
      expect(d!.risk).toBe('read')
    }
    expect(getEchoToolDescriptors(['get_audio_insights']).find(t => t.name === 'get_audio_insights')!.enabled).toBe(false)
    const defs = buildLlmToolDefs([])
    expect(defs.some(d => d.function.name === 'listen_audio_segment')).toBe(true)

    const skills = listSkills(lib)
    expect(skills.length).toBeGreaterThan(0)
    for (const s of skills.filter(sk => sk.tools.includes('get_transcript'))) {
      expect(s.tools).toContain('get_audio_insights')
    }
  })

  it('get_transcript 输出保留说话人标签', async () => {
    const tr: Partial<TranscriptData> = {
      title: '双人录音',
      segments: [{ index: 1, startSec: 0, endSec: 3, text: '我们开始吧', speaker: '说话人1' }],
    }
    fs.writeFileSync(path.join(getEchoDir(lib), 'transcripts', 'abcd1234.json'), JSON.stringify(tr))
    const r = await executeEchoTool({ id: 'c1', name: 'get_transcript', args: { recording_id: 'abcd1234' } }, { libraryPath: lib })
    expect(r.isError).toBe(false)
    expect(r.modelText).toContain('说话人1：我们开始吧')
  })

  it('get_audio_insights：已有落盘报告直接读取，不读 Key 不调模型', async () => {
    const report = {
      recordingId: 'abcd1234', model: 'test', generatedAt: '2026-12-24', overview: '语气轻松，后半段犹豫增多',
      speakers: [{ label: '说话人1', traits: '男声，语速快' }],
      events: [{ startSec: 10, endSec: 12, kind: 'laugh', detail: '轻笑' }],
    }
    writeJsonAtomic(path.join(getEchoDir(lib), 'audio-insights', 'abcd1234.json'), report)
    const r = await executeEchoTool({ id: 'c1', name: 'get_audio_insights', args: { material_id: 'abcd1234' } }, { libraryPath: lib })
    expect(r.isError).toBe(false)
    expect(r.modelText).toContain('语气轻松')
    expect(r.modelText).toContain('轻笑')
    expect(getAsrApiKeyMock).not.toHaveBeenCalled()
  })

  it('get_audio_insights：无报告且无百炼 Key 时返回友好降级文本而不抛错', async () => {
    writeJsonAtomic(path.join(getEchoDir(lib), 'materials.json'), [{ id: 'abcd1234', title: '测试' }])
    const r = await executeEchoTool({ id: 'c1', name: 'get_audio_insights', args: { material_id: 'abcd1234' } }, { libraryPath: lib })
    expect(r.isError).toBe(false)
    expect(r.modelText).toContain('还没有听感报告')
    expect(r.modelText).toContain('get_transcript')
  })

  it('get_audio_insights：pending 状态提示先用 listen_audio_segment，generate=true 时调模型生成', async () => {
    writeJsonAtomic(path.join(getEchoDir(lib), 'materials.json'), [{ id: 'abcd1234', title: '测试', audioInsightsStatus: 'pending' }])
    const rPending = await executeEchoTool({ id: 'c1', name: 'get_audio_insights', args: { material_id: 'abcd1234' } }, { libraryPath: lib })
    expect(rPending.modelText).toContain('后台生成中')

    saveEchoSettings(lib, { asrProvider: 'dashscope' })
    mockKey = 'sk-bailian-test'
    generateMock.mockResolvedValue({ recordingId: 'abcd1234', overview: '新生成报告', speakers: [], events: [] })
    writeJsonAtomic(path.join(getEchoDir(lib), 'materials.json'), [{ id: 'abcd1234', title: '测试' }])
    const rGen = await executeEchoTool({ id: 'c1', name: 'get_audio_insights', args: { material_id: 'abcd1234', generate: true } }, { libraryPath: lib })
    expect(rGen.isError).toBe(false)
    expect(generateMock).toHaveBeenCalledWith(expect.objectContaining({ libraryPath: lib, apiKey: 'sk-bailian-test' }))
  })

  it('listen_audio_segment：非法参数、非百炼/无 Key 均降级返回文本；百炼就绪时调用 runListenOnMaterial 并容错', async () => {
    const bad = await executeEchoTool({ id: 'c1', name: 'listen_audio_segment', args: { material_id: 'abcd1234', start_sec: 20, end_sec: 10 } }, { libraryPath: lib })
    expect(bad.isError).toBe(true)

    saveEchoSettings(lib, { asrProvider: 'volcengine' })
    const nonBailian = await executeEchoTool({ id: 'c1', name: 'listen_audio_segment', args: { material_id: 'abcd1234', start_sec: 0, end_sec: 60 } }, { libraryPath: lib })
    expect(nonBailian.isError).toBe(false)
    expect(nonBailian.modelText).toContain('百炼')

    saveEchoSettings(lib, { asrProvider: 'dashscope' })
    mockKey = null
    const noKey = await executeEchoTool({ id: 'c1', name: 'listen_audio_segment', args: { material_id: 'abcd1234', start_sec: 0, end_sec: 60 } }, { libraryPath: lib })
    expect(noKey.isError).toBe(false)
    expect(noKey.modelText).toContain('尚未配置')

    mockKey = 'sk-bailian-test'
    writeJsonAtomic(path.join(getEchoDir(lib), 'materials.json'), [{ id: 'abcd1234', title: '测试', fileName: 'a.m4a' }])
    listenMock.mockResolvedValueOnce({ materialId: 'abcd1234', startSec: 0, endSec: 600, durationSec: 600, question: '情绪如何', answer: '说话人1在调侃', model: 'm', transcriptExcerpt: '[00:00-00:03] 说话人1：哈哈' })
    const ok = await executeEchoTool({ id: 'c1', name: 'listen_audio_segment', args: { material_id: 'abcd1234', start_sec: 0, end_sec: 900, question: '情绪如何' } }, { libraryPath: lib })
    expect(ok.isError).toBe(false)
    expect(ok.modelText).toContain('说话人1在调侃')
    expect(listenMock).toHaveBeenCalledWith(expect.objectContaining({ startSec: 0, endSec: 900, question: '情绪如何', apiKey: 'sk-bailian-test' }))

    listenMock.mockRejectedValueOnce(new Error('找不到该素材的原始音频文件'))
    const fail = await executeEchoTool({ id: 'c1', name: 'listen_audio_segment', args: { material_id: 'abcd1234', start_sec: 0, end_sec: 60 } }, { libraryPath: lib })
    expect(fail.isError).toBe(true)
    expect(fail.modelText).toContain('找不到该素材的原始音频文件')
  })
})

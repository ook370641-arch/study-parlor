import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const getAsrApiKeyMock = vi.fn()
const runListenOnMaterialMock = vi.fn()

vi.mock('@electron/lib/credentials', () => ({
  getAsrApiKey: (...args: unknown[]) => getAsrApiKeyMock(...args),
  getSearchApiKey: async () => null,
}))

vi.mock('@electron/lib/echo/audio-service', async importOriginal => {
  const actual = await importOriginal<typeof import('@electron/lib/echo/audio-service')>()
  return {
    ...actual,
    runListenOnMaterial: (...args: unknown[]) => runListenOnMaterialMock(...args),
  }
})

import { executeEchoTool } from '@electron/lib/echo/tools'
import { buildLlmToolDefs, getEchoToolDescriptors } from '@electron/lib/echo/tool-defs'
import { ensureEchoWorkspace, saveEchoSettings, writeJsonAtomic } from '@electron/lib/echo/storage'
import { writeAudioInsights } from '@electron/lib/echo/audio-service'
import { listSkills } from '@electron/lib/echo/skills'

const MID = 'mat-audio-1'

describe('T17 语音工具挂载：get_audio_insights 与 listen_audio_segment', () => {
  let lib: string

  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-audio-tools-'))
    ensureEchoWorkspace(lib)
    vi.clearAllMocks()
    getAsrApiKeyMock.mockResolvedValue('test-bailian-key')
    writeJsonAtomic(path.join(lib, '点亮灯火', 'materials.json'), [{
      id: MID, title: '季度复盘会', fileName: 'review.m4a', format: 'm4a', sizeBytes: 1024, durationSec: 900,
      sourceType: 'pick', status: 'ready', provider: 'dashscope', model: 'qwen', summary: '复盘摘要', tags: [], cardIds: [], createdAt: '2026-12-24T00:00:00Z',
    }])
    writeJsonAtomic(path.join(lib, '点亮灯火', 'transcripts', `${MID}.json`), {
      recordingId: MID, title: '季度复盘会', sourceType: 'audio', provider: 'dashscope', model: 'qwen', durationSec: 900, createdAt: '2026-12-24T00:00:00Z',
      segments: [{ index: 1, startSec: 65, endSec: 72, text: '预算就按五万来。' }],
    })
  })

  afterEach(() => {
    fs.rmSync(lib, { recursive: true, force: true })
  })

  it('工具默认启用且风险为 read，可被 disabledTools 关闭', () => {
    const all = getEchoToolDescriptors()
    for (const name of ['get_audio_insights', 'listen_audio_segment']) {
      const d = all.find(t => t.name === name)
      expect(d).toBeTruthy()
      expect(d!.risk).toBe('read')
      expect(d!.enabled).toBe(true)
      expect(buildLlmToolDefs().some(t => t.function.name === name)).toBe(true)
    }
    expect(buildLlmToolDefs(['listen_audio_segment']).some(t => t.function.name === 'listen_audio_segment')).toBe(false)
  })

  it('含 get_transcript 的内置技能同步挂载 get_audio_insights', () => {
    const skills = listSkills(lib)
    for (const name of ['ingest-recording', 'expand-inspiration']) {
      const s = skills.find(x => x.name === name)
      expect(s?.tools).toContain('get_audio_insights')
    }
  })

  it('get_audio_insights 命中本地报告：返回声线/事件并提醒原话须核对逐字稿', async () => {
    writeAudioInsights(lib, {
      recordingId: MID, model: 'qwen-omni', generatedAt: '2026-12-24T01:00:00Z',
      overview: '前半段轻松，谈预算时明显收紧。',
      speakers: [{ label: '说话人1', traits: '语速偏快，声音偏亮' }],
      events: [{ startSec: 62, endSec: 66, kind: 'hesitation', detail: '开口前停顿明显' }],
    }, '季度复盘会')

    const res = await executeEchoTool({ id: 'c1', name: 'get_audio_insights', args: { material_id: MID } }, { libraryPath: lib })
    expect(res.isError).toBe(false)
    expect(res.modelText).toContain('前半段轻松')
    expect(res.modelText).toContain('说话人1')
    expect(res.modelText).toContain('开口前停顿明显')
    expect(res.modelText).toContain('get_transcript')
    expect(runListenOnMaterialMock).not.toHaveBeenCalled()
  })

  it('get_audio_insights 未生成/pending/failed 时给出明确指引而不编造、不擅自烧全篇分析', async () => {
    const none = await executeEchoTool({ id: 'c2', name: 'get_audio_insights', args: { material_id: MID } }, { libraryPath: lib })
    expect(none.isError).toBe(false)
    expect(none.modelText).toContain('尚未生成')
    expect(none.modelText).toContain('listen_audio_segment')

    const matPath = path.join(lib, '点亮灯火', 'materials.json')
    const base = JSON.parse(fs.readFileSync(matPath, 'utf8'))
    writeJsonAtomic(matPath, [{ ...base[0], audioInsightsStatus: 'pending' }])
    const pending = await executeEchoTool({ id: 'c3', name: 'get_audio_insights', args: { material_id: MID } }, { libraryPath: lib })
    expect(pending.modelText).toContain('正在后台生成中')

    writeJsonAtomic(matPath, [{ ...base[0], audioInsightsStatus: 'failed', audioInsightsError: '切片失败' }])
    const failed = await executeEchoTool({ id: 'c4', name: 'get_audio_insights', args: { material_id: MID } }, { libraryPath: lib })
    expect(failed.modelText).toContain('生成失败')
    expect(failed.modelText).toContain('切片失败')
    expect(runListenOnMaterialMock).not.toHaveBeenCalled()
  })

  it('get_audio_insights 被停用时不读文件（W2a 统一拦截）', async () => {
    saveEchoSettings(lib, { disabledTools: ['get_audio_insights'] })
    const res = await executeEchoTool({ id: 'c5', name: 'get_audio_insights', args: { material_id: MID } }, { libraryPath: lib })
    expect(res.isError).toBe(true)
    expect(res.modelText).toContain('停用')
  })

  it('listen_audio_segment 在本地离线转写通道下只要有百炼 Key 即可复听（与 asrProvider 解耦）', async () => {
    saveEchoSettings(lib, { asrProvider: 'local' })
    runListenOnMaterialMock.mockResolvedValue({
      materialId: MID, startSec: 10, endSec: 60, durationSec: 50,
      question: '语气如何？', answer: '语气平稳。', model: 'qwen3.8-omni-flash', transcriptExcerpt: '参考稿',
    })
    const res = await executeEchoTool({ id: 'l-local', name: 'listen_audio_segment', args: { material_id: MID, start_sec: 10, end_sec: 60 } }, { libraryPath: lib })
    expect(res.isError).toBe(false)
    expect(res.modelText).toContain('语气平稳')
    expect(runListenOnMaterialMock).toHaveBeenCalledTimes(1)
    expect(runListenOnMaterialMock.mock.calls[0][0]).toMatchObject({
      libraryPath: lib, apiKey: 'test-bailian-key', startSec: 10, endSec: 60,
    })
  })

  it('listen_audio_segment 任意转写通道无百炼 Key 时说明与转写通道独立并引导 get_transcript，不调用复听', async () => {
    getAsrApiKeyMock.mockResolvedValue(null)
    for (const asrProvider of ['local', 'dashscope'] as const) {
      saveEchoSettings(lib, { asrProvider })
      const noKey = await executeEchoTool({ id: `l-nokey-${asrProvider}`, name: 'listen_audio_segment', args: { material_id: MID, start_sec: 10, end_sec: 60 } }, { libraryPath: lib })
      expect(noKey.isError).toBe(true)
      expect(noKey.modelText).toContain('百炼')
      expect(noKey.modelText).toContain('Key')
      expect(noKey.modelText).toContain('get_transcript')
      expect(noKey.modelText).toMatch(/互不影响|相互独立|独立/)
      expect(noKey.modelText).not.toContain('切换为百炼')
    }
    expect(runListenOnMaterialMock).not.toHaveBeenCalled()
  })

  it('listen_audio_segment 参数非法时拒绝执行', async () => {
    saveEchoSettings(lib, { asrProvider: 'dashscope' })
    const res = await executeEchoTool({ id: 'l3', name: 'listen_audio_segment', args: { material_id: MID, start_sec: 50, end_sec: 20 } }, { libraryPath: lib })
    expect(res.isError).toBe(true)
    expect(res.modelText).toContain('时间区间无效')
    expect(runListenOnMaterialMock).not.toHaveBeenCalled()
  })

  it('listen_audio_segment 正确映射参数并同时返回听感回答与参考逐字稿', async () => {
    saveEchoSettings(lib, { asrProvider: 'dashscope', audioModel: 'qwen-custom-audio', dashscopeWorkspaceId: 'ws-1' })
    runListenOnMaterialMock.mockResolvedValue({
      materialId: MID, startSec: 60, endSec: 660, durationSec: 600,
      question: '他在说预算时犹豫吗？', answer: '说话人1 开口前有明显犹豫。', model: 'qwen-custom-audio',
      transcriptExcerpt: '[01:05-01:12] 预算就按五万来。',
    })
    const res = await executeEchoTool({
      id: 'l4', name: 'listen_audio_segment',
      args: { material_id: MID, start_sec: 60, end_sec: 900, question: '他在说预算时犹豫吗？' },
    }, { libraryPath: lib })
    expect(res.isError).toBe(false)
    expect(runListenOnMaterialMock).toHaveBeenCalledTimes(1)
    const opts = runListenOnMaterialMock.mock.calls[0][0] as Record<string, unknown>
    expect(opts).toMatchObject({
      libraryPath: lib, startSec: 60, endSec: 900, question: '他在说预算时犹豫吗？',
      apiKey: 'test-bailian-key', model: 'qwen-custom-audio', workspaceId: 'ws-1',
    })
    expect((opts.material as { id: string }).id).toBe(MID)
    expect(opts.transcript).toBeTruthy()
    expect(res.modelText).toContain('说话人1 开口前有明显犹豫')
    expect(res.modelText).toContain('预算就按五万来')
    expect(res.modelText).toContain('600 秒')
    expect(res.modelText).toContain('不要凭听感编造')
  })

  it('listen_audio_segment 遇到无原音频素材（示例/纯文本）转为可读工具结果，不抛出崩 turn', async () => {
    saveEchoSettings(lib, { asrProvider: 'dashscope' })
    runListenOnMaterialMock.mockRejectedValue(new Error('找不到该素材的原始音频文件（示例录音或纯文本导入没有可复听的音频）'))
    const res = await executeEchoTool({ id: 'l5', name: 'listen_audio_segment', args: { material_id: MID, start_sec: 0, end_sec: 30 } }, { libraryPath: lib })
    expect(res.isError).toBe(true)
    expect(res.modelText).toContain('没有原声可听')
    expect(res.modelText).toContain('get_transcript')
  })
})

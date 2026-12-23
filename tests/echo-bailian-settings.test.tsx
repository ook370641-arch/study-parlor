import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { EchoSettings } from '@/components/settings/EchoSettings'
import type { EchoAsrPublicSettings, EchoSettings as EchoSettingsType } from '@shared/echo'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn(),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(),
    echoWorkspaceInfo: vi.fn(), echoOpenFolder: vi.fn(), echoHealthCheck: vi.fn(),
    openExternal: vi.fn(),
  },
}))

const baseSettings: EchoSettingsType = {
  followGlobalModel: true, asrProvider: 'openai-compatible', asrBaseUrl: 'https://api.siliconflow.cn/v1',
  asrModel: 'FunAudioLLM/SenseVoiceSmall', volcMode: 'ark', volcResourceId: 'volc.seedasr.auc',
  volcAppId: '', disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false,
}

describe('点亮灯火设置页：百炼统一 Key 与 API 申请引导弹窗', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    vi.mocked(ipc.echoSettingsGet).mockResolvedValue(baseSettings)
    vi.mocked(ipc.echoLlmOptions).mockResolvedValue({ activeId: 'c1', options: [{ id: 'c1', label: 'Kimi', model: 'k', models: ['k'] }] })
    vi.mocked(ipc.echoAsrSettingsGet).mockResolvedValue({
      provider: 'openai-compatible', baseUrl: 'https://api.siliconflow.cn/v1', model: 'FunAudioLLM/SenseVoiceSmall',
      volcMode: 'ark', volcResourceId: 'volc.seedasr.auc', volcAppId: '',
      dashscopeWorkspaceId: '', audioModel: 'qwen3.8-omni-flash', audioInsightEnabled: true, configured: false,
    } as EchoAsrPublicSettings)
    vi.mocked(ipc.echoAsrSettingsSave).mockImplementation(async a => ({
      provider: a.provider ?? 'dashscope', baseUrl: a.baseUrl ?? '', model: a.model ?? '',
      volcMode: 'ark', volcResourceId: 'volc.seedasr.auc', volcAppId: '',
      dashscopeWorkspaceId: a.dashscopeWorkspaceId ?? '', audioModel: a.audioModel ?? 'qwen3.8-omni-flash',
      audioInsightEnabled: a.audioInsightEnabled ?? true, configured: true,
    }))
    vi.mocked(ipc.echoWorkspaceInfo).mockResolvedValue({ rootPath: 'C:/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 })
  })
  afterEach(cleanup)

  it('切换到百炼：预填两个模型与地址、只展示一个共用 Key 输入框，保存参数完整', async () => {
    render(<EchoSettings section="service" />)
    await waitFor(() => expect(screen.getByTestId('echo-asr-provider-select')).toBeVisible())
    fireEvent.change(screen.getByTestId('echo-asr-provider-select'), { target: { value: 'dashscope' } })

    expect(screen.getByTestId('echo-dashscope-panel')).toBeVisible()
    expect(screen.getByText(/百炼 API Key（转写与语音理解共用一个）/)).toBeVisible()
    expect(screen.getByTestId('echo-audio-model-input')).toHaveValue('qwen3.8-omni-flash')
    expect(screen.getByTestId('echo-asr-base-input')).toHaveValue('https://dashscope.aliyuncs.com/api/v1')
    expect(screen.getByTestId('echo-asr-model-input')).toHaveValue('qwen-audio-3.1-asr-flash-filetrans')

    fireEvent.change(screen.getByTestId('echo-asr-key-input'), { target: { value: 'sk-bailian-unified-key' } })
    fireEvent.click(screen.getByTestId('echo-asr-save-btn'))
    await waitFor(() => expect(ipc.echoAsrSettingsSave).toHaveBeenCalledWith(expect.objectContaining({
      provider: 'dashscope',
      baseUrl: 'https://dashscope.aliyuncs.com/api/v1',
      model: 'qwen-audio-3.1-asr-flash-filetrans',
      audioModel: 'qwen3.8-omni-flash',
      apiKey: 'sk-bailian-unified-key',
      audioInsightEnabled: true,
    })))
  })

  it('点击「如何申请 API Key？」打开引导弹窗，支持一键浏览器打开控制台与关闭', async () => {
    render(<EchoSettings section="service" />)
    await waitFor(() => expect(screen.getByTestId('echo-asr-provider-select')).toBeVisible())
    expect(screen.queryByTestId('echo-open-bailian-guide')).toBeNull()

    fireEvent.change(screen.getByTestId('echo-asr-provider-select'), { target: { value: 'dashscope' } })
    fireEvent.click(screen.getByTestId('echo-open-bailian-guide'))
    expect(screen.getByTestId('echo-bailian-guide-modal')).toBeVisible()
    expect(screen.getByText('如何申请阿里云百炼 API Key')).toBeVisible()

    fireEvent.click(screen.getByTestId('echo-bailian-open-console'))
    expect(ipc.openExternal).toHaveBeenCalledWith('https://bailian.console.aliyun.com/')
    fireEvent.click(screen.getByTestId('echo-bailian-open-apikey'))
    expect(ipc.openExternal).toHaveBeenCalledWith('https://bailian.console.aliyun.com/?tab=model#/api-key')

    fireEvent.click(screen.getByTestId('echo-close-bailian-guide'))
    expect(screen.queryByTestId('echo-bailian-guide-modal')).toBeNull()
  })
})

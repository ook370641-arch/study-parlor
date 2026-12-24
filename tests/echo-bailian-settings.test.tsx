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
  followGlobalModel: true, asrProvider: 'dashscope', asrBaseUrl: 'https://dashscope.aliyuncs.com/api/v1',
  asrModel: 'qwen-audio-3.1-asr-flash-filetrans', volcMode: 'ark', volcResourceId: 'volc.seedasr.auc',
  volcAppId: '', disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false,
}

describe('点亮灯火设置页：只保留阿里云百炼单 Key 方案与易读折叠说明', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    vi.mocked(ipc.echoSettingsGet).mockResolvedValue(baseSettings)
    vi.mocked(ipc.echoLlmOptions).mockResolvedValue({ activeId: 'c1', options: [{ id: 'c1', label: 'Kimi', model: 'k', models: ['k'] }] })
    vi.mocked(ipc.echoAsrSettingsGet).mockResolvedValue({
      provider: 'dashscope', baseUrl: 'https://dashscope.aliyuncs.com/api/v1', model: 'qwen-audio-3.1-asr-flash-filetrans',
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

  it('固定只展示百炼：主区人话说明、无供应商下拉，技术参数与模型说明默认收起，保存参数完整', async () => {
    render(<EchoSettings section="service" />)
    await waitFor(() => expect(screen.getByTestId('echo-dashscope-panel')).toBeVisible())

    expect(screen.queryByTestId('echo-asr-provider-select')).toBeNull()
    expect(screen.queryByTestId('echo-asr-preset-siliconflow')).toBeNull()
    expect(screen.queryByTestId('echo-asr-preset-groq')).toBeNull()
    expect(screen.getByText(/一个百炼 Key，就能完整整理录音/)).toBeVisible()
    expect(screen.getByText(/分清谁在说话/)).toBeVisible()
    expect(screen.getByText('百炼 API Key')).toBeVisible()

    const advanced = screen.getByTestId('echo-dashscope-advanced')
    expect(advanced).not.toHaveAttribute('open')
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

  it('旧配置为非百炼时主界面仍只给百炼默认参数，保存自动切到百炼', async () => {
    vi.mocked(ipc.echoAsrSettingsGet).mockResolvedValueOnce({
      provider: 'openai-compatible', baseUrl: 'https://api.siliconflow.cn/v1', model: 'FunAudioLLM/SenseVoiceSmall',
      volcMode: 'ark', volcResourceId: 'volc.seedasr.auc', volcAppId: '',
      dashscopeWorkspaceId: '', audioModel: 'qwen3.8-omni-flash', audioInsightEnabled: true, configured: false,
    } as EchoAsrPublicSettings)
    render(<EchoSettings section="service" />)
    await waitFor(() => expect(screen.getByTestId('echo-asr-key-input')).toBeVisible())
    expect(screen.queryByTestId('echo-asr-provider-select')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-asr-save-btn'))
    await waitFor(() => expect(ipc.echoAsrSettingsSave).toHaveBeenCalledWith(expect.objectContaining({
      provider: 'dashscope',
      baseUrl: 'https://dashscope.aliyuncs.com/api/v1',
      model: 'qwen-audio-3.1-asr-flash-filetrans',
      audioModel: 'qwen3.8-omni-flash',
    })))
  })

  it('高级设置展开交互正常，取消自动听感报告后保存传 false', async () => {
    render(<EchoSettings section="service" />)
    await waitFor(() => expect(screen.getByTestId('echo-dashscope-advanced')).toBeInTheDocument())
    expect(screen.getByTestId('echo-dashscope-advanced')).not.toHaveAttribute('open')
    fireEvent.click(screen.getByText('详细说明与高级设置（已默认配好，一般不用改）'))
    fireEvent.click(screen.getByTestId('echo-audio-insight-toggle'))
    fireEvent.click(screen.getByTestId('echo-asr-save-btn'))
    await waitFor(() => expect(ipc.echoAsrSettingsSave).toHaveBeenCalledWith(expect.objectContaining({
      provider: 'dashscope',
      audioInsightEnabled: false,
    })))
  })

  it('点击「如何申请 API Key？」直接打开引导弹窗，支持一键浏览器打开控制台与关闭', async () => {
    render(<EchoSettings section="service" />)
    await waitFor(() => expect(screen.getByTestId('echo-open-bailian-guide')).toBeVisible())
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

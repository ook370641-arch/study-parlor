import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { EchoSettings } from '@/components/settings/EchoSettings'
import type { EchoAsrPublicSettings, EchoSettings as EchoSettingsType } from '@shared/echo'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn(),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(),
    echoLocalAsrStatus: vi.fn(),
    echoWorkspaceInfo: vi.fn(), echoOpenFolder: vi.fn(), echoHealthCheck: vi.fn(),
    openExternal: vi.fn(),
  },
}))

const baseSettings: EchoSettingsType = {
  followGlobalModel: true, asrProvider: 'local', asrBaseUrl: 'https://dashscope.aliyuncs.com/api/v1',
  asrModel: 'qwen-audio-3.1-asr-flash-filetrans', volcMode: 'ark', volcResourceId: 'volc.seedasr.auc',
  volcAppId: '', disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false,
}

describe('点亮灯火设置页：本地离线 / 阿里云百炼 双选项手动切换', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    vi.mocked(ipc.echoSettingsGet).mockResolvedValue(baseSettings)
    vi.mocked(ipc.echoLlmOptions).mockResolvedValue({ activeId: 'c1', options: [{ id: 'c1', label: 'Kimi', model: 'k', models: ['k'] }] })
    vi.mocked(ipc.echoAsrSettingsGet).mockResolvedValue({
      provider: 'local', baseUrl: 'https://dashscope.aliyuncs.com/api/v1', model: 'qwen-audio-3.1-asr-flash-filetrans',
      volcMode: 'ark', volcResourceId: 'volc.seedasr.auc', volcAppId: '',
      dashscopeWorkspaceId: '', audioModel: 'qwen3.8-omni-flash', audioInsightEnabled: true, configured: false,
    } as EchoAsrPublicSettings)
    vi.mocked(ipc.echoLocalAsrStatus).mockResolvedValue({
      ready: true, modelDir: '/app/resources/models/local-asr', missing: [],
      modelName: 'SenseVoiceSmall-int8 (sherpa-onnx)', license: 'FunASR 模型开源协议 v1.1',
      nativeAddonLoaded: true, detail: '本地离线模型与原生推理组件已就绪（免费、免 Key、音频不出电脑）',
    })
    vi.mocked(ipc.echoAsrSettingsSave).mockImplementation(async a => ({
      provider: a.provider ?? 'local', baseUrl: a.baseUrl ?? '', model: a.model ?? '',
      volcMode: 'ark', volcResourceId: 'volc.seedasr.auc', volcAppId: '',
      dashscopeWorkspaceId: a.dashscopeWorkspaceId ?? '', audioModel: a.audioModel ?? 'qwen3.8-omni-flash',
      audioInsightEnabled: a.audioInsightEnabled ?? true, configured: true,
    }))
    vi.mocked(ipc.echoAsrTest).mockResolvedValue({ ok: true, message: '本地离线语音组件自检通过（无需 API Key）' })
    vi.mocked(ipc.echoWorkspaceInfo).mockResolvedValue({ rootPath: 'C:/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 })
  })
  afterEach(cleanup)

  it('默认本地离线：隐藏 API Key 输入框、显示免费内置与开源署名、技术细节默认收起，保存不带 apiKey', async () => {
    render(<EchoSettings section="service" />)
    await waitFor(() => expect(screen.getByTestId('echo-local-panel')).toBeVisible())

    expect(screen.getByTestId('echo-asr-choice-local')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('echo-asr-choice-dashscope')).toHaveAttribute('aria-checked', 'false')
    expect(screen.queryByTestId('echo-asr-key-input')).toBeNull()
    expect(screen.getByText(/装上就能用，完全离线免费/)).toBeVisible()
    expect(await screen.findByText(/本地离线模型与原生推理组件已就绪/)).toBeVisible()
    expect(screen.getByTestId('echo-local-advanced')).not.toHaveAttribute('open')

    fireEvent.click(screen.getByTestId('echo-open-sensevoice-license'))
    expect(ipc.openExternal).toHaveBeenCalledWith(expect.stringContaining('MODEL_LICENSE'))

    fireEvent.click(screen.getByTestId('echo-asr-save-btn'))
    await waitFor(() => expect(ipc.echoAsrSettingsSave).toHaveBeenCalledWith(expect.objectContaining({ provider: 'local' })))
    const arg = vi.mocked(ipc.echoAsrSettingsSave).mock.calls.at(-1)![0]
    expect('apiKey' in arg).toBe(false)
  })

  it('本地模式点击「测试本地组件」不自动落盘配置，直接自检本地组件并展示结果', async () => {
    render(<EchoSettings section="service" />)
    await waitFor(() => expect(screen.getByTestId('echo-local-panel')).toBeVisible())
    fireEvent.click(screen.getByTestId('echo-asr-test-btn'))
    await waitFor(() => expect(screen.getByTestId('echo-asr-status')).toHaveTextContent('本地离线语音组件自检通过'))
    expect(ipc.echoAsrSettingsSave).not.toHaveBeenCalled()
    expect(ipc.echoAsrTest).toHaveBeenCalledWith(expect.objectContaining({ provider: 'local' }))
  })

  it('切换到阿里云百炼：出现单 Key 输入与申请引导，模型名等技术参数默认收起，保存传完整百炼参数', async () => {
    render(<EchoSettings section="service" />)
    await waitFor(() => expect(screen.getByTestId('echo-local-panel')).toBeVisible())
    fireEvent.click(screen.getByTestId('echo-asr-choice-dashscope'))

    expect(screen.getByTestId('echo-dashscope-panel')).toBeVisible()
    expect(screen.getByText('百炼 API Key')).toBeVisible()
    expect(screen.queryByTestId('echo-local-panel')).toBeNull()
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

  it('百炼高级设置展开交互正常，取消自动听感报告后保存传 false；申请引导弹窗可打开外链与关闭', async () => {
    render(<EchoSettings section="service" />)
    await waitFor(() => expect(screen.getByTestId('echo-asr-choice-dashscope')).toBeVisible())
    fireEvent.click(screen.getByTestId('echo-asr-choice-dashscope'))
    fireEvent.click(screen.getByText('详细说明与高级设置（已默认配好，一般不用改）'))
    fireEvent.click(screen.getByTestId('echo-audio-insight-toggle'))
    fireEvent.click(screen.getByTestId('echo-asr-save-btn'))
    await waitFor(() => expect(ipc.echoAsrSettingsSave).toHaveBeenCalledWith(expect.objectContaining({
      provider: 'dashscope',
      audioInsightEnabled: false,
    })))

    fireEvent.click(screen.getByTestId('echo-open-bailian-guide'))
    expect(screen.getByTestId('echo-bailian-guide-modal')).toBeVisible()
    fireEvent.click(screen.getByTestId('echo-bailian-open-console'))
    expect(ipc.openExternal).toHaveBeenCalledWith('https://bailian.console.aliyun.com/')
    fireEvent.click(screen.getByTestId('echo-bailian-open-apikey'))
    expect(ipc.openExternal).toHaveBeenCalledWith('https://bailian.console.aliyun.com/?tab=model#/api-key')
    fireEvent.click(screen.getByTestId('echo-close-bailian-guide'))
    expect(screen.queryByTestId('echo-bailian-guide-modal')).toBeNull()
  })
})

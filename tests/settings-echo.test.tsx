import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import type { EchoSettings } from '@shared/echo'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    echoWorkspaceInfo: vi.fn(), echoOpenFolder: vi.fn(), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(),
    echoLlmOptions: vi.fn(), echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    llmConfigList: vi.fn().mockResolvedValue({ configs: [], activeId: '' }), llmConfigSaveModels: vi.fn(), llmConfigListModels: vi.fn(),
    getConfig: vi.fn().mockResolvedValue({ apiKey: 'k', baseUrl: 'https://api.kimi.com/coding/v1', model: 'm', libraryPath: '/tmp' }), setupProbeKey: vi.fn(), searchCheckConfig: vi.fn().mockResolvedValue({ configured: false }), setSearchApiKey: vi.fn(), configSetLibraryPath: vi.fn(), patchState: vi.fn(),
  },
}))

import { Settings } from '@/pages/Settings'
import { SettingsNav } from '@/components/settings/SettingsNav'

function renderSettingsPair() {
  return render(<div className="flex h-full"><SettingsNav /><Settings /></div>)
}

const st: EchoSettings = { followGlobalModel: true, asrProvider: 'dashscope', asrBaseUrl: 'https://api.siliconflow.cn/v1', asrModel: 'FunAudioLLM/SenseVoiceSmall', disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false }

describe('全局设置新增「点亮灯火」分区（模型挑选与 ASR 配置入口）', () => {
  beforeEach(() => {
    cleanup()
    vi.mocked((ipc as unknown as { echoLocalAsrStatus: { mockResolvedValue: (v: unknown) => void } }).echoLocalAsrStatus)?.mockResolvedValue({ ready: true, modelDir: 'm', missing: [], modelName: 'SenseVoice', license: 'l', nativeAddonLoaded: true, detail: '本地就绪' })
    vi.clearAllMocks()
    useStore.setState({ briefingTheme: 'newspaper', settingsTarget: null, settingsSection: 'ai', settingsReturnTo: null } as never)
    vi.mocked(ipc.echoSettingsGet).mockResolvedValue(st)
    vi.mocked(ipc.echoSettingsSave).mockImplementation(async p => ({ ...st, ...p }))
    vi.mocked(ipc.echoLlmOptions).mockResolvedValue({ activeId: 'c1', options: [{ id: 'c1', label: 'Kimi', model: 'kimi-k3.1-pro', models: ['k3.1-pro', 'kimi-k3'] }] })
    vi.mocked(ipc.echoAsrSettingsGet).mockResolvedValue({ provider: 'dashscope', baseUrl: st.asrBaseUrl, model: st.asrModel, dashscopeWorkspaceId: '', audioModel: '', audioInsightEnabled: true, configured: false })
    vi.mocked(ipc.echoAsrSettingsSave).mockImplementation(async a => ({ provider: a.provider ?? 'dashscope', baseUrl: a.baseUrl ?? st.asrBaseUrl, model: a.model ?? st.asrModel, configured: true }))
    vi.mocked(ipc.echoWorkspaceInfo).mockResolvedValue({ rootPath: 'C:/lib/点亮灯火', counts: { materials: 1, transcripts: 1, cards: 0 }, sizeBytes: 2048 })
  })
  afterEach(cleanup)

  it('左列出现一级项「点亮灯火」并支持保存独立模型选择与 ASR 配置', async () => {
    renderSettingsPair()
    fireEvent.click(screen.getByTestId('settings-primary-echo'))
    expect(screen.getByTestId('settings-echo-service')).toBeVisible()
    await waitFor(() => expect(screen.getByTestId('echo-asr-choice-dashscope')).toBeVisible())
    fireEvent.click(screen.getByTestId('echo-asr-choice-dashscope'))
    await waitFor(() => expect(screen.getByTestId('echo-asr-key-input')).toBeVisible())
    fireEvent.change(screen.getByTestId('echo-asr-key-input'), { target: { value: 'sk-new-asr' } })
    fireEvent.click(screen.getByTestId('echo-asr-save-btn'))
    await waitFor(() => expect(ipc.echoAsrSettingsSave).toHaveBeenCalledWith(expect.objectContaining({ provider: 'dashscope', apiKey: 'sk-new-asr' })))
  })

  it('配置页提供本地离线/阿里云百炼两个手动选项，本地模式免 Key', async () => {
    renderSettingsPair()
    fireEvent.click(screen.getByTestId('settings-primary-echo'))
    await waitFor(() => expect(screen.getByTestId('echo-asr-card')).toBeVisible())
    fireEvent.click(screen.getByTestId('echo-asr-choice-local'))
    expect(screen.getByTestId('echo-local-panel')).toBeVisible()
    expect(screen.queryByTestId('echo-asr-key-input')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-asr-choice-dashscope'))
    expect(screen.getByTestId('echo-dashscope-panel')).toBeVisible()
    expect(screen.getByTestId('echo-asr-key-input')).toBeVisible()
    expect(screen.queryByTestId('echo-volc-mode-select')).toBeNull()
  })

  it('支持 settingsTarget 直接定位到「点亮灯火 → 存储与目录」并打开文件夹', async () => {
    useStore.setState({ settingsTarget: { primary: 'echo', echo: 'storage' } } as never)
    renderSettingsPair()
    await waitFor(() => expect(screen.getByTestId('settings-echo-storage')).toBeVisible())
    fireEvent.click(screen.getByTestId('echo-open-folder-btn'))
    expect(ipc.echoOpenFolder).toHaveBeenCalled()
  })
})

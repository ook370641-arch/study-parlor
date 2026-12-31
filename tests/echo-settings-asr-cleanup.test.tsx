import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { EchoSettings } from '@/components/settings/EchoSettings'
import { SettingsNav } from '@/components/settings/SettingsNav'
import { classifyIngestFailure } from '@electron/lib/echo/ingest-error'
import type { EchoSettings as EchoSettingsType } from '@shared/echo'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn(),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(),
    echoLocalAsrStatus: vi.fn(), echoLocalAsrPrepare: vi.fn(),
    echoWorkspaceInfo: vi.fn(), echoOpenFolder: vi.fn(), openExternal: vi.fn(),
    setupSelectDirectory: vi.fn(), echoScanRecordingsNow: vi.fn(),
  },
}))

const baseSettings: EchoSettingsType = {
  followGlobalModel: true, asrProvider: 'dashscope', asrBaseUrl: 'https://dashscope.aliyuncs.com/api/v1',
  asrModel: 'qwen-audio-3.1-asr-flash-filetrans', disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false,
}

describe('语音识别设置页去乱与去模型块（记事板 nmyadldoml2mh）', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    useStore.setState({ briefingTheme: 'academic' } as never)
    vi.mocked(ipc.echoSettingsGet).mockResolvedValue(baseSettings)
    vi.mocked(ipc.echoSettingsSave).mockImplementation(async p => ({ ...baseSettings, ...p }))
    vi.mocked(ipc.echoLlmOptions).mockResolvedValue({ activeId: 'c1', options: [{ id: 'c1', label: 'Kimi', model: 'kimi-k3.2', models: ['kimi-k3.2'] }] })
    vi.mocked(ipc.echoAsrSettingsGet).mockResolvedValue({
      provider: 'dashscope', baseUrl: 'https://dashscope.aliyuncs.com/api/v1', model: 'qwen-audio-3.1-asr-flash-filetrans',
      dashscopeWorkspaceId: '', audioModel: 'qwen3.8-omni-flash', audioInsightEnabled: true, configured: true,
    } as never)
    vi.mocked(ipc.echoLocalAsrStatus).mockResolvedValue({
      ready: true, modelDir: '/models', missing: [], modelName: 'SenseVoice', license: 'l', nativeAddonLoaded: true, detail: '本地就绪',
    } as never)
    vi.mocked(ipc.echoWorkspaceInfo).mockResolvedValue({ rootPath: 'C:/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 })
  })
  afterEach(cleanup)

  it('目录项改名为「语音识别」，不再出现「模型与语音识别」', () => {
    render(<SettingsNav />)
    expect(screen.getByTestId('settings-echo-sub-service')).toHaveTextContent('语音识别')
    expect(screen.queryByText('模型与语音识别')).toBeNull()
  })

  it('401 错误提示引导到「设置 → 语音识别」', () => {
    const err = classifyIngestFailure(new Error('HTTP 401 Unauthorized: invalid api key sk-x'))
    expect(err.message).toContain('设置 → 语音识别')
    expect(err.message).not.toContain('模型与语音识别')
  })

  it('删除点亮灯火模型卡；followGlobalModel 已为 true 时不做多余保存', async () => {
    render(<EchoSettings section="service" />)
    await waitFor(() => expect(screen.getByTestId('echo-dashscope-wrapper')).toBeVisible())
    expect(screen.queryByTestId('echo-model-card')).toBeNull()
    expect(screen.queryByTestId('echo-model-save-btn')).toBeNull()
    expect(screen.queryByTestId('echo-follow-global')).toBeNull()
    const card = screen.getByTestId('echo-asr-card')
    expect(card.querySelector('h3')?.textContent).toBe('语音识别')
    expect(ipc.echoSettingsSave).not.toHaveBeenCalled()
  })

  it('旧配置 followGlobalModel:false 在加载后自动归一为跟随全局', async () => {
    vi.mocked(ipc.echoSettingsGet).mockResolvedValue({ ...baseSettings, followGlobalModel: false, llmConfigId: 'c2', model: 'custom-m' })
    render(<EchoSettings section="service" />)
    await waitFor(() => expect(ipc.echoSettingsSave).toHaveBeenCalledTimes(1))
    expect(ipc.echoSettingsSave).toHaveBeenCalledWith({ followGlobalModel: true, llmConfigId: null, model: null })
  })

  it('百炼说明精简为一行提示、热词与上下文输入收进高级设置折叠区、底部状态与按钮分行不挤压', async () => {
    render(<EchoSettings section="service" />)
    await waitFor(() => expect(screen.getByTestId('echo-dashscope-wrapper')).toBeVisible())

    const panel = screen.getByTestId('echo-dashscope-panel')
    expect(panel.textContent?.length).toBeLessThanOrEqual(60)
    expect(panel.textContent).toContain('说话人')
    expect(panel.textContent).toContain('¥0.13')

    const advanced = screen.getByTestId('echo-dashscope-advanced') as HTMLDetailsElement
    expect(advanced).not.toHaveAttribute('open')
    expect(advanced.contains(screen.getByTestId('echo-asr-vocabulary-id'))).toBe(true)
    expect(advanced.contains(screen.getByTestId('echo-asr-context-text'))).toBe(true)

    const status = screen.getByTestId('echo-asr-status')
    const testBtn = screen.getByTestId('echo-asr-test-btn')
    const saveBtn = screen.getByTestId('echo-asr-save-btn')
    const toggleKey = screen.getByTestId('echo-asr-toggle-key')
    // 状态提示与按钮组不在同一行 flex 容器
    expect(saveBtn.parentElement?.contains(status)).toBe(false)
    expect(status.parentElement?.contains(saveBtn)).toBe(false)
    expect(testBtn.className).toContain('whitespace-nowrap')
    expect(testBtn.className).toContain('shrink-0')
    expect(saveBtn.className).toContain('whitespace-nowrap')
    expect(saveBtn.className).toContain('shrink-0')
    expect(toggleKey.className).toContain('whitespace-nowrap')
    expect(toggleKey.className).toContain('shrink-0')
    expect(document.body.textContent).not.toContain('保存语音识别设置（不影响模型选择）')

    vi.mocked(ipc.echoAsrTest).mockResolvedValue({ ok: true, message: '百炼鉴权与模型权限校验通过（同一个 Key 可同时用于说话人转写与语音理解）' })
    fireEvent.click(testBtn)
    await waitFor(() => expect(status).toHaveTextContent('百炼鉴权与模型权限校验通过'))
    expect(saveBtn.textContent).toBe('保存')
  })

  it('API Key 申请弹窗：标题与副标题块级上下排不重叠，关闭按钮单行不折行', async () => {
    render(<EchoSettings section="service" />)
    await waitFor(() => expect(screen.getByTestId('echo-open-bailian-guide')).toBeVisible())
    fireEvent.click(screen.getByTestId('echo-open-bailian-guide'))
    const modal = screen.getByTestId('echo-bailian-guide-modal')
    const h3 = modal.querySelector('h3')!
    const p = h3.parentElement?.querySelector('p')!
    expect(p).toBeTruthy()
    expect(h3.nextElementSibling).toBe(p)
    expect(h3.className).not.toContain('absolute')
    expect(h3.parentElement?.className).toContain('min-w-0')
    const header = h3.parentElement?.parentElement!
    expect(header.className).toContain('flex')
    expect(header.className).toContain('items-start')
    expect(header.className).toContain('justify-between')
    expect(header.className).toContain('gap-4')
    const closeBtn = screen.getByTestId('echo-close-bailian-guide')
    expect(closeBtn.className).toContain('shrink-0')
    expect(closeBtn.className).toContain('whitespace-nowrap')
    expect(closeBtn.textContent).toBe('关闭')
  })
})

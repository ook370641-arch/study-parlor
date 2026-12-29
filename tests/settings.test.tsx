import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import { Settings } from '@/pages/Settings'
import { SettingsNav } from '@/components/settings/SettingsNav'
import { BriefingIconDock } from '@/components/BriefingIconDock'
import { ipc } from '@/lib/ipc'
import type { LlmConfig } from '@shared/index'
import { useStore } from '@/store'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    getConfig: vi.fn(),
    setupProbeKey: vi.fn(),
    setupSelectDirectory: vi.fn(),
    searchCheckConfig: vi.fn(),
    setSearchApiKey: vi.fn(),
    getState: vi.fn().mockResolvedValue({}),
    llmConfigList: vi.fn(),
    llmConfigListModels: vi.fn(),
    llmConfigSaveModels: vi.fn(),
    llmConfigSetActive: vi.fn(),
    llmConfigSave: vi.fn(),
    configSetLibraryPath: vi.fn(),
    patchState: vi.fn(),
  }
}))

const KIMI: LlmConfig = { id: 'cfg-kimi', apiKey: 'sk-kimi-test', baseUrl: 'https://api.kimi.com/coding/v1', model: 'kimi-k3' }
const DS: LlmConfig = { id: 'cfg-ds', apiKey: 'sk-ds-test', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-v4-pro' }

function mockConfigs(configs: LlmConfig[], activeId: string) {
  vi.mocked(ipc.llmConfigList).mockResolvedValue({ configs, activeId })
}

function renderSettingsPair() {
  return render(
    <div className="flex h-full w-full">
      <div className="w-60 shrink-0"><SettingsNav /></div>
      <Settings />
    </div>,
  )
}

describe('Settings · AI 服务', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    vi.mocked(ipc.getConfig).mockResolvedValue({
      apiKey: 'sk-kimi-test', baseUrl: 'https://api.kimi.com/coding/v1',
      model: 'kimi-k3', libraryPath: 'C:/test-library'
    })
    vi.mocked(ipc.setupProbeKey).mockResolvedValue({ ok: true })
    vi.mocked(ipc.llmConfigListModels).mockResolvedValue({ ok: true, models: ['kimi-k2.6', 'kimi-k3'] })
    vi.mocked(ipc.llmConfigSaveModels).mockResolvedValue({ ok: true })
    vi.mocked(ipc.setupSelectDirectory).mockResolvedValue({ canceled: true, path: null })
    vi.mocked(ipc.searchCheckConfig).mockResolvedValue({ configured: false })
    vi.mocked(ipc.setSearchApiKey).mockResolvedValue(undefined)
    vi.mocked(ipc.configSetLibraryPath).mockResolvedValue({ ok: true })
    mockConfigs([KIMI], 'cfg-kimi')
    useStore.setState({ demoNotesHidden: [], writingUIFontSize: 'base', briefingFontSize: 'base', settingsSection: 'ai', settingsTarget: null, settingsReturnTo: null, briefingTheme: 'academic', currentPage: 'settings' } as any)
  })

  it('纯内容壳不含旧来源栏与旧标题，共享 SettingsNav 合并全部全量导航', async () => {
    useStore.setState({ archivedTopics: ['old-topic'] })
    renderSettingsPair()
    await waitFor(() => screen.getByDisplayValue('sk-kimi-test'))
    expect(screen.queryByTestId('briefing-source-sidebar')).toBeNull()
    expect(screen.queryByTestId('briefing-list-column')).toBeNull()
    expect(screen.queryByText(/仪器调校/)).toBeNull()
    expect(screen.getByTestId('settings-page')).toHaveClass('flex')
    expect(screen.getByTestId('settings-primary-general')).toBeInTheDocument()
    expect(screen.getByTestId('settings-primary-profile')).toBeInTheDocument()
    expect(screen.getByTestId('settings-primary-extension')).toBeInTheDocument()
    expect(screen.getByTestId('settings-primary-echo')).toBeInTheDocument()
    expect(screen.getByTestId('settings-extension-terminology')).toBeInTheDocument()
    expect(screen.getByTestId('settings-extension-paintings')).toBeInTheDocument()
    expect(screen.getByTestId('settings-extension-agent')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('settings-general-appearance'))
    expect(screen.getByTestId('settings-painting-delete-toggle')).toBeInTheDocument()
    expect(screen.queryByDisplayValue('sk-kimi-test')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('settings-general-library'))
    expect(screen.getByTestId('settings-library-path-input')).toBeInTheDocument()
    expect(screen.getByTestId('settings-archived-topics')).toBeInTheDocument()
  })

  it('在简报图标坞中点击来源图标退出设置并切换对应来源', async () => {
    useStore.setState({ currentPage: 'settings', briefingSource: 'anthropic' })
    render(<BriefingIconDock theme="academic" dirCollapsed={false} onDirToggleClick={() => {}} />)

    fireEvent.click(await screen.findByTestId('briefing-dock-book'))

    await waitFor(() => expect(useStore.getState().currentPage).toBe('briefing'))
    expect(useStore.getState().briefingSource).toBe('book')
  })

  it('简报设置态图标坞只高亮设置按钮而不误亮来源图标', async () => {
    useStore.setState({ currentPage: 'settings', briefingSource: 'anthropic' })
    render(<BriefingIconDock theme="academic" dirCollapsed={false} onDirToggleClick={() => {}} />)

    expect(await screen.findByTestId('briefing-settings-button')).toHaveAttribute('aria-current', 'page')
    for (const id of ['briefing-dock-study', 'briefing-dock-writing', 'briefing-dock-anthropic', 'briefing-dock-book']) {
      expect(screen.getByTestId(id)).not.toHaveAttribute('aria-current')
    }
  })

  it('设置内容根跟随界面字号缩放，且不内置重复的字号 − ＋ 工具条', async () => {
    renderSettingsPair()
    const page = await screen.findByTestId('settings-page')

    expect(page).toHaveClass('settings-ui-font')
    expect(page).toHaveStyle({ fontSize: '13px' })
    expect(page.style.getPropertyValue('--settings-ui-scale')).toBeTruthy()
    expect(screen.queryByTestId('study-controls-font-size-increase')).toBeNull()
    act(() => { useStore.setState({ writingUIFontSize: 'lg' } as never) })

    await waitFor(() => expect(page).toHaveStyle({ fontSize: '14px' }))
    expect(useStore.getState().briefingFontSize).toBe('base')
  })

  it('设置页不再提供返回夜话按钮', async () => {
    renderSettingsPair()
    expect(await screen.findByTestId('settings-page')).toBeInTheDocument()
    expect(screen.queryByTestId('settings-back-button')).not.toBeInTheDocument()
  })

  it('单配置：维持现状——无切换器，字段回填，有新增入口', async () => {
    renderSettingsPair()
    await waitFor(() => expect(screen.getByDisplayValue('sk-kimi-test')).toBeInTheDocument())
    expect(screen.getByDisplayValue('https://api.kimi.com/coding/v1')).toBeInTheDocument()
    expect(screen.getByDisplayValue('kimi-k3')).toBeInTheDocument()
    expect(screen.queryByTestId('settings-llm-config-chip')).not.toBeInTheDocument()
    expect(screen.getByTestId('settings-add-llm-config')).toBeInTheDocument()
    expect(screen.queryByTestId('settings-activate-llm-config')).not.toBeInTheDocument()
  })

  it('新增：草稿区出现且原配置摘要可见可展开，取消后还原', async () => {
    renderSettingsPair()
    await waitFor(() => screen.getByDisplayValue('sk-kimi-test'))
    fireEvent.click(screen.getByTestId('settings-add-llm-config'))

    const draft = screen.getByTestId('settings-llm-draft')
    expect(draft).toBeInTheDocument()
    // 原配置摘要钉在上方，数据可见（未丢）
    const summary = screen.getByTestId('settings-llm-current-summary')
    expect(summary).toHaveTextContent('Kimi')
    expect(summary).toHaveTextContent('使用中')
    // 草稿字段为空
    expect(within(draft).getByTestId('settings-api-key-input')).toHaveValue('')
    // 取消 → 回到原配置表单
    fireEvent.click(screen.getByTestId('settings-llm-draft-cancel'))
    expect(screen.queryByTestId('settings-llm-draft')).not.toBeInTheDocument()
    expect(screen.getByDisplayValue('sk-kimi-test')).toBeInTheDocument()
  })

  it('草稿保存为新配置：llmConfigSave(null, ...) 且出现切换器', async () => {
    mockConfigs([KIMI], 'cfg-kimi')
    vi.mocked(ipc.llmConfigSave).mockResolvedValue({ ok: true, id: 'cfg-ds' })
    renderSettingsPair()
    await waitFor(() => screen.getByDisplayValue('sk-kimi-test'))
    fireEvent.click(screen.getByTestId('settings-add-llm-config'))

    const draft = screen.getByTestId('settings-llm-draft')
    fireEvent.change(within(draft).getByTestId('settings-api-key-input'), { target: { value: 'sk-ds-test' } })
    fireEvent.change(within(draft).getByTestId('settings-base-url-input'), { target: { value: 'https://api.deepseek.com/v1' } })
    fireEvent.change(within(draft).getByTestId('settings-model-input'), { target: { value: 'deepseek-v4-pro' } })
    // 保存后 list 返回两条
    mockConfigs([KIMI, DS], 'cfg-kimi')
    fireEvent.click(screen.getByTestId('settings-llm-draft-save'))

    await waitFor(() => {
      expect(ipc.llmConfigSave).toHaveBeenCalledWith(null, {
        apiKey: 'sk-ds-test', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-v4-pro', models: []
      })
    })
    await waitFor(() => expect(screen.getAllByTestId('settings-llm-config-chip')).toHaveLength(2))
  })

  it('双配置：chip 切换只换编辑对象，不激活；启用按钮出现', async () => {
    mockConfigs([KIMI, DS], 'cfg-kimi')
    renderSettingsPair()
    await waitFor(() => screen.getByDisplayValue('sk-kimi-test'))
    const chips = screen.getAllByTestId('settings-llm-config-chip')
    expect(chips[0]).toHaveTextContent('使用中')
    // 点第二个 chip → 表单回填 DS，但未激活
    fireEvent.click(chips[1])
    await waitFor(() => expect(screen.getByDisplayValue('sk-ds-test')).toBeInTheDocument())
    expect(screen.getByDisplayValue('deepseek-v4-pro')).toBeInTheDocument()
    expect(ipc.llmConfigSetActive).not.toHaveBeenCalled()
    // 启用按钮可见可用
    const activateBtn = screen.getByTestId('settings-activate-llm-config')
    expect(activateBtn).toBeEnabled()
    vi.mocked(ipc.llmConfigSetActive).mockResolvedValue({ ok: true })
    fireEvent.click(activateBtn)
    await waitFor(() => expect(ipc.llmConfigSetActive).toHaveBeenCalledWith('cfg-ds'))
  })

  it('启用按钮对空 key 配置禁用', async () => {
    const empty: LlmConfig = { id: 'cfg-e', apiKey: '', baseUrl: 'https://x/v1', model: 'm' }
    mockConfigs([KIMI, empty], 'cfg-kimi')
    renderSettingsPair()
    await waitFor(() => screen.getByDisplayValue('sk-kimi-test'))
    fireEvent.click(screen.getAllByTestId('settings-llm-config-chip')[1])
    await waitFor(() => expect(screen.getByTestId('settings-activate-llm-config')).toBeDisabled())
  })

  it('保存激活配置：llmConfigSave(id, ...) 带当前表单值', async () => {
    vi.mocked(ipc.llmConfigSave).mockResolvedValue({ ok: true, id: 'cfg-kimi' })
    renderSettingsPair()
    await waitFor(() => screen.getByDisplayValue('sk-kimi-test'))
    const modelInput = screen.getByTestId('settings-model-input')
    fireEvent.change(modelInput, { target: { value: 'kimi-k3.1' } })
    fireEvent.click(screen.getByTestId('settings-ai-save-button'))
    await waitFor(() => {
      expect(ipc.llmConfigSave).toHaveBeenCalledWith('cfg-kimi', {
        apiKey: 'sk-kimi-test', baseUrl: 'https://api.kimi.com/coding/v1', model: 'kimi-k3.1', models: []
      })
    })
  })

  it('探活后更新 Model 输入框的可选模型列表', async () => {
    renderSettingsPair()
    await waitFor(() => screen.getByDisplayValue('kimi-k3'))

    fireEvent.click(screen.getByTestId('settings-model-refresh'))

    await waitFor(() => expect(ipc.llmConfigListModels).toHaveBeenCalledWith({
      apiKey: 'sk-kimi-test', baseUrl: 'https://api.kimi.com/coding/v1'
    }))
    const input = screen.getByTestId('settings-model-input')
    expect(screen.queryByTestId('settings-model-options')).not.toBeInTheDocument()
    fireEvent.click(input)
    const options = screen.getAllByTestId('settings-model-option')
    expect(options.map(option => option.textContent)).toEqual(['kimi-k2.6', 'kimi-k3'])
    expect(options[0]).toBeVisible()
    fireEvent.click(options[0])
    expect(input).toHaveValue('kimi-k2.6')
    expect(screen.queryByTestId('settings-model-options')).not.toBeInTheDocument()
    expect(ipc.llmConfigSaveModels).toHaveBeenCalledWith('cfg-kimi', ['kimi-k2.6', 'kimi-k3'])
    expect(screen.getByTestId('settings-model-list-status')).toHaveTextContent('已更新，共 2 个模型')
  })

  it('重新进入设置时恢复该配置最近探活的下拉模型', async () => {
    mockConfigs([{ ...KIMI, models: ['kimi-k2.6', 'kimi-k3'] }], 'cfg-kimi')
    renderSettingsPair()

    await waitFor(() => screen.getByDisplayValue('kimi-k3'))
    expect(screen.queryByTestId('settings-model-options')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('settings-model-input'))
    const options = screen.getAllByTestId('settings-model-option')
    expect(options.map(option => option.textContent)).toEqual(['kimi-k2.6', 'kimi-k3'])
    expect(ipc.llmConfigListModels).not.toHaveBeenCalled()
  })

  it('模型列表获取失败时保留当前模型并显示原因', async () => {
    vi.mocked(ipc.llmConfigListModels).mockResolvedValue({ ok: false, reason: 'HTTP 401' })
    renderSettingsPair()
    await waitFor(() => screen.getByDisplayValue('kimi-k3'))

    fireEvent.click(screen.getByTestId('settings-model-refresh'))

    await waitFor(() => expect(screen.getByTestId('settings-model-list-status')).toHaveTextContent('HTTP 401'))
    expect(screen.getByTestId('settings-model-input')).toHaveValue('kimi-k3')
  })

  it('key 为空时验证连接禁用；key 显隐切换保持', async () => {
    renderSettingsPair()
    await waitFor(() => screen.getByDisplayValue('sk-kimi-test'))
    const keyInput = screen.getByTestId('settings-api-key-input')
    expect(keyInput).toHaveAttribute('type', 'password')
    fireEvent.click(screen.getByTestId('settings-api-key-toggle'))
    expect(keyInput).toHaveAttribute('type', 'text')
    fireEvent.change(keyInput, { target: { value: '' } })
    expect(screen.getByTestId('settings-verify-button')).toBeDisabled()
  })

  it('学习库独立保存走 configSetLibraryPath', async () => {
    renderSettingsPair()
    fireEvent.click(screen.getByTestId('settings-general-library'))
    await waitFor(() => screen.getByDisplayValue('C:/test-library'))
    fireEvent.change(screen.getByTestId('settings-library-path-input'), { target: { value: 'D:/new-lib' } })
    fireEvent.click(screen.getByTestId('settings-library-save-button'))
    await waitFor(() => expect(ipc.configSetLibraryPath).toHaveBeenCalledWith('D:/new-lib'))
  })

  it('信息说明显示开关覆盖七类入口并持久化隐藏项', async () => {
    renderSettingsPair()
    await waitFor(() => screen.getByDisplayValue('sk-kimi-test'))
    fireEvent.click(screen.getByTestId('settings-general-appearance'))

    expect(screen.getAllByTestId(/^settings-demo-note-toggle-/)).toHaveLength(7)
    fireEvent.click(screen.getByTestId('settings-demo-note-toggle-study-source'))

    await waitFor(() => expect(useStore.getState().demoNotesHidden).toEqual(['study-source']))
    expect(ipc.patchState).toHaveBeenCalledWith({ demoNotesHidden: ['study-source'] })
  })

  it('报纸主题：页面根铺纸白背景', async () => {
    const { useStore } = await import('@/store')
    useStore.setState({ briefingTheme: 'newspaper' })
    renderSettingsPair()
    await waitFor(() => screen.getByDisplayValue('sk-kimi-test'))
    expect(screen.getByTestId('settings-page').className).toContain('bg-[#f5f2ed]')
    expect(screen.queryByTestId('study-controls-swap-painting')).not.toBeInTheDocument()
    useStore.setState({ briefingTheme: 'academic' })
  })

  it('启用 IPC 抛错：走 onError 而非 unhandled rejection', async () => {
    mockConfigs([KIMI, DS], 'cfg-kimi')
    vi.mocked(ipc.llmConfigSetActive).mockRejectedValue(new Error('IPC boom'))
    renderSettingsPair()
    await waitFor(() => screen.getByDisplayValue('sk-kimi-test'))
    fireEvent.click(screen.getAllByTestId('settings-llm-config-chip')[1])
    await waitFor(() => screen.getByTestId('settings-activate-llm-config'))
    fireEvent.click(screen.getByTestId('settings-activate-llm-config'))
    await waitFor(() => expect(screen.getByTestId('settings-error-display')).toHaveTextContent('IPC boom'))
  })

  it('验证连接 401 映射为「API Key 无效」', async () => {
    vi.mocked(ipc.setupProbeKey).mockRejectedValue(new Error('HTTP 401 UNAUTHORIZED'))
    renderSettingsPair()
    await waitFor(() => screen.getByDisplayValue('sk-kimi-test'))
    fireEvent.click(screen.getByTestId('settings-verify-button'))
    await waitFor(() => expect(screen.getByTestId('settings-verify-status')).toHaveTextContent('API Key 无效'))
  })
})

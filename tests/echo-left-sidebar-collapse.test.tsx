import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Echo } from '@/pages/Echo'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined), getState: vi.fn().mockResolvedValue({}),
    echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: '/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
    echoOpenFolder: vi.fn(), echoListMaterials: vi.fn().mockResolvedValue([]), echoPickAndIngestAudio: vi.fn(),
    echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(), echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(),
    echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(), echoGetTranscript: vi.fn().mockResolvedValue(null),
    echoListCards: vi.fn().mockResolvedValue([]), echoListTodos: vi.fn().mockResolvedValue([]), echoToggleTodo: vi.fn(),
    echoListSessions: vi.fn().mockResolvedValue([]), echoGetSession: vi.fn(), echoCreateSession: vi.fn(), echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(),
    echoSendTurn: vi.fn(), echoAnswerClarify: vi.fn(), echoStopTurn: vi.fn(), echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
    echoSetSessionMaterials: vi.fn().mockResolvedValue({ materialIds: [] }),
    echoSkillsList: vi.fn().mockResolvedValue([]), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn().mockResolvedValue({ fullSystem: '', layers: [] }), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn().mockResolvedValue([]), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn().mockResolvedValue({ options: [] }),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    llmConfigList: vi.fn().mockResolvedValue({ configs: [], activeId: '' }), llmConfigListModels: vi.fn(), llmConfigSaveModels: vi.fn(),
    getConfig: vi.fn(), searchCheckConfig: vi.fn(), getPathForFile: vi.fn(),
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp' }),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true, resolvedCommand: 'codex' }),
    echoTeamUpsertAgent: vi.fn(), echoTeamDeleteAgent: vi.fn(), echoTeamSend: vi.fn().mockResolvedValue({ ok: true }), echoTeamStop: vi.fn(),
    echoTeamApprovalRespond: vi.fn(), echoTeamListArtifacts: vi.fn().mockResolvedValue([]), echoTeamReadFile: vi.fn().mockResolvedValue({ content: '' }),
    echoTeamOpenDir: vi.fn(), echoTeamModels: vi.fn().mockResolvedValue({ models: [] }),
    echoLocalSearch: vi.fn().mockResolvedValue({ items: [], indexedFiles: 0 }), echoLocalSearchPreview: vi.fn(),
    echoBriefingDiff: vi.fn().mockResolvedValue({ items: [], truncated: false }),
    echoBriefingEntrySync: vi.fn().mockResolvedValue(undefined),
    echoMountMaterial: vi.fn(),
  },
}))

vi.mock('@/pages/Settings', () => ({ Settings: () => <div data-testid="mock-echo-settings" /> }))
vi.mock('@/components/echo/EchoMaterialsPanel', () => ({ EchoMaterialsPanel: () => <div data-testid="mock-materials-panel" /> }))
vi.mock('@/components/echo/EchoConfigPanel', () => ({ EchoConfigPanel: () => <div data-testid="mock-config-panel" /> }))

function expectTitlebarSlotButton(btn: HTMLElement) {
  expect(btn.className).toContain('app-no-drag')
  expect(btn.style.width).toBe('28px')
  expect(btn.style.height).toBe('28px')
  expect(btn.closest('[data-testid="echo-left-sidebar"]')).toBeNull()
  expect(btn.parentElement).toHaveAttribute('data-testid', 'echo-titlebar-toggle-slot')
}

describe('Echo 左栏收起与展开（全 A 顶栏：开关移入顶栏左槽且全页唯一）', () => {
  beforeEach(() => {
    cleanup()
    localStorage.clear()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
    useEchoStore.setState({ tab: 'chat', sourceDrawer: null } as never)
    useEchoTeamStore.setState({ activeTarget: 'room', sidePanelOpen: false } as never)
  })

  afterEach(() => cleanup())

  it('展开/收起与切换对话/配置/内嵌设置全程只有一个开关且为同一 DOM 节点、位置不变、持久化生效', async () => {
    render(<Echo />)
    const firstBtn = screen.getByTestId('echo-left-sidebar-toggle')
    const parent = firstBtn.parentElement
    expect(parent).toHaveAttribute('data-testid', 'echo-titlebar-toggle-slot')
    expectTitlebarSlotButton(firstBtn)
    expect(screen.getAllByTestId('echo-left-sidebar-toggle')).toHaveLength(1)
    expect(screen.getByTestId('echo-left-sidebar')).toBeTruthy()
    expect(firstBtn.getAttribute('aria-label')).toBe('收起左栏')
    expect(firstBtn.getAttribute('aria-expanded')).toBe('true')

    fireEvent.click(firstBtn)
    expect(screen.queryByTestId('echo-left-sidebar')).toBeNull()
    expect(screen.queryByTestId('echo-tab-chat')).toBeNull()
    expect(screen.queryByTestId('echo-left-sidebar-expand-bar')).toBeNull()
    expect(screen.getAllByTestId('echo-left-sidebar-toggle')).toHaveLength(1)
    const afterCollapse = screen.getByTestId('echo-left-sidebar-toggle')
    expect(afterCollapse).toBe(firstBtn)
    expect(afterCollapse.parentElement).toBe(parent)
    expect(afterCollapse.getAttribute('aria-label')).toBe('展开左栏')
    expect(afterCollapse.getAttribute('aria-expanded')).toBe('false')
    expect(localStorage.getItem('studyparlor.echo.leftSidebarCollapsed')).toBe('1')

    fireEvent.click(afterCollapse)
    expect(screen.getByTestId('echo-left-sidebar')).toBeTruthy()
    expect(screen.getByTestId('echo-left-sidebar-toggle')).toBe(firstBtn)
    expect(localStorage.getItem('studyparlor.echo.leftSidebarCollapsed')).toBe('0')

    // 收起后依次切 配置 / 对话 / 内嵌设置：按钮仍不卸载、位置不动
    fireEvent.click(afterCollapse) // 再收起
    for (const tabTestId of ['echo-tab-config', 'echo-team-room-btn']) {
      fireEvent.click(afterCollapse) // 展开以点 tab
      fireEvent.click(screen.getByTestId(tabTestId))
      fireEvent.click(screen.getByTestId('echo-left-sidebar-toggle')) // 收起
      expect(screen.queryByTestId('echo-left-sidebar')).toBeNull()
      expect(screen.getByTestId('echo-left-sidebar-toggle')).toBe(firstBtn)
      expect(screen.getByTestId('echo-left-sidebar-toggle').parentElement).toBe(parent)
    }

    // 内嵌设置（收起态）：开关在 mock 设置页外层且不被卸载
    fireEvent.click(afterCollapse) // 展开
    act(() => { useStore.setState({ currentPage: 'settings', settingsReturnTo: 'echo' } as never) })
    expect(await screen.findByTestId('mock-echo-settings')).toBeTruthy()
    expect(screen.getByTestId('echo-left-sidebar-toggle')).toBe(firstBtn)
    expect(firstBtn.parentElement).toBe(parent)
    expect(screen.getByTestId('echo-left-sidebar').contains(firstBtn)).toBe(false)

    // 内嵌设置（收起态）点固定开关可展开
    expect(screen.getByTestId('mock-echo-settings')).toBeTruthy()
    expect(screen.getByTestId('echo-left-sidebar')).toBeTruthy()
    fireEvent.click(firstBtn) // 收起
    expect(screen.queryByTestId('echo-left-sidebar')).toBeNull()
    expect(screen.getByTestId('mock-echo-settings')).toBeTruthy()
    expect(screen.getByTestId('echo-left-sidebar-toggle')).toBe(firstBtn)
  })

  it('刷新后保持收起；非 chat 子页用同一个固定位按钮展开左栏（无旧 expand-bar）', () => {
    localStorage.setItem('studyparlor.echo.leftSidebarCollapsed', '1')
    useEchoStore.setState({ tab: 'materials' } as never)
    render(<Echo />)
    expect(screen.queryByTestId('echo-left-sidebar')).toBeNull()
    expect(screen.queryByTestId('echo-left-sidebar-expand-bar')).toBeNull()
    const btn = screen.getByTestId('echo-left-sidebar-toggle')
    expect(btn.getAttribute('aria-label')).toBe('展开左栏')
    fireEvent.click(btn)
    expect(screen.getByTestId('echo-left-sidebar')).toBeTruthy()
    expect(screen.getByTestId('echo-left-sidebar-toggle')).toBe(btn)
  })
})

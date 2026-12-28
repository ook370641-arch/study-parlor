import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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
    echoListSessions: vi.fn().mockResolvedValue([]), echoGetSession: vi.fn(),
    echoCreateSession: vi.fn(), echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(), echoSendTurn: vi.fn(), echoAnswerClarify: vi.fn(),
    echoStopTurn: vi.fn(), echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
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

describe('Echo 左栏收起与展开', () => {
  beforeEach(() => {
    cleanup()
    localStorage.clear()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
    useEchoStore.setState({ tab: 'chat', sourceDrawer: null } as never)
    useEchoTeamStore.setState({ activeTarget: 'room', sidePanelOpen: false } as never)
  })

  afterEach(() => cleanup())

  it('默认展开，收起按钮在左栏右上角；收起后唯一按钮移到主群聊左上角并持久化', () => {
    render(<Echo />)
    const sidebar = screen.getByTestId('echo-left-sidebar')
    expect(screen.getAllByTestId('echo-left-sidebar-toggle')).toHaveLength(1)
    const collapseBtn = screen.getByTestId('echo-left-sidebar-toggle')
    expect(sidebar.contains(collapseBtn)).toBe(true)
    expect(collapseBtn.getAttribute('aria-label')).toBe('收起左栏')
    expect(collapseBtn.getAttribute('aria-expanded')).toBe('true')

    fireEvent.click(collapseBtn)
    expect(screen.queryByTestId('echo-left-sidebar')).toBeNull()
    expect(screen.queryByTestId('echo-tab-chat')).toBeNull()
    expect(screen.getAllByTestId('echo-left-sidebar-toggle')).toHaveLength(1)
    const expandBtn = screen.getByTestId('echo-left-sidebar-toggle')
    const roomMain = screen.getByTestId('echo-team-room-main')
    expect(roomMain.querySelector('header')?.contains(expandBtn)).toBe(true)
    expect(expandBtn.getAttribute('aria-label')).toBe('展开左栏')
    expect(expandBtn.getAttribute('aria-expanded')).toBe('false')
    expect(localStorage.getItem('studyparlor.echo.leftSidebarCollapsed')).toBe('1')

    fireEvent.click(expandBtn)
    expect(screen.getByTestId('echo-left-sidebar').contains(screen.getByTestId('echo-left-sidebar-toggle'))).toBe(true)
    expect(localStorage.getItem('studyparlor.echo.leftSidebarCollapsed')).toBe('0')
  })

  it('刷新后保持收起；录音/配置/嵌入设置页提供不遮挡内容的展开入口', () => {
    localStorage.setItem('studyparlor.echo.leftSidebarCollapsed', '1')
    useEchoStore.setState({ tab: 'materials' } as never)
    render(<Echo />)
    expect(screen.queryByTestId('echo-left-sidebar')).toBeNull()
    expect(screen.getByTestId('echo-left-sidebar-expand-bar').contains(screen.getByTestId('echo-left-sidebar-toggle'))).toBe(true)

    useStore.setState({ currentPage: 'settings' } as never)
    expect(screen.getByTestId('echo-left-sidebar-expand-bar')).toBeTruthy()
    fireEvent.click(screen.getByTestId('echo-left-sidebar-toggle'))
    expect(screen.getByTestId('echo-left-sidebar')).toBeTruthy()
  })
})

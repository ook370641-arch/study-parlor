import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const browserState = vi.hoisted(() => ({
  url: 'https://example.com/', title: '示例网站', loading: false, canGoBack: false, canGoForward: false, error: null,
}))

vi.mock('@/lib/ipc', () => ({
  ipc: {
    getState: vi.fn().mockResolvedValue({}), patchState: vi.fn().mockResolvedValue(undefined),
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
    llmConfigList: vi.fn().mockResolvedValue({ configs: [], activeId: '' }), getPathForFile: vi.fn(),
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn().mockResolvedValue({
      agents: [{ id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' }],
      roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp',
    }),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true, resolvedCommand: 'codex' }),
    echoTeamUpsertAgent: vi.fn(), echoTeamDeleteAgent: vi.fn(), echoTeamSend: vi.fn(), echoTeamStop: vi.fn(),
    echoTeamApprovalRespond: vi.fn(), echoTeamListArtifacts: vi.fn().mockResolvedValue([]), echoTeamReadFile: vi.fn().mockResolvedValue({ content: '' }), echoTeamOpenDir: vi.fn(), echoTeamModels: vi.fn(),
    echoLocalSearch: vi.fn().mockResolvedValue({ items: [], indexedFiles: 0 }), echoLocalSearchPreview: vi.fn(),
    echoBriefingDiff: vi.fn().mockResolvedValue({ items: [], truncated: false }),
    echoBriefingEntrySync: vi.fn().mockResolvedValue(undefined), echoMountMaterial: vi.fn(),
    browserShow: vi.fn().mockResolvedValue(browserState),
    browserHide: vi.fn().mockResolvedValue(undefined),
    browserSetBounds: vi.fn().mockResolvedValue(undefined),
    browserNavigate: vi.fn().mockResolvedValue(browserState),
    browserGoBack: vi.fn().mockResolvedValue(undefined),
    browserGoForward: vi.fn().mockResolvedValue(undefined),
    browserReload: vi.fn().mockResolvedValue(undefined),
    browserOpenExternal: vi.fn().mockResolvedValue(undefined),
    browserFind: vi.fn().mockResolvedValue(undefined),
    browserStopFind: vi.fn().mockResolvedValue(undefined),
    onBrowserState: vi.fn(() => () => {}),
    onBrowserFindResult: vi.fn(() => () => {}),
    onBrowserShortcut: vi.fn(() => () => {}),
  },
}))

vi.mock('@/pages/Settings', () => ({ Settings: () => <div data-testid="mock-embedded-settings" /> }))
vi.mock('@/components/echo/EchoMaterialsPanel', () => ({ EchoMaterialsPanel: () => <div data-testid="mock-materials-panel" /> }))
vi.mock('@/components/echo/EchoConfigPanel', () => ({ EchoConfigPanel: () => <div data-testid="mock-config-panel" /> }))

import { Echo } from '@/pages/Echo'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'

describe('录音/配置页右侧资产区展开与收起', () => {
  beforeAll(() => {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
  })

  beforeEach(() => {
    cleanup()
    localStorage.clear()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', browserLastUrl: null, browserFavorites: [], notepadOpen: false, paintingPlateEnabled: false } as never)
    useEchoStore.setState({ tab: 'chat', session: null, sessionsMeta: [], streaming: false, materials: [], sourceDrawer: null } as never)
    useEchoTeamStore.setState({
      initialized: true, agents: [], roomItems: [], activeTarget: 'room', sidePanelOpen: false, sideTabsByTarget: {},
    } as never)
  })
  afterEach(() => cleanup())

  for (const tab of ['materials', 'config'] as const) {
    it(`${tab} 页工具条右侧可展开/收起资产区，与群聊共享 sidePanelOpen 状态`, () => {
      useEchoStore.setState({ tab } as never)
      render(<Echo />)

      const toolbar = screen.getByTestId('echo-secondary-toolbar')
      const expandBtn = within(toolbar).getByTestId('echo-side-panel-toggle')
      expect(expandBtn.getAttribute('aria-label')).toBe('展开侧栏')
      expect(toolbar.contains(screen.getByTestId('echo-hover-painting-controls'))).toBe(true)
      expect(screen.queryByTestId('echo-side-panel')).toBeNull()
      expect(screen.getByTestId(tab === 'materials' ? 'mock-materials-panel' : 'mock-config-panel')).toBeTruthy()

      fireEvent.click(expandBtn)
      expect(useEchoTeamStore.getState().sidePanelOpen).toBe(true)
      expect(screen.getByTestId('echo-side-panel')).toBeTruthy()
      expect(localStorage.getItem('studyparlor.echo.sidePanelOpen')).toBe('1')
      expect(screen.getAllByTestId('echo-side-panel-toggle')).toHaveLength(1)
      const collapseBtn = screen.getByLabelText('收起侧栏')
      expect(collapseBtn.getAttribute('data-testid')).toBe('echo-side-panel-toggle')

      fireEvent.click(collapseBtn)
      expect(useEchoTeamStore.getState().sidePanelOpen).toBe(false)
      expect(localStorage.getItem('studyparlor.echo.sidePanelOpen')).toBe('0')
      expect(screen.queryByTestId('echo-side-panel')).toBeNull()
      expect(within(screen.getByTestId('echo-secondary-toolbar')).getByLabelText('展开侧栏')).toBeTruthy()
    })
  }

  it('录音页展开资产区后新标签页与浏览器/检索工具自包含渲染', async () => {
    useEchoStore.setState({ tab: 'materials' } as never)
    render(<Echo />)
    fireEvent.click(within(screen.getByTestId('echo-secondary-toolbar')).getByLabelText('展开侧栏'))

    fireEvent.click(screen.getByTestId('echo-side-panel-new-tab'))
    expect(screen.getByTestId('echo-side-newtab-page')).toBeTruthy()
    fireEvent.click(screen.getByTestId('echo-side-newtab-tool-browser'))
    expect(await screen.findByTestId('echo-side-browser-tab')).toBeTruthy()
    expect(await screen.findByTestId('browser-panel')).toBeTruthy()
    const setAfterBrowser = useEchoTeamStore.getState().sideTabsByTarget.room!
    expect(setAfterBrowser.tabs.map(t => t.kind)).toEqual(['home', 'browser'])

    fireEvent.click(screen.getByTestId('echo-side-panel-new-tab'))
    fireEvent.click(screen.getByTestId('echo-side-newtab-tool-search'))
    expect(await screen.findByTestId('echo-local-search-input')).toBeTruthy()
    await waitFor(() => expect(screen.getByTestId('echo-side-panel')).toBeTruthy())
  })

  it('chat 页原有展开/收起行为不变，内嵌设置页不强加右侧资产区', () => {
    render(<Echo />)
    expect(screen.queryByTestId('echo-secondary-toolbar')).toBeNull()
    expect(screen.queryByTestId('echo-side-panel')).toBeNull()
    const chatExpand = screen.getByTestId('echo-side-panel-toggle')
    expect(chatExpand.getAttribute('aria-label')).toBe('展开侧栏')
    fireEvent.click(chatExpand)
    expect(useEchoTeamStore.getState().sidePanelOpen).toBe(true)
    expect(screen.getByLabelText('收起侧栏')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('收起侧栏'))
    expect(useEchoTeamStore.getState().sidePanelOpen).toBe(false)

    cleanup()
    useStore.setState({ currentPage: 'settings' } as never)
    useEchoStore.setState({ tab: 'materials' } as never)
    render(<Echo />)
    expect(screen.getByTestId('mock-embedded-settings')).toBeTruthy()
    expect(screen.queryByTestId('echo-secondary-toolbar')).toBeNull()
    expect(screen.queryByTestId('echo-side-panel')).toBeNull()
  })
})

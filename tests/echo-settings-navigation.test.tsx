import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import type { EchoSettings } from '@shared/echo'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { Echo } from '@/pages/Echo'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined),
    echoWorkspaceInfo: vi.fn(), echoOpenFolder: vi.fn(), echoListMaterials: vi.fn(), echoPickAndIngestAudio: vi.fn(),
    echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(), echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(),
    echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(), echoGetTranscript: vi.fn(), echoListCards: vi.fn(),
    echoListTodos: vi.fn(), echoToggleTodo: vi.fn(), echoListSessions: vi.fn(), echoGetSession: vi.fn(),
    echoCreateSession: vi.fn(), echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(), echoSendTurn: vi.fn(),
    echoStopTurn: vi.fn(), echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
    echoSkillsList: vi.fn(), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn(), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn(), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn(),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    llmConfigList: vi.fn(), llmConfigListModels: vi.fn(), llmConfigSaveModels: vi.fn(), getConfig: vi.fn(),
    searchCheckConfig: vi.fn(), getPathForFile: vi.fn(),
    echoOnTeamEvent: vi.fn(() => () => {}), echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp' }), echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true }),
  },
}))

const echoSettings: EchoSettings = {
  followGlobalModel: true, asrProvider: 'openai-compatible', asrBaseUrl: 'https://api.siliconflow.cn/v1',
  asrModel: 'm', volcMode: 'ark', volcResourceId: 'volc.seedasr.auc', volcAppId: '',
  disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false,
}

const sessions = [
  { id: 's-main', title: '和 Echo 聊聊', isMain: true, updatedAt: 1, turnCount: 0 },
  { id: 's-2', title: '第二个会话', isMain: false, updatedAt: 2, turnCount: 0 },
]

function sessionDetail(id: string) {
  return { id, title: id, isMain: id === 's-main', turns: [], materialIds: [], summary: '', createdAt: 1, updatedAt: 1 }
}

describe('Echo 专属设置入口与外壳', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    useStore.setState({
      briefingTheme: 'newspaper', currentPage: 'echo', settingsTarget: null, settingsReturnTo: null,
    } as never)
    useEchoStore.setState({
      initialized: false, tab: 'chat', session: null, sessionsMeta: sessions, settings: echoSettings,
      skills: [], tools: [], promptBundle: null, materials: [], sourceDrawer: null,
    } as never)

    vi.mocked(ipc.echoWorkspaceInfo).mockResolvedValue({ rootPath: 'C:/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 })
    vi.mocked(ipc.echoListMaterials).mockResolvedValue([])
    vi.mocked(ipc.echoListSessions).mockResolvedValue(sessions as never)
    vi.mocked(ipc.echoGetSession).mockImplementation(async id => sessionDetail(id) as never)
    vi.mocked(ipc.echoSkillsList).mockResolvedValue([])
    vi.mocked(ipc.echoPromptGet).mockResolvedValue({ fullSystem: '', layers: [] })
    vi.mocked(ipc.echoToolsList).mockResolvedValue([])
    vi.mocked(ipc.echoSettingsGet).mockResolvedValue(echoSettings)
    vi.mocked(ipc.echoLlmOptions).mockResolvedValue({ activeId: 'c1', options: [{ id: 'c1', label: 'Kimi', model: 'k3.1-pro', models: ['k3.1-pro'] }] })
    vi.mocked(ipc.echoAsrSettingsGet).mockResolvedValue({ provider: 'openai-compatible', baseUrl: echoSettings.asrBaseUrl, model: 'm', volcMode: 'ark', volcResourceId: echoSettings.volcResourceId, volcAppId: '', configured: false })
    vi.mocked(ipc.llmConfigList).mockResolvedValue({ configs: [], activeId: '' } as never)
    vi.mocked(ipc.getConfig).mockResolvedValue({ apiKey: '', baseUrl: '', model: '', libraryPath: '' } as never)
    vi.mocked(ipc.searchCheckConfig).mockResolvedValue({ configured: false } as never)
  })

  afterEach(() => {
    cleanup()
    useEchoStore.getState().dispose()
  })

  it('只保留左下角一个设置入口，移除右上齿轮', () => {
    render(<Echo />)
    expect(screen.getByTestId('echo-bottom-settings-btn')).toBeVisible()
    expect(screen.queryByTestId('echo-top-settings-btn')).not.toBeInTheDocument()
  })

  it('从左下角进设置：Echo 侧导原样保留、不跳夜航简报来源栏、内容定位模型与语音识别', async () => {
    render(<Echo />)
    await waitFor(() => expect(ipc.echoListSessions).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByTestId('echo-bottom-settings-btn'))

    await waitFor(() => expect(screen.getByTestId('echo-asr-provider-select')).toBeVisible())
    expect(useStore.getState().currentPage).toBe('settings')
    expect(screen.getByTestId('echo-page')).toBeInTheDocument()
    expect(screen.queryByTestId('briefing-source-sidebar')).not.toBeInTheDocument()
    expect(screen.getByTestId('echo-tab-chat')).toBeVisible()
    expect(screen.getByTestId('echo-tab-materials')).toBeVisible()
    expect(screen.getByTestId('echo-tab-config')).toBeVisible()
    expect(screen.getByTestId('echo-team-room-btn')).toBeVisible()
    expect(screen.getByTestId('settings-primary-echo')).toBeInTheDocument()
    expect(screen.getByTestId('settings-echo-service')).toBeVisible()
    expect(ipc.echoListSessions).toHaveBeenCalledTimes(1)
  })

  it('在设置页点击侧导标签、会话或返回按钮都能回到 Echo 对应视图', async () => {
    render(<Echo />)
    await waitFor(() => expect(ipc.echoGetSession).toHaveBeenCalled())

    fireEvent.click(screen.getByTestId('echo-bottom-settings-btn'))
    await screen.findByTestId('echo-asr-provider-select')
    fireEvent.click(screen.getByTestId('echo-tab-materials'))
    expect(useStore.getState().currentPage).toBe('echo')
    expect(useEchoStore.getState().tab).toBe('materials')
    expect(screen.queryByTestId('settings-page')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('echo-bottom-settings-btn'))
    await screen.findByTestId('echo-asr-provider-select')
    fireEvent.click(screen.getByTestId('echo-team-room-btn'))
    await waitFor(() => expect(useStore.getState().currentPage).toBe('echo'))
    expect(useEchoTeamStore.getState().activeTarget).toBe('room')
    expect(useEchoStore.getState().tab).toBe('chat')

    fireEvent.click(screen.getByTestId('echo-bottom-settings-btn'))
    await screen.findByTestId('echo-asr-provider-select')
    fireEvent.click(screen.getByTestId('settings-back-button'))
    expect(useStore.getState().currentPage).toBe('echo')
    expect(screen.queryByTestId('settings-page')).not.toBeInTheDocument()
  })

  it('记录设置来源页；非 Echo 来源仍使用原全局设置外壳', async () => {
    useStore.setState({ currentPage: 'briefing' })
    await useStore.getState().goto('settings')
    expect(useStore.getState().settingsReturnTo).toBe('briefing')
  })
})

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import type { EchoTeamSnapshot } from '@shared/echo'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    getState: vi.fn().mockResolvedValue({}), patchState: vi.fn().mockResolvedValue(undefined),
    echoWorkspaceInfo: vi.fn(), echoOpenFolder: vi.fn(), echoListMaterials: vi.fn(), echoPickAndIngestAudio: vi.fn(),
    echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(), echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(),
    echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(), echoGetTranscript: vi.fn(), echoListCards: vi.fn(),
    echoListTodos: vi.fn(), echoToggleTodo: vi.fn(), echoListSessions: vi.fn(), echoGetSession: vi.fn(),
    echoCreateSession: vi.fn(), echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(), echoSendTurn: vi.fn(), echoAnswerClarify: vi.fn().mockResolvedValue({ ok: true }),
    echoStopTurn: vi.fn(), echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
    echoSkillsList: vi.fn(), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn(), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn(), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn(),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    llmConfigList: vi.fn(), getPathForFile: vi.fn(() => '/tmp/mock-audio.mp3'),
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn(), echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true }),
    echoTeamUpsertAgent: vi.fn(), echoTeamDeleteAgent: vi.fn(), echoTeamSend: vi.fn().mockResolvedValue({ ok: true }), echoTeamStop: vi.fn(),
    echoTeamApprovalRespond: vi.fn(), echoTeamListArtifacts: vi.fn(), echoTeamReadFile: vi.fn(), echoTeamOpenDir: vi.fn(), echoTeamModels: vi.fn().mockResolvedValue({ models: [] }),
    echoLocalSearch: vi.fn().mockResolvedValue({ items: [], indexedFiles: 0 }), echoLocalSearchPreview: vi.fn(), echoLocalSearchReindex: vi.fn(),
  },
}))

import { Echo } from '@/pages/Echo'

function snap(): EchoTeamSnapshot {
  return {
    agents: [
      { id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' },
      { id: 'agent-a', name: '资料专家', avatarId: 'yier', specialty: '查资料', harness: 'codex', soul: '', skillNames: ['parlor-notes'], permissionPreset: 'workspace', createdAt: '2', updatedAt: '2' },
      { id: 'agent-b', name: '写作专家', avatarId: 'mochi', specialty: '写稿', harness: 'codex', soul: '', skillNames: ['parlor-writing'], permissionPreset: 'workspace', createdAt: '3', updatedAt: '3' },
    ],
    roomItems: [],
    privateThreads: {
      'agent-a': { id: 'private-agent-a', agentId: 'agent-a', scope: 'private', title: 'A私聊', turns: [], updatedAt: '1' },
      'agent-b': { id: 'private-agent-b', agentId: 'agent-b', scope: 'private', title: 'B私聊', turns: [], updatedAt: '1' },
    },
    runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp',
  }
}

describe('Agent Team 导航与窗口草稿隔离', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    vi.mocked(ipc.echoWorkspaceInfo).mockResolvedValue({ rootPath: '/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 })
    vi.mocked(ipc.echoListMaterials).mockResolvedValue([])
    vi.mocked(ipc.echoListSessions).mockResolvedValue([])
    vi.mocked(ipc.echoSkillsList).mockResolvedValue([])
    vi.mocked(ipc.echoPromptGet).mockResolvedValue({ fullSystem: '', layers: [] } as never)
    vi.mocked(ipc.echoToolsList).mockResolvedValue([])
    vi.mocked(ipc.llmConfigList).mockResolvedValue([] as never)
    vi.mocked(ipc.echoTeamSnapshot).mockResolvedValue(snap())
    useStore.setState({ briefingTheme: 'newspaper', currentPage: 'echo', paintingPlateEnabled: false } as never)
    useEchoStore.setState({ tab: 'chat', session: null, sessionsMeta: [], streaming: false } as never)
    useEchoTeamStore.setState({
      initialized: false, agents: [], roomItems: [], privateThreads: {}, runningByKey: {},
      artifacts: {}, memoryFiles: {}, activeTarget: 'room', privateTab: 'chat',
      draftsByTarget: {}, mentionsByTarget: {}, error: null, preview: null, editorOpen: null,     })
  })
  afterEach(() => { cleanup() })

  it('未发送草稿按聊天目标隔离保留：主群聊/资料专家/写作专家互不串字', async () => {
    render(<Echo />)
    await screen.findByTestId('echo-team-composer-input')
    fireEvent.change(screen.getByTestId('echo-team-composer-input'), { target: { value: '群聊里的草稿' } })

    fireEvent.click(screen.getByTestId('echo-team-agent-item-agent-a'))
    await screen.findByTestId('echo-team-agent-main')
    fireEvent.change(screen.getByTestId('echo-team-composer-input'), { target: { value: '只给资料专家的私聊草稿' } })

    fireEvent.click(screen.getByTestId('echo-team-agent-item-agent-b'))
    expect((screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement).value).toBe('')

    fireEvent.click(screen.getByTestId('echo-team-agent-item-agent-a'))
    expect((screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement).value).toBe('只给资料专家的私聊草稿')

    fireEvent.click(screen.getByTestId('echo-team-room-btn'))
    expect((screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement).value).toBe('群聊里的草稿')
  })

  it('切换标签到配置再切回对话保留当前窗口与草稿；去封面再返回仍在同一目标窗口', async () => {
    render(<Echo />)
    await screen.findByTestId('echo-team-composer-input')
    fireEvent.click(screen.getByTestId('echo-team-agent-item-agent-a'))
    fireEvent.change(screen.getByTestId('echo-team-composer-input'), { target: { value: '留在A窗口的草稿' } })

    fireEvent.click(screen.getByTestId('echo-tab-config'))
    expect(screen.queryByTestId('echo-team-composer-input')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-team-agent-item-agent-a'))
    expect(useEchoTeamStore.getState().activeTarget).toBe('agent-a')
    expect((screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement).value).toBe('留在A窗口的草稿')

    useStore.setState({ currentPage: 'cover' } as never)
    useStore.setState({ currentPage: 'echo' } as never)
    expect(useEchoTeamStore.getState().activeTarget).toBe('agent-a')
  })

  it('@ 成员胶囊按目标窗口独立，发送携带 mentionAgentIds 并清空输入框', async () => {
    render(<Echo />)
    await screen.findByTestId('echo-team-composer-input')
    fireEvent.click(screen.getByTestId('echo-team-mount-material-btn'))
    fireEvent.click(screen.getByTestId('echo-composer-plus-mention-entry'))
    fireEvent.click(screen.getByTestId('echo-team-mention-pick-agent-a'))
    fireEvent.click(screen.getByTestId('echo-composer-plus-done'))
    expect(screen.getByTestId('echo-composer-mention-chip-agent-a')).toBeTruthy()

    // 切到资料专家窗口：群聊里的 @胶囊不跟过来
    fireEvent.click(screen.getByTestId('echo-team-agent-item-agent-a'))
    expect(screen.queryByTestId('echo-composer-mention-chip-agent-a')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-team-room-btn'))
    expect(screen.getByTestId('echo-composer-mention-chip-agent-a')).toBeTruthy()

    fireEvent.change(screen.getByTestId('echo-team-composer-input'), { target: { value: '核对原话' } })
    fireEvent.click(screen.getByTestId('echo-team-send'))
    await waitFor(() => expect(ipc.echoTeamSend).toHaveBeenCalledWith(expect.objectContaining({ target: 'room', text: '核对原话', mentionAgentIds: ['agent-a'] })))
    await waitFor(() => expect((screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement).value).toBe(''))
  })

  it('新建 Agent 弹窗 Esc 关闭且名字重名时显示错误提示', async () => {
    vi.mocked(ipc.echoTeamUpsertAgent).mockResolvedValueOnce({ ok: false, error: '名字「资料专家」已被使用' })
    render(<Echo />)
    await screen.findByTestId('echo-team-add-agent')
    fireEvent.click(screen.getByTestId('echo-team-add-agent'))
    fireEvent.change(await screen.findByTestId('echo-agent-name-input'), { target: { value: '资料专家' } })
    fireEvent.click(screen.getByTestId('echo-agent-save'))
    await screen.findByTestId('echo-agent-editor-error')
    fireEvent.keyDown(window, { key: 'Escape' })
    await screen.findByTestId('echo-agent-discard-confirm')
    fireEvent.click(screen.getByTestId('echo-agent-discard-confirm'))
    await waitFor(() => expect(screen.queryByTestId('echo-agent-editor-modal')).toBeNull())
  })
})

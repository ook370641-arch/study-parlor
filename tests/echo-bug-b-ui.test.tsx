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
    echoTeamUpsertAgent: vi.fn(), echoTeamDeleteAgent: vi.fn(), echoTeamSend: vi.fn(), echoTeamStop: vi.fn(),
    echoTeamApprovalRespond: vi.fn(), echoTeamListArtifacts: vi.fn(), echoTeamReadFile: vi.fn(), echoTeamOpenDir: vi.fn(), echoTeamModels: vi.fn(),
  },
}))

import { Echo } from '@/pages/Echo'

function makeSnapshot(): EchoTeamSnapshot {
  return {
    agents: [
      { id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' },
      { id: 'agent-lib', name: '资料专家', avatarId: 'yier', specialty: '查资料', harness: 'codex', soul: '', skillNames: ['parlor-notes'], permissionPreset: 'workspace', createdAt: '2', updatedAt: '2' },
    ],
    roomItems: [], privateThreads: { 'agent-lib': { id: 'private-agent-lib', agentId: 'agent-lib', scope: 'private', title: '私聊', turns: [], updatedAt: '2' } },
    runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp',
  }
}

function setupMocks() {
  vi.mocked(ipc.echoWorkspaceInfo).mockResolvedValue({ rootPath: '/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 })
  vi.mocked(ipc.echoListMaterials).mockResolvedValue([])
  vi.mocked(ipc.echoListSessions).mockResolvedValue([])
  vi.mocked(ipc.echoSkillsList).mockResolvedValue([])
  vi.mocked(ipc.echoPromptGet).mockResolvedValue({ fullSystem: '', layers: [] } as never)
  vi.mocked(ipc.echoToolsList).mockResolvedValue([])
  vi.mocked(ipc.llmConfigList).mockResolvedValue([] as never)
  vi.mocked(ipc.echoTeamSnapshot).mockResolvedValue(makeSnapshot())
}

describe('点亮灯火 Agent Team 外壳与侧导 UI', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(ipc.getState).mockResolvedValue({} as never)
    setupMocks()
    useStore.setState({ briefingTheme: 'academic', paintingPlateEnabled: false } as never)
    useEchoStore.setState({ tab: 'chat', session: null, sessionsMeta: [], streaming: false } as never)
    useEchoTeamStore.setState({ initialized: false, agents: [], roomItems: [], activeTarget: 'room', privateTab: 'chat', runningByKey: {}, privateThreads: {}, artifacts: {}, memoryFiles: {}, sidePanelOpen: true, sideTabsByTarget: {} } as never)
  })
  afterEach(() => { cleanup() })

  it('左栏顶部为精简「主对话」行（15px 线性图标+主对话，无玩偶头像/成员数副标题），下方是各成员固定窗口列表', async () => {
    render(<Echo />)
    await waitFor(() => expect(screen.getByTestId('echo-team-room-btn')).toBeVisible())
    const roomBtn = screen.getByTestId('echo-team-room-btn')
    expect(roomBtn.textContent).toContain('主对话')
    expect(roomBtn.textContent).not.toContain('位成员')
    expect(roomBtn.querySelector('img[data-testid="echo-avatar"]')).toBeNull()
    expect(screen.getByTestId('echo-team-agent-item-agent-lib')).toBeVisible()
    expect(screen.getByText('资料专家')).toBeVisible()
  })

  it('切到成员私聊后无旧子页签，右侧首页固定为与会话绑定的任务与事项', async () => {
    render(<Echo />)
    await screen.findByTestId('echo-team-agent-item-agent-lib')
    fireEvent.click(screen.getByTestId('echo-team-agent-item-agent-lib'))
    await waitFor(() => expect(screen.getByTestId('echo-team-agent-main')).toBeVisible())
    expect(screen.queryByTestId('echo-team-subtab-artifacts')).not.toBeInTheDocument()
    expect(await screen.findByTestId('echo-side-tab-home')).toHaveTextContent('任务与事项')
    expect(await screen.findByTestId('echo-side-home')).toHaveTextContent('任务与事项')
    expect(screen.queryByTestId('echo-side-group-artifacts')).not.toBeInTheDocument()
    expect(screen.queryByTestId('echo-side-group-memory')).not.toBeInTheDocument()
  })

  it('成员窗口可编辑头像并持久化（调用 upsertAgent）', async () => {
    vi.mocked(ipc.echoTeamUpsertAgent).mockImplementation(async (input: Record<string, unknown>) => ({ ok: true, agent: { ...makeSnapshot().agents[1], ...input } as never }))
    render(<Echo />)
    await screen.findByTestId('echo-team-edit-agent-agent-lib')
    fireEvent.click(screen.getByTestId('echo-team-edit-agent-agent-lib'))
    fireEvent.change(await screen.findByTestId('echo-agent-name-input'), { target: { value: '阅读专家' } })
    fireEvent.click(screen.getByTestId('echo-agent-save'))
    await waitFor(() => expect(ipc.echoTeamUpsertAgent).toHaveBeenCalledWith(expect.objectContaining({ id: 'agent-lib', name: '阅读专家' })))
  })

  it('左下只保留设置/封面/版式 3 个轻量入口，移除画框开关与顶部返回封面条', async () => {
    const painting = { id: 'p1', url: 'data:image/svg+xml,<svg/>', title: '测试画作', artist: 'tester' }
    useStore.setState({ currentPaintings: { ...useStore.getState().currentPaintings, briefing: painting } } as never)
    render(<Echo />)
    await screen.findByTestId('echo-rail-controls')
    const rail = screen.getByTestId('echo-rail-controls')
    expect(rail.querySelectorAll('button').length).toBe(3)
    expect(screen.queryByTestId('painting-plate-toggle')).toBeNull()
    expect(screen.queryByTestId('echo-back-cover')).toBeNull()
    expect(screen.getByTestId('echo-rail-back-cover')).toBeVisible()
    fireEvent.click(screen.getByTestId('briefing-theme-toggle'))
    await waitFor(() => expect(rail.querySelectorAll('button').length).toBe(3))
    expect(screen.queryByTestId('painting-plate-toggle')).toBeNull()
  })
})

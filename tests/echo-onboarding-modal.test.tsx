import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { EchoAgentProfile } from '@shared/echo'

const { mainAgent } = vi.hoisted(() => ({
  mainAgent: {
    id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹',
    isMain: true, harness: 'codex', model: null, reasoningEffort: null, soul: 'soul',
    skillNames: [] as string[], permissionPreset: 'workspace', includeGlobalProfile: true, createdAt: '1', updatedAt: '1',
  } satisfies EchoAgentProfile,
}))
const childAgent: EchoAgentProfile = {
  id: 'agent-child-1', name: '小书童', avatarId: 'yier', specialty: '整理书摘',
  harness: 'codex', model: null, reasoningEffort: null, soul: '',
  skillNames: ['parlor-notes', 'parlor-books'], permissionPreset: 'workspace', includeGlobalProfile: false, createdAt: '2', updatedAt: '2',
}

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
    echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [mainAgent], roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp' }),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true, resolvedCommand: 'codex' }),
    echoTeamUpsertAgent: vi.fn(), echoTeamDeleteAgent: vi.fn(), echoTeamSend: vi.fn().mockResolvedValue({ ok: true }), echoTeamStop: vi.fn(),
    echoTeamApprovalRespond: vi.fn(), echoTeamListArtifacts: vi.fn().mockResolvedValue([]), echoTeamReadFile: vi.fn().mockResolvedValue({ content: '' }),
    echoTeamOpenDir: vi.fn(), echoTeamModels: vi.fn().mockResolvedValue({ models: [] }),
    echoLocalSearch: vi.fn().mockResolvedValue({ items: [], indexedFiles: 0 }), echoLocalSearchPreview: vi.fn(),
    echoBriefingDiff: vi.fn().mockResolvedValue({ items: [], truncated: false }),
    echoBriefingEntrySync: vi.fn().mockResolvedValue(undefined),
    echoBriefingSyncNow: vi.fn().mockResolvedValue({ batchId: 'b1', changeCount: 0, summaryUpdated: 0, baseline: false }),
    echoMountMaterial: vi.fn(),
  },
}))

vi.mock('@/pages/Settings', () => ({ Settings: () => <div data-testid="mock-echo-settings" /> }))
vi.mock('@/components/echo/EchoMaterialsPanel', () => ({ EchoMaterialsPanel: () => <div data-testid="mock-materials-panel" /> }))
vi.mock('@/components/echo/EchoConfigPanel', () => ({ EchoConfigPanel: () => <div data-testid="mock-config-panel" /> }))

const memoryStore = new Map<string, string>()
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: {
    get length() { return memoryStore.size },
    key: (index: number) => Array.from(memoryStore.keys())[index] ?? null,
    getItem: (key: string) => memoryStore.get(key) ?? null,
    setItem: (key: string, value: string) => { memoryStore.set(key, String(value)) },
    removeItem: (key: string) => { memoryStore.delete(key) },
    clear: () => { memoryStore.clear() },
  },
})

import { ipc } from '@/lib/ipc'
import { Echo } from '@/pages/Echo'
import { EchoOnboardingModal } from '@/components/echo/EchoOnboardingModal'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'

const origPickAudio = useEchoStore.getState().pickAudio
const origUseFixture = useEchoStore.getState().useFixture
const KEY = 'studyparlor.echo.onboarding.v1'

beforeEach(() => {
  cleanup()
  localStorage.clear()
  vi.clearAllMocks()
  useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
  useEchoTeamStore.getState().dispose()
  useEchoStore.getState().dispose()
  useEchoTeamStore.setState({ initialized: true, agents: [mainAgent], editorOpen: null, activeTarget: 'room', lastAgentError: null, error: null })
  useEchoStore.setState({
    initialized: true, tab: 'chat', onboardingOpen: false, materials: [], sourceDrawer: null,
    pickAudio: origPickAudio, useFixture: origUseFixture,
  })
  vi.mocked(ipc.echoTeamUpsertAgent).mockImplementation(async (input) => {
    const created = { ...childAgent, name: input.name, specialty: input.specialty || '' }
    useEchoTeamStore.setState({ agents: [mainAgent, created] })
    return { ok: true, agent: created } as never
  })
})

afterEach(cleanup)

describe('EchoOnboardingModal 轻量新手引导', () => {
  it.each([
    ['跳过', 'echo-onboarding-skip'],
    ['×', 'echo-onboarding-close'],
    ['进入灯火', 'echo-onboarding-enter'],
  ])('localStorage 无标记时自动弹出，点「%s」写入已看标记并不再自动显示', async (_label, testId) => {
    render(<Echo />)
    expect(await screen.findByTestId('echo-onboarding-modal')).toBeTruthy()
    expect(screen.getByText('欢迎来到点亮灯火')).toBeTruthy()
    expect(screen.getByText('主助理已就位，花 1 分钟添个帮手、传段录音试试。')).toBeTruthy()
    fireEvent.click(screen.getByTestId(testId))
    await waitFor(() => expect(screen.queryByTestId('echo-onboarding-modal')).toBeNull())
    expect(localStorage.getItem(KEY)).toBe('1')
  })

  it('Esc 与点遮罩也会关闭并写入已看标记，且手动 setOnboardingOpen(true) 可重看', async () => {
    render(<EchoOnboardingModal />)
    expect(await screen.findByTestId('echo-onboarding-modal')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('echo-onboarding-modal')).toBeNull())
    expect(localStorage.getItem(KEY)).toBe('1')

    act(() => { useEchoStore.getState().setOnboardingOpen(true) })
    expect(await screen.findByTestId('echo-onboarding-modal')).toBeTruthy()
    fireEvent.mouseDown(screen.getByTestId('echo-onboarding-overlay'))
    await waitFor(() => expect(screen.queryByTestId('echo-onboarding-modal')).toBeNull())
    expect(localStorage.getItem(KEY)).toBe('1')
  })

  it('卡 1：空名报错，创建显式带 parlor-notes 等技能，成功后去私聊 selectTarget 并关弹窗，失败显示原因', async () => {
    render(<EchoOnboardingModal />)
    expect(await screen.findByTestId('echo-onboarding-modal')).toBeTruthy()
    fireEvent.click(screen.getByTestId('echo-onboarding-create-agent'))
    expect(screen.getByTestId('echo-onboarding-agent-error').textContent).toContain('请先填名字')
    expect(ipc.echoTeamUpsertAgent).not.toHaveBeenCalled()

    vi.mocked(ipc.echoTeamUpsertAgent).mockResolvedValueOnce({ ok: false, error: '名字已被占用' } as never)
    fireEvent.change(screen.getByTestId('echo-onboarding-agent-name'), { target: { value: '小书童' } })
    fireEvent.click(screen.getByTestId('echo-onboarding-create-agent'))
    expect(await screen.findByText('名字已被占用')).toBeTruthy()

    fireEvent.change(screen.getByTestId('echo-onboarding-agent-specialty'), { target: { value: '整理书摘' } })
    fireEvent.click(screen.getByTestId('echo-onboarding-create-agent'))
    await screen.findByTestId('echo-onboarding-agent-created')
    expect(vi.mocked(ipc.echoTeamUpsertAgent).mock.calls[1][0]).toMatchObject({
      name: '小书童', specialty: '整理书摘', soul: '擅长整理书摘，帮我处理相关事务。',
      skillNames: ['parlor-notes', 'parlor-books'], harness: 'codex',
    })
    expect(screen.getByText('已创建「小书童」')).toBeTruthy()

    fireEvent.click(screen.getByTestId('echo-onboarding-goto-chat'))
    expect(useEchoTeamStore.getState().activeTarget).toBe(childAgent.id)
    expect(useEchoStore.getState().tab).toBe('chat')
    expect(useEchoStore.getState().onboardingOpen).toBe(false)
    expect(screen.queryByTestId('echo-onboarding-modal')).toBeNull()
  })

  it('卡 2 与卡 3：pickAudio 进度/失败、useFixture 示例录音、echoBriefingSyncNow 同步状态', async () => {
    const pickMock = vi.fn()
      .mockResolvedValueOnce({ materialIds: ['m-1'] })
      .mockResolvedValueOnce({ materialIds: [], failed: [{ path: 'bad.exe', reason: '不支持的音频格式' }] })
    const fixtureMock = vi.fn().mockResolvedValue({ id: 'm-fix', title: '示例会议', status: 'queued' })
    useEchoStore.setState({ pickAudio: pickMock as never, useFixture: fixtureMock as never, materials: [] })
    render(<EchoOnboardingModal />)
    expect(await screen.findByTestId('echo-onboarding-modal')).toBeTruthy()

    fireEvent.click(screen.getByTestId('echo-onboarding-pick-audio'))
    expect(await screen.findByText('转写中…（可先去忙别的）')).toBeTruthy()
    act(() => {
      useEchoStore.setState({ materials: [{ id: 'm-1', title: 'a', status: 'ready' } as never] })
    })
    expect(await screen.findByText('已就绪，主助理会在主群汇报重点')).toBeTruthy()

    fireEvent.click(screen.getByTestId('echo-onboarding-pick-audio'))
    expect(await screen.findByText('不支持的音频格式')).toBeTruthy()

    fireEvent.click(screen.getByTestId('echo-onboarding-use-fixture'))
    expect(fixtureMock).toHaveBeenCalledWith('meeting')

    fireEvent.click(screen.getByTestId('echo-onboarding-sync'))
    await waitFor(() => expect(screen.getByTestId('echo-onboarding-sync').textContent).toContain('已同步'))
    expect(ipc.echoBriefingSyncNow).toHaveBeenCalledTimes(1)
  })

  it('左栏收起时卡 1「调整」仍能通过 Echo 顶层挂载打开 AgentEditorModal', async () => {
    localStorage.setItem('studyparlor.echo.leftSidebarCollapsed', '1')
    useEchoStore.setState({ onboardingOpen: true })
    render(<Echo />)
    expect(screen.queryByTestId('echo-left-sidebar')).toBeNull()
    expect(await screen.findByTestId('echo-onboarding-modal')).toBeTruthy()

    fireEvent.change(screen.getByTestId('echo-onboarding-agent-name'), { target: { value: '小书童' } })
    fireEvent.click(screen.getByTestId('echo-onboarding-create-agent'))
    await screen.findByTestId('echo-onboarding-agent-created')
    fireEvent.click(screen.getByTestId('echo-onboarding-adjust-agent'))

    expect(await screen.findByTestId('echo-agent-editor-modal')).toBeTruthy()
    expect(screen.queryByTestId('echo-onboarding-modal')).toBeNull()
    expect(useEchoTeamStore.getState().editorOpen?.agent?.id).toBe(childAgent.id)
  })

  it('编辑器打开时引导弹窗不叠在上面', async () => {
    useEchoTeamStore.setState({ editorOpen: { agent: null } })
    useEchoStore.setState({ onboardingOpen: true })
    render(<EchoOnboardingModal />)
    expect(screen.queryByTestId('echo-onboarding-modal')).toBeNull()
  })
})

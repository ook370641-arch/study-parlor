import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { EchoAgentProfile } from '@shared/echo'

const mocks = vi.hoisted(() => ({
  echoIngestPaths: vi.fn(async () => ({ materialIds: ['m1'] })),
  echoPickAndIngestAudio: vi.fn(async () => ({ materialIds: ['m1'] })),
  echoListMaterials: vi.fn(async () => []),
  echoOnboardingGet: vi.fn(async () => ({
    state: { version: 1 as const, status: 'pending' as const, userConfirmed: false, assistantConfirmed: false, avatarConfirmed: false, ownerAliasesConfirmed: false, peopleOffered: false, startedAt: '1' },
    userName: '', assistantName: '主助理', avatarId: 'dengdeng',
  })),
  echoEnsureOnboardingOpening: vi.fn(async () => ({ ok: true, created: false })),
  echoUploadAssistantAvatar: vi.fn(async () => ({ ok: false, canceled: true })),
  echoTeamSend: vi.fn(async () => ({ ok: true })),
  onboardSub: null as null | ((snap: unknown) => void),
}))

vi.mock('@/lib/ipc', () => ({
  ipc: {
    ...mocks,
    getPathForFile: vi.fn((f: File) => `C:/mock/${f.name}`),
    patchState: vi.fn(async () => {}), getState: vi.fn(async () => ({})),
    echoWorkspaceInfo: vi.fn(async () => ({ rootPath: '/tmp/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 })),
    echoOpenFolder: vi.fn(), echoIngestBytes: vi.fn(), echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(),
    echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(), echoGetTranscript: vi.fn(async () => null),
    echoListCards: vi.fn(async () => []), echoListTodos: vi.fn(async () => []), echoToggleTodo: vi.fn(),
    echoListSessions: vi.fn(async () => []), echoGetSession: vi.fn(), echoCreateSession: vi.fn(), echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(),
    echoSendTurn: vi.fn(), echoAnswerClarify: vi.fn(), echoStopTurn: vi.fn(), echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
    echoSetSessionMaterials: vi.fn(async () => ({ materialIds: [] })),
    echoSkillsList: vi.fn(async () => []), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn(async () => ({ fullSystem: '', layers: [] })), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn(async () => []), echoSettingsGet: vi.fn(async () => ({ disabledTools: [] })), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn(async () => ({ options: [] })),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    llmConfigList: vi.fn(async () => ({ configs: [], activeId: '' })), llmConfigListModels: vi.fn(), llmConfigSaveModels: vi.fn(),
    getConfig: vi.fn(), searchCheckConfig: vi.fn(),
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn(async () => ({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp' })),
    echoTeamCodexStatus: vi.fn(async () => ({ installed: true, codexHome: '/tmp', authPresent: true, resolvedCommand: 'codex' })),
    echoTeamUpsertAgent: vi.fn(), echoTeamDeleteAgent: vi.fn(), echoTeamStop: vi.fn(),
    echoTeamApprovalRespond: vi.fn(), echoTeamListArtifacts: vi.fn(async () => []), echoTeamReadFile: vi.fn(async () => ({ content: '' })),
    echoTeamOpenDir: vi.fn(), echoTeamModels: vi.fn(async () => ({ models: [] })),
    echoBriefingEntrySync: vi.fn(async () => {}), echoBriefingSyncNow: vi.fn(async () => ({ batchId: 'b1' })),
    echoBriefingSyncStatus: vi.fn(async () => ({})),
    echoOnOnboardingChanged: vi.fn((cb: (snap: unknown) => void) => { mocks.onboardSub = cb; return () => { mocks.onboardSub = null } }),
  },
}))
vi.mock('@/components/AcademicStageBackdrop', () => ({ AcademicStageBackdrop: () => null }))
vi.mock('@/components/echo/team/EchoHoverControls', () => ({ EchoHoverControls: () => null }))
vi.mock('@/components/echo/team/AgentProposalCard', () => ({ AgentProposalCard: () => null }))
vi.mock('@/components/echo/team/TraceBlocksView', () => ({ ClarifyInline: () => null, ToolTraceSummary: () => null }))

import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { EchoTeamSidebar } from '@/components/echo/team/EchoTeamSidebar'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { EchoMaterialsPanel } from '@/components/echo/EchoMaterialsPanel'
import { Echo } from '@/pages/Echo'

const mainAgent: EchoAgentProfile = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true,
  harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace',
  createdAt: '1', updatedAt: '1',
}

const pendingState = { version: 1 as const, status: 'pending' as const, userConfirmed: false, assistantConfirmed: false, avatarConfirmed: false, ownerAliasesConfirmed: false, peopleOffered: false, startedAt: '1' }

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  localStorage.clear()
  useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', settingsReturnTo: null, profile: { name: '', profile_text: '保留', preferred_topics: [] }, showToast: vi.fn() } as never)
  useEchoTeamStore.getState().dispose()
  useEchoTeamStore.setState({
    initialized: true, agents: [mainAgent], roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {},
    activeTarget: 'room', tab: undefined, editorOpen: null, agentConfigPage: null, sidePanelOpen: false, sideTabsByTarget: {}, error: null,
  } as never)
  useEchoStore.getState().dispose()
  useEchoStore.setState({
    initialized: true, tab: 'chat', onboardingStatus: 'pending', onboardingSnapshot: null, materials: [], cards: [], todos: [],
    sourceDrawer: null, mountedMaterialId: null, mountedMaterialTitle: '', settings: { disabledTools: [] } as never,
  })
})
afterEach(() => { cleanup(); useEchoStore.getState().dispose(); useEchoTeamStore.getState().dispose() })

describe('纯对话流 onboarding 前端门禁与解锁', () => {
  it('旧 localStorage=1 不再跳过 pending 门禁；store 三入口短路不发 IPC；订阅推送完成立即解锁并同步老板称呼', async () => {
    localStorage.setItem('studyparlor.echo.onboarding.v1', '1')
    useEchoStore.setState({ initialized: false, onboardingStatus: 'pending' })
    await useEchoStore.getState().init()
    expect(useEchoStore.getState().onboardingStatus).toBe('pending')

    await useEchoStore.getState().ingestPaths(['C:/a.mp3'])
    const picked = await useEchoStore.getState().pickAudio()
    await useEchoStore.getState().importAudioFromSidebar()
    expect(picked.materialIds).toEqual([])
    expect(mocks.echoIngestPaths).not.toHaveBeenCalled()
    expect(mocks.echoPickAndIngestAudio).not.toHaveBeenCalled()

    act(() => {
      mocks.onboardSub?.({
        state: { ...pendingState, status: 'completed', userConfirmed: true, assistantConfirmed: true, avatarConfirmed: true, ownerAliasesConfirmed: true, peopleOffered: true, completedAt: '2' },
        userName: '阿澈', assistantName: '灯芯', avatarId: 'dodo',
      })
    })
    expect(useEchoStore.getState().onboardingStatus).toBe('completed')
    expect(useStore.getState().profile).toMatchObject({ name: '阿澈', profile_text: '保留' })
    await useStore.getState().patchProfile({ profile_text: '更新后的画像' })
    expect(ipc.patchState).toHaveBeenCalledWith(expect.objectContaining({
      profile: expect.objectContaining({ name: '阿澈', profile_text: '更新后的画像' }),
    }))
    await useEchoStore.getState().importAudioFromSidebar()
    expect(mocks.echoPickAndIngestAudio).toHaveBeenCalledTimes(1)
  })

  it('左栏导入按钮、+ 菜单音频项、素材页按钮置灰并显示提示；完成后恢复可用，输入框始终可输入', async () => {
    const { rerender } = render(<><EchoTeamSidebar /><EchoTeamRoomMain /><EchoMaterialsPanel /></>)
    const sidebarBtn = screen.getByTestId('echo-sidebar-import-audio') as HTMLButtonElement
    expect(sidebarBtn.disabled).toBe(true)
    expect(screen.getByTestId('echo-sidebar-import-onboarding-hint').textContent).toBe('请完成 onboarding 后导入')
    expect(screen.getByTestId('echo-composer-onboarding-hint').textContent).toContain('直接在下面跟我聊就行')

    const textarea = screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement
    expect(textarea.disabled).toBe(false)
    fireEvent.change(textarea, { target: { value: '我叫阿澈' } })
    expect(textarea.value).toBe('我叫阿澈')

    fireEvent.click(screen.getByTestId('echo-team-mount-material-btn'))
    const uploadItem = screen.getByTestId('echo-composer-plus-upload') as HTMLButtonElement
    expect(uploadItem.disabled).toBe(true)
    expect(screen.getByTestId('echo-plus-upload-onboarding-hint').textContent).toBe('请完成 onboarding 后导入')
    expect(screen.queryByTestId('echo-composer-plus-upload-avatar')).toBeNull()
    expect(mocks.echoUploadAssistantAvatar).not.toHaveBeenCalled()

    expect((screen.getByTestId('echo-materials-pick-audio') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByTestId('echo-materials-mic-btn') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByTestId('echo-materials-fixture') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByTestId('echo-materials-import-text-btn') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByTestId('echo-materials-onboarding-hint').textContent).toBe('请完成 onboarding 后导入')

    act(() => {
      useEchoStore.setState({ onboardingStatus: 'completed' })
      useEchoTeamStore.setState({
        agents: [{ ...mainAgent, name: '灯芯', avatarPath: 'C:/lib/点亮灯火/agents/main-assistant/avatar.webp' }],
        roomItems: [{ id: 'dlg1', seq: 1, createdAt: 1, kind: 'delegation', authorName: '主助理', targetAgentName: '小书童', task: '查资料', status: 'done' } as never],
      })
    })
    expect(screen.getByTestId('echo-team-delegation-card').textContent).toContain('灯芯请')
    expect(document.querySelector('img[data-custom-avatar="1"]')?.getAttribute('src')).toBe('sp-echo-avatar://local/main-assistant/avatar.webp')
    expect((screen.getByTestId('echo-sidebar-import-audio') as HTMLButtonElement).disabled).toBe(false)
    expect(screen.queryByTestId('echo-sidebar-import-onboarding-hint')).toBeNull()
    expect(screen.queryByTestId('echo-composer-onboarding-hint')).toBeNull()
    expect((screen.getByTestId('echo-materials-pick-audio') as HTMLButtonElement).disabled).toBe(false)
    rerender(<><EchoTeamSidebar /><EchoTeamRoomMain /><EchoMaterialsPanel /></>)
    await waitFor(() => expect(screen.getByTestId('echo-doll-companion-name').textContent).toBe('灯芯'))
  })

  it('onboarding 头像步内联大卡只渲染一份、固定在头像步气泡下；打字确认后收口不漂移，completed 隐藏', () => {
    const stepSnap = {
      state: { ...pendingState, userConfirmed: true, assistantConfirmed: true },
      userName: '阿澈', assistantName: '史蒂文斯', avatarId: 'dengdeng',
    }
    useEchoStore.setState({ onboardingSnapshot: stepSnap as never })
    useEchoTeamStore.setState({
      roomItems: [
        { id: 'u1', seq: 1, createdAt: 1, kind: 'user', authorName: '阿澈', text: '你叫史蒂文斯' },
        { id: 'a1', seq: 2, createdAt: 2, kind: 'agent', authorId: 'main-assistant', authorName: '史蒂文斯', text: '那再给我挑个形象吧，下面点一下看效果。' },
        { id: 'u2', seq: 3, createdAt: 3, kind: 'user', authorName: '阿澈', text: '我想想' },
      ] as never,
    })
    render(<EchoTeamRoomMain />)
    expect(screen.getAllByTestId('echo-onboarding-avatar-card')).toHaveLength(1)
    expect(within(screen.getByTestId('echo-room-item-a1')).getByTestId('echo-onboarding-avatar-card')).toBeTruthy()
    expect(screen.queryByTestId('echo-composer-plus-upload-avatar')).toBeNull()

    // 模拟打字触发 Codex update_onboarding 后 snapshot 更新，随后继续新消息
    act(() => {
      useEchoStore.getState().applyOnboardingSnapshot({
        ...stepSnap, avatarId: 'bubu',
        state: { ...stepSnap.state, avatarConfirmed: true },
      })
      useEchoTeamStore.setState({
        roomItems: [
          ...useEchoTeamStore.getState().roomItems,
          { id: 'a2', seq: 4, createdAt: 4, kind: 'agent', authorId: 'main-assistant', authorName: '史蒂文斯', text: '录音里别人怎么称呼你？' },
        ] as never,
      })
    })
    expect(screen.queryByTestId('echo-onboarding-avatar-card')).toBeNull()
    expect(screen.getAllByTestId('echo-onboarding-avatar-confirmed')).toHaveLength(1)
    const confirmed = screen.getByTestId('echo-onboarding-avatar-confirmed')
    expect(confirmed.textContent).toContain('布布小熊玩偶')
    expect(within(screen.getByTestId('echo-room-item-a1')).getByTestId('echo-onboarding-avatar-confirmed')).toBeTruthy()
    expect(within(screen.getByTestId('echo-room-item-a2')).queryByTestId('echo-onboarding-avatar-confirmed')).toBeNull()

    act(() => {
      useEchoStore.getState().applyOnboardingSnapshot({
        ...stepSnap, avatarId: 'bubu',
        state: { ...stepSnap.state, avatarConfirmed: true, ownerAliasesConfirmed: true, peopleOffered: true, status: 'completed' },
      } as never)
    })
    expect(screen.queryByTestId('echo-onboarding-avatar-confirmed')).toBeNull()
    expect(screen.queryByTestId('echo-onboarding-avatar-card')).toBeNull()
  })

  it('Echo 根拖拽在 pending 时不入队而弹 2 秒轻提示；localStorage=1 也不挂载任何弹窗', async () => {
    localStorage.setItem('studyparlor.echo.onboarding.v1', '1')
    render(<Echo />)
    const root = screen.getByTestId('echo-page').parentElement as HTMLElement
    expect(screen.queryByTestId('echo-onboarding-modal')).toBeNull()
    fireEvent.drop(root, { dataTransfer: { files: [{ name: 'a.mp3' }], types: ['Files'] } })
    expect(mocks.echoIngestPaths).not.toHaveBeenCalled()
    expect((await screen.findByTestId('echo-onboarding-ingest-toast')).textContent).toBe('请完成 onboarding 后导入')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

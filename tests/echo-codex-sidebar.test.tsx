import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { RecordingMaterial } from '@shared/echo'
import { ipc } from '@/lib/ipc'
import { Echo } from '@/pages/Echo'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined), getState: vi.fn().mockResolvedValue({}),
    getConfig: vi.fn().mockResolvedValue({}),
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
    echoAsrSettingsGet: vi.fn().mockResolvedValue({ provider: 'local' }), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    llmConfigList: vi.fn().mockResolvedValue({ configs: [], activeId: '' }), llmConfigListModels: vi.fn(), llmConfigSaveModels: vi.fn(),
    searchCheckConfig: vi.fn(), getPathForFile: vi.fn(),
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
vi.mock('@/components/echo/EchoConfigPanel', () => ({ EchoConfigPanel: () => <div data-testid="mock-config-panel" /> }))

const mkMat = (id: string, status: RecordingMaterial['status'], title = `${id}.m4a`): RecordingMaterial => ({
  id, title, fileName: title, format: 'm4a', sizeBytes: 100, durationSec: 30, sourceType: 'pick',
  status, provider: 'local', model: 'm', tags: [], cardIds: [], createdAt: '2026-12-29T10:00:00Z',
} as RecordingMaterial)

describe('Echo Codex 轻菜单侧导 + 撤录音 tab + 左栏导入录音', () => {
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
    localStorage.setItem('studyparlor.echo.onboarding.v1', '1')
    vi.clearAllMocks()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
    useEchoStore.setState({
      initialized: true, onboardingOpen: false, tab: 'chat', materials: [], recentImportIds: [],
      session: null, sessionsMeta: [], sourceDrawer: null, mountedMaterialId: null, mountedMaterialTitle: '',
      mountedByTarget: {}, streaming: false, cards: [], todos: [],
    } as never)
    useEchoTeamStore.setState({
      initialized: true, activeTarget: 'room', sidePanelOpen: false, runningByKey: {}, roomItems: [], privateThreads: {},
      agents: [
        { id: 'main-assistant', name: '主助理', isMain: true, avatarId: 'yier' },
        { id: 'agent-lib', name: '资料专家', isMain: false, avatarId: 'nailong' },
      ] as never,
    } as never)
    vi.mocked(ipc.echoListMaterials).mockResolvedValue([])
    vi.mocked(ipc.echoTeamSnapshot).mockResolvedValue({ agents: useEchoTeamStore.getState().agents, roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp' } as never)
  })
  afterEach(() => cleanup())

  it('1. 侧导为轻菜单结构，无录音 tab、无玩偶头像，保留主对话/配置/导入/新增/底栏入口', () => {
    render(<Echo />)
    expect(screen.queryByTestId('echo-tab-materials')).toBeNull()
    const aside = screen.getByTestId('echo-left-sidebar')
    expect(within(aside).queryByText('点亮灯火')).toBeNull()
    expect(aside.className).toContain('w-[264px]')
    expect(aside.className).not.toContain('w-60 ')
    for (const id of ['echo-sidebar-import-audio', 'echo-team-room-btn', 'echo-tab-config', 'echo-team-add-agent', 'echo-bottom-settings-btn', 'echo-rail-back-cover']) {
      expect(screen.getByTestId(id)).toBeTruthy()
    }
    const roomBtn = screen.getByTestId('echo-team-room-btn')
    const agentRow = screen.getByTestId('echo-team-agent-item-agent-lib')
    expect(roomBtn.querySelector('img')).toBeNull()
    expect(agentRow.querySelector('img')).toBeNull()
    expect(roomBtn.querySelector('svg')?.getAttribute('width')).toBe('18')
    expect(roomBtn.querySelector('svg')?.getAttribute('height')).toBe('18')
    expect(agentRow.querySelector('svg')?.getAttribute('width')).toBe('18')
    expect(roomBtn.style.fontSize).toBe('15px')
    expect(roomBtn.style.fontSize).not.toContain('var(--echo-font-scale')
    expect(roomBtn.className).toContain('font-sans')
    expect(roomBtn.className).toContain('h-9')
    expect(roomBtn.style.fontFamily).toContain('sans-serif')
    expect(roomBtn.style.fontFamily.toLowerCase()).not.toContain('serif,')
    for (const id of ['echo-sidebar-import-audio', 'echo-tab-config', 'echo-team-agent-item-agent-lib']) {
      const btn = screen.getByTestId(id)
      expect(btn.style.fontSize).toBe('15px')
      expect(btn.className).toContain('h-9')
    }
    expect(screen.getByTestId('echo-team-add-agent').className).toContain('text-[14px]')
    expect(screen.getByTestId('echo-rail-controls').className).toContain('border-t')
    expect(screen.getByTestId('echo-rail-back-cover').querySelector('span')?.className).toContain('text-[11.5px]')
  })

  it('2. 左栏导入录音不切 tab，显示转写进度与「去聊聊」，dismiss 只隐藏提示不删素材；收起左栏有独立导入钮', async () => {
    const m1Busy = mkMat('m1', 'transcribing', '周会录音.m4a')
    vi.mocked(ipc.echoPickAndIngestAudio).mockResolvedValueOnce({ materialIds: ['m1'] })
    vi.mocked(ipc.echoListMaterials).mockResolvedValueOnce([m1Busy])
    render(<Echo />)

    fireEvent.click(screen.getByTestId('echo-sidebar-import-audio'))
    await waitFor(() => expect(screen.getByTestId('echo-sidebar-import-item-m1')).toBeTruthy())
    expect(useEchoStore.getState().tab).toBe('chat')
    expect(useEchoStore.getState().recentImportIds).toContain('m1')
    expect(screen.getByText('周会录音.m4a')).toBeTruthy()
    expect(screen.getByTestId('echo-sidebar-import-bar-m1')).toBeTruthy()

    act(() => { useEchoStore.setState({ materials: [mkMat('m1', 'ready', '周会录音.m4a')] }) })
    fireEvent.click(await screen.findByTestId('echo-sidebar-material-chat-m1'))
    expect(useEchoStore.getState().mountedMaterialId).toBe('m1')
    expect(useEchoStore.getState().tab).toBe('chat')
    expect(useEchoStore.getState().recentImportIds).not.toContain('m1')
    expect(screen.queryByTestId('echo-sidebar-import-item-m1')).toBeNull()

    // dismiss 只移除提示，materials 保留
    vi.mocked(ipc.echoPickAndIngestAudio).mockResolvedValueOnce({ materialIds: ['m1'] })
    vi.mocked(ipc.echoListMaterials).mockResolvedValueOnce([mkMat('m1', 'ready', '周会录音.m4a')])
    fireEvent.click(screen.getByTestId('echo-sidebar-import-audio'))
    await screen.findByTestId('echo-sidebar-import-item-m1')
    fireEvent.click(screen.getByTestId('echo-sidebar-import-dismiss-m1'))
    expect(screen.queryByTestId('echo-sidebar-import-item-m1')).toBeNull()
    expect(useEchoStore.getState().materials.map(m => m.id)).toContain('m1')
    expect(screen.queryByTestId('echo-sidebar-import-progress')).toBeNull()

    // 收起左栏后的紧凑导入入口
    fireEvent.click(screen.getByTestId('echo-left-sidebar-toggle'))
    expect(screen.queryByTestId('echo-left-sidebar')).toBeNull()
    expect(screen.queryByTestId('echo-sidebar-import-audio')).toBeNull()
    vi.mocked(ipc.echoPickAndIngestAudio).mockResolvedValueOnce({ materialIds: ['m2'] })
    vi.mocked(ipc.echoListMaterials).mockResolvedValueOnce([mkMat('m2', 'queued', 'm2.m4a')])
    fireEvent.click(screen.getByTestId('echo-sidebar-import-audio-collapsed'))
    await waitFor(() => expect(useEchoStore.getState().recentImportIds).toContain('m2'))
    expect(ipc.echoPickAndIngestAudio).toHaveBeenCalledTimes(3)
  })

  it('3. 输入框单 + 菜单含挂载已有录音子页与真实上传入口，挂载子页只列就绪录音', () => {
    useEchoStore.setState({ materials: [mkMat('ready-1', 'ready', '已有晨会')], tab: 'chat' })
    render(<EchoTeamRoomMain />)
    const btn = screen.getByTestId('echo-team-mount-material-btn')
    expect(btn.getAttribute('aria-label')).toBe('添加与上下文：点名成员或挂载素材')
    fireEvent.click(btn)
    expect(screen.getByTestId('echo-composer-plus-material-entry')).toBeTruthy()
    expect(screen.getByTestId('echo-composer-plus-upload')).toBeTruthy()
    expect(screen.queryByTestId('echo-material-action-record')).toBeNull()
    expect(screen.queryByTestId('echo-material-action-text')).toBeNull()
    expect(screen.queryByText('添加新材料')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-composer-plus-material-entry'))
    const item = screen.getByTestId('echo-team-material-mount-ready-1')
    expect(item.textContent).toContain('挂载转写：已有晨会')
    fireEvent.click(item)
    expect(useEchoStore.getState().mountedMaterialId).toBe('ready-1')
  })

  it('4. ingestPaths 不再跳 materials tab，把新素材记入 recentImportIds', async () => {
    vi.mocked(ipc.echoIngestPaths).mockResolvedValueOnce({ materialIds: ['drop-1'] } as never)
    vi.mocked(ipc.echoListMaterials).mockResolvedValueOnce([mkMat('drop-1', 'queued')])
    await act(async () => { await useEchoStore.getState().ingestPaths(['/tmp/drop-1.wav']) })
    expect(useEchoStore.getState().tab).toBe('chat')
    expect(useEchoStore.getState().recentImportIds).toContain('drop-1')
    expect(useStore.getState().toast?.message).toContain('1')
  })

  it('5. 点 echo-tab-config 切到配置页，保留 secondary-toolbar、展开侧栏与右侧 EchoSidePanel', async () => {
    render(<Echo />)
    expect(screen.queryByTestId('echo-secondary-toolbar')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-tab-config'))
    expect(useEchoStore.getState().tab).toBe('config')
    const toolbar = screen.getByTestId('echo-secondary-toolbar')
    expect(toolbar).toBeTruthy()
    expect(screen.getByTestId('mock-config-panel')).toBeTruthy()
    expect(screen.queryByTestId('echo-side-panel')).toBeNull()
    const expandBtn = screen.getByTestId('echo-side-panel-toggle')
    expect(expandBtn.getAttribute('aria-label')).toBe('展开侧栏')
    fireEvent.click(expandBtn)
    expect(useEchoTeamStore.getState().sidePanelOpen).toBe(true)
    expect(await screen.findByTestId('echo-side-panel')).toBeTruthy()
    expect(screen.queryByTestId('echo-sidebar-import-audio-collapsed')).toBeNull()

    fireEvent.click(screen.getByTestId('echo-team-room-btn'))
    expect(useEchoStore.getState().tab).toBe('chat')
  })

  it('6. importAudioFromSidebar 失败弹具体原因 toast，取消静默；侧栏「录音与引用」＋触发导入', async () => {
    vi.mocked(ipc.echoPickAndIngestAudio).mockResolvedValueOnce({ materialIds: [], failed: [{ path: '/a.txt', reason: '格式不支持' }] })
    const r1 = await useEchoStore.getState().importAudioFromSidebar()
    expect(r1.failed?.[0].reason).toBe('格式不支持')
    expect(useStore.getState().toast?.message).toBe('录音导入失败：格式不支持')
    expect(useEchoStore.getState().recentImportIds).toEqual([])

    useStore.setState({ toast: null } as never)
    vi.mocked(ipc.echoPickAndIngestAudio).mockResolvedValueOnce({ materialIds: [], canceled: true })
    await useEchoStore.getState().importAudioFromSidebar()
    expect(useStore.getState().toast).toBeNull()

    useEchoTeamStore.setState({ sidePanelOpen: true, sideTabsByTarget: {} } as never)
    useStore.setState({ currentPage: 'settings' } as never)
    render(<Echo />)
    // 设置态侧导切为设置目录，返回后恢复普通侧导（导入录音入口回到原位）
    expect(screen.getByTestId('settings-back-button')).toBeTruthy()
    fireEvent.click(screen.getByTestId('settings-back-button'))
    expect(screen.getByTestId('echo-sidebar-import-audio')).toBeTruthy()
  })

  it('7. 追加1：历史消息头像优先取当前 agent.avatarId 而非落盘旧 authorAvatarId', () => {
    useEchoTeamStore.setState({
      activeTarget: 'room',
      agents: [{ id: 'main-assistant', name: '主助理', avatarId: 'mochi', isMain: true } as never],
      roomItems: [{
        id: 'hist-av', seq: 1, createdAt: 1, kind: 'agent', authorId: 'main-assistant',
        authorAvatarId: 'dengdeng', authorName: '主助理', text: '历史回复', status: 'done',
        childTurn: { id: 't-hist-av', userMessage: 'hi', startedAt: 1, status: 'done', blocks: [{ kind: 'assistant_text', text: '历史回复' }] },
      } as never],
    } as never)
    render(<EchoTeamRoomMain />)
    const wrap = screen.getAllByTestId('echo-sender-avatar')[0]
    const img = wrap.querySelector('img')!
    expect(img.getAttribute('data-avatar-id')).toBe('mochi')
    expect(img.getAttribute('width')).toBe('36')
  })

  it('8. 追加2：running 显示轨迹汇总胶囊，done 不显示但正文与 fallback 正常渲染', () => {
    useEchoTeamStore.setState({
      activeTarget: 'room',
      roomItems: [
        {
          id: 'run-tr', seq: 1, createdAt: 1, kind: 'agent', authorId: 'main-assistant', authorName: '主助理',
          text: '进行中回复', status: 'running',
          childTurn: { id: 't-run', userMessage: 'hi', startedAt: 1, status: 'running', blocks: [{ kind: 'reasoning', text: '先想一想' }, { kind: 'assistant_text', text: '进行中回复' }] },
        },
        {
          id: 'done-tr', seq: 2, createdAt: 2, kind: 'agent', authorId: 'main-assistant', authorName: '主助理',
          text: '已完成正文', status: 'done',
          childTurn: { id: 't-done', userMessage: 'hi', startedAt: 1, durationMs: 1000, status: 'done', blocks: [{ kind: 'reasoning', text: '想过了' }, { kind: 'assistant_text', text: '已完成正文' }] },
        },
        {
          id: 'done-fb', seq: 3, createdAt: 3, kind: 'agent', authorId: 'main-assistant', authorName: '主助理',
          text: '兜底正文句', status: 'done',
          childTurn: { id: 't-fb', userMessage: 'hi', startedAt: 1, durationMs: 1000, status: 'done', blocks: [{ kind: 'reasoning', text: '只想不说' }] },
        },
      ] as never,
    } as never)
    render(<EchoTeamRoomMain />)
    expect(within(screen.getByTestId('echo-room-item-run-tr')).getByTestId('echo-tool-trace-summary')).toBeTruthy()
    expect(within(screen.getByTestId('echo-room-item-done-tr')).queryByTestId('echo-tool-trace-summary')).toBeNull()
    expect(within(screen.getByTestId('echo-room-item-done-tr')).getByText('已完成正文')).toBeTruthy()
    expect(within(screen.getByTestId('echo-room-item-done-fb')).queryByTestId('echo-tool-trace-summary')).toBeNull()
    expect(within(screen.getByTestId('echo-room-item-done-fb')).getByText('兜底正文句')).toBeTruthy()
    expect(screen.getAllByTestId('echo-tool-trace-summary')).toHaveLength(1)
  })
})

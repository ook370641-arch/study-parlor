import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { ACADEMIC_STAGE_OVERLAY_CLASS } from '@/components/AcademicStageBackdrop'
import { Echo } from '@/pages/Echo'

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
    echoSkillsList: vi.fn().mockResolvedValue([]), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn().mockResolvedValue({ fullSystem: '', layers: [] }), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn().mockResolvedValue([]), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn().mockResolvedValue({ options: [] }),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    llmConfigList: vi.fn().mockResolvedValue({ configs: [], activeId: '' }), getPathForFile: vi.fn(),
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn(), echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true, resolvedCommand: 'codex' }),
    echoTeamUpsertAgent: vi.fn(), echoTeamDeleteAgent: vi.fn(), echoTeamSend: vi.fn(), echoTeamStop: vi.fn(),
    echoTeamApprovalRespond: vi.fn(), echoTeamListArtifacts: vi.fn(), echoTeamReadFile: vi.fn().mockResolvedValue({ content: '# 标签正文\n\n这是真实文件内容。' }), echoTeamOpenDir: vi.fn(), echoTeamModels: vi.fn(),
    echoLocalSearch: vi.fn().mockResolvedValue({ indexedFiles: 3, items: [{ key: 'k1', source: 'codex', sessionId: 's1', title: '原话核对会话', snippet: '找到注意力原话', filePath: '/tmp/s1.jsonl' }] }),
    echoLocalSearchPreview: vi.fn().mockResolvedValue({ title: '原话核对会话', messages: [{ role: 'user', text: '找找原话' }, { role: 'assistant', text: '这是注意力原话内容' }] }),
  },
}))

const snapshot = {
  agents: [
    { id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' },
    { id: 'agent-lib', name: '资料专家', avatarId: 'yier', specialty: '查资料', harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '2', updatedAt: '2' },
    { id: 'agent-w', name: '写作专家', avatarId: 'mochi', specialty: '润色', harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '3', updatedAt: '3' },
  ],
  roomItems: [
    { id: 'r-agent', seq: 1, createdAt: 100, kind: 'agent', authorId: 'main-assistant', authorName: '主助理', text: '这是一条主助理气泡回复。', status: 'done' },
  ],
  privateThreads: {}, runningByKey: {},
  artifacts: { 'main-assistant': [{ name: '对照笔记.md', path: '/tmp/a.md', size: 2048, mtimeMs: 1 }] },
  memoryFiles: { 'main-assistant': ['偏好.md'] }, codexHome: '/tmp',
}

describe('点亮灯火对话页 · 方案 A 收敛定稿回归', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.removeItem('studyparlor.echo.sidePanelOpen')
    vi.mocked(ipc.echoTeamSnapshot).mockResolvedValue(snapshot as never)
    vi.mocked(ipc.echoTeamReadFile).mockResolvedValue({ content: '# 标签正文\n\n这是真实文件内容。' })
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', paintingPlateEnabled: false } as never)
    useEchoStore.setState({ tab: 'chat', session: null, sessionsMeta: [], streaming: false, materials: [], mountedMaterialId: null, error: null, sourceDrawer: null } as never)
    useEchoTeamStore.setState({
      initialized: true, agents: snapshot.agents as never, roomItems: snapshot.roomItems as never,
      privateThreads: {}, runningByKey: {}, artifacts: snapshot.artifacts, memoryFiles: snapshot.memoryFiles,
      activeTarget: 'room', privateTab: 'chat', draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: {},
      error: null, preview: null, editorOpen: null, sidePanelOpen: true, sideTabsByTarget: {},
    })
  })
  afterEach(() => cleanup())

  it('主区真正透明且与简报共用唯一透画暗化层；顶部返回封面条、画框条与说明胶囊均移除', async () => {
    render(<Echo />)
    await screen.findByTestId('echo-team-room-main')
    const sheet = screen.getByTestId('echo-main-sheet')
    expect(sheet.style.backgroundColor).toBe('transparent')
    expect(sheet.style.backdropFilter).toBe('none')
    const overlays = screen.getAllByTestId('echo-dark-overlay')
    expect(overlays).toHaveLength(1)
    expect(overlays[0].className).toContain(ACADEMIC_STAGE_OVERLAY_CLASS)
    expect(overlays[0].className).not.toContain('0.55')
    expect(screen.queryByTestId('echo-back-cover')).toBeNull()
    expect(screen.queryByTestId('painting-plate-toggle')).toBeNull()
    expect(screen.queryByTestId('painting-plate')).toBeNull()
    const roomMain = screen.getByTestId('echo-team-room-main')
    expect(roomMain.querySelector('header')!.textContent).not.toContain('主助理掌管')
    expect(roomMain.textContent).not.toContain('不 @ 默认主助理答')
    expect(roomMain.querySelector('.echo-hover-tools')).toBeNull() // 固定展示不再 hover 弹出
  })

  it('D42 右栏开关任意时刻全页唯一（打开在面板顶栏最右、收起在右端固定位），+ 紧跟标签不右置', async () => {
    render(<Echo />)
    await screen.findByTestId('echo-side-panel')
    expect(screen.getAllByTestId('echo-side-panel-toggle')).toHaveLength(1)
    const side = screen.getByTestId('echo-side-panel')
    const toggle = screen.getByTestId('echo-side-panel-toggle')
    const plus = screen.getByTestId('echo-side-panel-new-tab')
    expect(side.contains(toggle)).toBe(true)
    expect(toggle.getAttribute('aria-label')).toBe('收起侧栏')
    expect(plus.className).not.toContain('ml-auto')
    expect(plus.previousElementSibling?.getAttribute('aria-label')).toBe('聊天标签')

    fireEvent.click(toggle)
    expect(screen.queryByTestId('echo-side-panel')).toBeNull()
    const expandBtn = screen.getByTestId('echo-side-panel-toggle')
    expect(expandBtn.parentElement).toBe(document.body)
    expect(expandBtn.style.position).toBe('fixed')
    expect(expandBtn.style.top).toBe('48px')
    expect(expandBtn.style.right).toBe('14px')
    expect(screen.getAllByTestId('echo-side-panel-toggle')).toHaveLength(1)
    fireEvent.click(expandBtn)
    expect(await screen.findByTestId('echo-side-panel')).toBeTruthy()
    expect(screen.getAllByTestId('echo-side-panel-toggle')).toHaveLength(1)
    expect(screen.getByTestId('echo-side-panel').contains(screen.getByTestId('echo-side-panel-toggle'))).toBe(true)
  })

  it('头像簇打开成员浮层；进私聊后标签页集合按目标隔离', async () => {
    render(<Echo />)
    await screen.findByTestId('echo-room-member-cluster')
    // 主群聊里打开一个产物标签
    act(() => {
      useEchoTeamStore.getState().openSideTab('room', { key: 'artifact:main-assistant:对照笔记.md', kind: 'artifact', title: '对照笔记.md', refId: '对照笔记.md', meta: { agentId: 'main-assistant' } })
    })
    expect(Object.keys(useEchoTeamStore.getState().sideTabsByTarget.room!.tabs)).toHaveLength(2)

    fireEvent.click(screen.getByTestId('echo-room-member-cluster'))
    expect(screen.getByTestId('echo-room-member-popover')).toBeTruthy()
    expect(screen.queryByTestId('echo-member-popover-private-agent-lib')).toBeNull()
    expect(screen.getByTestId('echo-member-popover-settings-agent-lib')).toBeTruthy()
    fireEvent.click(screen.getByTestId('echo-team-agent-item-agent-lib'))
    expect(useEchoTeamStore.getState().activeTarget).toBe('agent-lib')
    expect(useEchoTeamStore.getState().sideTabsByTarget['agent-lib']).toBeUndefined()
    // 私聊标签集合独立从首页开始，主群聊已开标签不串过来
    fireEvent.click(screen.getByTestId('echo-side-panel-new-tab'))
    const privateSet = useEchoTeamStore.getState().sideTabsByTarget['agent-lib']!
    expect(privateSet.tabs).toHaveLength(2)
    expect(privateSet.tabs[0].title).toBe('任务与事项')
  })

  it('新标签页为三个独立工具列表（无搜索框/宫格），点选后替换当前标签；成员设置在弹窗保存且不切走当前聊天目标', async () => {
    render(<Echo />)
    await screen.findByTestId('echo-side-panel')
    fireEvent.click(screen.getByTestId('echo-side-panel-new-tab'))
    expect(screen.getByTestId('echo-side-newtab-page')).toBeTruthy()
    expect(screen.queryByTestId('echo-side-newtab-search')).toBeNull()
    expect(screen.getByTestId('echo-side-newtab-tool-list').children.length).toBe(3)
    expect(screen.getByTestId('echo-side-newtab-tool-home').textContent).toContain('任务与事项')
    expect(screen.getByTestId('echo-side-newtab-tool-events').textContent).toContain('录音与事件')
    expect(screen.getByTestId('echo-side-newtab-tool-workspace').textContent).toContain('Agent 工作区')
    fireEvent.click(screen.getByTestId('echo-side-newtab-tool-workspace'))
    const afterPick = useEchoTeamStore.getState().sideTabsByTarget.room!
    expect(afterPick.tabs).toHaveLength(2) // home + 被替换后的工作区工具标签
    expect(afterPick.tabs[1].kind).toBe('workspace')

    fireEvent.click(screen.getByTestId('echo-room-member-cluster'))
    fireEvent.click(screen.getByTestId('echo-member-popover-settings-agent-lib'))
    fireEvent.change(await screen.findByTestId('echo-agent-name-input'), { target: { value: '文献专家' } })
    vi.mocked(ipc.echoTeamUpsertAgent).mockImplementation(async input => ({ ok: true, agent: { ...snapshot.agents[1], ...input } as never }))
    fireEvent.click(screen.getByTestId('echo-agent-save'))
    await waitFor(() => expect(ipc.echoTeamUpsertAgent).toHaveBeenCalledWith(expect.objectContaining({ id: 'agent-lib', name: '文献专家' })))
    expect(useEchoTeamStore.getState().activeTarget).toBe('room')
  })

  it('本机历史检索与结果预览都在右侧标签完成，引用后 chip 出现在主输入框上方', async () => {
    render(<Echo />)
    act(() => {
      useEchoTeamStore.getState().openSideTab('room', { key: 'special:search', kind: 'search', title: '历史检索' })
    })
    fireEvent.click(await screen.findByTestId('echo-local-search-result'))
    await screen.findByText(/这是注意力原话内容/)
    fireEvent.click(screen.getByTestId('echo-local-search-quote-side'))
    await screen.findByTestId('echo-quoted-ref-chip-0')
    expect(useEchoTeamStore.getState().quotedRefsByTarget.room![0]).toContain('这是注意力原话内容')
  })
})

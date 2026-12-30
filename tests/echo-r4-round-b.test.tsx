import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react'
import type { EchoAgentProfile } from '@shared/echo'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    getState: vi.fn().mockResolvedValue({}),
    patchState: vi.fn().mockResolvedValue(undefined),
    getConfig: vi.fn().mockResolvedValue({}),
    echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: '/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
    echoOpenFolder: vi.fn(), echoListMaterials: vi.fn().mockResolvedValue([]), echoPickAndIngestAudio: vi.fn(),
    echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(), echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(),
    echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(),
    echoGetTranscript: vi.fn().mockResolvedValue({ recordingId: 'm-1', title: '录音', segments: [] }),
    echoListCards: vi.fn().mockResolvedValue([]), echoListTodos: vi.fn().mockResolvedValue([]), echoToggleTodo: vi.fn(),
    echoListSessions: vi.fn().mockResolvedValue([]), echoGetSession: vi.fn(), echoCreateSession: vi.fn(),
    echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(), echoSendTurn: vi.fn(), echoAnswerClarify: vi.fn(),
    echoStopTurn: vi.fn(), echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
    echoSkillsList: vi.fn().mockResolvedValue([]), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn().mockResolvedValue({ fullSystem: '', layers: [] }), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn().mockResolvedValue([]), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn().mockResolvedValue({ options: [] }),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    llmConfigList: vi.fn().mockResolvedValue({ configs: [], activeId: '' }), getPathForFile: vi.fn(() => ''),
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp' }),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true, resolvedCommand: 'codex' }),
    echoTeamUpsertAgent: vi.fn(async (input: Record<string, unknown>) => ({ ok: true, agent: { id: input.id || 'new-1', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1', ...input } })),
    echoTeamDeleteAgent: vi.fn(), echoTeamSend: vi.fn(), echoTeamStop: vi.fn(), echoTeamApprovalRespond: vi.fn(),
    echoTeamListArtifacts: vi.fn().mockResolvedValue([]),
    echoTeamReadFile: vi.fn().mockResolvedValue({ content: '# 文件正文' }),
    echoTeamOpenDir: vi.fn().mockResolvedValue(undefined),
    echoTeamModels: vi.fn().mockResolvedValue({
      models: [{ id: 'gpt-5.2-codex', label: 'GPT-5.2 Codex', efforts: ['low', 'medium', 'high', 'max'], defaultEffort: 'medium' }],
    }),
    echoLocalSearch: vi.fn().mockResolvedValue({ indexedFiles: 2, items: [] }),
    echoLocalSearchPreview: vi.fn().mockResolvedValue({ title: '预览会话', messages: [] }),
  },
}))

vi.mock('@/components/echo/team/EchoTeamRoomMain', () => ({ EchoTeamRoomMain: () => null }))
vi.mock('@/components/echo/EchoMaterialsPanel', () => ({ EchoMaterialsPanel: () => null }))
vi.mock('@/components/echo/EchoConfigPanel', () => ({ EchoConfigPanel: () => null }))
vi.mock('@/pages/Settings', () => ({ Settings: () => null }))
vi.mock('@/components/echo/EchoHoverControls', () => ({ EchoHoverControls: () => null }))
vi.mock('@/components/AcademicStageBackdrop', () => ({ AcademicStageBackdrop: () => null }))

import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { EchoSidePanel, resolveEchoSearchHitIndex, buildEchoSearchQuote } from '@/components/echo/team/EchoSidePanel'
import { AgentEditorModal } from '@/components/echo/team/AgentEditorModal'

const agentLib: EchoAgentProfile = {
  id: 'agent-lib', name: '资料专家', avatarId: 'yier', specialty: '查资料', harness: 'codex',
  model: 'gpt-5.2-codex', reasoningEffort: 'low', soul: '原准则', skillNames: ['parlor-notes'], permissionPreset: 'workspace',
  createdAt: '2', updatedAt: '2',
} as EchoAgentProfile

function seedStores(teamOverrides: Record<string, unknown> = {}) {
  useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', toast: null } as never)
  useEchoStore.setState({ tab: 'chat', sourceDrawer: null, skills: [], materials: [], error: null, composerDraft: null } as never)
  useEchoTeamStore.setState({
    initialized: true,
    agents: [agentLib],
    roomItems: [],
    privateThreads: {},
    runningByKey: {},
    artifacts: {},
    memoryFiles: {},
    activeTarget: 'room',
    privateTab: 'chat',
    draftsByTarget: {},
    mentionsByTarget: {},
    quotedRefsByTarget: {},
    error: null,
    lastAgentError: null,
    preview: null,
    editorOpen: null,
        sidePanelOpen: true,
    sideTabsByTarget: {},
    ...teamOverrides,
  } as never)
}

describe('Round-4 Worker B · Q2/Q4/Q5/Q6/Q7/Q10', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    localStorage.clear()
    vi.mocked(ipc.echoTeamUpsertAgent).mockImplementation(async (input: Record<string, unknown>) => ({
      ok: true,
      agent: { id: input.id || 'new-1', name: String(input.name || ''), skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1', ...input } as never,
    }))
    seedStores()
  })
  afterEach(() => { cleanup() })

  it('Q2 openEditor(null, draft) 保持新建模式并回填草稿，保存不携带伪造 id', async () => {
    render(<AgentEditorModal />)
    act(() => {
      useEchoTeamStore.getState().openEditor(null, { name: '草稿新员', specialty: '草稿专长', reasoningEffort: 'high' })
    })
    const nameInput = await screen.findByTestId('echo-agent-name-input') as HTMLInputElement
    await waitFor(() => expect(nameInput.value).toBe('草稿新员'))
    expect(useEchoTeamStore.getState().editorOpen?.agent).toBeNull()
    expect((screen.getByTestId('echo-agent-specialty-input') as HTMLInputElement).value).toBe('草稿专长')
    fireEvent.click(screen.getByTestId('echo-agent-modal-nav-model'))
    expect(screen.getByTestId('echo-agent-effort-opt-high')).toHaveAttribute('aria-pressed', 'true')

    await act(async () => { fireEvent.click(screen.getByTestId('echo-agent-save')) })
    await waitFor(() => expect(useEchoTeamStore.getState().editorOpen).toBeNull())
    const arg = vi.mocked(ipc.echoTeamUpsertAgent).mock.calls.at(-1)![0]
    expect(arg).toMatchObject({ name: '草稿新员', specialty: '草稿专长', reasoningEffort: 'high' })
    expect(arg).not.toHaveProperty('id')
  })

  it('Q5 保存失败不重置脏基线、不污染全局 error，弹窗内主题化报错且 Esc/遮罩受放弃确认保护', async () => {
    vi.mocked(ipc.echoTeamUpsertAgent).mockResolvedValueOnce({ ok: false, error: '名字「重名成员」已被使用' } as never)
    render(<AgentEditorModal />)
    act(() => { useEchoTeamStore.getState().openEditor(null) })
    const nameInput = await screen.findByTestId('echo-agent-name-input') as HTMLInputElement
    await waitFor(() => expect(document.activeElement).toBe(nameInput))
    fireEvent.change(nameInput, { target: { value: '重名成员' } })
    await act(async () => { fireEvent.click(screen.getByTestId('echo-agent-save')) })

    const errBox = await screen.findByTestId('echo-agent-editor-error')
    expect(errBox.textContent).toContain('名字「重名成员」已被使用')
    expect(errBox.className).toContain('bg-[#b04a3a]/15')
    expect(errBox.className).toContain('text-[#ff9d8a]')
    expect(useEchoTeamStore.getState().error).toBeNull()
    expect(useEchoTeamStore.getState().lastAgentError).toContain('已被使用')

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(await screen.findByTestId('echo-agent-discard-confirm')).toBeTruthy()
    expect(useEchoTeamStore.getState().editorOpen).not.toBeNull()
    expect(nameInput.value).toBe('重名成员')
    expect(screen.queryByTestId('echo-agent-save')).toBeNull()

    fireEvent.click(nameInput)
    fireEvent.click(screen.getByTestId('echo-agent-editor-modal').parentElement!)
    expect(screen.getByTestId('echo-agent-discard-confirm')).toBeTruthy()
    fireEvent.click(screen.getByTestId('echo-agent-discard-confirm'))
    await waitFor(() => expect(screen.queryByTestId('echo-agent-editor-modal')).toBeNull())
    expect(useEchoTeamStore.getState().lastAgentError).toBeNull()
    expect(useEchoTeamStore.getState().error).toBeNull()
  })

  it('Q5 关闭弹窗清理 lastAgentError，重开不残留旧保存错误', () => {
    seedStores({ lastAgentError: '上次保存失败原因', error: '上次房间横幅错误' })
    render(<AgentEditorModal />)
    act(() => { useEchoTeamStore.getState().openEditor(null) })
    expect(useEchoTeamStore.getState().lastAgentError).toBeNull()
    expect(useEchoTeamStore.getState().error).toBeNull()
    act(() => { useEchoTeamStore.setState({ lastAgentError: '表单内错误' } as never) })
    act(() => { useEchoTeamStore.getState().closeEditor() })
    expect(useEchoTeamStore.getState().lastAgentError).toBeNull()
    expect(useEchoTeamStore.getState().error).toBeNull()
  })

  it('Q6 放弃确认自动聚焦继续编辑、1 Tab 相邻到放弃修改，二次 Esc 取消确认并回焦名字输入框', async () => {
    render(<AgentEditorModal />)
    act(() => { useEchoTeamStore.getState().openEditor(agentLib) })
    const specialty = await screen.findByTestId('echo-agent-specialty-input') as HTMLInputElement
    fireEvent.change(specialty, { target: { value: '未保存的新专长' } })

    fireEvent.keyDown(window, { key: 'Escape' })
    const continueBtn = await screen.findByTestId('echo-agent-discard-continue')
    const discardBtn = screen.getByTestId('echo-agent-discard-confirm')
    await waitFor(() => expect(document.activeElement).toBe(continueBtn))
    expect(continueBtn.compareDocumentPosition(discardBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByTestId('echo-agent-save')).toBeNull()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('echo-agent-discard-confirm')).toBeNull()
    expect(useEchoTeamStore.getState().editorOpen).not.toBeNull()
    expect(document.activeElement).toBe(screen.getByTestId('echo-agent-name-input'))
    expect(specialty.value).toBe('未保存的新专长')
  })

  it('Q4 紧凑溢出按钮、非激活窄标签与隐藏滚动条，且 ＋ 与收起键紧邻', async () => {
    seedStores({
      sideTabsByTarget: {
        room: {
          activeKey: 'w-a',
          tabs: [
            { key: 'home', kind: 'home', title: '概览', pinned: true },
            { key: 'w-a', kind: 'work', title: '激活标签甲' },
            { key: 'w-b', kind: 'work', title: '非激活标签乙' },
          ],
        },
      },
    })
    render(<EchoSidePanel />)
    const strip = document.querySelector('[data-testid="echo-side-panel"] .overflow-x-auto') as HTMLElement
    expect(strip.style.scrollbarWidth).toBe('none')
    Object.defineProperty(strip, 'scrollWidth', { value: 600, configurable: true })
    Object.defineProperty(strip, 'clientWidth', { value: 180, configurable: true })
    fireEvent(window, new Event('resize'))

    const overflowBtn = await screen.findByTestId('echo-side-tab-overflow')
    expect(overflowBtn.getAttribute('aria-label')).toBe('全部标签列表')
    expect(overflowBtn.className).toContain('w-7')
    expect(overflowBtn.className).toContain('min-w-7')
    expect(overflowBtn.textContent).not.toContain('标签列表')
    expect(screen.getByTestId('echo-side-panel-new-tab').previousElementSibling?.getAttribute('aria-label')).toBe('聊天标签')
      expect(screen.getByTestId('echo-side-panel').contains(screen.getByTestId('echo-side-panel-toggle'))).toBe(true)

    const activeWrap = screen.getByTestId('echo-side-tab-w-a').parentElement as HTMLElement
    const inactiveWrap = screen.getByTestId('echo-side-tab-w-b').parentElement as HTMLElement
    expect(activeWrap.style.flex).toBe('0 0 auto')
    expect(inactiveWrap.style.flex).toBe('0 0 auto')
    const closeBtn = screen.getByRole('button', { name: '关闭标签 非激活标签乙' })
    expect(closeBtn.className).toContain('opacity-0')
    expect(closeBtn.className).toContain('group-hover:opacity-100')
    expect(closeBtn.className).toContain('flex')
    expect(getComputedStyle(closeBtn).display).not.toBe('none')
  })

  it('Q7 预览顶部 sticky 操作条内仅一个引用按钮，无命中时不点亮或误引最后一条闲聊', async () => {
    const messages = [
      { role: 'user' as const, text: '开场白普通问候' },
      { role: 'assistant' as const, text: '最后一条无关闲聊内容' },
    ]
    vi.mocked(ipc.echoLocalSearchPreview).mockResolvedValueOnce({ title: '未命中预览', messages } as never)
    useEchoTeamStore.getState().openSideTab('room', {
      key: 'search-result:no-match-r4', kind: 'search-result', title: '未命中预览',
      meta: { filePath: '/tmp/no-match.jsonl', source: 'codex', snippet: '独特暗号甲乙丙', query: '独特暗号' },
    })
    render(<EchoSidePanel />)
    await screen.findByText('最后一条无关闲聊内容')
    expect(screen.queryByTestId('echo-search-hit-message')).toBeNull()
    expect(document.querySelectorAll('[data-hit="1"]')).toHaveLength(0)

    const buttons = screen.getAllByTestId('echo-local-search-quote-side')
    expect(buttons).toHaveLength(1)
    const stickyBar = buttons[0].closest('.sticky') as HTMLElement | null
    expect(stickyBar).toBeTruthy()
    expect(stickyBar!.className).toContain('top-0')
    fireEvent.click(buttons[0])
    const refs = useEchoTeamStore.getState().quotedRefsByTarget.room || []
    expect(refs[refs.length - 1]).toContain('独特暗号甲乙丙')
    expect(refs[refs.length - 1]).not.toContain('最后一条无关闲聊内容')
  })

  it('Q7 snippet 局部重叠仍优先命中对应消息，resolveEchoSearchHitIndex 无匹配返回 -1', () => {
    const messages = [
      { role: 'user' as const, text: '找找原话' },
      { role: 'assistant' as const, text: '这是注意力原话内容' },
      { role: 'assistant' as const, text: '无关结尾闲聊' },
    ]
    expect(resolveEchoSearchHitIndex(messages, { snippet: '找到注意力原话', query: '' })).toBe(1)
    expect(resolveEchoSearchHitIndex(messages, { snippet: '完全不相干的特殊检索词xyz', query: '特殊检索词xyz' })).toBe(-1)
    const quote = buildEchoSearchQuote(messages, { snippet: '索引摘要里的命中片段', query: '索引摘要', title: '测试会话', sourceLabel: 'Codex' })
    expect(quote).toContain('索引摘要里的命中片段')
    expect(quote).not.toContain('无关结尾闲聊')
  })

  it('Q7 侧栏检索输入框与四个来源筛选按钮具备 aria 状态', () => {
    useEchoTeamStore.getState().openSideTab('room', { key: 'special:search', kind: 'search', title: '历史检索' })
    render(<EchoSidePanel />)
    expect(screen.getByTestId('echo-local-search-input').getAttribute('aria-label')).toBe('本机历史检索关键词')
    for (const label of ['Codex', 'Claude', 'DSH', 'Pi']) {
      expect(screen.getByRole('button', { name: label }).getAttribute('aria-pressed')).toBe('true')
    }
    fireEvent.click(screen.getByRole('button', { name: 'Claude' }))
    expect(screen.getByRole('button', { name: 'Claude' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('Q10 M1 弹窗中文分组标签、权限说明与 effort 分段标签，失败内联报错', async () => {
    act(() => { useEchoTeamStore.getState().openEditor(agentLib) })
    const modalView = render(<AgentEditorModal />)
    await screen.findByTestId('echo-agent-editor-modal')
    expect(screen.getByText('运行引擎')).toBeTruthy()
    expect(screen.queryByText('运行 harness')).toBeNull()
    expect(screen.getByText('简介（专长描述）')).toBeTruthy()
    fireEvent.click(screen.getByTestId('echo-agent-modal-nav-tools'))
    expect(screen.getByText('执行权限档位')).toBeTruthy()
    expect(screen.getByText('可调用的 Echo 工具')).toBeTruthy()
    fireEvent.click(screen.getByTestId('echo-agent-modal-nav-model'))
    expect(screen.getByTestId('echo-agent-effort-opt-low').textContent).toBe('低 Low')
    expect(screen.getByTestId('echo-agent-effort-opt-max').textContent).toBe('极高 Max')
    fireEvent.click(screen.getByTestId('echo-agent-modal-nav-soul'))
    expect(screen.getByText(/人设与工作准则/)).toBeTruthy()
    expect(screen.getByTestId('echo-agent-soul-reset').textContent).toContain('恢复默认模板')
    modalView.unmount()

    seedStores({ lastAgentError: null })
    vi.mocked(ipc.echoTeamUpsertAgent).mockResolvedValueOnce({ ok: false, error: '内联名字重复' } as never)
    act(() => { useEchoTeamStore.getState().openEditor(agentLib) })
    render(<AgentEditorModal />)
    fireEvent.change(await screen.findByTestId('echo-agent-name-input'), { target: { value: '另一个新名字' } })
    fireEvent.click(screen.getByTestId('echo-agent-save'))
    await waitFor(() => expect(screen.getByTestId('echo-agent-editor-error').textContent).toContain('内联名字重复'))
    expect(useEchoTeamStore.getState().error).toBeNull()
  })
})

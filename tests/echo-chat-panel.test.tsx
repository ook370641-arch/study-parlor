import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import type { EchoSession } from '@shared/echo'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined),
    echoWorkspaceInfo: vi.fn(), echoOpenFolder: vi.fn(), echoListMaterials: vi.fn(), echoPickAndIngestAudio: vi.fn(),
    echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(), echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(),
    echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(), echoGetTranscript: vi.fn(), echoListCards: vi.fn(),
    echoListTodos: vi.fn(), echoToggleTodo: vi.fn(), echoListSessions: vi.fn(), echoGetSession: vi.fn(),
    echoCreateSession: vi.fn(), echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(), echoSendTurn: vi.fn(), echoAnswerClarify: vi.fn().mockResolvedValue({ ok: true }),
    echoStopTurn: vi.fn(), echoCompactSession: vi.fn(), echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
    echoSkillsList: vi.fn(), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn(), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn(), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn(),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    llmConfigList: vi.fn(), getPathForFile: vi.fn(() => '/tmp/mock-audio.mp3'),
  },
}))

import { Echo } from '@/pages/Echo'

const session: EchoSession = {
  id: 'echo-main', title: '和 Echo 聊聊', isMain: true, createdAt: '2026-12-22T00:00:00Z', updatedAt: '2026-12-22T00:00:00Z',
  materialIds: ['m-cafe'],
  history: [{ role: 'user', content: '推荐的书叫什么？' }, { role: 'assistant', content: '那本书是《纳瓦尔宝典》。' }],
  turns: [{
    id: 'turn-1', userMessage: '推荐的书叫什么？', startedAt: 1000, durationMs: 1200, status: 'done',
    blocks: [
      { kind: 'assistant_text', text: '我去查一下原话。' },
      { kind: 'tool_group', id: 'g1', items: [
        { callId: 'c1', name: 'get_transcript', label: '读取录音转写', risk: 'read', phase: 'done', args: { recording_id: 'm-cafe' }, startedAt: 1001, durationMs: 80, humanSummary: '找到 2 句原话', modelText: '[00:04:12] 那本书叫《纳瓦尔宝典》' },
      ] },
      { kind: 'assistant_text', text: '那本书是《纳瓦尔宝典》。' },
    ],
  }],
}

function setupMocks(s: EchoSession = session) {
  vi.mocked(ipc.echoWorkspaceInfo).mockResolvedValue({ rootPath: 'C:/lib/点亮灯火', counts: { materials: 0, transcripts: 1, cards: 0 }, sizeBytes: 100 })
  vi.mocked(ipc.echoListMaterials).mockResolvedValue([])
  vi.mocked(ipc.echoListSessions).mockResolvedValue([{ id: s.id, title: s.title, isMain: true, createdAt: s.createdAt, updatedAt: s.updatedAt }])
  vi.mocked(ipc.echoGetSession).mockResolvedValue(s)
  vi.mocked(ipc.echoSkillsList).mockResolvedValue([])
  vi.mocked(ipc.echoToolsList).mockResolvedValue([])
  vi.mocked(ipc.echoSettingsGet).mockResolvedValue({ followGlobalModel: true, asrProvider: 'openai-compatible', asrBaseUrl: 'https://api.siliconflow.cn/v1', asrModel: 'm', volcMode: 'ark', volcResourceId: 'volc.seedasr.auc', volcAppId: '', disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false })
  vi.mocked(ipc.llmConfigList).mockResolvedValue({ configs: [{ id: 'c1', apiKey: 'k', baseUrl: 'https://api.kimi.com/coding/v1', model: 'kimi-k3.1-pro' }], activeId: 'c1' })
  vi.mocked(ipc.echoGetTranscript).mockResolvedValue({ recordingId: 'm-cafe', title: '咖啡馆录音', sourceType: 'audio', provider: 'asr', model: 'm', durationSec: 100, createdAt: 'x', segments: [{ index: 1, startSec: 252, endSec: 276, text: '那本书叫《纳瓦尔宝典》' }] })
}

describe('Echo 对话页（Codex 式折叠工具行 + 画作/版式/语录兼容）', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    useStore.setState({ briefingTheme: 'academic' } as never)
    useEchoStore.setState({ tab: 'chat', configSubTab: 'context', mountedMaterialId: null, streaming: false, initialized: false, session: null, sessionCache: {}, activeTurnBySession: {}, queuedBySession: {}, draftsBySession: {}, compactingSessionIds: [], error: null } as never)
    setupMocks()
  })
  afterEach(() => { cleanup(); useEchoStore.setState({ session: null }) })

  it('默认只显示一行工具汇总且原始 JSON 不可见，点击状态行和参数逐步展开', async () => {
    render(<Echo />)
    await waitFor(() => expect(screen.getByText('那本书是《纳瓦尔宝典》。')).toBeVisible())
    expect(screen.queryByTestId('echo-trace-detail-c1')).toBeNull()
    expect(screen.queryByTestId('echo-trace-status-g1')).toBeNull()
    const worked = screen.getByTestId('echo-worked-summary-turn-1')
    expect(worked).toBeVisible()
    fireEvent.click(worked)
    expect(screen.getByTestId('echo-trace-status-g1')).toBeVisible()

    fireEvent.click(screen.getByTestId('echo-trace-status-g1'))
    expect(screen.getByText(/找到 2 句原话/)).toBeVisible()
    expect(screen.queryByTestId('echo-trace-detail-c1')).toBeNull()

    fireEvent.click(screen.getByTestId('echo-trace-param-c1'))
    expect(screen.getByTestId('echo-trace-detail-c1')).toBeVisible()
    expect(screen.getByTestId('echo-trace-detail-c1')).toHaveTextContent('recording_id')
  })

  it('空对话状态展示 Ideas 式建议列表与文学语录，发出后消失', async () => {
    const emptyS: EchoSession = { ...session, turns: [], history: [] }
    setupMocks(emptyS)
    render(<Echo />)
    await waitFor(() => expect(screen.getByTestId('echo-empty-state')).toBeVisible())
    expect(screen.getByTestId('quote-text')).toBeVisible()
    fireEvent.change(screen.getByTestId('echo-composer-input'), { target: { value: '你好 Echo' } })
    vi.mocked(ipc.echoSendTurn).mockResolvedValue({ turnId: 't2' })
    fireEvent.click(screen.getByTestId('echo-send-btn'))
    await waitFor(() => expect(ipc.echoSendTurn).toHaveBeenCalled())
  })

  it('右上角复用版式切换与画作控制，报纸版式自动隐藏换画按钮', async () => {
    render(<Echo />)
    await waitFor(() => expect(screen.getByTestId('briefing-theme-toggle')).toBeVisible())
    expect(screen.getByTestId('study-controls-swap-painting')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('briefing-theme-toggle'))
    expect(useStore.getState().briefingTheme).toBe('newspaper')
    expect(screen.queryByTestId('study-controls-swap-painting')).not.toBeInTheDocument()
    useStore.setState({ briefingTheme: 'academic' } as never)
    useEchoStore.setState({ tab: 'chat', configSubTab: 'context', mountedMaterialId: null, streaming: false } as never)
  })

  it('点击 ＋ 弹出 Add 行式菜单且 Esc 关闭，菜单项无胶囊样式', async () => {
    render(<Echo />)
    await waitFor(() => expect(screen.getByTestId('echo-plus-btn')).toBeVisible())
    fireEvent.click(screen.getByTestId('echo-plus-btn'))
    const menu = screen.getByRole('menu')
    expect(menu).toBeVisible()
    expect(screen.getByTestId('echo-menu-pick')).toBeVisible()
    expect(screen.getByTestId('echo-menu-upload')).toBeVisible()
    expect(screen.getByTestId('echo-menu-mic')).toBeVisible()
    expect(screen.getByTestId('echo-menu-fixture')).toBeVisible()
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })

  it('左侧 3 标签与主对话列表存在，切到素材与配置标签页可切换', async () => {
    render(<Echo />)
    await waitFor(() => expect(screen.getByTestId('echo-tab-chat')).toBeVisible())
    expect(screen.getByTestId('echo-main-session')).toHaveTextContent('和 Echo 聊聊')
    fireEvent.click(screen.getByTestId('echo-tab-materials'))
    expect(screen.getByTestId('echo-materials-panel')).toBeVisible()
    fireEvent.click(screen.getByTestId('echo-tab-config'))
    expect(screen.getByTestId('echo-config-panel')).toBeVisible()
  })

  it('澄清卡显示选项，点击后标记已回答并调用回答 IPC', async () => {
    const cs: EchoSession = {
      ...session,
      turns: [{
        id: 't-cl', userMessage: '帮我整理一下', startedAt: Date.now(), status: 'running',
        blocks: [{ kind: 'clarify', id: 'cl1', callId: 'call_cl1', question: '你要整理哪段录音？', options: [{ label: '周四会议' }, { label: '咖啡馆闲聊' }] }],
      }],
    }
    setupMocks(cs)
    vi.mocked(ipc.echoAnswerClarify).mockResolvedValue({ ok: true })
    render(<Echo />)
    await waitFor(() => expect(screen.getByTestId('echo-clarify-card')).toBeVisible())
    expect(screen.getByText('你要整理哪段录音？')).toBeVisible()
    fireEvent.click(screen.getByTestId('echo-clarify-option-0'))
    await waitFor(() => expect(ipc.echoAnswerClarify).toHaveBeenCalledWith('call_cl1', '周四会议'))
    await waitFor(() => expect(screen.getByTestId('echo-clarify-answered')).toHaveTextContent('周四会议'))
  })

  it('会话支持重命名与删除（主会话不提供删除入口）', async () => {
    const mainMeta = { id: 'echo-main', title: '和 Echo 聊聊', isMain: true, createdAt: 'x', updatedAt: 'y' }
    const subMeta = { id: 'sess-sub', title: '周四会议追问', isMain: false, createdAt: 'x', updatedAt: 'z' }
    vi.mocked(ipc.echoListSessions).mockResolvedValue([mainMeta, subMeta])
    vi.mocked(ipc.echoGetSession).mockImplementation(async id => id === 'sess-sub' ? { ...session, id: 'sess-sub', title: '周四会议追问', isMain: false } : session)
    vi.mocked(ipc.echoRenameSession).mockResolvedValue(undefined)
    vi.mocked(ipc.echoDeleteSession).mockResolvedValue(undefined)
    render(<Echo />)
    await waitFor(() => expect(screen.getByTestId('echo-session-sess-sub')).toBeVisible())
    expect(screen.getByTestId('echo-session-menu-echo-main')).toBeInTheDocument()
    expect(screen.queryByTestId('echo-session-del-echo-main')).toBeNull()

    fireEvent.click(screen.getByTestId('echo-session-menu-sess-sub'))
    fireEvent.click(screen.getByTestId('echo-session-rename-sess-sub'))
    fireEvent.change(screen.getByTestId('echo-session-rename-input'), { target: { value: '新名字' } })
    fireEvent.keyDown(screen.getByTestId('echo-session-rename-input'), { key: 'Enter' })
    await waitFor(() => expect(ipc.echoRenameSession).toHaveBeenCalledWith('sess-sub', '新名字'))

    fireEvent.click(screen.getByTestId('echo-session-menu-sess-sub'))
    fireEvent.click(screen.getByTestId('echo-session-delete-sess-sub'))
    fireEvent.click(screen.getByTestId('echo-session-del-sess-sub'))
    await waitFor(() => expect(ipc.echoDeleteSession).toHaveBeenCalledWith('sess-sub'))
  })
})

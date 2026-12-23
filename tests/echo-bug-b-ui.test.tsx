import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import type { EchoSession } from '@shared/echo'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    getState: vi.fn().mockResolvedValue({}),
    patchState: vi.fn().mockResolvedValue(undefined),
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
  },
}))

import { Echo } from '@/pages/Echo'

const baseSession: EchoSession = {
  id: 'echo-main', title: '和 Echo 聊聊', isMain: true, createdAt: '2026-12-22T00:00:00Z', updatedAt: '2026-12-22T00:00:00Z',
  materialIds: [], history: [], turns: [],
}

function setupSession(s: EchoSession = baseSession) {
  vi.mocked(ipc.echoWorkspaceInfo).mockResolvedValue({ rootPath: 'C:/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 })
  vi.mocked(ipc.echoListMaterials).mockResolvedValue([])
  vi.mocked(ipc.echoListSessions).mockResolvedValue([{ id: s.id, title: s.title, isMain: true, createdAt: s.createdAt, updatedAt: s.updatedAt }])
  vi.mocked(ipc.echoGetSession).mockResolvedValue(s)
  vi.mocked(ipc.echoSkillsList).mockResolvedValue([])
  vi.mocked(ipc.echoPromptGet).mockResolvedValue({ base: '', layers: [] } as never)
  vi.mocked(ipc.echoToolsList).mockResolvedValue([])
  vi.mocked(ipc.llmConfigList).mockResolvedValue([] as never)
}

describe('点亮灯火 Bug B UI 调整', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(ipc.getState).mockResolvedValue({} as never)
    useStore.setState({ briefingTheme: 'academic', paintingPlateEnabled: false } as never)
    useEchoStore.setState({ tab: 'chat', session: null, sessionsMeta: [], streaming: false } as never)
    setupSession()
  })
  afterEach(() => { cleanup(); useEchoStore.setState({ session: null }) })

  it('左栏去掉「主对话」小标题，只保留一条主对话行', async () => {
    render(<Echo />)
    await waitFor(() => expect(screen.getByTestId('echo-main-session')).toBeVisible())
    expect(screen.queryByText('主对话')).toBeNull()
  })

  it('默认可爱头像与绑定名字「一二」，空闲不显示「随时在」，运行中显示「运行中」', async () => {
    const { unmount } = render(<Echo />)
    await waitFor(() => expect(screen.getByTestId('echo-name-btn')).toHaveTextContent('一二'))
    expect(screen.queryByText('随时在')).toBeNull()
    expect(screen.queryByTestId('echo-assistant-status')).toBeNull()
    unmount()

    const runningSession: EchoSession = {
      ...baseSession,
      turns: [{ id: 't-run', userMessage: '在吗', startedAt: Date.now(), status: 'running', blocks: [] }],
    }
    setupSession(runningSession)
    render(<Echo />)
    await waitFor(() => expect(screen.getByTestId('echo-assistant-status')).toHaveTextContent('运行中'))
  })

  it('切换小玩偶头像后默认名字跟随绑定变化，且支持点击修改名字并持久化', async () => {
    render(<Echo />)
    await waitFor(() => expect(screen.getByTestId('echo-name-btn')).toHaveTextContent('一二'))

    fireEvent.click(screen.getByTestId('echo-avatar-btn'))
    fireEvent.click(screen.getByTestId('echo-avatar-option-bubu'))
    expect(screen.getByTestId('echo-name-btn')).toHaveTextContent('布布')
    expect(ipc.patchState).toHaveBeenCalledWith(expect.objectContaining({ echoAvatarId: 'bubu' }))

    fireEvent.click(screen.getByTestId('echo-name-btn'))
    fireEvent.change(screen.getByTestId('echo-name-input'), { target: { value: '小夜灯' } })
    fireEvent.keyDown(screen.getByTestId('echo-name-input'), { key: 'Enter' })
    expect(screen.getByTestId('echo-name-btn')).toHaveTextContent('小夜灯')
    expect(ipc.patchState).toHaveBeenCalledWith(expect.objectContaining({ echoAssistantName: '小夜灯' }))
  })

  it('语录移到头像与下方内容之间（在标题与建议列表之前）', async () => {
    render(<Echo />)
    await waitFor(() => expect(screen.getByTestId('echo-empty-state')).toBeVisible())
    const quote = screen.getByTestId('quote-band')
    const headline = screen.getByText('把一段录音丢进来，或者直接问我点什么。')
    const idea = screen.getByTestId('echo-idea-0')
    expect(quote.compareDocumentPosition(headline) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(headline.compareDocumentPosition(idea) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('左下复用夜航简报圆形图标按钮组：学术版式 4 个、报纸版式 3 个', async () => {
    const painting = { id: 'p1', url: 'data:image/svg+xml,<svg/>', title: '测试画作', artist: 'tester' }
    useStore.setState({ currentPaintings: { ...useStore.getState().currentPaintings, briefing: painting } } as never)
    render(<Echo />)
    await waitFor(() => expect(screen.getByTestId('echo-rail-controls')).toBeVisible())
    const rail = screen.getByTestId('echo-rail-controls')
    expect(rail.querySelectorAll('button').length).toBe(4)
    expect(screen.getByTestId('painting-plate-toggle')).toBeInTheDocument()
    expect(screen.getByTestId('briefing-theme-toggle')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('painting-plate-toggle'))
    await waitFor(() => expect(screen.getByTestId('painting-plate')).toBeVisible())

    fireEvent.click(screen.getByTestId('briefing-theme-toggle'))
    await waitFor(() => expect(rail.querySelectorAll('button').length).toBe(3))
    expect(screen.queryByTestId('painting-plate-toggle')).toBeNull()
    expect(screen.queryByTestId('painting-plate')).toBeNull()
  })
})

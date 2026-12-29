import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { Echo } from '@/pages/Echo'
import { EchoMaterialsPanel } from '@/components/echo/EchoMaterialsPanel'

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
    echoTeamApprovalRespond: vi.fn(), echoTeamListArtifacts: vi.fn(), echoTeamReadFile: vi.fn().mockResolvedValue({ content: '正文' }), echoTeamOpenDir: vi.fn(), echoTeamModels: vi.fn(),
    echoLocalSearch: vi.fn(), echoLocalSearchPreview: vi.fn(),
  },
}))

const snapshot = {
  agents: [
    { id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' },
  ],
  roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp',
}

const mat = {
  id: 'm-1', title: '咖啡馆访谈', fileName: 'a.wav', format: 'wav', sizeBytes: 1000, durationSec: 120,
  sourceType: 'drop', status: 'ready', provider: 'asr', model: 'm', summary: '摘要', tags: [], cardIds: [], createdAt: '2026-12-26T10:00:00Z',
}

describe('Echo critique F13 / F52 补齐', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.removeItem('studyparlor.echo.sidePanelOpen')
    localStorage.removeItem('studyparlor.echo.sidePanelWidth')
    vi.mocked(ipc.echoTeamSnapshot).mockResolvedValue(snapshot as never)
    vi.mocked(ipc.echoListMaterials).mockResolvedValue([mat] as never)
    vi.mocked(ipc.echoGetTranscript).mockResolvedValue({
      recordingId: 'm-1', title: '咖啡馆访谈', sourceType: 'audio', provider: 'asr', model: 'm', durationSec: 120, createdAt: 'x',
      segments: Array.from({ length: 12 }, (_, i) => ({ index: i, startSec: i * 5, endSec: i * 5 + 4, text: `第 ${i} 句关键原话` })),
    } as never)
    useStore.setState({ briefingTheme: 'newspaper', currentPage: 'echo', paintingPlateEnabled: false } as never)
    useEchoStore.setState({ tab: 'materials', materials: [mat] as never, mountedMaterialId: null, error: null, sourceDrawer: null } as never)
    useEchoTeamStore.setState({
      initialized: true, agents: snapshot.agents as never, roomItems: [], privateThreads: {}, runningByKey: {},
      activeTarget: 'room', draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: {},
      error: null, preview: null, editorOpen: null, sidePanelOpen: true, sideTabsByTarget: {},
    })
  })
  afterEach(() => cleanup())

  it('F13: 点逐句「引用」就地加入引用 chip 不跳走页面，转写保持展开；点「去对话」后才切页且回来仍保持展开与滚动位置', async () => {
    const view = render(<EchoMaterialsPanel />)
    await screen.findByTestId('echo-material-row-m-1')
    fireEvent.click(await screen.findByTestId('echo-material-open-m-1'))
    await screen.findByText('第 3 句关键原话')

    fireEvent.click(screen.getByTestId('echo-segment-quote-m-1-3'))
    expect(useEchoStore.getState().tab).toBe('materials')
    expect(useEchoTeamStore.getState().quotedRefsByTarget.room).toHaveLength(1)
    expect(useEchoTeamStore.getState().quotedRefsByTarget.room![0]).toContain('第 3 句关键原话')
    expect(screen.getByTestId('echo-material-detail-m-1')).toBeTruthy()
    expect(screen.getByTestId('echo-segment-quote-m-1-8')).toBeTruthy()

    const box = screen.getByTestId('echo-material-detail-m-1')
    box.scrollTop = 64
    fireEvent.scroll(box)

    fireEvent.click(screen.getByTestId('echo-material-goto-chat-m-1'))
    await waitFor(() => expect(useEchoStore.getState().tab).toBe('chat'))
    view.unmount()
    useEchoStore.setState({ tab: 'materials' })
    render(<EchoMaterialsPanel />)
    await screen.findByText('第 3 句关键原话')
    expect(screen.getByTestId('echo-material-detail-m-1').scrollTop).toBe(64)
  })

  it('F52: 检索结果标题与摘要重复时只显示一次，摘要含额外上下文时正常显示两行', async () => {
    vi.mocked(ipc.echoLocalSearch).mockResolvedValue({
      indexedFiles: 3,
      items: [
        { key: 'k1', source: 'codex', sessionId: 's1', title: '灯火回声暗号整理', snippet: '灯火回声暗号整理', filePath: '/tmp/s1.jsonl' },
        { key: 'k2', source: 'codex', sessionId: 's2', title: '第二次讨论', snippet: '补充讨论了预算上限与排期细节', filePath: '/tmp/s2.jsonl' },
      ],
    } as never)
    useEchoStore.setState({ tab: 'chat' } as never)
    render(<Echo />)
    useEchoTeamStore.getState().openSideTab('room', { key: 'special:search', kind: 'search', title: '历史检索' })
    fireEvent.change(await screen.findByTestId('echo-local-search-input'), { target: { value: '暗号' } })
    fireEvent.click(screen.getByTestId('echo-local-search-run'))
    const cards = await screen.findAllByTestId('echo-local-search-result')
    expect(cards).toHaveLength(2)
    expect((cards[0].textContent!.match(/灯火回声暗号整理/g) || []).length).toBe(1)
    expect(cards[1].textContent).toContain('第二次讨论')
    expect(cards[1].textContent).toContain('补充讨论了预算上限与排期细节')
  })
})

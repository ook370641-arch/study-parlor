import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react'
import type { RecordingMaterial } from '@shared/echo'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined),
    echoWorkspaceInfo: vi.fn(), echoOpenFolder: vi.fn(), echoListMaterials: vi.fn(), echoPickAndIngestAudio: vi.fn(),
    echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(), echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(),
    echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(), echoGetTranscript: vi.fn(), echoListCards: vi.fn(),
    echoListTodos: vi.fn(), echoToggleTodo: vi.fn(), echoListSessions: vi.fn(), echoGetSession: vi.fn(),
    echoCreateSession: vi.fn(), echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(), echoSendTurn: vi.fn(),
    echoSetSessionMaterials: vi.fn(),
    echoStopTurn: vi.fn(), echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
    echoSkillsList: vi.fn(), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn(), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn(), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn(),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    echoTeamSend: vi.fn().mockResolvedValue({ ok: true }), echoOnTeamEvent: vi.fn(() => () => {}), echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true }),
    llmConfigList: vi.fn(), getPathForFile: vi.fn(),
  },
}))

import { EchoMaterialsPanel } from '@/components/echo/EchoMaterialsPanel'

const mats: RecordingMaterial[] = [{
  id: 'm-1', title: '周四体验会', fileName: 'a.m4a', format: 'm4a', sizeBytes: 1000, durationSec: 600,
  sourceType: 'drop', status: 'ready', provider: 'asr', model: 'm', summary: '定了周日下午体验会。', tags: ['会议'], cardIds: [], createdAt: '2026-12-22T10:00:00Z',
}, {
  id: 'm-2', title: '正在转的新录音.m4a', fileName: 'b.m4a', format: 'm4a', sizeBytes: 2000, durationSec: 0,
  sourceType: 'drop', status: 'transcribing', progressText: '语音识别中', provider: 'asr', model: 'm', tags: [], cardIds: [], createdAt: '2026-12-22T11:00:00Z',
}]

describe('Echo 素材页（默认不自动整理、引擎进度展示）', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    useStore.setState({ briefingTheme: 'newspaper' } as never)
    vi.mocked(ipc.echoWorkspaceInfo).mockResolvedValue({ rootPath: 'C:/lib/点亮灯火', counts: { materials: 2, transcripts: 2, cards: 0 }, sizeBytes: 1000 })
    vi.mocked(ipc.echoListMaterials).mockResolvedValue(mats)
    vi.mocked(ipc.echoListSessions).mockResolvedValue([])
    vi.mocked(ipc.echoSkillsList).mockResolvedValue([])
    vi.mocked(ipc.echoToolsList).mockResolvedValue([])
    vi.mocked(ipc.echoGetTranscript).mockResolvedValue({ recordingId: 'm-1', title: '周四体验会', sourceType: 'audio', provider: 'asr', model: 'm', durationSec: 600, createdAt: 'x', segments: [{ index: 1, startSec: 60, endSec: 90, text: '定了周日下午。' }] })
    vi.mocked(ipc.echoCreateSession).mockResolvedValue({ id: 'sess-m1', title: '周四体验会', recordingId: 'm-1', createdAt: 'x', updatedAt: 'x', history: [], turns: [] })
    vi.mocked(ipc.echoGetSession).mockImplementation(async (id) => id === 'sess-m1' ? { id: 'sess-m1', title: '周四体验会', recordingId: 'm-1', materialIds: ['m-1'], createdAt: 'x', updatedAt: 'x', history: [], turns: [] } : null)
    vi.mocked(ipc.echoListCards).mockResolvedValue([{
      id: 'card-1', recordingId: 'm-1', title: '体验会排期卡', summary: '定了周日下午开体验会，预算五万。', category: 'event', createdAt: '2026-12-22T12:00:00Z',
      topics: [{ title: '排期与预算', conclusions: ['周日下午两点开始'], pending: ['场地投影待确认'] }],
      quoteRefs: [{ startSec: 65, quote: '那就定周日下午，预算五万。' }],
    }])
    vi.mocked(ipc.echoListTodos).mockResolvedValue([
      { id: 'todo-1', text: '确认场地投影', done: false, source_recording_id: 'm-1', created_at: '2026-12-22T12:00:00Z' },
    ])
    vi.mocked(ipc.echoToggleTodo).mockImplementation(async (id, done) => [{ id, text: '确认场地投影', done, source_recording_id: 'm-1', created_at: '2026-12-22T12:00:00Z' }])
    useEchoStore.setState({ materials: mats, onboardingStatus: 'completed' } as never)
  })
  afterEach(() => { cleanup(); useEchoStore.setState({ session: null, tab: 'chat', mountedMaterialId: null, cards: [], todos: [] }); useEchoTeamStore.setState({ activeTarget: 'room', runningByKey: {}, draftsByTarget: {} }) })

  it('展示投放区、转写中进度与就绪列表；加载就绪素材不自动触发任何 Agent 请求', async () => {
    render(<EchoMaterialsPanel />)
    act(() => { useEchoStore.getState().setTab('materials') })
    expect(screen.getByTestId('echo-materials-panel')).toBeVisible()
    expect(screen.getByTestId('echo-materials-dropzone')).toBeVisible()
    await waitFor(() => expect(screen.getByText('语音识别中')).toBeVisible())
    expect(within(screen.getByTestId('echo-materials-panel')).getByText('周四体验会')).toBeVisible()
    expect(ipc.echoSendTurn).not.toHaveBeenCalled()
  })

  it('点「聊聊这段」挂载到可见 Team 主群聊但不自动烧 token、不写旧会话；点「整理成卡」走 Team 发送', async () => {
    render(<EchoMaterialsPanel />)
    act(() => { useEchoStore.getState().setTab('materials') })
    fireEvent.click(screen.getByTestId('echo-material-chat-m-1'))
    await waitFor(() => expect(useEchoStore.getState().tab).toBe('chat'))
    expect(ipc.echoSendTurn).not.toHaveBeenCalled()
    expect(ipc.echoCreateSession).not.toHaveBeenCalled()
    expect(useEchoTeamStore.getState().activeTarget).toBe('room')
    expect(useEchoStore.getState().mountedMaterialId).toBe('m-1')

    // 回到素材页展开行内转写，点整理成卡 → 走 Team store 可见会话发送
    act(() => { useEchoStore.getState().setTab('materials') })
    fireEvent.click(screen.getByTestId('echo-material-open-m-1'))
    await waitFor(() => expect(screen.getByText(/定了周日下午。/)).toBeVisible())
    fireEvent.click(screen.getByTestId('echo-material-organize-m-1'))
    await waitFor(() => expect(ipc.echoTeamSend).toHaveBeenCalledTimes(1))
    expect(ipc.echoTeamSend).toHaveBeenCalledWith(expect.objectContaining({ target: 'room', materialId: 'm-1', text: expect.stringContaining('录音整理成事件卡') }))
    expect(ipc.echoSendTurn).not.toHaveBeenCalled()
    expect(ipc.echoCreateSession).not.toHaveBeenCalled()
  })

  it('整理产出区展示录音待办与卡片，勾选待办持久化、展开卡片看结论与原话', async () => {
    render(<EchoMaterialsPanel />)
    act(() => { useEchoStore.getState().setTab('materials') })
    await waitFor(() => expect(screen.getByTestId('echo-todo-row-todo-1')).toBeVisible())
    expect(screen.getByTestId('echo-todo-row-todo-1')).toHaveTextContent('来源：周四体验会')

    const checkbox = screen.getByTestId('echo-todo-toggle-todo-1') as HTMLInputElement
    expect(checkbox.checked).toBe(false)
    fireEvent.click(checkbox)
    expect(ipc.echoToggleTodo).toHaveBeenCalledWith('todo-1', true)
    await waitFor(() => expect((screen.getByTestId('echo-todo-toggle-todo-1') as HTMLInputElement).checked).toBe(true))

    expect(screen.getByTestId('echo-card-row-card-1')).toHaveTextContent('体验会排期卡')
    fireEvent.click(screen.getByTestId('echo-card-open-card-1'))
    const detail = screen.getByTestId('echo-card-detail-card-1')
    expect(detail).toHaveTextContent('周日下午两点开始')
    expect(detail).toHaveTextContent('场地投影待确认')
    expect(detail).toHaveTextContent('那就定周日下午，预算五万。')
    expect(detail).toHaveTextContent('01:05')
  })
})

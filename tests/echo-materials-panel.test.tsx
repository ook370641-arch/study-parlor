import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import type { RecordingMaterial } from '@shared/echo'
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
    echoCreateSession: vi.fn(), echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(), echoSendTurn: vi.fn(),
    echoStopTurn: vi.fn(), echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
    echoSkillsList: vi.fn(), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn(), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn(), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn(),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    llmConfigList: vi.fn(), getPathForFile: vi.fn(),
  },
}))

import { Echo } from '@/pages/Echo'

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
  })
  afterEach(() => { cleanup(); useEchoStore.setState({ session: null, tab: 'chat', mountedMaterialId: null }) })

  it('展示投放区、转写中进度与就绪列表；加载就绪素材不自动触发任何 Agent 请求', async () => {
    render(<Echo />)
    fireEvent.click(screen.getByTestId('echo-tab-materials'))
    expect(screen.getByTestId('echo-materials-panel')).toBeVisible()
    expect(screen.getByTestId('echo-materials-dropzone')).toBeVisible()
    await waitFor(() => expect(screen.getByText('语音识别中')).toBeVisible())
    expect(screen.getByText('周四体验会')).toBeVisible()
    expect(ipc.echoSendTurn).not.toHaveBeenCalled()
  })

  it('点「聊聊这段」创建/挂载会话跳回对话页但不自动烧 token，点「整理成卡」才触发整理', async () => {
    render(<Echo />)
    fireEvent.click(screen.getByTestId('echo-tab-materials'))
    fireEvent.click(screen.getByTestId('echo-material-chat-m-1'))
    await waitFor(() => expect(useEchoStore.getState().tab).toBe('chat'))
    expect(ipc.echoSendTurn).not.toHaveBeenCalled()
    expect(screen.getByText(/正在聊/)).toBeVisible()

    // 回到素材页展开行内转写，点整理成卡
    fireEvent.click(screen.getByTestId('echo-tab-materials'))
    fireEvent.click(screen.getByTestId('echo-material-open-m-1'))
    await waitFor(() => expect(screen.getByText(/定了周日下午。/)).toBeVisible())
    vi.mocked(ipc.echoSendTurn).mockResolvedValue({ turnId: 't-9' })
    fireEvent.click(screen.getByTestId('echo-material-organize-m-1'))
    await waitFor(() => expect(ipc.echoSendTurn).toHaveBeenCalledTimes(1))
  })
})
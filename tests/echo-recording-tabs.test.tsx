import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import type { RecordingMaterial } from '@shared/echo'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    echoGetTranscript: vi.fn(), echoGetAudioInsights: vi.fn(), echoLocalAsrStatus: vi.fn(),
    echoGetMaterialAudioData: vi.fn(),
    echoRetryIngest: vi.fn(), echoListMaterials: vi.fn(), echoOpenMaterialFolder: vi.fn(),
    echoTeamRetryMaterialEvent: vi.fn().mockResolvedValue({ ok: true }), echoDeleteMaterial: vi.fn(), echoIngestPaths: vi.fn(),
    echoPickAndIngestAudio: vi.fn(), echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(),
    echoCancelIngest: vi.fn(), echoListCards: vi.fn().mockResolvedValue([]), echoListTodos: vi.fn().mockResolvedValue([]),
    echoToggleTodo: vi.fn(), echoTeamSend: vi.fn(), echoListSessions: vi.fn().mockResolvedValue([]),
  },
}))

import { EchoMaterialsPanel } from '@/components/echo/EchoMaterialsPanel'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'

const mats: RecordingMaterial[] = [{
  id: 'm-dash', title: '写作讨论录音', fileName: 'a.m4a', format: 'm4a', sizeBytes: 1000, durationSec: 42,
  sourceType: 'pick', status: 'ready', provider: 'dashscope-filetrans', model: 'qwen-audio-3.1-asr-flash-filetrans', tags: ['写作'],
  cardIds: [], createdAt: '2026-12-27T06:00:00Z', asrProvider: 'dashscope', primaryArea: '写作', areas: ['写作'], areaReason: '在讨论文章结构',
  audioInsightsStatus: 'ready',
  parseRuns: [{
    id: 'run-1', startedAt: '2026-12-27T05:59:00Z', finishedAt: '2026-12-27T06:00:00Z', asrProvider: 'dashscope',
    provider: 'dashscope-filetrans', model: 'qwen-audio-3.1-asr-flash-filetrans', status: 'ready', segmentCount: 3, speakerCount: 2,
  }],
}]

describe('录音独立标签页：录音库与解析记录、技术与说话人、重跑与文件夹入口', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    useStore.setState({ briefingTheme: 'newspaper' } as never)
    useEchoStore.setState({ materials: mats } as never)
    useEchoTeamStore.setState({ roomItems: [] } as never)
    vi.mocked(ipc.echoListMaterials).mockResolvedValue(mats)
    vi.mocked(ipc.echoGetTranscript).mockResolvedValue({
      recordingId: 'm-dash', title: '写作讨论录音', sourceType: 'pick', provider: 'dashscope-filetrans', model: 'qwen-audio-3.1-asr-flash-filetrans',
      durationSec: 42, createdAt: '2026-12-27T06:00:00Z',
      segments: [{ index: 1, startSec: 0, endSec: 4, speaker: '说话人1', text: '这一段讲文章结构。' }],
    })
    vi.mocked(ipc.echoGetAudioInsights).mockResolvedValue({ recordingId: 'm-dash', model: 'qwen-omni', generatedAt: 'x', overview: '语气平稳，讨论聚焦。', speakers: [{ label: '说话人1', traits: '清晰' }], events: [] })
    vi.mocked(ipc.echoGetMaterialAudioData).mockResolvedValue({ data: new Uint8Array([1, 2, 3]), mimeType: 'audio/mpeg' })
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:test-audio'), revokeObjectURL: vi.fn() })
    vi.mocked(ipc.echoLocalAsrStatus).mockResolvedValue({ ready: false, modelDir: '/m', missing: ['model.int8.onnx'], modelName: 'SenseVoice', license: 'l', nativeAddonLoaded: false, detail: '模型未安装' })
    vi.mocked(ipc.echoRetryIngest).mockResolvedValue(undefined)
    vi.mocked(ipc.echoOpenMaterialFolder).mockResolvedValue(undefined)
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('默认在录音库，展开显示技术/模型/说话人/原声播放/听感，支持按技术重跑', async () => {
    render(<EchoMaterialsPanel />)
    expect(screen.getByTestId('echo-recording-subtab-library')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('echo-material-tech-m-dash')).toHaveTextContent('阿里云百炼 · 说话人分离 + 听感洞察')
    expect(screen.getByTestId('echo-material-area-m-dash')).toHaveTextContent('写作')

    fireEvent.click(screen.getByTestId('echo-material-open-m-dash'))
    await waitFor(() => expect(screen.getByTestId('echo-material-audio-m-dash')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId('echo-material-speaker-m-dash-1')).toHaveTextContent('说话人1'))
    expect(screen.getByTestId('echo-material-insights-m-dash')).toHaveTextContent('语气平稳')
    expect(screen.getByTestId('echo-material-reparse-local-m-dash')).toBeDisabled()
    fireEvent.click(screen.getByTestId('echo-material-reparse-dashscope-m-dash'))
    expect(ipc.echoRetryIngest).toHaveBeenCalledWith('m-dash', 'dashscope')
  })

  it('解析记录子页签展示历次运行并可跳回对应录音', async () => {
    render(<EchoMaterialsPanel />)
    fireEvent.click(screen.getByTestId('echo-recording-subtab-runs'))
    expect(screen.getByTestId('echo-recording-runs-panel')).toHaveTextContent('qwen-audio-3.1-asr-flash-filetrans')
    fireEvent.click(screen.getByTestId('echo-recording-run-open-run-1'))
    expect(screen.getByTestId('echo-recording-subtab-library')).toHaveAttribute('aria-selected', 'true')
    await waitFor(() => expect(screen.getByText('这一段讲文章结构。')).toBeVisible())
  })

  it('已就绪但尚未触发主助理（无分区无状态）的录音显示「让主助理研判」按钮并可点击', async () => {
    const localMat: RecordingMaterial = {
      ...mats[0], id: 'm-local-plain', title: '本地录音', asrProvider: 'local', provider: 'local-sherpa',
      model: 'SenseVoiceSmall-int8 (sherpa-onnx)', primaryArea: undefined, areas: undefined, areaReason: undefined, agentEventStatus: undefined,
    }
    useEchoStore.setState({ materials: [localMat] } as never)
    vi.mocked(ipc.echoListMaterials).mockResolvedValue([localMat])
    render(<EchoMaterialsPanel />)
    const btn = screen.getByTestId('echo-material-trigger-agent-m-local-plain')
    fireEvent.click(btn)
    expect(ipc.echoTeamRetryMaterialEvent).toHaveBeenCalledWith('m-local-plain')
  })
})

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react'
import type { EchoAgentProfile, RecordingMaterial } from '@shared/echo'
import type { EchoSettings } from '@shared/echo'

const ipcMock = vi.hoisted(() => ({
  getState: vi.fn().mockResolvedValue({}),
  patchState: vi.fn().mockResolvedValue(undefined),
  echoGetTranscript: vi.fn().mockResolvedValue({ recordingId: 'm-fail', title: '失败会议录音', sourceType: 'pick', provider: 'dashscope-filetrans', model: 'qwen', durationSec: 75, createdAt: 'x', segments: [{ index: 1, startSec: 0, endSec: 3, text: '第一句转写内容。' }] }),
  echoListMaterials: vi.fn().mockResolvedValue([]),
  echoCancelIngest: vi.fn(async () => undefined),
  echoRetryIngest: vi.fn(async () => undefined),
  echoDeleteMaterial: vi.fn(async () => ({ ok: true })),
  echoTeamRetryMaterialEvent: vi.fn(async () => ({ ok: true })),
  echoSettingsSave: vi.fn(),
  echoSettingsGet: vi.fn(),
  echoAsrSettingsGet: vi.fn(),
  echoLlmOptions: vi.fn(),
  echoWorkspaceInfo: vi.fn(),
  echoLocalAsrStatus: vi.fn(),
  echoScanRecordingsNow: vi.fn(),
  setupSelectDirectory: vi.fn(),
}))
vi.mock('@/lib/ipc', () => ({ ipc: ipcMock }))
vi.mock('@/components/article-assistant/BrowserPanel', () => ({
  BrowserPanel: () => <div data-testid="browser-panel" />,
}))

import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { EchoSidePanel } from '@/components/echo/team/EchoSidePanel'
import { EchoSettings } from '@/components/settings/EchoSettings'

const mainAgent = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true,
  harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace',
  createdAt: '1', updatedAt: '1',
} as EchoAgentProfile

function mat(partial: Partial<RecordingMaterial>): RecordingMaterial {
  return {
    id: 'm-1', title: '测试录音', fileName: 'a.m4a', format: 'm4a', sizeBytes: 1024, durationSec: 65,
    sourceType: 'pick', status: 'ready', provider: 'dashscope-filetrans', model: 'qwen-asr', tags: [], cardIds: [],
    createdAt: '2026-12-28T10:00:00.000Z', ...partial,
  }
}

function seedPanel(materials: RecordingMaterial[], activeTab: { key: string; kind: 'events' | 'material'; title: string; refId?: string } = { key: 'special:events', kind: 'events', title: '录音与事件' }) {
  useStore.setState({ briefingTheme: 'academic' } as never)
  useEchoStore.setState({
    materials, settings: { briefingDailyTriggerEnabled: true, recordingEventTriggerEnabled: true } as EchoSettings,
    mountedMaterialId: null, mountedMaterialTitle: '', mountedByTarget: {},
  } as never)
  useEchoTeamStore.setState({
    initialized: true, agents: [mainAgent], activeTarget: 'room', roomItems: [],
    sideTabsByTarget: { room: { tabs: [activeTab] as never, activeKey: activeTab.key } }, assetModal: null, assetModalHistory: [],
  } as never)
}

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  ipcMock.echoListMaterials.mockImplementation(async () => useEchoStore.getState().materials)
  ipcMock.echoRetryIngest.mockResolvedValue(undefined)
  ipcMock.echoCancelIngest.mockResolvedValue(undefined)
  ipcMock.echoDeleteMaterial.mockResolvedValue({ ok: true })
  ipcMock.echoTeamRetryMaterialEvent.mockResolvedValue({ ok: true })
})

afterEach(() => { cleanup() })

describe('录音与事件列表自救', () => {
  it('失败原因直接可见，失败/取消有重试、活跃任务有取消，按钮不冒泡打开详情', async () => {
    const items = [
      mat({ id: 'm-fail', title: '失败会议', status: 'failed', errorMessage: 'API Key 无效或未开通百炼（401）' }),
      mat({ id: 'm-can', title: '取消录音', status: 'canceled' }),
      mat({ id: 'm-ing', title: '转写中录音', status: 'transcribing', progressText: '第 2 段' }),
      mat({ id: 'm-ok', title: '正常完成', status: 'ready' }),
    ]
    seedPanel(items)
    render(<EchoSidePanel />)
    await waitFor(() => expect(screen.queryByTestId('echo-asset-modal')).toBeNull())

    const failRow = screen.getByTestId('echo-events-material-m-fail')
    expect(failRow.textContent).toContain('API Key 无效或未开通百炼（401）')
    expect(screen.getByTestId('echo-events-retry-m-fail')).toBeTruthy()
    expect(screen.getByTestId('echo-events-retry-m-can')).toBeTruthy()
    expect(screen.getByTestId('echo-events-cancel-m-ing')).toBeTruthy()
    expect(screen.queryByTestId('echo-events-retry-m-ok')).toBeNull()

    fireEvent.click(screen.getByTestId('echo-events-retry-m-fail'))
    await waitFor(() => expect(ipcMock.echoRetryIngest).toHaveBeenCalledWith('m-fail', undefined))
    expect(screen.queryByTestId('echo-asset-modal')).toBeNull()
    expect(useEchoTeamStore.getState().sideTabsByTarget.room!.activeKey).toBe('special:events')

    fireEvent.click(screen.getByTestId('echo-events-cancel-m-ing'))
    await waitFor(() => expect(ipcMock.echoCancelIngest).toHaveBeenCalledWith('m-ing'))
    expect(useEchoTeamStore.getState().sideTabsByTarget.room!.activeKey).toBe('special:events')

    fireEvent.click(failRow)
    await screen.findByTestId('echo-asset-modal')
  })
})

async function openLegacyMaterialModal() {
  const modal = await screen.findByTestId('echo-asset-modal')
  const tog = within(modal).getByTestId('echo-material-manage-toggle')
  if (tog.getAttribute('aria-expanded') !== 'true') fireEvent.click(tog)
  return modal
}

describe('素材详情页状态卡与自救操作栏', () => {
  it('失败详情展示状态摘要、错误详情折叠、重试换通道下拉与默认通道参数', async () => {
    const m = mat({ id: 'm-fail', title: '失败会议录音', status: 'failed', durationSec: 75, asrProvider: 'dashscope', errorMessage: 'API Key 无效', errorDetail: 'HTTP 401 InvalidApiKey trace...' })
    seedPanel([m], { key: 'material:m-fail', kind: 'material', title: m.title, refId: m.id })
    render(<EchoSidePanel />)
    const detail = await screen.findByTestId('echo-asset-modal')
    const card = within(detail).getByTestId('echo-material-status-card')
    expect(card.textContent).toContain('解析状态：失败')
    expect(card.textContent).toContain('阿里云百炼')
    expect(card.textContent).toContain('1:15')
    expect(card.textContent).toContain('API Key 无效')
    expect(card.querySelector('details')?.open).toBe(false)

    fireEvent.change(screen.getByTestId('echo-material-retry-asr'), { target: { value: 'local' } })
    fireEvent.click(screen.getByTestId('echo-material-retry-btn'))
    await waitFor(() => expect(ipcMock.echoRetryIngest).toHaveBeenCalledWith('m-fail', 'local'))
    expect(await screen.findByText('已重新加入转写队列')).toBeTruthy()

    fireEvent.change(screen.getByTestId('echo-material-retry-asr'), { target: { value: '' } })
    fireEvent.click(screen.getByTestId('echo-material-retry-btn'))
    await waitFor(() => expect(ipcMock.echoRetryIngest).toHaveBeenLastCalledWith('m-fail', undefined))
  })

  it('活跃任务显示取消按钮且重试禁用；取消任务调 cancelMaterial', async () => {
    const m = mat({ id: 'm-ing', title: '转写中的访谈', status: 'transcribing', audioInsightsStatus: undefined })
    seedPanel([m], { key: 'material:m-ing', kind: 'material', title: m.title, refId: m.id })
    render(<EchoSidePanel />)
    await openLegacyMaterialModal()
    expect((screen.getByTestId('echo-material-retry-btn') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByTestId('echo-material-notify-agent-btn')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-material-cancel-btn'))
    await waitFor(() => expect(ipcMock.echoCancelIngest).toHaveBeenCalledWith('m-ing'))
  })

  it('ready 详情展示听感与主助理状态、让主助理分析成功/失败提示与挂载提示', async () => {
    const m = mat({ id: 'm-ok', title: '已就绪访谈', status: 'ready', asrProvider: 'local', audioInsightsStatus: 'pending', agentEventStatus: 'done' })
    seedPanel([m], { key: 'material:m-ok', kind: 'material', title: m.title, refId: m.id })
    render(<EchoSidePanel />)
    const modal = await openLegacyMaterialModal()
    const card = within(modal).getByTestId('echo-material-status-card')
    expect(card.textContent).toContain('听感报告：后台生成中')
    expect(card.textContent).toContain('主助理已完成研判')
    expect(card.textContent).toContain('本地离线')

    fireEvent.click(screen.getByTestId('echo-material-notify-agent-btn'))
    await waitFor(() => expect(ipcMock.echoTeamRetryMaterialEvent).toHaveBeenCalledWith('m-ok'))
    expect(await screen.findByText('已交给主助理，请到主群聊查看研判进展')).toBeTruthy()

    ipcMock.echoTeamRetryMaterialEvent.mockResolvedValueOnce({ ok: false, error: 'Codex 登录态失效' })
    fireEvent.click(screen.getByTestId('echo-material-notify-agent-btn'))
    expect(await screen.findByText('Codex 登录态失效')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '挂载到当前对话' }))
    expect(useEchoStore.getState().mountedMaterialId).toBe('m-ok')
    expect(await screen.findByText('已挂载到主对话输入框上方，发送消息时主助理即可读取')).toBeTruthy()
  })

  it('删除记录行内二次确认：取消不删、确认后调 IPC 并返回录音列表', async () => {
    const m = mat({ id: 'm-del', title: '待删除录音', status: 'ready' })
    seedPanel([m], { key: 'material:m-del', kind: 'material', title: m.title, refId: m.id })
    render(<EchoSidePanel />)
    await openLegacyMaterialModal()
    fireEvent.click(screen.getByTestId('echo-material-delete-btn'))
    expect(screen.getByTestId('echo-material-delete-confirm')).toBeTruthy()
    expect(ipcMock.echoDeleteMaterial).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('echo-material-delete-cancel'))
    expect(screen.getByTestId('echo-material-delete-btn')).toBeTruthy()
    expect(ipcMock.echoDeleteMaterial).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('echo-material-delete-btn'))
    fireEvent.click(screen.getByTestId('echo-material-delete-confirm'))
    await waitFor(() => expect(ipcMock.echoDeleteMaterial).toHaveBeenCalledWith('m-del'))
    await waitFor(() => expect(screen.queryByTestId('echo-asset-modal')).toBeNull())
  })

  it('删除返回 ok:false 时留在详情页并展示失败原因', async () => {
    ipcMock.echoDeleteMaterial.mockResolvedValueOnce({ ok: false, error: '文件被占用无法删除' })
    const m = mat({ id: 'm-del2', title: '占用录音', status: 'ready' })
    seedPanel([m], { key: 'material:m-del2', kind: 'material', title: m.title, refId: m.id })
    render(<EchoSidePanel />)
    await openLegacyMaterialModal()
    fireEvent.click(screen.getByTestId('echo-material-delete-btn'))
    fireEvent.click(screen.getByTestId('echo-material-delete-confirm'))
    expect(await screen.findByTestId('echo-material-action-msg')).toHaveTextContent('文件被占用无法删除')
    expect(screen.getByTestId('echo-asset-modal')).toBeTruthy()
  })
})

describe('EchoSettings 录音扫描目录子区', () => {
  const baseSettings: EchoSettings = {
    followGlobalModel: true, asrProvider: 'dashscope', asrBaseUrl: 'https://dashscope.aliyuncs.com/api/v1',
    asrModel: 'qwen-asr', disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false,
    recordingScanDir: '', recordingScanAutoEnabled: false,
  }

  beforeEach(() => {
    const current: EchoSettings = { ...baseSettings }
    ipcMock.echoSettingsGet.mockResolvedValue(current)
    ipcMock.echoSettingsSave.mockImplementation(async (p: Partial<EchoSettings>) => {
      Object.assign(current, p)
      return { ...current }
    })
    ipcMock.echoLlmOptions.mockResolvedValue({ options: [], activeId: '' })
    ipcMock.echoAsrSettingsGet.mockResolvedValue({ provider: 'dashscope', baseUrl: baseSettings.asrBaseUrl, model: baseSettings.asrModel, dashscopeWorkspaceId: '', audioModel: 'qwen-omni', audioInsightEnabled: true, configured: true })
    ipcMock.echoWorkspaceInfo.mockResolvedValue({ rootPath: 'C:/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 })
    ipcMock.echoLocalAsrStatus.mockResolvedValue({ ready: true, modelDir: 'm', missing: [], modelName: 'SenseVoice', license: 'l', nativeAddonLoaded: true, detail: 'ok' })
    ipcMock.setupSelectDirectory.mockResolvedValue({ canceled: false, path: 'D:/Recorder/Save' })
    ipcMock.echoScanRecordingsNow.mockResolvedValue({ ok: true, found: 3, ingested: 2, moved: 2, skipped: 1, failed: [] })
    ipcMock.echoListMaterials.mockImplementation(async () => useEchoStore.getState().materials)
  })

  it('选择目录、切换自动扫描开关、立即扫描结果展示与说话人数独立保存', async () => {
    useStore.setState({ briefingTheme: 'newspaper' } as never)
    render(<EchoSettings section="service" />)
    await screen.findByTestId('echo-scan-settings')
    expect(screen.getByTestId('echo-scan-dir-path').textContent).toContain('未设置')
    expect(screen.getByTestId('echo-scan-auto-switch').getAttribute('aria-checked')).toBe('false')

    fireEvent.click(screen.getByTestId('echo-scan-dir-pick'))
    await waitFor(() => expect(ipcMock.echoSettingsSave).toHaveBeenCalledWith({ recordingScanDir: 'D:/Recorder/Save' }))
    await waitFor(() => expect(screen.getByTestId('echo-scan-dir-path').textContent).toContain('D:/Recorder/Save'))

    fireEvent.click(screen.getByTestId('echo-scan-auto-switch'))
    await waitFor(() => expect(ipcMock.echoSettingsSave).toHaveBeenCalledWith({ recordingScanAutoEnabled: true }))
    await waitFor(() => expect(screen.getByTestId('echo-scan-auto-switch').getAttribute('aria-checked')).toBe('true'))

    fireEvent.click(screen.getByTestId('echo-scan-now-btn'))
    await waitFor(() => expect(ipcMock.echoScanRecordingsNow).toHaveBeenCalledTimes(1))
    const summary = await screen.findByTestId('echo-scan-result')
    expect(summary.textContent).toContain('发现 3 个，新入库 2 段')
    expect(summary.textContent).toContain('跳过 1 个')

    const speakerInput = screen.getByTestId('echo-asr-speaker-count')
    fireEvent.change(speakerInput, { target: { value: '4' } })
    fireEvent.blur(speakerInput)
    await waitFor(() => expect(ipcMock.echoSettingsSave).toHaveBeenCalledWith({ asrSpeakerCount: 4 }))
  })
})

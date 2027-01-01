import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import type { RecordingMaterial } from '@shared/echo'
import { EchoSettings } from '@/components/settings/EchoSettings'
import { EchoConfigPanel } from '@/components/echo/EchoConfigPanel'
import { EchoSidePanel } from '@/components/echo/team/EchoSidePanel'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined),
    echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: '/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
    echoOpenFolder: vi.fn(), echoOpenDir: vi.fn(),
    echoListMaterials: vi.fn().mockResolvedValue([]), echoPickAndIngestAudio: vi.fn(), echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(),
    echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(), echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(),
    echoDeleteMaterial: vi.fn(),
    echoGetTranscript: vi.fn().mockResolvedValue({ recordingId: 'm-side', title: '侧栏录音', sourceType: 'drop', provider: 'local', model: 'm', durationSec: 60, createdAt: 'x', segments: [] }),
    echoListCards: vi.fn().mockResolvedValue([]), echoListTodos: vi.fn().mockResolvedValue([]), echoToggleTodo: vi.fn(),
    echoListSessions: vi.fn().mockResolvedValue([]), echoGetSession: vi.fn(), echoCreateSession: vi.fn(), echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(),
    echoSendTurn: vi.fn(), echoSetSessionMaterials: vi.fn(), echoStopTurn: vi.fn(),
    echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
    echoSkillsList: vi.fn().mockResolvedValue([]), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn(), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn().mockResolvedValue([]), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn(),
    echoBriefingSyncStatus: vi.fn().mockResolvedValue({ enabled: true, time: '08:00', running: false, lastStartedAt: null, lastSuccessAt: null, nextRunAt: null, lastResult: null }),
    echoBriefingSyncNow: vi.fn(), echoBriefingChanges: vi.fn().mockResolvedValue({ events: [], nextCursor: null, total: 0 }), echoBriefingDiff: vi.fn(),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    echoLocalAsrStatus: vi.fn(), echoLocalAsrPrepare: vi.fn(), llmConfigList: vi.fn(), getPathForFile: vi.fn(),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp/echo', authPresent: true, resolvedCommand: 'codex' }),
    echoTeamSend: vi.fn().mockResolvedValue({ ok: true }), echoOnTeamEvent: vi.fn(() => () => {}),
    openExternal: vi.fn(),
  },
}))

const baseSettings = {
  followGlobalModel: true, asrProvider: 'local', asrBaseUrl: 'https://dashscope.aliyuncs.com/api/v1', asrModel: 'asr-model',
  disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false,
  teamCodexCommand: 'codex', teamMaxDelegationsPerTurn: 6, teamDefaultPermissionPreset: 'workspace',
}
const readyLocal = { ready: true, detail: '就绪', modelDir: '/app/models/local', missing: [], modelName: 'SenseVoiceSmall', license: 'Apache-2.0', nativeAddonLoaded: true }

const skillD = {
  name: 'r5-rework-skill', title: '返工测试技能', description: '测试恢复默认失败安全', type: 'task' as const,
  tools: ['get_transcript'], enabled: true, overridden: true, callCount: 0, content: '---\nname: r5-rework-skill\n---\n默认正文',
}

const mkMat = (over: Partial<RecordingMaterial> = {}): RecordingMaterial => ({
  id: 'm-side', title: '侧栏录音', fileName: 'a.m4a', format: 'm4a', sizeBytes: 100, durationSec: 60,
  sourceType: 'drop', status: 'ready', provider: 'local', model: 'm', tags: [], cardIds: [], createdAt: '2026-12-26T00:00:00Z',
  ...over,
})

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function setStripGeometry(scrollWidth: number, clientWidth: number) {
  const strip = document.querySelector('[data-testid="echo-side-panel"] .overflow-x-auto') as HTMLElement
  Object.defineProperty(strip, 'scrollWidth', { value: scrollWidth, configurable: true })
  Object.defineProperty(strip, 'clientWidth', { value: clientWidth, configurable: true })
  act(() => { window.dispatchEvent(new Event('resize')) })
}

function seedOverflowTabs() {
  useEchoTeamStore.setState({
    activeTarget: 'room',
    sideTabsByTarget: {
      room: {
        activeKey: 'w-0',
        tabs: [
          { key: 'home', kind: 'home', title: '概览', pinned: true },
          { key: 'w-0', kind: 'work', title: '返工标签零号' },
          { key: 'w-1', kind: 'work', title: '返工标签一号' },
          { key: 'w-2', kind: 'work', title: '返工标签二号' },
        ],
      },
    },
  } as never)
}

describe('R5 Rework Worker B UI guards', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', settingsTarget: null } as never)
    useEchoStore.setState({
      tab: 'settings', configSubTab: 'skills', materials: [], skills: [skillD],
      mountedMaterialId: null, mountedMaterialTitle: '', mountedByTarget: {},
      settings: { ...baseSettings } as never,
      promptBundle: {
        fullSystem: 'BASE',
        layers: [{ key: 'base', title: '基础角色与整理规则', content: '原始基础提示词', editable: true, locked: false, sourceLabel: '可编辑' }],
      } as never,
    } as never)
    useEchoTeamStore.setState({ activeTarget: 'room', agents: [], sideTabsByTarget: {} } as never)
    vi.mocked(ipc.echoSettingsGet).mockResolvedValue({ ...baseSettings } as never)
    vi.mocked(ipc.echoSettingsSave).mockImplementation(async p => ({ ...baseSettings, ...p } as never))
    vi.mocked(ipc.echoLlmOptions).mockResolvedValue({ activeId: 'c1', options: [{ id: 'c1', label: 'Kimi', model: 'k1', models: ['k1'] }] } as never)
    vi.mocked(ipc.echoAsrSettingsGet).mockResolvedValue({ provider: 'dashscope', baseUrl: 'https://dashscope.aliyuncs.com/api/v1', model: 'qwen-asr', configured: false } as never)
    vi.mocked(ipc.echoAsrSettingsSave).mockImplementation(async a => ({ provider: a.provider ?? 'dashscope', baseUrl: a.baseUrl ?? '', model: a.model ?? '', configured: true } as never))
    vi.mocked(ipc.echoAsrTest).mockResolvedValue({ ok: true, message: '连接测试通过' })
    vi.mocked(ipc.echoLocalAsrStatus).mockResolvedValue(readyLocal as never)
  })

  afterEach(() => {
    const cancel = screen.queryByTestId('echo-skill-cancel-btn')
    if (cancel) fireEvent.click(cancel)
    cleanup()
  })

  it('ASR P1: 测试进行中保存与供应商切换互斥禁用，测试完成后恢复并写入结果，引导文案同步更新', async () => {
    const pending = deferred<{ ok: boolean; message: string }>()
    vi.mocked(ipc.echoAsrTest).mockImplementation(() => pending.promise)
    render(<EchoSettings section="service" />)
    await screen.findByTestId('echo-dashscope-panel')

    expect(screen.queryByText(/粘贴后点「保存」，再点「测试连接」/)).toBeNull()
    expect(screen.getByText(/可直接点「测试连接」验证当前输入，确认可用后再点「保存」/)).toBeVisible()

    const testBtn = screen.getByTestId('echo-asr-test-btn')
    const saveBtn = screen.getByTestId('echo-asr-save-btn')
    const localRadio = screen.getByTestId('echo-asr-choice-local')
    const cloudRadio = screen.getByTestId('echo-asr-choice-dashscope')

    fireEvent.click(testBtn)
    await waitFor(() => expect(screen.getByTestId('echo-asr-status')).toHaveTextContent('正在测试连接…'))
    expect(testBtn).toBeDisabled()
    expect(saveBtn).toBeDisabled()
    expect(localRadio).toBeDisabled()
    expect(cloudRadio).toBeDisabled()
    fireEvent.click(saveBtn)
    fireEvent.click(localRadio)
    expect(ipc.echoAsrSettingsSave).not.toHaveBeenCalled()
    expect(cloudRadio).toHaveAttribute('aria-checked', 'true')

    pending.resolve({ ok: true, message: '百炼当前输入可用' })
    await waitFor(() => expect(screen.getByTestId('echo-asr-status')).toHaveTextContent('百炼当前输入可用'))
    await waitFor(() => expect(testBtn).toBeEnabled())
    expect(saveBtn).toBeEnabled()
    expect(localRadio).toBeEnabled()
    expect(cloudRadio).toBeEnabled()
  })

  it('ASR P1: 保存进行中测试与供应商切换互斥禁用，保存完成后恢复', async () => {
    vi.mocked(ipc.echoAsrSettingsGet).mockResolvedValue({ provider: 'local', baseUrl: 'https://dashscope.aliyuncs.com/api/v1', model: 'qwen-asr', configured: false } as never)
    const pendingSave = deferred<{ provider: string; baseUrl: string; model: string; configured: boolean }>()
    vi.mocked(ipc.echoAsrSettingsSave).mockImplementation(() => pendingSave.promise as never)
    render(<EchoSettings section="service" />)
    const testBtn = await screen.findByTestId('echo-asr-test-btn')
    await waitFor(() => expect(testBtn).toBeEnabled())
    const saveBtn = screen.getByTestId('echo-asr-save-btn')

    fireEvent.click(saveBtn)
    await waitFor(() => expect(saveBtn).toBeDisabled())
    expect(testBtn).toBeDisabled()
    expect(screen.getByTestId('echo-asr-choice-local')).toBeDisabled()
    expect(screen.getByTestId('echo-asr-choice-dashscope')).toBeDisabled()

    pendingSave.resolve({ provider: 'local', baseUrl: 'https://dashscope.aliyuncs.com/api/v1', model: 'qwen-asr', configured: true })
    await waitFor(() => expect(screen.getByTestId('echo-asr-status')).toHaveTextContent('配置已保存'))
    expect(saveBtn).toBeEnabled()
    expect(testBtn).toBeEnabled()
    expect(screen.getByTestId('echo-asr-choice-dashscope')).toBeEnabled()
  })

  it('ASR P1: 测试失败显示错误原因并恢复按钮可用', async () => {
    vi.mocked(ipc.echoAsrTest).mockRejectedValue(new Error('网络超时'))
    render(<EchoSettings section="service" />)
    const testBtn = await screen.findByTestId('echo-asr-test-btn')
    await waitFor(() => expect(testBtn).toBeEnabled())
    fireEvent.click(testBtn)
    await waitFor(() => expect(screen.getByTestId('echo-asr-status')).toHaveTextContent('测试失败：网络超时'))
    expect(testBtn).toBeEnabled()
    expect(screen.getByTestId('echo-asr-save-btn')).toBeEnabled()
  })

  it('P14 失败安全: 技能恢复默认 IPC 失败保留脏草稿缓存与确认行并显示错误，双击确认只调一次', async () => {
    const pendingReset = deferred<unknown>()
    const resetSkill = vi.fn().mockImplementation(() => pendingReset.promise)
    useEchoStore.setState({ resetSkill } as never)
    render(<EchoConfigPanel />)
    fireEvent.click(screen.getByTestId(`echo-skill-card-${skillD.name}`))
    fireEvent.click(screen.getByTestId('echo-skill-edit-btn'))
    const dirtyText = skillD.content + '\n必须保留的脏草稿'
    fireEvent.change(screen.getByTestId('echo-skill-textarea'), { target: { value: dirtyText } })
    expect(screen.getByTestId(`echo-skill-card-dirty-${skillD.name}`)).toBeVisible()
    fireEvent.click(screen.getByTestId(`echo-skill-card-${skillD.name}`))
    expect(screen.queryByTestId('echo-skill-textarea')).toBeNull()

    fireEvent.click(screen.getByTestId('echo-skill-reset-btn'))
    const confirmBtn = screen.getByTestId('echo-skill-reset-confirm')
    fireEvent.click(confirmBtn)
    await waitFor(() => expect(confirmBtn).toBeDisabled())
    fireEvent.click(confirmBtn)
    expect(resetSkill).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId(`echo-skill-card-dirty-${skillD.name}`)).toBeVisible()

    pendingReset.reject(new Error('磁盘写入被拒绝'))
    await screen.findByTestId('echo-skill-reset-error')
    expect(screen.getByTestId('echo-skill-reset-error')).toHaveTextContent('磁盘写入被拒绝')
    expect(screen.getByTestId('echo-skill-reset-confirm')).toBeVisible()
    expect(screen.getByTestId(`echo-skill-card-dirty-${skillD.name}`)).toBeVisible()

    fireEvent.click(screen.getByTestId('echo-skill-edit-btn'))
    expect((screen.getByTestId('echo-skill-textarea') as HTMLTextAreaElement).value).toBe(dirtyText)
    expect(screen.getByTestId('echo-skill-draft-dirty')).toBeVisible()
    fireEvent.click(screen.getByTestId('echo-skill-cancel-btn'))
    expect(screen.queryByTestId(`echo-skill-card-dirty-${skillD.name}`)).toBeNull()
  })

  it('P14 失败安全: 基础提示词恢复默认 IPC 失败保留脏草稿并显示错误，双击确认只调一次', async () => {
    const pendingReset = deferred<unknown>()
    const resetBasePrompt = vi.fn().mockImplementation(() => pendingReset.promise)
    useEchoStore.setState({ resetBasePrompt, configSubTab: 'context' } as never)
    render(<EchoConfigPanel />)
    fireEvent.click(await screen.findByTestId('echo-prompt-row-base'))
    fireEvent.change(screen.getByTestId('echo-base-prompt-textarea'), { target: { value: '不能丢的基础提示词草稿' } })
    expect(screen.getByTestId('echo-base-prompt-dirty')).toBeVisible()
    fireEvent.click(screen.getByTestId('echo-base-prompt-reset'))
    const confirmBtn = screen.getByTestId('echo-base-prompt-reset-confirm')
    fireEvent.click(confirmBtn)
    await waitFor(() => expect(confirmBtn).toBeDisabled())
    fireEvent.click(confirmBtn)
    expect(resetBasePrompt).toHaveBeenCalledTimes(1)

    pendingReset.reject(new Error('恢复默认服务异常'))
    await waitFor(() => expect(screen.getByTestId('echo-base-prompt-error')).toHaveTextContent('恢复默认服务异常'))
    expect(screen.getByTestId('echo-base-prompt-textarea')).toHaveValue('不能丢的基础提示词草稿')
    expect(screen.getByTestId('echo-base-prompt-dirty')).toBeVisible()
    expect(screen.getByTestId('echo-base-prompt-reset-confirm')).toBeVisible()
  })

  it('P6 溢出菜单: tabsOverflow 消失后重置 overflowOpen，后续再次溢出不会自动重开或抢焦点', async () => {
    seedOverflowTabs()
    render(<EchoSidePanel />)
    setStripGeometry(1400, 400)
    const overflowBtn = screen.getByTestId('echo-side-tab-overflow')
    fireEvent.click(overflowBtn)
    expect(await screen.findByTestId('echo-side-tab-overflow-menu')).toBeVisible()
    expect(document.activeElement).not.toBe(screen.getByTestId('echo-side-panel-new-tab'))

    setStripGeometry(800, 800)
    expect(screen.queryByTestId('echo-side-tab-overflow')).toBeNull()
    const newTabBtn = screen.getByTestId('echo-side-panel-new-tab')
    newTabBtn.focus()
    expect(document.activeElement).toBe(newTabBtn)

    setStripGeometry(1400, 400)
    const overflowBtnAgain = screen.getByTestId('echo-side-tab-overflow')
    expect(overflowBtnAgain).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('echo-side-tab-overflow-menu')).toBeNull()
    expect(document.activeElement).toBe(newTabBtn)
  })

  it('P6 溢出菜单: 点击菜单项激活标签或关闭标签后焦点不落到 BODY', async () => {
    seedOverflowTabs()
    render(<EchoSidePanel />)
    setStripGeometry(1400, 400)
    fireEvent.click(screen.getByTestId('echo-side-tab-overflow'))
    const menu = await screen.findByTestId('echo-side-tab-overflow-menu')
    fireEvent.click(within(menu).getByTestId('echo-side-tab-overflow-item-w-1'))
    expect(screen.queryByTestId('echo-side-tab-overflow-menu')).toBeNull()
    expect(useEchoTeamStore.getState().sideTabsByTarget.room?.activeKey).toBe('w-1')
    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement).toBe(screen.getByTestId('echo-side-tab-w-1'))

    fireEvent.click(screen.getByTestId('echo-side-tab-overflow'))
    const menu2 = await screen.findByTestId('echo-side-tab-overflow-menu')
    fireEvent.click(within(menu2).getByRole('button', { name: '关闭标签 返工标签二号' }))
    expect(document.activeElement).not.toBe(document.body)
    expect(screen.getByTestId('echo-side-panel').contains(document.activeElement)).toBe(true)
  })

  it('侧栏素材详情: 素材不存在或未就绪时挂载按钮禁用，就绪时显示目标标签并可挂载', async () => {
    const tab = { key: 'material:m-side', kind: 'material', title: '侧栏录音', refId: 'm-side' }
    useEchoTeamStore.setState({
      activeTarget: 'room', assetModal: null, assetModalHistory: [],
      sideTabsByTarget: {
        room: { activeKey: tab.key, tabs: [tab] },
        'agent-rb': { activeKey: tab.key, tabs: [tab] },
      },
    } as never)
    render(<EchoSidePanel />)
    const modal = await screen.findByTestId('echo-asset-modal')
    fireEvent.click(within(modal).getByTestId('echo-material-manage-toggle'))
    const btn = within(modal).getByRole('button', { name: '挂载到当前对话' }) as HTMLButtonElement
    expect(btn).toBeDisabled()
    expect(btn.title).toBe('素材不存在或尚未转写完成')
    fireEvent.click(btn)
    expect(useEchoStore.getState().mountedMaterialId).toBeNull()

    act(() => { useEchoStore.setState({ materials: [mkMat({ status: 'transcribing' as RecordingMaterial['status'] })] }) })
    expect(within(screen.getByTestId('echo-asset-modal')).getByRole('button', { name: '挂载到当前对话' })).toBeDisabled()

    act(() => {
      useEchoStore.setState({ materials: [mkMat({ status: 'ready' })] })
      useEchoTeamStore.setState({ activeTarget: 'agent-rb', agents: [{ id: 'agent-rb', name: '研究助理' }] } as never)
    })
    const readyBtn = within(screen.getByTestId('echo-asset-modal')).getByRole('button', { name: '挂载到当前对话' }) as HTMLButtonElement
    expect(readyBtn).toBeEnabled()
    expect(readyBtn.title).toBe('挂载到：研究助理')
    fireEvent.click(readyBtn)
    expect(useEchoStore.getState().mountedMaterialId).toBe('m-side')
  })
})

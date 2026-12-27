import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import type { RecordingMaterial } from '@shared/echo'
import { EchoMaterialsPanel } from '@/components/echo/EchoMaterialsPanel'
import { EchoConfigPanel } from '@/components/echo/EchoConfigPanel'
import { TeamConfigTab } from '@/components/echo/team/TeamConfigTab'
import { EchoSettings } from '@/components/settings/EchoSettings'
import { StudyControlsGroup } from '@/components/StudyControlsGroup'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined),
    echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: '/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
    echoOpenFolder: vi.fn(), echoOpenDir: vi.fn(),
    echoListMaterials: vi.fn().mockResolvedValue([]), echoPickAndIngestAudio: vi.fn(), echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(),
    echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(), echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(),
    echoDeleteMaterial: vi.fn(),
    echoGetTranscript: vi.fn().mockResolvedValue({ recordingId: 'm1', title: '晨会录音', sourceType: 'drop', provider: 'local', model: 'm', durationSec: 120, createdAt: 'x', segments: [{ index: 1, startSec: 65, endSec: 70, text: '第一句原话' }] }),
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

const mkMat = (over: Partial<RecordingMaterial>): RecordingMaterial => ({
  id: 'm1', title: '晨会录音', fileName: 'a.m4a', format: 'm4a', sizeBytes: 100, durationSec: 120,
  sourceType: 'drop', status: 'ready', provider: 'local', model: 'm', tags: [], cardIds: [], createdAt: '2026-12-26T00:00:00Z',
  ...over,
})

const readyLocal = { ready: true, detail: '本地离线模型与推理组件已就绪', modelDir: '/app/models/local', missing: [], modelName: 'SenseVoiceSmall', license: 'Apache-2.0', nativeAddonLoaded: true }

const baseSettings = {
  followGlobalModel: true, asrProvider: 'local', asrBaseUrl: 'https://dashscope.aliyuncs.com/api/v1', asrModel: 'asr-model',
  volcMode: 'ark', volcResourceId: '', volcAppId: '', disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false,
  teamCodexCommand: 'codex', teamMaxDelegationsPerTurn: 6, teamDefaultPermissionPreset: 'workspace',
}

const skillA = {
  name: 'ingest-recording', title: '录音整理成事件卡', description: '把录音整理为结论与待办', type: 'task' as const,
  tools: ['get_transcript'], enabled: true, overridden: false, callCount: 0, content: '---\nname: ingest-recording\n---\n默认规则A',
}
const skillB = {
  ...skillA, name: 'parlor-notes', title: '学习笔记', content: '---\nname: parlor-notes\n---\n默认规则B',
}

describe('Round-4 Worker C: Q8 / Q9 / Q10 / Q11', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', settingsTarget: null } as never)
    useEchoStore.setState({
      tab: 'materials', configSubTab: 'skills', materials: [], skills: [skillA, skillB], mountedMaterialId: null, mountedMaterialTitle: '',
      settings: { ...baseSettings } as never,
      promptBundle: {
        fullSystem: 'BASE',
        layers: [{ key: 'base', title: '基础角色与整理规则', content: '原始基础提示词', editable: true, locked: false, sourceLabel: '可编辑' }],
      } as never,
    } as never)
    useEchoTeamStore.setState({ agents: [] } as never)
    vi.mocked(ipc.getPathForFile).mockImplementation(f => `/tmp/${f.name}`)
    vi.mocked(ipc.echoListMaterials).mockResolvedValue([])
    vi.mocked(ipc.echoSettingsGet).mockResolvedValue({ ...baseSettings } as never)
    vi.mocked(ipc.echoSettingsSave).mockImplementation(async p => ({ ...baseSettings, ...p } as never))
    vi.mocked(ipc.echoLlmOptions).mockResolvedValue({ activeId: 'c1', options: [{ id: 'c1', label: 'Kimi', model: 'k1', models: ['k1'] }] } as never)
    vi.mocked(ipc.echoAsrSettingsGet).mockResolvedValue({ provider: 'local', baseUrl: '', model: 'm', configured: false } as never)
    vi.mocked(ipc.echoLocalAsrStatus).mockResolvedValue(readyLocal as never)
    vi.mocked(ipc.echoTeamCodexStatus).mockResolvedValue({ installed: true, codexHome: '/tmp/echo', authPresent: true, resolvedCommand: 'codex' } as never)
  })
  afterEach(() => { cleanup(); vi.restoreAllMocks() })

  it('Q8 TeamConfig: 草稿跨卸载重挂保留、异步 settings 不覆盖脏草稿，放弃草稿恢复已保存值', () => {
    const first = render(<TeamConfigTab />)
    const input = screen.getByTestId('echo-team-codex-cmd-input') as HTMLInputElement
    expect(input.value).toBe('codex')
    fireEvent.change(input, { target: { value: 'D:\\drafts\\codex-draft.cmd' } })
    expect(screen.getByTestId('echo-team-form-dirty')).toBeVisible()
    first.unmount()

    render(<TeamConfigTab />)
    expect((screen.getByTestId('echo-team-codex-cmd-input') as HTMLInputElement).value).toBe('D:\\drafts\\codex-draft.cmd')
    expect(screen.getByTestId('echo-team-form-dirty')).toBeVisible()

    act(() => {
      useEchoStore.setState({ settings: { ...baseSettings, teamCodexCommand: 'ipc-codex' } as never })
    })
    expect((screen.getByTestId('echo-team-codex-cmd-input') as HTMLInputElement).value).toBe('D:\\drafts\\codex-draft.cmd')

    fireEvent.click(screen.getByTestId('echo-team-form-reset'))
    expect(screen.queryByTestId('echo-team-form-dirty')).toBeNull()
    expect(screen.queryByTestId('echo-team-form-reset')).toBeNull()
    expect((screen.getByTestId('echo-team-codex-cmd-input') as HTMLInputElement).value).toBe('codex')
  })

  it('Q8 TeamConfig: 保存成功后清除脏草稿缓存', async () => {
    render(<TeamConfigTab />)
    fireEvent.change(screen.getByTestId('echo-team-codex-cmd-input'), { target: { value: 'codex-saved-custom' } })
    expect(screen.getByTestId('echo-team-form-dirty')).toBeVisible()
    fireEvent.click(screen.getByTestId('echo-team-config-save'))
    await waitFor(() => expect(screen.queryByTestId('echo-team-form-dirty')).toBeNull())
    cleanup()
    render(<TeamConfigTab />)
    expect((screen.getByTestId('echo-team-codex-cmd-input') as HTMLInputElement).value).toBe('codex-saved-custom')
  })

  it('Q8 技能草稿: 切换技能卡与上下文子页均保留草稿，显式取消才丢弃', async () => {
    useEchoStore.setState({ configSubTab: 'skills' } as never)
    render(<EchoConfigPanel />)
    const draftText = '---\nname: ingest-recording\n---\n我的未保存技能草稿'

    fireEvent.click(screen.getByTestId('echo-skill-edit-btn'))
    fireEvent.change(screen.getByTestId('echo-skill-textarea'), { target: { value: draftText } })
    expect(screen.getByTestId('echo-skill-draft-dirty')).toHaveTextContent('未保存更改')

    fireEvent.click(screen.getByTestId('echo-skill-card-parlor-notes'))
    fireEvent.click(screen.getByTestId('echo-skill-card-ingest-recording'))
    fireEvent.click(screen.getByTestId('echo-skill-edit-btn'))
    expect((screen.getByTestId('echo-skill-textarea') as HTMLTextAreaElement).value).toBe(draftText)
    expect(screen.getByTestId('echo-skill-draft-dirty')).toBeVisible()

    fireEvent.click(screen.getByTestId('echo-config-tab-context'))
    await screen.findByTestId('echo-briefing-sync-card')
    fireEvent.click(screen.getByTestId('echo-config-tab-skills'))
    fireEvent.click(screen.getByTestId('echo-skill-card-ingest-recording'))
    fireEvent.click(screen.getByTestId('echo-skill-edit-btn'))
    expect((screen.getByTestId('echo-skill-textarea') as HTMLTextAreaElement).value).toBe(draftText)
    expect(screen.getByTestId('echo-skill-draft-dirty')).toBeVisible()

    fireEvent.click(screen.getByTestId('echo-skill-cancel-btn'))
    expect(screen.queryByTestId('echo-skill-draft-dirty')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-skill-edit-btn'))
    expect((screen.getByTestId('echo-skill-textarea') as HTMLTextAreaElement).value).toBe(skillA.content)
    expect(screen.queryByTestId('echo-skill-draft-dirty')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-skill-cancel-btn'))
  })

  it('Q10 TeamConfig: 学术版测试状态条用暗色半透明语义色且无 #fff8e8，权限说明无重复只读前缀', async () => {
    useStore.setState({ briefingTheme: 'academic' } as never)
    vi.mocked(ipc.echoTeamCodexStatus).mockReturnValueOnce(new Promise(() => {}) as never)
    render(<TeamConfigTab />)
    const root = screen.getByTestId('echo-team-config-tab')
    expect(root.textContent).not.toContain('只读检索：只读')
    expect(root.textContent).toContain('只读检索：不可写文件或执行命令')

    fireEvent.click(screen.getByTestId('echo-team-test-codex'))
    const info = await screen.findByTestId('echo-team-test-status')
    expect(info.className).toContain('bg-white/[0.06]')
    expect(info.className).not.toContain('#fff8e8')

    vi.mocked(ipc.echoTeamCodexStatus).mockResolvedValueOnce({ installed: true, codexHome: '/tmp/echo', authPresent: false, resolvedCommand: 'codex' } as never)
    fireEvent.click(screen.getByTestId('echo-team-test-codex'))
    await waitFor(() => expect(screen.getByTestId('echo-team-test-status')).toHaveTextContent('测试未通过'))
    const warn = screen.getByTestId('echo-team-test-status')
    expect(warn.className).toContain('bg-[#d97757]/15')
    expect(warn.className).not.toContain('#fff8e8')

    vi.mocked(ipc.echoTeamCodexStatus).mockResolvedValueOnce({ installed: true, codexHome: '/tmp/echo', authPresent: true, resolvedCommand: 'codex' } as never)
    fireEvent.click(screen.getByTestId('echo-team-test-codex'))
    await waitFor(() => expect(screen.getByTestId('echo-team-test-status')).toHaveTextContent('测试通过'))
    const ok = screen.getByTestId('echo-team-test-status')
    expect(ok.className).toContain('bg-[#91c49f]/[0.12]')
    expect(ok.className).not.toContain('#fff8e8')
  })

  it('Q10 EchoSettings: 保存模型选择按钮保留 testid 与保存行为，去掉硬蓝灰阴影', async () => {
    render(<EchoSettings section="service" />)
    await waitFor(() => expect(screen.getByText(/使用夜航简报的全局模型/)).toBeVisible())
    const btn = screen.getByTestId('echo-model-save-btn')
    expect(btn.tagName).toBe('BUTTON')
    expect(btn).toHaveTextContent('保存模型选择')
    expect(btn.className).not.toContain('shadow-[3px')
    expect(btn.className).not.toContain('#3a5a6a')
    expect(btn.className).toContain('bg-[#a84627]')
    expect(btn.className).toContain('text-white')

    fireEvent.click(btn)
    await waitFor(() => expect(ipc.echoSettingsSave).toHaveBeenCalledWith(expect.objectContaining({ followGlobalModel: true, model: null })))
    await screen.findByText('模型选择已保存（不影响全局激活模型）')
  })

  it('Q11 素材: ready 行挂载按钮调用 store 且不跳页并给反馈，指南含入口提示，失败建议不重复', () => {
    useStore.setState({ briefingTheme: 'academic' } as never)
    const toastSpy = vi.spyOn(useStore.getState(), 'showToast')
    useEchoStore.setState({
      tab: 'materials',
      materials: [
        mkMat({ id: 'm1', title: '产品晨会' }),
        mkMat({ id: 'f1', status: 'failed', title: '损坏录音', errorMessage: '音频转码失败，建议重新导出', errorDetail: 'ffmpeg stderr: 0x1234' } as Partial<RecordingMaterial>),
      ],
    } as never)
    render(<EchoMaterialsPanel />)

    const mountBtn = screen.getByTestId('echo-material-mount-m1')
    expect(mountBtn).toHaveTextContent('挂载')
    expect(mountBtn).toHaveAttribute('title', '把整段转写挂到当前输入框')
    expect(mountBtn.className).toContain('min-h-[30px]')
    expect(mountBtn.className).toContain('px-2')
    expect(mountBtn.className).toContain('inline-flex')

    fireEvent.click(mountBtn)
    expect(useEchoStore.getState().mountedMaterialId).toBe('m1')
    expect(useEchoStore.getState().mountedMaterialTitle).toBe('产品晨会')
    expect(useEchoStore.getState().tab).toBe('materials')
    expect(toastSpy).toHaveBeenCalled()
    expect(mountBtn.textContent).toContain('已挂载')
    fireEvent.click(mountBtn)
    expect(useEchoStore.getState().mountedMaterialId).toBeNull()
    expect(mountBtn.textContent?.trim()).toBe('挂载')

    const guide = screen.getByTestId('echo-materials-action-guide')
    expect(guide.tagName).toBe('DETAILS')
    expect(guide.textContent).toContain('展开「看逐句转写」')
    expect(guide.textContent).toContain('素材行')
    expect(guide.textContent).toContain('整理成卡')
    expect(guide.textContent).toContain('聊聊这段 →')

    const failedRow = screen.getByTestId('echo-material-row-f1')
    const matches = failedRow.textContent?.match(/建议重新导出/g) ?? []
    expect(matches).toHaveLength(1)
    expect(failedRow.querySelectorAll('summary button')).toHaveLength(0)
    expect(failedRow.querySelectorAll('details button')).toHaveLength(0)
  })

  it('Q9 StudyControlsGroup: −/+ 对比度与 aria-label、主题切换按钮 aria-label 完整', () => {
    useStore.setState({ briefingTheme: 'academic', writingUIFontSize: 'base' } as never)
    const { unmount } = render(<StudyControlsGroup surface="home" fontMode="writing" />)
    const dec = screen.getByTestId('study-controls-font-size-decrease')
    const inc = screen.getByTestId('study-controls-font-size-increase')
    expect(dec).toHaveAttribute('aria-label', '减小界面字号')
    expect(inc).toHaveAttribute('aria-label', '增大界面字号')
    expect(dec.className).toContain('text-parchment/85')
    expect(dec.className).toContain('border-parchment/30')
    expect(dec.className).not.toContain('text-parchment/50')
    expect(inc.className).toContain('text-parchment/85')
    unmount()

    render(<StudyControlsGroup surface="home" />)
    const themeToggle = screen.getByTestId('study-controls-theme-toggle')
    expect(themeToggle.getAttribute('aria-label')).toBeTruthy()
  })
})

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import type { RecordingMaterial } from '@shared/echo'
import { EchoSettings } from '@/components/settings/EchoSettings'
import { EchoConfigPanel } from '@/components/echo/EchoConfigPanel'
import { EchoMaterialsPanel } from '@/components/echo/EchoMaterialsPanel'
import { TeamConfigTab } from '@/components/echo/team/TeamConfigTab'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined),
    echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: '/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
    echoOpenFolder: vi.fn(), echoOpenDir: vi.fn(),
    echoListMaterials: vi.fn().mockResolvedValue([]), echoPickAndIngestAudio: vi.fn(), echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(),
    echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(), echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(),
    echoDeleteMaterial: vi.fn(),
    echoGetTranscript: vi.fn().mockResolvedValue({ recordingId: 'm1', title: '晨会录音', sourceType: 'drop', provider: 'local', model: 'm', durationSec: 120, createdAt: 'x', segments: [] }),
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
  volcMode: 'ark', volcResourceId: '', volcAppId: '', disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false,
  teamCodexCommand: 'codex', teamMaxDelegationsPerTurn: 6, teamDefaultPermissionPreset: 'workspace',
}
const readyLocal = { ready: true, detail: '就绪', modelDir: '/app/models/local', missing: [], modelName: 'SenseVoiceSmall', license: 'Apache-2.0', nativeAddonLoaded: true }
const notReadyLocal = { ...readyLocal, ready: false, detail: '缺少模型文件' }

const skillA = {
  name: 'ingest-recording', title: '录音整理成事件卡', description: '把录音整理为结论与待办', type: 'task' as const,
  tools: ['get_transcript'], enabled: true, overridden: false, callCount: 0, content: '---\nname: ingest-recording\n---\n默认规则A',
}
const skillB = {
  ...skillA, name: 'parlor-notes', title: '学习笔记', content: '---\nname: parlor-notes\n---\n默认规则B',
}
const skillC = {
  ...skillA, name: 'r5-third-skill', title: '第三技能', enabled: false, overridden: true, content: '第三技能正文',
}

const origResetSkill = useEchoStore.getState().resetSkill
const origResetBasePrompt = useEchoStore.getState().resetBasePrompt

const mkMat = (over: Partial<RecordingMaterial> = {}): RecordingMaterial => ({
  id: 'm1', title: '晨会录音', fileName: 'a.m4a', format: 'm4a', sizeBytes: 100, durationSec: 120,
  sourceType: 'drop', status: 'ready', provider: 'local', model: 'm', tags: [], cardIds: [], createdAt: '2026-12-26T00:00:00Z',
  ...over,
})

describe('Round-5 Worker C', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', settingsTarget: null } as never)
    useEchoStore.setState({
      tab: 'materials', configSubTab: 'skills', materials: [], skills: [skillA, skillB, skillC], mountedMaterialId: null, mountedMaterialTitle: '',
      tools: [
        { name: 'create_agent', label: '创建团队成员', description: '创建成员', risk: 'write-own', parameters: {}, enabled: true },
        { name: 'get_transcript', label: '读取录音转写', description: '读取', risk: 'read', parameters: {}, enabled: true },
      ] as never,
      settings: { ...baseSettings } as never,
      promptBundle: {
        fullSystem: 'BASE',
        layers: [{ key: 'base', title: '基础角色与整理规则', content: '原始基础提示词', editable: true, locked: false, sourceLabel: '可编辑' }],
      } as never,
      resetSkill: origResetSkill, resetBasePrompt: origResetBasePrompt,
    } as never)
    useEchoTeamStore.setState({ agents: [], activeTarget: 'room' } as never)
    vi.mocked(ipc.echoSettingsGet).mockResolvedValue({ ...baseSettings } as never)
    vi.mocked(ipc.echoSettingsSave).mockImplementation(async p => ({ ...baseSettings, ...p } as never))
    vi.mocked(ipc.echoLlmOptions).mockResolvedValue({ activeId: 'c1', options: [{ id: 'c1', label: 'Kimi', model: 'k1', models: ['k1'] }] } as never)
    vi.mocked(ipc.echoAsrSettingsGet).mockResolvedValue({ provider: 'local', baseUrl: 'https://dashscope.aliyuncs.com/api/v1', model: 'qwen-asr', configured: false } as never)
    vi.mocked(ipc.echoAsrSettingsSave).mockImplementation(async a => ({ provider: a.provider ?? 'local', baseUrl: a.baseUrl ?? '', model: a.model ?? '', configured: true } as never))
    vi.mocked(ipc.echoAsrTest).mockResolvedValue({ ok: true, message: '自检通过：本地模型可用' })
    vi.mocked(ipc.echoLocalAsrStatus).mockResolvedValue(readyLocal as never)
  })

  afterEach(() => {
    const cancel = screen.queryByTestId('echo-skill-cancel-btn')
    if (cancel) fireEvent.click(cancel)
    cleanup()
    useEchoStore.setState({ resetSkill: origResetSkill, resetBasePrompt: origResetBasePrompt } as never)
    vi.restoreAllMocks()
  })

  it('P1: 本地模型未就绪时自检按钮禁用并显示原因提示', async () => {
    vi.mocked(ipc.echoLocalAsrStatus).mockResolvedValue(notReadyLocal as never)
    render(<EchoSettings section="service" />)
    const testBtn = await screen.findByTestId('echo-asr-test-btn')
    await waitFor(() => expect(testBtn).toBeDisabled())
    expect(testBtn).toHaveAttribute('title', '使用当前输入参数测试，不会保存到磁盘')
    expect(screen.getByTestId('echo-asr-test-hint')).toHaveTextContent('本地模型就绪后才能自检')
    fireEvent.click(testBtn)
    expect(ipc.echoAsrTest).not.toHaveBeenCalled()
    expect(ipc.echoAsrSettingsSave).not.toHaveBeenCalled()
  })

  it('P1: 本地模型就绪后测试使用当前参数且不触发保存', async () => {
    render(<EchoSettings section="service" />)
    const testBtn = await screen.findByTestId('echo-asr-test-btn')
    await waitFor(() => expect(testBtn).toBeEnabled())
    expect(testBtn).toHaveTextContent('测试本地组件')
    fireEvent.click(testBtn)
    await waitFor(() => expect(screen.getByTestId('echo-asr-status')).toHaveTextContent('自检通过：本地模型可用'))
    expect(ipc.echoAsrTest).toHaveBeenCalledTimes(1)
    expect(ipc.echoAsrTest).toHaveBeenCalledWith(expect.objectContaining({ provider: 'local', baseUrl: expect.any(String), model: expect.any(String) }))
    expect(ipc.echoAsrSettingsSave).not.toHaveBeenCalled()
  })

  it('P1: 云端测试透传未保存的当前输入（含新 Key），不写磁盘且有测试中状态', async () => {
    vi.mocked(ipc.echoAsrSettingsGet).mockResolvedValue({ provider: 'dashscope', baseUrl: 'https://saved.example/v1', model: 'saved-model', configured: true } as never)
    let resolveTest!: (v: { ok: boolean; message: string }) => void
    vi.mocked(ipc.echoAsrTest).mockImplementation(() => new Promise(r => { resolveTest = r }))
    render(<EchoSettings section="service" />)
    await screen.findByTestId('echo-dashscope-panel')
    fireEvent.change(screen.getByTestId('echo-asr-base-input'), { target: { value: 'https://unsaved.example/v1' } })
    fireEvent.change(screen.getByTestId('echo-asr-model-input'), { target: { value: 'unsaved-model' } })
    fireEvent.change(screen.getByTestId('echo-asr-key-input'), { target: { value: 'sk-typed-only' } })
    const testBtn = screen.getByTestId('echo-asr-test-btn')
    fireEvent.click(testBtn)
    await waitFor(() => expect(testBtn).toHaveTextContent('正在测试…'))
    expect(testBtn).toBeDisabled()
    expect(ipc.echoAsrTest).toHaveBeenCalledWith({
      provider: 'dashscope', baseUrl: 'https://unsaved.example/v1', model: 'unsaved-model', apiKey: 'sk-typed-only',
    })
    expect(ipc.echoAsrSettingsSave).not.toHaveBeenCalled()
    resolveTest({ ok: true, message: '云端连接测试成功' })
    await waitFor(() => expect(screen.getByTestId('echo-asr-status')).toHaveTextContent('云端连接测试成功'))
    expect(testBtn).toBeEnabled()
    expect(testBtn).toHaveTextContent('测试连接')
    expect(ipc.echoAsrSettingsSave).not.toHaveBeenCalled()
  })

  it('P4: 内嵌 ASR 设置根容器限宽 max-w-[960px] 且 w-full', async () => {
    const first = render(<EchoSettings section="service" />)
    expect(screen.getByTestId('settings-echo-service').className).toContain('w-full')
    expect(screen.getByTestId('settings-echo-service').className).toContain('max-w-[960px]')
    first.unmount()
    render(<EchoSettings section="storage" />)
    expect(screen.getByTestId('settings-echo-storage').className).toContain('w-full')
    expect(screen.getByTestId('settings-echo-storage').className).toContain('max-w-[960px]')
  })

  it('P8: 选中技能与编辑态跨子页签保留，列表卡片实时显示未保存标记并在取消后清除', async () => {
    render(<EchoConfigPanel />)
    fireEvent.click(screen.getByTestId('echo-skill-card-parlor-notes'))
    fireEvent.click(screen.getByTestId('echo-skill-edit-btn'))
    const draftText = skillB.content + '\n未保存的R5补充'
    fireEvent.change(screen.getByTestId('echo-skill-textarea'), { target: { value: draftText } })
    expect(screen.getByTestId('echo-skill-card-dirty-parlor-notes')).toHaveTextContent('未保存')
    expect(screen.queryByTestId('echo-skill-card-dirty-ingest-recording')).toBeNull()

    fireEvent.click(screen.getByTestId('echo-config-tab-context'))
    await screen.findByTestId('echo-briefing-sync-card')
    fireEvent.click(screen.getByTestId('echo-config-tab-skills'))

    expect(screen.getByTestId('echo-skill-card-parlor-notes')).toHaveAttribute('aria-pressed', 'true')
    expect((screen.getByTestId('echo-skill-textarea') as HTMLTextAreaElement).value).toBe(draftText)
    expect(screen.getByTestId('echo-skill-draft-dirty')).toBeVisible()
    expect(screen.getByTestId('echo-skill-card-dirty-parlor-notes')).toBeVisible()

    fireEvent.click(screen.getByTestId('echo-skill-cancel-btn'))
    expect(screen.queryByTestId('echo-skill-card-dirty-parlor-notes')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-config-tab-context'))
    await screen.findByTestId('echo-briefing-sync-card')
    fireEvent.click(screen.getByTestId('echo-config-tab-skills'))
    expect(screen.getByTestId('echo-skill-card-parlor-notes')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByTestId('echo-skill-textarea')).toBeNull()
  })

  it('P9: 技能卡 roving tabindex、方向键移动焦点/选中、Enter/Space 及状态 sr-only 文本', () => {
    render(<EchoConfigPanel />)
    const first = screen.getByTestId('echo-skill-card-ingest-recording')
    const second = screen.getByTestId('echo-skill-card-parlor-notes')
    const third = screen.getByTestId('echo-skill-card-r5-third-skill')
    fireEvent.click(first)

    const selectedCards = () => screen.getAllByRole('button').filter(el => el.getAttribute('data-testid')?.startsWith('echo-skill-card-') && el.getAttribute('aria-pressed') !== null)
    expect(selectedCards().filter(el => el.getAttribute('tabindex') === '0')).toEqual([first])
    expect(second).toHaveAttribute('tabindex', '-1')

    first.focus()
    fireEvent.keyDown(first, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(second)
    expect(second).toHaveAttribute('aria-pressed', 'true')
    expect(second).toHaveAttribute('tabindex', '0')
    expect(first).toHaveAttribute('tabindex', '-1')

    fireEvent.keyDown(second, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(third)
    expect(third).toHaveAttribute('aria-pressed', 'true')
    fireEvent.keyDown(third, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(second)
    fireEvent.keyDown(second, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(third)
    expect(third).toHaveAttribute('aria-pressed', 'true')
    fireEvent.keyDown(third, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(first)

    fireEvent.keyDown(first, { key: ' ' })
    expect(first).toHaveAttribute('aria-pressed', 'true')
    fireEvent.keyDown(second, { key: 'Enter' })
    expect(second).toHaveAttribute('aria-pressed', 'true')
    expect(within(third).getByText('已停用').className).toContain('sr-only')
    expect(within(second).getByText('已启用').className).toContain('sr-only')
  })

  it('P14: 技能恢复默认需二次确认，取消不调用，确认后真实脏草稿与缓存彻底清除且不复活', async () => {
    const resetSkill = vi.fn().mockImplementation(async (name: string) => {
      useEchoStore.setState(s => ({
        skills: s.skills.map(sk => sk.name === name ? { ...sk, content: 'DEFAULT_SKILL_V2', overridden: false } : sk),
      }))
    })
    useEchoStore.setState({ resetSkill, skills: [{ ...skillC, overridden: true }] } as never)
    render(<EchoConfigPanel />)
    fireEvent.click(screen.getByTestId(`echo-skill-card-${skillC.name}`))

    fireEvent.click(screen.getByTestId('echo-skill-reset-btn'))
    expect(resetSkill).not.toHaveBeenCalled()
    expect(screen.getByText('将用内置默认版本覆盖当前自定义技能，确定恢复默认？')).toBeVisible()
    fireEvent.click(screen.getByTestId('echo-skill-reset-cancel'))
    expect(screen.queryByTestId('echo-skill-reset-confirm')).toBeNull()
    expect(resetSkill).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('echo-skill-edit-btn'))
    fireEvent.change(screen.getByTestId('echo-skill-textarea'), { target: { value: 'DIRTY_SKILL_DRAFT' } })
    expect(screen.getByTestId('echo-skill-draft-dirty')).toBeVisible()
    expect(screen.getByTestId(`echo-skill-card-dirty-${skillC.name}`)).toBeVisible()
    fireEvent.click(screen.getByTestId(`echo-skill-card-${skillC.name}`))
    expect(screen.queryByTestId('echo-skill-textarea')).toBeNull()
    expect(screen.getByTestId(`echo-skill-card-dirty-${skillC.name}`)).toBeVisible()

    fireEvent.click(screen.getByTestId('echo-skill-reset-btn'))
    fireEvent.click(screen.getByTestId('echo-skill-reset-confirm'))
    await waitFor(() => expect(resetSkill).toHaveBeenCalledTimes(1))
    expect(resetSkill).toHaveBeenCalledWith(skillC.name)
    await waitFor(() => expect(screen.queryByTestId('echo-skill-reset-confirm')).toBeNull())
    expect(screen.queryByTestId(`echo-skill-card-dirty-${skillC.name}`)).toBeNull()

    fireEvent.click(screen.getByTestId('echo-skill-edit-btn'))
    expect((screen.getByTestId('echo-skill-textarea') as HTMLTextAreaElement).value).toBe('DEFAULT_SKILL_V2')
    expect(screen.queryByTestId('echo-skill-draft-dirty')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-skill-cancel-btn'))

    fireEvent.click(screen.getByTestId('echo-config-tab-context'))
    await screen.findByTestId('echo-briefing-sync-card')
    fireEvent.click(screen.getByTestId('echo-config-tab-skills'))
    fireEvent.click(screen.getByTestId(`echo-skill-card-${skillC.name}`))
    fireEvent.click(screen.getByTestId('echo-skill-edit-btn'))
    expect((screen.getByTestId('echo-skill-textarea') as HTMLTextAreaElement).value).toBe('DEFAULT_SKILL_V2')
    expect(screen.queryByTestId('echo-skill-draft-dirty')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-skill-cancel-btn'))
  })

  it('P14: 基础提示词恢复默认需二次确认且取消不调用，确认后真实脏草稿清除且不跨页签复活', async () => {
    const resetBasePrompt = vi.fn().mockImplementation(async () => {
      useEchoStore.setState(s => ({
        promptBundle: s.promptBundle ? {
          ...s.promptBundle,
          layers: s.promptBundle.layers.map(l => l.key === 'base' ? { ...l, content: 'DEFAULT_BASE_V2' } : l),
        } : s.promptBundle,
      }))
    })
    useEchoStore.setState({ resetBasePrompt, configSubTab: 'context' } as never)
    render(<EchoConfigPanel />)
    fireEvent.click(await screen.findByTestId('echo-prompt-row-base'))
    fireEvent.change(screen.getByTestId('echo-base-prompt-textarea'), { target: { value: 'DIRTY_BASE_DRAFT' } })
    expect(screen.getByTestId('echo-base-prompt-dirty')).toBeVisible()
    fireEvent.click(screen.getByTestId('echo-base-prompt-reset'))
    expect(resetBasePrompt).not.toHaveBeenCalled()
    expect(screen.getByTestId('echo-base-prompt-reset-confirm')).toBeVisible()
    fireEvent.click(screen.getByTestId('echo-base-prompt-reset-cancel'))
    expect(screen.queryByTestId('echo-base-prompt-reset-confirm')).toBeNull()
    expect(resetBasePrompt).not.toHaveBeenCalled()
    expect(screen.getByTestId('echo-base-prompt-dirty')).toBeVisible()

    fireEvent.click(screen.getByTestId('echo-base-prompt-reset'))
    fireEvent.click(screen.getByTestId('echo-base-prompt-reset-confirm'))
    await waitFor(() => expect(resetBasePrompt).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByTestId('echo-base-prompt-reset-confirm')).toBeNull())
    expect(screen.queryByTestId('echo-base-prompt-dirty')).toBeNull()
    expect((screen.getByTestId('echo-base-prompt-textarea') as HTMLTextAreaElement).value).toBe('DEFAULT_BASE_V2')

    fireEvent.click(screen.getByTestId('echo-config-tab-skills'))
    fireEvent.click(screen.getByTestId('echo-config-tab-context'))
    if (!screen.queryByTestId('echo-base-prompt-textarea')) fireEvent.click(screen.getByTestId('echo-prompt-row-base'))
    expect((screen.getByTestId('echo-base-prompt-textarea') as HTMLTextAreaElement).value).toBe('DEFAULT_BASE_V2')
    expect(screen.queryByTestId('echo-base-prompt-dirty')).toBeNull()
  })

  it('P12: 挂载按钮由 mountedMaterialId 派生，支持取消挂载且状态跨重挂保留、无定时回退', () => {
    const toastSpy = vi.spyOn(useStore.getState(), 'showToast')
    useEchoStore.setState({ tab: 'materials', materials: [mkMat({ id: 'm1' }), mkMat({ id: 'm2', title: '第二条' })] } as never)
    const first = render(<EchoMaterialsPanel />)
    fireEvent.click(screen.getByTestId('echo-material-mount-m1'))
    expect(useEchoStore.getState().mountedMaterialId).toBe('m1')
    expect(screen.getByTestId('echo-material-mount-m1')).toHaveTextContent('已挂载')
    expect(screen.getByTestId('echo-material-mount-m2')).toHaveTextContent('挂载')
    expect(toastSpy).toHaveBeenCalled()

    first.unmount()
    render(<EchoMaterialsPanel />)
    const mountedBtn = screen.getByTestId('echo-material-mount-m1')
    expect(mountedBtn).toHaveTextContent('已挂载')
    expect(mountedBtn).toHaveTextContent('取消')
    expect(mountedBtn.getAttribute('title')).toContain('主群聊')
    expect(mountedBtn.className).toContain('min-h-[30px]')

    fireEvent.click(mountedBtn)
    expect(useEchoStore.getState().mountedMaterialId).toBeNull()
    expect(screen.getByTestId('echo-material-mount-m1')).toHaveTextContent(/^挂载$/)
  })

  it('P15: TeamConfig 会话目录文案无重复 CODEX_HOME 外层括号', () => {
    render(<TeamConfigTab />)
    const text = screen.getByTestId('echo-team-config-tab').textContent ?? ''
    expect(text).toContain('Echo 专属会话配置目录（CODEX_HOME）')
    expect(text).not.toContain('（即 Echo 专属会话配置目录（CODEX_HOME））')
    expect(text).not.toContain('（CODEX_HOME））')
  })

  it('P15: 工具 Switch aria-label 使用中文 label（create_agent 为创建团队成员）', async () => {
    useEchoStore.setState({ configSubTab: 'context' } as never)
    render(<EchoConfigPanel />)
    const sw = await screen.findByTestId('echo-tool-switch-create_agent')
    expect(sw).toHaveAttribute('aria-label', '工具开关：创建团队成员')
    expect(sw.getAttribute('aria-label')).not.toContain('create_agent')
  })
})

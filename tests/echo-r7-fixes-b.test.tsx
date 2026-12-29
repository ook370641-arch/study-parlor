import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react'
import type { EchoAgentProfile, EchoAsrPublicSettings, EchoSettings as EchoSettingsType } from '@shared/echo'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined),
    getState: vi.fn().mockResolvedValue({}),
    getConfig: vi.fn().mockResolvedValue({}),
    echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: '/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
    echoOpenFolder: vi.fn(), echoListMaterials: vi.fn().mockResolvedValue([]), echoPickAndIngestAudio: vi.fn(),
    echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(), echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(),
    echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(),
    echoGetTranscript: vi.fn().mockResolvedValue({ recordingId: 'm-1', title: '录音', segments: [] }),
    echoListCards: vi.fn().mockResolvedValue([]), echoListTodos: vi.fn().mockResolvedValue([]), echoToggleTodo: vi.fn(),
    echoListSessions: vi.fn().mockResolvedValue([]), echoGetSession: vi.fn(), echoCreateSession: vi.fn(),
    echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(), echoSendTurn: vi.fn(), echoAnswerClarify: vi.fn(),
    echoStopTurn: vi.fn(), echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
    echoSetSessionMaterials: vi.fn().mockResolvedValue({ materialIds: [] }),
    echoSkillsList: vi.fn().mockResolvedValue([]), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn().mockResolvedValue({ fullSystem: '', layers: [] }), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn().mockResolvedValue([]), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn().mockResolvedValue({ options: [] }),
    echoBriefingSyncStatus: vi.fn(), echoBriefingSyncNow: vi.fn(), echoBriefingChanges: vi.fn(), echoBriefingDiff: vi.fn().mockResolvedValue({ items: [], truncated: false }),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    echoLocalAsrStatus: vi.fn(),
    llmConfigList: vi.fn().mockResolvedValue({ configs: [], activeId: '' }), getPathForFile: vi.fn(() => ''),
    openExternal: vi.fn(),
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp' }),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true, resolvedCommand: 'codex' }),
    echoTeamUpsertAgent: vi.fn(async (input: Record<string, unknown>) => ({ ok: true, agent: { id: input.id || 'new-1', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1', ...input } })),
    echoTeamDeleteAgent: vi.fn(), echoTeamSend: vi.fn(), echoTeamStop: vi.fn(), echoTeamApprovalRespond: vi.fn(),
    echoTeamListArtifacts: vi.fn().mockResolvedValue([]),
    echoTeamReadFile: vi.fn().mockResolvedValue({ content: '# 文件正文' }),
    echoTeamOpenDir: vi.fn().mockResolvedValue(undefined),
    echoTeamModels: vi.fn().mockResolvedValue({ models: [] }),
    echoLocalSearch: vi.fn().mockResolvedValue({ indexedFiles: 0, items: [] }),
    echoLocalSearchPreview: vi.fn().mockResolvedValue({ title: '预览会话', messages: [] }),
    echoMountMaterial: vi.fn(),
  },
}))

vi.mock('@/components/echo/team/EchoTeamRoomMain', () => ({ EchoTeamRoomMain: () => null }))
vi.mock('@/pages/Settings', () => ({ Settings: () => <div data-testid="mock-echo-settings" /> }))
vi.mock('@/components/echo/team/EchoHoverControls', () => ({ EchoHoverControls: () => null }))
vi.mock('@/components/AcademicStageBackdrop', () => ({ AcademicStageBackdrop: () => null }))

import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { EchoSettings } from '@/components/settings/EchoSettings'
import { AgentEditorModal } from '@/components/echo/team/AgentEditorModal'
import { EchoSidePanel } from '@/components/echo/team/EchoSidePanel'
import { EchoConfigPanel } from '@/components/echo/EchoConfigPanel'
import { Echo } from '@/pages/Echo'

const baseSettings: EchoSettingsType = {
  followGlobalModel: true, asrProvider: 'local', asrBaseUrl: 'https://dashscope.aliyuncs.com/api/v1',
  asrModel: 'qwen-audio-3.1-asr-flash-filetrans',
  disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false,
}

function mockAsrGet(provider: string) {
  vi.mocked(ipc.echoAsrSettingsGet).mockResolvedValue({
    provider, baseUrl: 'https://dashscope.aliyuncs.com/api/v1', model: 'qwen-audio-3.1-asr-flash-filetrans',
    dashscopeWorkspaceId: '', audioModel: 'qwen3.8-omni-flash', audioInsightEnabled: true, configured: false,
  } as EchoAsrPublicSettings)
}

const agentLib: EchoAgentProfile = {
  id: 'agent-lib', name: '资料专家', avatarId: 'yier', specialty: '查资料', harness: 'codex',
  model: 'gpt-5.2-codex', reasoningEffort: 'low', soul: '原准则', skillNames: ['parlor-notes'], permissionPreset: 'workspace',
  createdAt: '2', updatedAt: '2',
} as EchoAgentProfile

const originalGoto = useStore.getState().goto

function seedStores(teamOverrides: Record<string, unknown> = {}) {
  useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', toast: null, settingsTarget: null, goto: originalGoto } as never)
  useEchoStore.setState({
    tab: 'chat', sourceDrawer: null, skills: [], materials: [], tools: [], error: null, composerDraft: null,
    configSubTab: 'skills', settings: baseSettings, promptBundle: { fullSystem: '', layers: [] },
  } as never)
  useEchoTeamStore.setState({
    initialized: true,
    agents: [agentLib],
    roomItems: [],
    privateThreads: {},
    runningByKey: {},
    artifacts: {},
    memoryFiles: {},
    activeTarget: 'room',
    privateTab: 'chat',
    draftsByTarget: {},
    mentionsByTarget: {},
    quotedRefsByTarget: {},
    error: null,
    lastAgentError: null,
    preview: null,
    editorOpen: null,
        sidePanelOpen: true,
    sideTabsByTarget: {},
    ...teamOverrides,
  } as never)
}

describe('Round-7 Worker B：设置摘要/可访问名/居中、丢弃模态、侧栏标签与页签语义', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    localStorage.clear()
    vi.mocked(ipc.echoSettingsGet).mockResolvedValue(baseSettings)
    vi.mocked(ipc.echoLlmOptions).mockResolvedValue({ activeId: 'c1', options: [{ id: 'c1', label: 'Kimi', model: 'k', models: ['k'] }] })
    mockAsrGet('local')
    vi.mocked(ipc.echoLocalAsrStatus).mockResolvedValue({
      ready: true, modelDir: '/app/models', missing: [],
      modelName: 'SenseVoiceSmall-int8 (sherpa-onnx)', license: 'FunASR',
      nativeAddonLoaded: true, detail: '本地离线模型已就绪',
    })
    vi.mocked(ipc.echoAsrSettingsSave).mockImplementation(async a => ({
      provider: a.provider ?? 'local', baseUrl: a.baseUrl ?? '', model: a.model ?? '',
      dashscopeWorkspaceId: a.dashscopeWorkspaceId ?? '', audioModel: a.audioModel ?? 'qwen3.8-omni-flash',
      audioInsightEnabled: a.audioInsightEnabled ?? true, configured: true,
    }))
    seedStores()
  })
  afterEach(() => { cleanup() })

  describe('A2 / A8：ASR 已保存摘要与 live 状态播报', () => {
    it('已保存本地离线时显示生效配置；切换百炼预览显示未保存提示，状态条 role=status', async () => {
      mockAsrGet('local')
      render(<EchoSettings section="service" />)
      const summary = await screen.findByTestId('echo-asr-saved-summary')
      await waitFor(() => expect(summary).toHaveTextContent('当前已保存通道：本地离线转写'))
      expect(summary.className).toContain('text-xs')
      expect(screen.queryByTestId('echo-asr-unsaved-preview-hint')).toBeNull()
      fireEvent.click(screen.getByTestId('echo-asr-choice-dashscope'))
      expect(summary).toHaveTextContent('当前已保存通道：本地离线转写')
      expect(screen.getByTestId('echo-asr-unsaved-preview-hint')).toHaveTextContent('下方为切换预览，尚未保存')
      const status = screen.getByTestId('echo-asr-status')
      expect(status).toHaveAttribute('role', 'status')
      expect(status).toHaveAttribute('aria-live', 'polite')
      expect(screen.getByTestId('echo-asr-choice-dashscope')).toHaveAttribute('aria-checked', 'true')
    })

    it('切换百炼并保存成功后摘要更新为阿里云百炼，预览提示消失', async () => {
      mockAsrGet('local')
      render(<EchoSettings section="service" />)
      await screen.findByTestId('echo-asr-saved-summary')
      fireEvent.click(screen.getByTestId('echo-asr-choice-dashscope'))
      expect(screen.getByTestId('echo-asr-saved-summary')).toHaveTextContent('本地离线转写')
      fireEvent.click(screen.getByTestId('echo-asr-save-btn'))
      await waitFor(() => expect(vi.mocked(ipc.echoAsrSettingsSave)).toHaveBeenCalledWith(expect.objectContaining({ provider: 'dashscope' })))
      await waitFor(() => expect(screen.getByTestId('echo-asr-saved-summary')).toHaveTextContent('当前已保存通道：阿里云百炼'))
      expect(screen.queryByTestId('echo-asr-unsaved-preview-hint')).toBeNull()
    })
  })

  describe('A6：百炼五个输入框可访问名与示例占位', () => {
    it('五个 input 均有中文 aria-label，base/model 有示例 placeholder', async () => {
      mockAsrGet('dashscope')
      render(<EchoSettings section="service" />)
      await screen.findByTestId('echo-asr-key-input')
      const expected: Record<string, string> = {
        'echo-asr-key-input': '百炼 API Key',
        'echo-dashscope-workspace-input': '百炼业务空间 ID',
        'echo-audio-model-input': '语音理解模型',
        'echo-asr-base-input': '接口地址（Base URL）',
        'echo-asr-model-input': '转写模型',
      }
      for (const [id, label] of Object.entries(expected)) {
        expect(screen.getByTestId(id)).toHaveAttribute('aria-label', label)
      }
      expect(screen.getByTestId('echo-asr-base-input').getAttribute('placeholder')).toContain('https://')
      expect(screen.getByTestId('echo-asr-model-input').getAttribute('placeholder')).toBeTruthy()
    })
  })

  describe('A11：设置容器宽度跟随外层统一容器', () => {
    it('service 与 storage 容器为 w-full max-w-none（不再各自窄限宽）', async () => {
      const { unmount } = render(<EchoSettings section="service" />)
      for (const cls of ['w-full', 'max-w-none']) {
        expect(screen.getByTestId('settings-echo-service').className).toContain(cls)
      }
      expect(screen.getByTestId('settings-echo-service').className).not.toContain('max-w-[960px]')
      unmount()
      render(<EchoSettings section="storage" />)
      for (const cls of ['w-full', 'max-w-none']) {
        expect(screen.getByTestId('settings-echo-storage').className).toContain(cls)
      }
      expect(screen.getByTestId('settings-echo-storage').className).not.toContain('max-w-[960px]')
    })
  })

  describe('A3：丢弃确认升级为 portal 真模态', () => {
    it('alertdialog 挂在 body 遮罩下、背景卡 inert、Tab 循环与 Escape 关闭恢复', async () => {
      render(<AgentEditorModal />)
      act(() => { useEchoTeamStore.getState().openEditor(agentLib) })
      const nameInput = await screen.findByTestId('echo-agent-name-input') as HTMLInputElement
      fireEvent.change(nameInput, { target: { value: '改过的新名字' } })
      fireEvent.keyDown(window, { key: 'Escape' })

      const dialog = await screen.findByRole('alertdialog', { name: '放弃未保存修改确认' })
      const modalCard = screen.getByTestId('echo-agent-editor-modal')
      expect(modalCard.contains(dialog)).toBe(false)
      expect(document.body.contains(dialog)).toBe(true)
      expect(dialog.parentElement?.className).toContain('fixed')
      expect(dialog.parentElement?.className).toContain('inset-0')
      expect(dialog).toHaveAttribute('aria-modal', 'true')
      expect((modalCard as HTMLElement & { inert?: boolean }).inert).toBe(true)

      const continueBtn = screen.getByTestId('echo-agent-discard-continue') as HTMLButtonElement
      const confirmBtn = screen.getByTestId('echo-agent-discard-confirm') as HTMLButtonElement
      await waitFor(() => expect(document.activeElement).toBe(continueBtn))

      fireEvent.keyDown(continueBtn, { key: 'Tab' })
      expect(document.activeElement).toBe(confirmBtn)
      fireEvent.keyDown(confirmBtn, { key: 'Tab' })
      expect(document.activeElement).toBe(continueBtn)
      fireEvent.keyDown(continueBtn, { key: 'Tab', shiftKey: true })
      expect(document.activeElement).toBe(confirmBtn)

      const overlay = dialog.parentElement as HTMLElement
      expect(fireEvent.mouseDown(overlay)).toBe(false)

      fireEvent.keyDown(window, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
      expect((modalCard as HTMLElement & { inert?: boolean }).inert).toBe(false)
    })
  })

  describe('A4 / A7：侧栏标签焦点恢复、D26 布局与 tab 语义', () => {
    const roomTabs = {
      room: {
        tabs: [
          { key: 'home', kind: 'home', title: '概览', pinned: true },
          { key: 'w-a', kind: 'work', title: '标签甲' },
          { key: 'w-b', kind: 'work', title: '标签乙' },
        ],
        activeKey: 'w-a',
      },
    }

    it('标签容器 role=tablist、标签 role=tab，× 脱离 flex 宽度且 minWidth 104、strip flex 0 1 auto', () => {
      seedStores({ sideTabsByTarget: roomTabs })
      render(<EchoSidePanel />)
      expect(screen.getByRole('tablist', { name: '固定标签' })).toBeTruthy()
      const strip = screen.getByRole('tablist', { name: '聊天标签' })
      expect((strip as HTMLElement).style.flex).toBe('0 1 auto')
      expect(screen.getByTestId('echo-side-tab-w-a')).toHaveAttribute('role', 'tab')
      expect(screen.getByTestId('echo-side-tab-w-a')).toHaveAttribute('aria-selected', 'true')
      expect(screen.getByTestId('echo-side-tab-w-b')).toHaveAttribute('aria-selected', 'false')
      expect(screen.getByTestId('echo-side-tab-home')).toHaveAttribute('role', 'tab')
      expect(screen.getByTestId('echo-side-tab-home')).toHaveAttribute('aria-selected', 'false')

      const closeB = screen.getByRole('button', { name: '关闭标签 标签乙' })
      expect(closeB.className).toContain('absolute')
      expect(closeB.className).toContain('opacity-0')
      const closeA = screen.getByRole('button', { name: '关闭标签 标签甲' })
      expect(closeA.className).toContain('absolute')
      expect((screen.getByTestId('echo-side-tab-w-b').parentElement as HTMLElement).style.minWidth).toBe('104px')
      expect((screen.getByTestId('echo-side-tab-w-a').parentElement as HTMLElement).style.minWidth).toBe('104px')
    })

    it('关闭激活标签后立即聚焦新激活标签；回退到 pinned home 也能聚焦', async () => {
      seedStores({ sideTabsByTarget: { room: { ...roomTabs.room, activeKey: 'w-b' } } })
      render(<EchoSidePanel />)
      fireEvent.click(screen.getByRole('button', { name: '关闭标签 标签乙' }))
      expect(document.activeElement).toBe(screen.getByTestId('echo-side-tab-w-a'))

      fireEvent.click(screen.getByRole('button', { name: '关闭标签 标签甲' }))
      expect(document.activeElement).toBe(screen.getByTestId('echo-side-tab-home'))
      await new Promise(r => setTimeout(r, 20))
      expect(document.activeElement).toBe(screen.getByTestId('echo-side-tab-home'))
    })
  })

  describe('A10：配置子页签 tab 语义与左主导航 aria-current', () => {
    it('配置子页签 tablist/tab/aria-selected 正确且切换更新', () => {
      render(<EchoConfigPanel />)
      expect(screen.getByRole('tablist', { name: '配置分类' })).toBeTruthy()
      const skills = screen.getByTestId('echo-config-tab-skills')
      const team = screen.getByTestId('echo-config-tab-team')
      const context = screen.getByTestId('echo-config-tab-context')
      expect(skills).toHaveAttribute('role', 'tab')
      expect(team).toHaveAttribute('role', 'tab')
      expect(context).toHaveAttribute('role', 'tab')
      expect(skills).toHaveAttribute('aria-selected', 'true')
      expect(team).toHaveAttribute('aria-selected', 'false')
      expect(context).toHaveAttribute('aria-selected', 'false')
      fireEvent.click(context)
      expect(context).toHaveAttribute('aria-selected', 'true')
      expect(skills).toHaveAttribute('aria-selected', 'false')
    })

    it('左主菜单主对话/配置 aria-current=page 随切换迁移（无独立「对话」tab 钮、无录音 tab）', () => {
      useEchoStore.setState({ tab: 'chat' } as never)
      useEchoTeamStore.setState({ activeTarget: 'room' } as never)
      useStore.setState({ currentPage: 'echo' } as never)
      render(<Echo />)
      expect(screen.queryByTestId('echo-tab-chat')).toBeNull()
      expect(screen.queryByTestId('echo-tab-materials')).toBeNull()
      const room = screen.getByTestId('echo-team-room-btn')
      const config = screen.getByTestId('echo-tab-config')
      expect(room).toHaveAttribute('aria-current', 'page')
      expect(config).not.toHaveAttribute('aria-current')

      fireEvent.click(config)
      expect(config).toHaveAttribute('aria-current', 'page')
      expect(room).not.toHaveAttribute('aria-current')

      fireEvent.click(room)
      expect(room).toHaveAttribute('aria-current', 'page')
      expect(config).not.toHaveAttribute('aria-current')
    })
  })
})

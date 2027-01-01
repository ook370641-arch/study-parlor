import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import type { EchoToolDescriptor, RecordingMaterial } from '@shared/echo'
import { EchoMaterialsPanel } from '@/components/echo/EchoMaterialsPanel'
import { EchoConfigPanel } from '@/components/echo/EchoConfigPanel'
import { TeamConfigTab } from '@/components/echo/team/TeamConfigTab'
import { EchoSettings } from '@/components/settings/EchoSettings'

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
    echoToolsList: vi.fn(), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn(),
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
const missingLocal = { ready: false, detail: '本地模型缺少 model.onnx。请运行 node scripts/prepare-local-asr.cjs 完成下载。', modelDir: '/app/models/local', missing: ['model.onnx'], modelName: 'SenseVoiceSmall', license: 'Apache-2.0', nativeAddonLoaded: false }

const baseSettings = {
  followGlobalModel: true, asrProvider: 'local', asrBaseUrl: 'https://dashscope.aliyuncs.com/api/v1', asrModel: 'asr-model',
  disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false,
}

const allTools: EchoToolDescriptor[] = [
  'get_transcript', 'search_echo', 'save_event_card', 'save_todos', 'search_parlor_context', 'read_parlor_items',
  'list_briefing_changes', 'get_briefing_diff', 'get_audio_insights', 'listen_audio_segment', 'save_memory_note',
  'save_artifact', 'create_agent', 'invoke_agent',
].map(name => ({ name, label: `工具-${name}`, description: 'd', risk: 'read', parameters: {}, enabled: true } as EchoToolDescriptor))

describe('Round-3 Worker C: 素材 / 配置 / 内嵌设置 critique 修复', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', settingsTarget: null } as never)
    useEchoStore.setState({
      tab: 'materials', configSubTab: 'skills', materials: [], tools: allTools, skills: [],
      settings: { ...baseSettings, teamCodexCommand: 'codex', teamMaxDelegationsPerTurn: 6, teamDefaultPermissionPreset: 'workspace' } as never,
      promptBundle: {
        fullSystem: 'BASE',
        layers: [{ key: 'base', title: '基础角色与整理规则', content: '原始基础提示词', editable: true, locked: false, sourceLabel: '可编辑' }],
      } as never,
    } as never)
    useEchoTeamStore.setState({ agents: [] } as never)
    vi.mocked(ipc.getPathForFile).mockImplementation(f => `/tmp/${f.name}`)
    vi.mocked(ipc.echoListMaterials).mockResolvedValue([])
    vi.mocked(ipc.echoSettingsGet).mockResolvedValue(baseSettings as never)
    vi.mocked(ipc.echoLlmOptions).mockResolvedValue({ activeId: 'c1', options: [{ id: 'c1', label: 'Kimi', model: 'k1', models: ['k1'] }] } as never)
    vi.mocked(ipc.echoAsrSettingsGet).mockResolvedValue({ provider: 'local', baseUrl: '', model: 'm', configured: false } as never)
    vi.mocked(ipc.echoLocalAsrStatus).mockResolvedValue(readyLocal as never)
    vi.mocked((ipc as unknown as Record<string, unknown>).echoLocalAsrPrepare as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, status: readyLocal })
    vi.mocked(ipc.echoAsrSettingsSave).mockImplementation(async a => ({ provider: a.provider ?? 'local', baseUrl: a.baseUrl ?? '', model: a.model ?? '', configured: true } as never))
    vi.mocked(ipc.echoSettingsSave).mockImplementation(async p => ({ ...baseSettings, teamCodexCommand: 'codex', teamMaxDelegationsPerTurn: 6, teamDefaultPermissionPreset: 'workspace', ...p } as never))
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('R2: failed 行主文案干净简短，ffmpeg stderr/指针只在折叠技术详情里；兼容 errorDetail 与旧 errorMessage', () => {
    const rawStderr = 'Error opening input file C:\\Users\\me\\AppData\\Local\\Temp\\broken-9911.m4a\n[in#0 @ 000001a2b3c4d5e6] Error opening input: Invalid data found when processing input\n0x00007ff61234 转换失败'
    useEchoStore.setState({
      materials: [
        mkMat({ id: 'f1', status: 'failed', title: '损坏录音A', errorMessage: rawStderr }),
        mkMat({ id: 'f2', status: 'failed', title: '损坏录音B', errorMessage: '音频解码失败，请重试', errorDetail: 'stderr: [in#0 @ 00009999] C:\\temp\\b.wav 0xdeadbeef' } as Partial<RecordingMaterial>),
      ],
    } as never)
    render(<EchoMaterialsPanel />)
    const needs = screen.getByTestId('echo-materials-needs-attention')
    const row1 = within(needs).getByTestId('echo-material-row-f1')
    const primary1 = screen.getByTestId('echo-material-error-primary-f1')
    expect(primary1.textContent).toContain('音频转码失败')
    expect(primary1.textContent).not.toContain('Error opening')
    expect(primary1.textContent).not.toContain('0000')
    expect(primary1.textContent).not.toContain('C:\\Users')
    const details1 = row1.querySelector('details')!
    expect(details1).not.toBeNull()
    expect(details1.textContent).toContain('技术详情')
    expect(details1.textContent).toContain('000001a2b3c4d5e6')
    expect(details1.textContent).toContain('Error opening input file')
    expect(row1.textContent).toContain('重新导入')

    const row2 = within(needs).getByTestId('echo-material-row-f2')
    expect(screen.getByTestId('echo-material-error-primary-f2').textContent).toBe('音频解码失败，请重试')
    expect(row2.querySelector('details')!.textContent).toContain('0xdeadbeef')
    expect(row2.querySelector('details')!.textContent).toContain('00009999')
    expect(primary1.parentElement!.textContent).not.toContain('0xdeadbeef')
    expect(within(row1).getByTestId('echo-material-retry-f1')).toBeEnabled()
    expect(within(row1).getByTestId('echo-material-delete-f1')).toBeEnabled()
  })

  it('R22 + R23: 行操作按钮 ≥30px 点击区、录音中按钮高对比背景、动作区别说明默认折叠', async () => {
    useStore.setState({ briefingTheme: 'newspaper' } as never)
  useEchoStore.setState({ materials: [mkMat({ id: 'm1' })], onboardingStatus: 'completed' } as never)
    render(<EchoMaterialsPanel />)
    for (const id of ['echo-material-open-m1', 'echo-material-organize-m1', 'echo-material-chat-m1', 'echo-material-delete-m1']) {
      const btn = screen.getByTestId(id)
      expect(btn.className).toContain('min-h-[30px]')
      expect(btn.className).toContain('px-2')
      expect(btn.className).toContain('inline-flex')
    }
    expect(screen.getByTestId('echo-material-organize-m1').className).toContain('text-[#5f5952]')

    const guide = screen.getByTestId('echo-materials-action-guide')
    expect(guide.tagName).toBe('DETAILS')
    expect(guide).not.toHaveAttribute('open')
    expect(within(guide as HTMLElement).getByText('「引用 / 挂载 / 整理成卡 / 聊聊这段」有什么区别？')).toBeTruthy()
    for (const t of ['引用', '挂载', '整理成卡', '聊聊这段']) expect(guide.textContent).toContain(t)
    expect(guide.textContent).toContain('不生成卡片')
    expect(guide.textContent).toContain('保存在下方')

    const stream = { getTracks: () => [{ stop: vi.fn() }] }
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue(stream) } })
    class FakeRecorder {
      state = 'inactive'
      stream = stream
      ondataavailable: ((e: { data: Blob }) => void) | null = null
      onstop: (() => void) | null = null
      start() { this.state = 'recording' }
      stop() { this.state = 'inactive' }
    }
    vi.stubGlobal('MediaRecorder', FakeRecorder)
    fireEvent.click(screen.getByTestId('echo-materials-mic-btn'))
    await waitFor(() => expect(screen.getByTestId('echo-materials-mic-btn').className).toContain('bg-[#a84627]'))
    expect(screen.getByTestId('echo-materials-mic-btn')).toHaveTextContent('结束并转写')
  })

  it('R16: 本地模型未就绪时禁保存、清理脚本命令、静态标签非胶囊按钮，点击安装成功后才能保存', async () => {
    vi.mocked(ipc.echoLocalAsrStatus).mockResolvedValueOnce(missingLocal as never)
    let finishPrepare!: (v: { ok: boolean; status?: typeof readyLocal }) => void
    const prepareMock = vi.mocked((ipc as unknown as Record<string, unknown>).echoLocalAsrPrepare as ReturnType<typeof vi.fn>)
    prepareMock.mockImplementationOnce(() => new Promise(resolve => { finishPrepare = resolve }))

    render(<EchoSettings section="service" />)
    await waitFor(() => expect(screen.getByTestId('echo-local-status-detail')).toHaveTextContent('本地模型缺少 model.onnx'))
    expect(screen.getByTestId('echo-local-status-detail').textContent).not.toContain('prepare-local-asr.cjs')
    expect(document.body.textContent).not.toContain('prepare-local-asr.cjs')
    expect(screen.getByTestId('echo-local-summary')).toHaveTextContent('模型权重待准备')
    expect(screen.getByTestId('echo-local-summary').textContent).not.toContain('装上就能用')

    fireEvent.click(screen.getByTestId('echo-asr-choice-local'))
    const saveBtn = screen.getByTestId('echo-asr-save-btn') as HTMLButtonElement
    expect(saveBtn).toBeDisabled()
    expect(screen.getByText('本地模型就绪后才能保存本地转写')).toBeVisible()
    fireEvent.click(saveBtn)
    expect(ipc.echoAsrSettingsSave).not.toHaveBeenCalled()

    const localChoiceBadge = screen.getByText('免费离线')
    expect(localChoiceBadge.className).not.toContain('text-[10px]')
    expect(localChoiceBadge.className).toContain('rounded-md')

    const installBtn = screen.getByTestId('echo-local-asr-install-btn')
    expect(installBtn).toHaveTextContent('安装本地模型')
    fireEvent.click(installBtn)
    await waitFor(() => expect(installBtn).toHaveTextContent('正在安装本地模型…'))
    expect(screen.getAllByRole('status').some(el => el.textContent?.includes('正在准备本地离线模型'))).toBe(true)

    await act(async () => { finishPrepare({ ok: true, status: readyLocal }) })
    await waitFor(() => expect(saveBtn).toBeEnabled())
    expect(screen.getByTestId('echo-local-status-detail')).toHaveTextContent('已就绪')
    expect(screen.queryByTestId('echo-local-asr-install-btn')).toBeNull()

    fireEvent.click(saveBtn)
    await waitFor(() => expect(screen.getByTestId('echo-asr-status')).toHaveTextContent('配置已保存'))
    expect(ipc.echoAsrSettingsSave).toHaveBeenCalledWith(expect.objectContaining({ provider: 'local' }))
  })

  it('R16: 安装失败显示错误可重试；旧环境缺少 prepare IPC 时给干净兜底提示', async () => {
    vi.mocked(ipc.echoLocalAsrStatus).mockResolvedValueOnce(missingLocal as never)
    const prepareMock = vi.mocked((ipc as unknown as Record<string, unknown>).echoLocalAsrPrepare as ReturnType<typeof vi.fn>)
    prepareMock.mockResolvedValueOnce({ ok: false, error: '网络超时，请重试' })
    render(<EchoSettings section="service" />)
    const installBtn = await screen.findByTestId('echo-local-asr-install-btn')
    fireEvent.click(installBtn)
    await waitFor(() => expect(screen.getByTestId('echo-local-asr-install-error')).toHaveTextContent('网络超时，请重试'))

    const savedPrepare = (ipc as unknown as Record<string, unknown>).echoLocalAsrPrepare
    ;(ipc as unknown as Record<string, unknown>).echoLocalAsrPrepare = undefined
    try {
      fireEvent.click(installBtn)
      await waitFor(() => expect(screen.getByTestId('echo-local-asr-install-error')).toHaveTextContent('当前环境不支持自动安装'))
      expect(screen.getByTestId('echo-local-asr-install-error').textContent).not.toContain('.cjs')
    } finally {
      ;(ipc as unknown as Record<string, unknown>).echoLocalAsrPrepare = savedPrepare
    }
  })

  it('R11: 测试 Codex 连接绝不静默保存；脏表单显示提示，编辑后清除已保存消息', async () => {
    render(<TeamConfigTab />)
    const cmdInput = screen.getByTestId('echo-team-codex-cmd-input')
    fireEvent.change(cmdInput, { target: { value: 'D:\\tools\\codex-custom.cmd' } })
    fireEvent.click(screen.getByTestId('echo-team-test-codex'))
    await waitFor(() => expect(screen.getByTestId('echo-team-test-status')).toHaveTextContent('测试通过'))
    expect(ipc.echoSettingsSave).not.toHaveBeenCalled()
    expect(screen.getByText('表单有未保存修改，本次测试针对已保存的配置')).toBeVisible()

    fireEvent.click(screen.getByTestId('echo-team-config-save'))
    await waitFor(() => expect(screen.getByText('已保存 Agent Team 运行配置')).toBeVisible())
    expect(ipc.echoSettingsSave).toHaveBeenCalledTimes(1)

    fireEvent.change(cmdInput, { target: { value: 'D:\\tools\\codex-next.cmd' } })
    expect(screen.queryByText('已保存 Agent Team 运行配置')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-team-test-codex'))
    await waitFor(() => expect(screen.getByText('表单有未保存修改，本次测试针对已保存的配置')).toBeVisible())
    expect(ipc.echoSettingsSave).toHaveBeenCalledTimes(1)
  })

  it('R19 + R20: TeamConfig 主文案去环境变量黑话、成员位置文案准确；摘要库 prose 用中文名', async () => {
    render(<TeamConfigTab />)
    expect(screen.getByText('本机 Codex 运行环境')).toBeVisible()
    const techSummary = screen.getByText('技术细节')
    const details = techSummary.closest('details')!
    expect(details).not.toHaveAttribute('open')
    expect(details.textContent).toContain('CODEX_HOME')
    expect(details.textContent).toContain('Echo 专属会话配置目录（CODEX_HOME）')
    expect(screen.getByText('本机 Codex 运行环境').parentElement!.textContent).toContain('Echo 专属会话目录')
    expect(screen.getByTestId('echo-team-config-tab').textContent).toContain('对话页左侧成员栏或右上角成员头像簇')
    expect(screen.getByTestId('echo-team-config-tab').textContent).not.toContain('右侧「成员与设置」')
    expect(screen.getByTestId('echo-team-config-tab').textContent).not.toContain('左侧固定窗口')
    cleanup()

    useEchoStore.setState({ configSubTab: 'context' } as never)
    render(<EchoConfigPanel />)
    const syncCard = await screen.findByTestId('echo-briefing-sync-card')
    expect(within(syncCard).getByText(/将沿用夜航简报共享摘要库中的现成摘要/)).toBeVisible()
    const descs = Array.from(syncCard.querySelectorAll('div')).filter(d => d.children.length === 0 && d.textContent?.startsWith('将沿用夜航简报共享摘要'))
    expect(descs).toHaveLength(1)
    expect(descs[0].textContent).not.toContain('.catalog.json')
    const techDetails = Array.from(syncCard.querySelectorAll('details')).find(d => d.textContent?.includes('.catalog.json'))
    expect(techDetails).toBeTruthy()
  })

  it('R17: 工具开关按 3 组折叠分组且每组 ≤6 项，所有开关初始在 DOM，左栏显示真实组装概况', () => {
    useStore.setState({ briefingTheme: 'academic' } as never)
    useEchoStore.setState({
      configSubTab: 'context',
      settings: { ...baseSettings, disabledTools: ['save_todos', 'create_agent'], disabledDomains: ['notes'] },
    } as never)
    render(<EchoConfigPanel />)
    const groups = screen.getAllByTestId(/^echo-tool-group-/)
    expect(groups).toHaveLength(3)
    let totalSwitches = 0
    for (const g of groups) {
      expect(g).toHaveAttribute('open')
      const sws = g.querySelectorAll('[role="switch"]')
      expect(sws.length).toBeGreaterThan(0)
      expect(sws.length).toBeLessThanOrEqual(6)
      expect(g.textContent).toContain(`${sws.length} 项`)
      totalSwitches += sws.length
    }
    expect(totalSwitches).toBe(allTools.length)
    expect(screen.getByText('读取与检索')).toBeTruthy()
    expect(screen.getByText('素材理解与写入')).toBeTruthy()
    expect(screen.getByText('协作与成员')).toBeTruthy()

    const summary = screen.getByTestId('echo-context-summary-card')
    expect(summary).toHaveTextContent('当前组装概况')
    expect(summary).toHaveTextContent(`启用工具 ${allTools.length - 2} / ${allTools.length}`)
    expect(summary).toHaveTextContent(`启用检索来源 4 / 5`)
    expect(summary).toHaveTextContent(`基础规则 ${'原始基础提示词'.length} 字`)
  })

  it('R10: 预览弹窗 role=dialog、聚焦与 Tab 陷阱、Escape 关闭并归还焦点、学术暗色磨砂主题', async () => {
    useStore.setState({ briefingTheme: 'academic' } as never)
    useEchoStore.setState({ configSubTab: 'context' } as never)
    vi.mocked(ipc.echoPromptPreview).mockResolvedValue({ systemPrompt: 'SYSTEM PROMPT 正文', estimatedTokens: 88 } as never)
    render(<EchoConfigPanel />)
    const trigger = screen.getByTestId('echo-prompt-preview-btn')
    trigger.focus()
    fireEvent.click(trigger)
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAttribute('aria-labelledby', 'echo-prompt-preview-title')
    expect(document.getElementById('echo-prompt-preview-title')!.textContent).toContain('实际发送的系统提示词预览')
    expect(dialog.style.backgroundColor.replace(/\s+/g, '')).toContain('rgba(27,20,14')
    expect(dialog.querySelector('pre')!.className).toContain('text-[#f3e7d3]')
    expect(dialog.querySelector('pre')!.textContent).toBe('SYSTEM PROMPT 正文')

    const closeBtn = screen.getByTestId('echo-prompt-preview-close')
    expect(closeBtn).toHaveAttribute('aria-label', '关闭')
    expect(document.activeElement).toBe(closeBtn)
    fireEvent.keyDown(closeBtn, { key: 'Tab' })
    expect(document.activeElement).toBe(closeBtn)
    fireEvent.keyDown(closeBtn, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(closeBtn)

    fireEvent.keyDown(closeBtn, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(trigger)
  })
})

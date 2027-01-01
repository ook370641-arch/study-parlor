import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import type { RecordingMaterial } from '@shared/echo'
import { EchoMaterialsPanel } from '@/components/echo/EchoMaterialsPanel'
import { EchoConfigPanel } from '@/components/echo/EchoConfigPanel'
import { TeamConfigTab } from '@/components/echo/team/TeamConfigTab'
import { EchoSettings } from '@/components/settings/EchoSettings'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined),
    echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: '/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
    echoOpenFolder: vi.fn(), echoOpenDir: vi.fn(),
    echoListMaterials: vi.fn(), echoPickAndIngestAudio: vi.fn(), echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(),
    echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(), echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(),
    echoDeleteMaterial: vi.fn(),
    echoGetTranscript: vi.fn(), echoListCards: vi.fn(), echoListTodos: vi.fn(), echoToggleTodo: vi.fn(),
    echoListSessions: vi.fn(), echoGetSession: vi.fn(), echoCreateSession: vi.fn(), echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(),
    echoSendTurn: vi.fn(), echoSetSessionMaterials: vi.fn(), echoStopTurn: vi.fn(),
    echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
    echoSkillsList: vi.fn(), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn(), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn(), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn(),
    echoBriefingSyncStatus: vi.fn(), echoBriefingSyncNow: vi.fn(), echoBriefingChanges: vi.fn(), echoBriefingDiff: vi.fn(),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    echoLocalAsrStatus: vi.fn(), echoLocalAsrPrepare: vi.fn(), llmConfigList: vi.fn(), getPathForFile: vi.fn(),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp/echo', authPresent: true, resolvedCommand: 'codex' }),
    echoTeamSend: vi.fn().mockResolvedValue({ ok: true }), echoOnTeamEvent: vi.fn(() => () => {}),
    openExternal: vi.fn(),
  },
}))

const mkMat = (over: Partial<RecordingMaterial>): RecordingMaterial => ({
  id: 'm1', title: '晨会录音', fileName: 'a.m4a', format: 'm4a', sizeBytes: 100, durationSec: 120,
  sourceType: 'drop', status: 'ready', provider: 'local', model: 'm', tags: ['产品'], cardIds: [], createdAt: '2026-12-26T00:00:00Z',
  ...over,
})

const skillA = {
  name: 'ingest-recording', title: '录音整理成事件卡', description: '把录音整理为结论与待办', type: 'task' as const,
  tools: ['get_transcript'], enabled: true, overridden: false, callCount: 0, content: '---\nname: ingest-recording\n---\n默认规则',
}

const baseSettings = {
  followGlobalModel: true, asrProvider: 'local', asrBaseUrl: 'https://dashscope.aliyuncs.com/api/v1', asrModel: 'asr-model',
  disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false,
} as never

const origIngestPaths = useEchoStore.getState().ingestPaths
const origSaveBasePrompt = useEchoStore.getState().saveBasePrompt
const origResetBasePrompt = useEchoStore.getState().resetBasePrompt

describe('Echo 素材/配置/内嵌设置 critique 修复', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', settingsTarget: null } as never)
    useEchoStore.setState({
      tab: 'materials', configSubTab: 'skills', materials: [], skills: [skillA], onboardingStatus: 'completed',
      tools: [{ name: 'get_transcript', label: '读取录音转写', description: 'd', risk: 'read', parameters: {}, enabled: true }] as never,
      settings: { ...baseSettings, briefingDailySyncEnabled: true, briefingDailyTriggerEnabled: true } as never,
      promptBundle: {
        fullSystem: 'BASE',
        layers: [
          { key: 'base', title: '基础角色与整理规则', content: '原始基础提示词', editable: true, locked: false, sourceLabel: '可编辑' },
          { key: 'profile', title: '学习者卷宗', content: '卷宗内容', editable: false, locked: false, sourceLabel: '卷宗' },
        ],
      } as never,
      ingestPaths: origIngestPaths, saveBasePrompt: origSaveBasePrompt, resetBasePrompt: origResetBasePrompt,
    } as never)
    useEchoTeamStore.setState({ agents: [] } as never)
    vi.mocked(ipc.getPathForFile).mockImplementation((f: File) => `/tmp/${f.name}`)
    vi.mocked(ipc.echoListMaterials).mockResolvedValue([])
    vi.mocked(ipc.echoGetTranscript).mockResolvedValue({ recordingId: 'm1', title: '晨会录音', sourceType: 'drop', provider: 'local', model: 'm', durationSec: 120, createdAt: 'x', segments: [{ index: 1, startSec: 65, endSec: 70, text: '第一句原话' }] } as never)
    vi.mocked(ipc.echoPromptSaveBase).mockImplementation(async content => ({
      fullSystem: content, layers: [{ key: 'base', title: '基础角色与整理规则', content, editable: true, locked: false, sourceLabel: '已自定义' }],
    }) as never)
    vi.mocked(ipc.echoBriefingSyncStatus).mockResolvedValue({ enabled: true, time: '08:00', running: false, lastStartedAt: null, lastSuccessAt: null, nextRunAt: null, lastResult: null } as never)
    vi.mocked(ipc.echoBriefingChanges).mockResolvedValue({ events: [], nextCursor: null, total: 0 } as never)
    vi.mocked(ipc.echoSettingsGet).mockResolvedValue(baseSettings)
    vi.mocked(ipc.echoLlmOptions).mockResolvedValue({ activeId: 'c1', options: [{ id: 'c1', label: 'Kimi', model: 'kimi-k3.1-pro', models: ['kimi-k3.1-pro'] }] } as never)
    vi.mocked(ipc.echoAsrSettingsGet).mockResolvedValue({ provider: 'local', baseUrl: 'https://x', model: 'm', configured: false } as never)
    vi.mocked(ipc.echoLocalAsrStatus).mockResolvedValue({ ready: false, detail: '本地模型文件不完整，缺少权重', modelDir: '/m', missing: ['model.onnx'], modelName: 'SenseVoice', license: 'l', nativeAddonLoaded: false } as never)
    vi.mocked(ipc.echoAsrSettingsSave).mockImplementation(async a => ({ provider: a.provider ?? 'local', baseUrl: a.baseUrl ?? '', model: a.model ?? '', configured: true } as never))
  })
  afterEach(() => { cleanup() })

  it('F3: 投放区 drop 阻止冒泡且只调用一次 ingestPaths', () => {
    const ingest = vi.fn().mockResolvedValue(undefined)
    const parentDrop = vi.fn()
    useEchoStore.setState({ ingestPaths: ingest } as never)
    render(<div onDrop={parentDrop}><EchoMaterialsPanel /></div>)
    const file = new File(['a'], 'a.mp3')
    fireEvent.drop(screen.getByTestId('echo-materials-dropzone'), { dataTransfer: { files: [file] } })
    expect(ingest).toHaveBeenCalledTimes(1)
    expect(ingest).toHaveBeenCalledWith(['/tmp/a.mp3'])
    expect(parentDrop).not.toHaveBeenCalled()
  })

  it('F8: 技能卡使用 roving tabindex，可通过方向键移动焦点并按 Enter / Space 选中', () => {
    useEchoStore.setState({ skills: [skillA, { ...skillA, name: 'parlor-notes', title: '学习笔记' }] } as never)
    render(<EchoConfigPanel />)
    const first = screen.getByTestId('echo-skill-card-ingest-recording')
    expect(first).toHaveAttribute('tabindex', '0')
    const card = screen.getByTestId('echo-skill-card-parlor-notes')
    expect(card).toHaveAttribute('tabindex', '-1')
    fireEvent.keyDown(first, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(card)
    expect(card).toHaveAttribute('tabindex', '0')
    expect(card).toHaveAttribute('aria-pressed', 'true')
    fireEvent.keyDown(card, { key: 'Enter' })
    expect(card).toHaveAttribute('aria-pressed', 'true')
    fireEvent.keyDown(screen.getByTestId('echo-skill-card-ingest-recording'), { key: ' ' })
    expect(screen.getByTestId('echo-skill-card-ingest-recording')).toHaveAttribute('aria-pressed', 'true')
  })

  it('F9: 配置页所有 role=switch 开关均有非空可访问名称', async () => {
    const { container, rerender } = render(<EchoConfigPanel />)
    useEchoStore.getState().setConfigSubTab('context')
    await waitFor(() => expect(container.querySelectorAll('[role="switch"]').length).toBeGreaterThan(3))
    for (const sw of Array.from(container.querySelectorAll('[role="switch"]'))) {
      expect((sw.getAttribute('aria-label') || sw.getAttribute('aria-labelledby') || '').trim().length).toBeGreaterThan(0)
    }
    useEchoStore.getState().setConfigSubTab('skills')
    rerender(<EchoConfigPanel />)
    await waitFor(() => expect(screen.getByTestId('echo-skill-toggle-ingest-recording')).toHaveAttribute('aria-label'))
  })

  it('F33 + F16: 学术版素材卡为暖暗磨砂表面且文字翻亮，报纸版保持暖白纸卡与深字高对比', () => {
    useEchoStore.setState({ materials: [mkMat({ id: 'm1' })] } as never)
    useStore.setState({ briefingTheme: 'academic' } as never)
    const { rerender } = render(<EchoMaterialsPanel />)
    const dzDark = screen.getByTestId('echo-materials-dropzone')
    expect(dzDark.className).not.toContain('bg-[#faf8f4]')
    expect(dzDark.style.backgroundColor.replace(/\s+/g, '')).toContain('rgba(27,20,14')
    const rowCard = screen.getByTestId('echo-material-row-m1').parentElement!
    expect(rowCard.className).not.toContain('bg-[#faf8f4]')
    expect(rowCard.style.backgroundColor.replace(/\s+/g, '')).toContain('rgba(27,20,14')
    expect(screen.getByText('晨会录音').className).toContain('text-[#f3e7d3]')
    const chatBtn = screen.getByTestId('echo-material-chat-m1')
    expect(chatBtn.className).not.toContain('#c96445')
    expect(chatBtn.className).toContain('text-[#f2a487]')
    const meta = chatBtn.parentElement!.previousElementSibling as HTMLElement
    expect(meta.className).not.toContain('#b0aaa0')

    useStore.setState({ briefingTheme: 'newspaper' } as never)
    rerender(<EchoMaterialsPanel />)
    const dzLight = screen.getByTestId('echo-materials-dropzone')
    expect(dzLight.className).toContain('bg-[#faf8f4]')
    expect(screen.getByText('晨会录音').className).toContain('text-[#262421]')
    expect(screen.getByTestId('echo-material-chat-m1').className).toContain('text-[#9c3f1e]')
  })

  it('F16: 转写时间戳、技能元信息、非激活子 Tab、工具 mono 名对比度修正', async () => {
    useStore.setState({ briefingTheme: 'newspaper' } as never)
    useEchoStore.setState({ materials: [mkMat({ id: 'm1' })] } as never)
    render(<EchoMaterialsPanel />)
    fireEvent.click(screen.getByTestId('echo-material-open-m1'))
    await waitFor(() => expect(screen.getByText('第一句原话')).toBeVisible())
    const ts = screen.getByText('[1:05]')
    expect(ts.className).not.toContain('#8b857c')
    expect(ts.className).toContain('text-[#5f5952]')
    cleanup()

    useStore.setState({ briefingTheme: 'academic' } as never)
    const { container } = render(<EchoConfigPanel />)
    const meta = screen.getByTestId('echo-skill-card-ingest-recording').querySelector('div')!
    expect(meta.className).not.toContain('#9a948b')
    expect(meta.className).toContain('text-[#d8c9b2]')
    const inactiveTab = screen.getByTestId('echo-config-tab-context')
    expect(inactiveTab.className).not.toContain('text-parchment/50')
    expect(inactiveTab.className).toContain('text-parchment/75')

    fireEvent.click(screen.getByTestId('echo-config-tab-context'))
    await waitFor(() => expect(screen.getByText('get_transcript').className).not.toContain('#a49e94'))
    expect(container.querySelector('.rounded-xl.bg-white')).toBeNull()
  })

  it('F33: 配置卡片在学术版为暖暗磨砂，报纸版为浅色卡', async () => {
    useStore.setState({ briefingTheme: 'academic' } as never)
    render(<EchoConfigPanel />)
    fireEvent.click(screen.getByTestId('echo-config-tab-context'))
    const card = await screen.findByTestId('echo-briefing-sync-card')
    expect(card.className).not.toContain('bg-[#faf8f4]')
    expect(card.style.backgroundColor.replace(/\s+/g, '')).toContain('rgba(27,20,14')
    expect(card.querySelector('[data-testid="echo-briefing-sync-switch"]')).not.toBeNull()
    expect(card.className).toContain('text-[#f3e7d3]')
  })

  it('F33: 内嵌 Echo 的 EchoSettings 学术版去 bg-white/80 用暗磨砂，独立设置页不受影响', async () => {
    useStore.setState({ briefingTheme: 'academic' } as never)
    const embedded = render(<div className="echo-embedded-settings"><EchoSettings section="service" /></div>)
    const card = await screen.findByTestId('echo-asr-card')
    await waitFor(() => expect(card.style.backgroundColor.replace(/\s+/g, '')).toContain('rgba(27,20,14'))
    expect(card.className).not.toContain('bg-white/80')
    embedded.unmount()

    render(<EchoSettings section="service" />)
    const standalone = await screen.findByTestId('echo-asr-card')
    expect(standalone.style.backgroundColor || '').not.toContain('rgba(27,20,14')
  })

  it('F35: 删除素材需内联确认，取消不调 IPC，成功刷新列表，ok:false 显示原因且可重试', async () => {
    const m1 = mkMat({ id: 'm1', title: '要删的录音' })
    const m2 = mkMat({ id: 'm2', title: '留下的录音' })
    useEchoStore.setState({ materials: [m1, m2] } as never)
    render(<EchoMaterialsPanel />)

    fireEvent.click(screen.getByTestId('echo-material-delete-m1'))
    expect(screen.getByText(/将同时删除该录音原文件与逐字稿，已生成的事件卡会保留/)).toBeVisible()
    fireEvent.click(screen.getByTestId('echo-material-delete-cancel-m1'))
    expect(ipc.echoDeleteMaterial).not.toHaveBeenCalled()
    expect(screen.queryByTestId('echo-material-delete-confirm-m1')).toBeNull()

    vi.mocked(ipc.echoDeleteMaterial).mockResolvedValueOnce({ ok: false, error: '文件正被占用' })
    fireEvent.click(screen.getByTestId('echo-material-delete-m1'))
    fireEvent.click(screen.getByTestId('echo-material-delete-confirm-m1'))
    await waitFor(() => expect(screen.getByTestId('echo-material-delete-error-m1')).toHaveTextContent('文件正被占用'))
    expect(screen.getByTestId('echo-material-delete-confirm-m1')).toBeEnabled()

    vi.mocked(ipc.echoDeleteMaterial).mockResolvedValueOnce({ ok: true })
    vi.mocked(ipc.echoListMaterials).mockResolvedValueOnce([m2])
    fireEvent.click(screen.getByTestId('echo-material-delete-confirm-m1'))
    await waitFor(() => expect(useEchoStore.getState().materials.map(m => m.id)).toEqual(['m2']))
    expect(ipc.echoDeleteMaterial).toHaveBeenCalledWith('m1')
    expect(ipc.echoDeleteMaterial).toHaveBeenCalledTimes(2)
  })

  it('F36: failed/canceled 从「正在处理」移入「需要处理」并保留原因与重试', () => {
    useEchoStore.setState({
      materials: [
        mkMat({ id: 'q1', status: 'queued', title: '排队中' }),
        mkMat({ id: 't1', status: 'transcribing', title: '转写中' }),
        mkMat({ id: 'f1', status: 'failed', title: '失败项', errorMessage: '模型连接超时' }),
        mkMat({ id: 'c1', status: 'canceled', title: '取消项' }),
        mkMat({ id: 'r1', status: 'ready', title: '就绪项' }),
      ],
    } as never)
    render(<EchoMaterialsPanel />)
    const busySection = screen.getByTestId('echo-materials-busy')
    const needs = screen.getByTestId('echo-materials-needs-attention')
    expect(within(busySection).getByTestId('echo-material-row-q1')).toBeVisible()
    expect(within(busySection).getByTestId('echo-material-row-t1')).toBeVisible()
    expect(within(busySection).queryByTestId('echo-material-row-f1')).toBeNull()
    expect(within(busySection).queryByTestId('echo-material-row-c1')).toBeNull()
    expect(within(needs).getByTestId('echo-material-row-f1')).toBeVisible()
    expect(within(needs).getByTestId('echo-material-row-c1')).toBeVisible()
    expect(within(needs).getByText('模型连接超时')).toBeVisible()
    expect(within(needs).getByTestId('echo-material-retry-f1')).toBeVisible()
  })

  it('F37: 无真实进度时渲染不确定脉冲进度条与排队文案，不出现 w-1/2 假 50%', () => {
    useEchoStore.setState({ materials: [mkMat({ id: 'q1', status: 'queued', progressText: undefined })] } as never)
    render(<EchoMaterialsPanel />)
    const row = screen.getByTestId('echo-material-row-q1')
    expect(row.innerHTML).not.toContain('w-1/2')
    expect(within(row).getByText('排队等待中')).toBeVisible()
    const pb = within(row).getByRole('progressbar')
    expect(pb).not.toHaveAttribute('aria-valuenow', '50')
    expect(pb.querySelector('.animate-pulse')).not.toBeNull()
  })

  it('F38 + F39: base prompt 未保存草稿跨子 Tab 保留并标脏；保存成功显示已保存且清脏，失败显示错误', async () => {
    render(<EchoConfigPanel />)
    fireEvent.click(screen.getByTestId('echo-config-tab-context'))
    fireEvent.click(screen.getByTestId('echo-prompt-row-base'))
    const ta = await screen.findByTestId('echo-base-prompt-textarea')
    fireEvent.change(ta, { target: { value: '我改过的新提示词' } })
    expect(screen.getByTestId('echo-base-prompt-dirty')).toHaveTextContent('未保存更改')

    fireEvent.click(screen.getByTestId('echo-config-tab-skills'))
    fireEvent.click(screen.getByTestId('echo-config-tab-context'))
    const taAfter = await screen.findByTestId('echo-base-prompt-textarea')
    expect((taAfter as HTMLTextAreaElement).value).toBe('我改过的新提示词')
    expect(screen.getByTestId('echo-base-prompt-dirty')).toBeVisible()

    vi.mocked(ipc.echoPromptSaveBase).mockRejectedValueOnce(new Error('磁盘写入失败'))
    fireEvent.click(screen.getByTestId('echo-base-prompt-save'))
    await waitFor(() => expect(screen.getByTestId('echo-base-prompt-error')).toHaveTextContent('磁盘写入失败'))
    expect(screen.getByTestId('echo-base-prompt-dirty')).toBeVisible()

    fireEvent.click(screen.getByTestId('echo-base-prompt-save'))
    await waitFor(() => expect(screen.getByTestId('echo-base-prompt-saved')).toHaveTextContent('✓ 已保存'))
    expect(screen.queryByTestId('echo-base-prompt-dirty')).toBeNull()
  })

  it('F44 + F45: 本地模型未就绪禁保存且不泄露 node 命令，安装就绪后可保存；模型块已删且固定跟随全局', async () => {
    render(<div className="echo-embedded-settings"><EchoSettings section="service" /></div>)
    await waitFor(() => expect(screen.getByTestId('echo-local-status-detail')).toHaveTextContent('本地模型文件不完整'))
    expect(screen.getByTestId('echo-asr-status')).toHaveTextContent('本地离线模型尚未就绪，请先安装本地模型，或选择其他语音识别方式后再保存')
    expect(screen.getByTestId('echo-asr-status').textContent).not.toContain('已为你预选好免费的本地离线转写')
    expect(document.body.textContent).not.toContain('prepare-local-asr.cjs')

    fireEvent.click(screen.getByTestId('echo-asr-choice-local'))
    const saveBtn = screen.getByTestId('echo-asr-save-btn') as HTMLButtonElement
    expect(saveBtn).toBeDisabled()
    expect(screen.getByText('本地模型就绪后才能保存本地转写')).toBeVisible()
    fireEvent.click(saveBtn)
    expect(ipc.echoAsrSettingsSave).not.toHaveBeenCalled()

    vi.mocked((ipc as unknown as { echoLocalAsrPrepare: ReturnType<typeof vi.fn> }).echoLocalAsrPrepare).mockResolvedValueOnce({
      ok: true,
      status: { ready: true, detail: '本地模型已就绪', modelDir: '/m', missing: [], modelName: 'SenseVoice', license: 'l', nativeAddonLoaded: true },
    })
    fireEvent.click(screen.getByTestId('echo-local-asr-install-btn'))
    await waitFor(() => expect(saveBtn).toBeEnabled())
    fireEvent.click(saveBtn)
    await waitFor(() => expect(screen.getByTestId('echo-asr-status')).toHaveTextContent('配置已保存'))

    expect(screen.queryByTestId('echo-model-card')).toBeNull()
    expect(screen.queryByTestId('echo-model-input')).toBeNull()
    expect(document.getElementById('echo-model-list')).toBeNull()
    expect(document.body.textContent).not.toContain('仅保存上方模型选择')
    expect(document.body.textContent).not.toContain('保存语音识别设置（不影响模型选择）')
  })

  it('F44: 本地模型就绪时预选提示保持友好文案', async () => {
    vi.mocked(ipc.echoLocalAsrStatus).mockResolvedValueOnce({ ready: true, detail: '本地模型已就绪', modelDir: '/m', missing: [], modelName: 'SenseVoice', license: 'l', nativeAddonLoaded: true } as never)
    render(<EchoSettings section="service" />)
    await waitFor(() => expect(screen.getByTestId('echo-local-status-detail')).toHaveTextContent('本地模型已就绪'))
    expect(screen.getByTestId('echo-asr-status')).toHaveTextContent('已为你预选好免费的本地离线转写，点「保存」生效')
  })

  it('F45: 历史 followGlobalModel:false 配置在加载时自动归一为跟随全局模型', async () => {
    vi.mocked(ipc.echoSettingsGet).mockResolvedValueOnce({ ...baseSettings, followGlobalModel: false, llmConfigId: 'c1', model: 'old-x' } as never)
    render(<EchoSettings section="service" />)
    await waitFor(() => expect(ipc.echoSettingsSave).toHaveBeenCalledWith({ followGlobalModel: true, llmConfigId: null, model: null }))
    expect(screen.queryByTestId('echo-model-card')).toBeNull()
  })

  it('F48 + F51: 团队权限档位文案去「参考」、补三档说明与沙箱边界，清理反引号与 Unix 独占路径', () => {
    render(<TeamConfigTab />)
    const root = screen.getByTestId('echo-team-config-tab')
    expect(screen.getByText('新成员默认权限档位')).toBeVisible()
    expect(root.textContent).not.toContain('权限档位参考')
    expect(root.textContent).not.toContain('`')
    expect(screen.getByText(/新成员默认权限档位/).parentElement!.textContent).toMatch(/只读/)
    expect(root.textContent).not.toContain('只读检索：只读')
    expect(root.textContent).toContain('只读检索：不可写文件或执行命令')
    expect(root.textContent).toContain('工作区可写')
    expect(root.textContent).toContain('不弹审批')
    expect(screen.getByText('查看沙箱与审批边界说明')).toBeVisible()
    expect(root.textContent).toContain('Echo 专属会话配置目录（CODEX_HOME）')
    const cmdInput = screen.getByTestId('echo-team-codex-cmd-input')
    expect(cmdInput.getAttribute('placeholder')).not.toContain('/usr/local/bin')
    expect(cmdInput.getAttribute('placeholder')).toContain('codex')
  })

  it('F54 + F55: 素材行用波形 SVG 替代音符字符，投放区按钮文案对称且换行左对齐', () => {
    useEchoStore.setState({ materials: [mkMat({ id: 'm1' })] } as never)
    render(<EchoMaterialsPanel />)
    const row = screen.getByTestId('echo-material-row-m1')
    expect(row.textContent).not.toContain('♪')
    expect(row.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
    expect(screen.getByTestId('echo-materials-pick-audio')).toHaveTextContent('选择音频文件')
    expect(screen.getByTestId('echo-materials-mic-btn')).toHaveTextContent('录一段录音')
    expect(screen.getByTestId('echo-materials-fixture')).toHaveTextContent('载入示例会议')
    expect(screen.getByTestId('echo-materials-fixture-cafe')).toHaveTextContent('载入示例咖啡馆')
    const btnGroup = screen.getByTestId('echo-materials-pick-audio').parentElement!
    expect(btnGroup.className).toContain('justify-start')
    expect(btnGroup.className).not.toContain('justify-center')
  })
})

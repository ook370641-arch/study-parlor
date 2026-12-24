import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import type { EchoSkillMeta, EchoSettings } from '@shared/echo'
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

const skill: EchoSkillMeta = { name: 'ingest-recording', title: '录音整理成事件卡', description: '把录音整理为结论与待办', type: 'task', tools: ['get_transcript', 'save_event_card'], enabled: true, overridden: false, callCount: 0, content: '---\nname: ingest-recording\n---\n默认规则' }
const settings: EchoSettings = { followGlobalModel: true, asrProvider: 'openai-compatible', asrBaseUrl: 'https://api.siliconflow.cn/v1', asrModel: 'm', volcMode: 'ark', volcResourceId: 'volc.seedasr.auc', volcAppId: '', disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false }

describe('Echo 配置页（技能 + 上下文与提示词合并在一个标签页）', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    useStore.setState({ briefingTheme: 'newspaper', currentPage: 'echo', settingsTarget: null } as never)
    vi.mocked(ipc.echoWorkspaceInfo).mockResolvedValue({ rootPath: 'C:/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 })
    vi.mocked(ipc.echoListMaterials).mockResolvedValue([])
    vi.mocked(ipc.echoListCards).mockResolvedValue([])
    vi.mocked(ipc.echoListTodos).mockResolvedValue([])
    vi.mocked(ipc.echoListSessions).mockResolvedValue([])
    vi.mocked(ipc.echoSkillsList).mockResolvedValue([skill])
    vi.mocked(ipc.echoPromptGet).mockResolvedValue({
      fullSystem: 'BASE\n\n# 学习者卷宗\n画像:喜欢海德格尔',
      layers: [
        { key: 'base', title: '基础角色与整理规则', content: 'BASE', editable: true, locked: false, sourceLabel: '可编辑' },
        { key: 'profile', title: '学习者卷宗（画像、领域与你的要求）', content: '画像:喜欢海德格尔', editable: false, locked: false, sourceLabel: '全局同步 · 只读' },
        { key: 'skillIndex', title: '技能索引层', content: 'skills', editable: false, locked: false, sourceLabel: '自动生成' },
        { key: 'safety', title: '安全与数据边界', content: 'SAFE', editable: false, locked: true, sourceLabel: '锁定' },
      ],
    })
    vi.mocked(ipc.echoToolsList).mockResolvedValue([{ name: 'get_transcript', label: '读取录音转写', description: 'd', risk: 'read', parameters: {}, enabled: true }])
    vi.mocked(ipc.echoSettingsGet).mockResolvedValue(settings)
    vi.mocked(ipc.echoSettingsSave).mockImplementation(async p => ({ ...settings, ...p }))
  })
  afterEach(() => { cleanup(); useEchoStore.setState({ tab: 'chat' }) })

  it('两个子 Tab 切换；上下文页 Connectors 分组行开关可保存', async () => {
    render(<Echo />)
    fireEvent.click(screen.getByTestId('echo-tab-config'))
    expect(screen.getByTestId('echo-config-panel')).toBeVisible()
    fireEvent.click(screen.getByTestId('echo-domain-switch-notes'))
    await waitFor(() => expect(ipc.echoSettingsSave).toHaveBeenCalledWith(expect.objectContaining({ disabledDomains: ['notes'] })))
    fireEvent.click(screen.getByTestId('echo-tool-switch-get_transcript'))
    await waitFor(() => expect(ipc.echoSettingsSave).toHaveBeenCalledWith(expect.objectContaining({ disabledTools: ['get_transcript'] })))
  })

  it('提示词 4 层行可展开查看卷宗原文，并通过行内链接跳转全局设置卷宗页、再返回 Echo', async () => {
    render(<Echo />)
    fireEvent.click(screen.getByTestId('echo-tab-config'))
    fireEvent.click(screen.getByTestId('echo-prompt-row-profile'))
    await waitFor(() => expect(screen.getByText(/喜欢海德格尔/)).toBeVisible())
    expect(screen.queryByTestId('echo-goto-profile-btn')).not.toBeInTheDocument()
    const btn = screen.getByTestId('echo-profile-goto-btn')
    expect(btn).toHaveTextContent('去 设置 → 卷宗 修改')
    fireEvent.click(btn)
    await waitFor(() => expect(useStore.getState().currentPage).toBe('settings'))
    await waitFor(() => expect(screen.getByTestId('profile-page')).toBeVisible())
    expect(useStore.getState().settingsTarget).toBeNull()

    fireEvent.click(screen.getByTestId('settings-back-button'))
    await waitFor(() => expect(useStore.getState().currentPage).toBe('echo'))
    await waitFor(() => expect(screen.getByTestId('echo-config-panel')).toBeVisible())
  })

  it('技能编辑保存校验失败时显示错误提示而不崩溃', async () => {
    vi.mocked(ipc.echoSkillsSave).mockRejectedValue(new Error('技能引用了不存在的工具：foo'))
    render(<Echo />)
    fireEvent.click(screen.getByTestId('echo-tab-config'))
    fireEvent.click(screen.getByTestId('echo-config-tab-skills'))
    expect(screen.getByTestId('echo-skill-card-ingest-recording')).toBeVisible()
    fireEvent.click(screen.getByTestId('echo-skill-edit-btn'))
    fireEvent.change(screen.getByTestId('echo-skill-textarea'), { target: { value: 'broken' } })
    fireEvent.click(screen.getByTestId('echo-skill-save-btn'))
    await waitFor(() => expect(screen.getByTestId('echo-skill-error')).toHaveTextContent('不存在的工具'))
  })
})

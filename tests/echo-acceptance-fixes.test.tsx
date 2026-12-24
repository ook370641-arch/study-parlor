import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor, act, fireEvent } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined), getState: vi.fn().mockResolvedValue({}),
    echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: '/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
    echoOpenFolder: vi.fn(), echoListMaterials: vi.fn().mockResolvedValue([]), echoPickAndIngestAudio: vi.fn(),
    echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(), echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(),
    echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(),
    echoGetTranscript: vi.fn().mockResolvedValue({ recordingId: 'm-1', title: '测试录音', sourceType: 'audio', provider: 'local', model: 'm', durationSec: 100, createdAt: 'x', segments: [{ index: 1, startSec: 10, endSec: 15, text: '第一句' }, { index: 2, startSec: 754, endSec: 760, text: '周日下午预算五万' }] }),
    echoListCards: vi.fn().mockResolvedValue([]), echoListTodos: vi.fn().mockResolvedValue([]), echoToggleTodo: vi.fn(),
    echoListSessions: vi.fn().mockResolvedValue([]), echoGetSession: vi.fn(), echoCreateSession: vi.fn(), echoRenameSession: vi.fn(),
    echoDeleteSession: vi.fn(), echoSendTurn: vi.fn(), echoSetSessionMaterials: vi.fn(), echoAnswerClarify: vi.fn().mockResolvedValue({ ok: true }),
    echoStopTurn: vi.fn(), echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
    echoSkillsList: vi.fn().mockResolvedValue([]), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn().mockResolvedValue({ layers: [] }), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn().mockResolvedValue([]), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(async (p) => p),
    echoLlmOptions: vi.fn().mockResolvedValue({ options: [] }), llmConfigList: vi.fn().mockResolvedValue({ configs: [], activeId: null }),
    echoAsrSettingsGet: vi.fn().mockResolvedValue({ asrProvider: 'local' }), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    getConfig: vi.fn().mockResolvedValue({}), searchCheckConfig: vi.fn().mockResolvedValue({ ok: true }), llmConfigListModels: vi.fn(), llmConfigSaveModels: vi.fn(),
    getPathForFile: vi.fn(() => ''),
    echoOnTeamEvent: vi.fn(() => () => {}), echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp' }),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp/echo-home', authPresent: false, resolvedCommand: 'codex' }),
    echoTeamSend: vi.fn().mockResolvedValue({ ok: true }), echoTeamStop: vi.fn(), echoTeamApprovalRespond: vi.fn(),
    echoTeamUpsertAgent: vi.fn(), echoTeamDeleteAgent: vi.fn(), echoTeamListArtifacts: vi.fn(), echoTeamReadFile: vi.fn(), echoTeamOpenDir: vi.fn(),
    echoTeamModels: vi.fn().mockResolvedValue({ models: [] }),
    echoLocalSearch: vi.fn().mockResolvedValue({ items: [], indexedFiles: 0 }), echoLocalSearchPreview: vi.fn(), echoLocalSearchReindex: vi.fn(),
  },
}))

import { AgentEditorModal } from '@/components/echo/team/AgentEditorModal'
import { LocalSearchModal } from '@/components/echo/team/LocalSearchModal'
import { TeamConfigTab } from '@/components/echo/team/TeamConfigTab'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { EchoMarkdown } from '@/components/echo/EchoMarkdown'
import { Settings } from '@/pages/Settings'
import type { EchoSkillMeta, TeamRoomItem } from '@shared/echo'

const skill: EchoSkillMeta = {
  name: 'parlor-notes', title: '学习笔记与资料', description: '检索笔记', type: 'context', tools: ['search_parlor_context'],
  enabled: true, overridden: false, callCount: 0, content: '---\nname: parlor-notes\n---\n规则正文',
}

describe('点亮灯火验收修复回归（F01–F19）', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', paintingPlateEnabled: false, settingsTarget: null, settingsReturnTo: null } as never)
    useEchoStore.getState().dispose()
    useEchoStore.setState({ initialized: false, tab: 'chat', materials: [{ id: 'm-1', title: '会议录音', status: 'ready', sourceType: 'pick', provider: 'local' } as never], mountedMaterialId: null, error: null, sessionsMeta: [] })
    useEchoTeamStore.getState().dispose()
    useEchoTeamStore.setState({
      initialized: true, agents: [{ id: 'main-assistant', name: '主助理', isMain: true, avatarId: 'dengdeng' } as never],
      roomItems: [], privateThreads: {}, runningByKey: {}, activeTarget: 'room', draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: {},
      editorOpen: null, localSearchOpen: false, error: null, preview: null,
    })
    vi.mocked(ipc.echoTeamSend).mockResolvedValue({ ok: true })
    vi.mocked(ipc.echoTeamCodexStatus).mockResolvedValue({ installed: true, codexHome: '/tmp/echo-home', authPresent: false, resolvedCommand: 'codex' })
  })
  afterEach(() => cleanup())

  it('F01: Agent 编辑与本机搜索弹窗通过 portal 挂到 document.body，不受侧栏 backdrop-filter 影响', () => {
    const { container: c1 } = render(<div style={{ backdropFilter: 'blur(10px)' }}><AgentEditorModal /></div>)
    expect(c1.querySelector('[data-testid="echo-agent-editor-modal"]')).toBeNull()
    act(() => { useEchoTeamStore.getState().openEditor(null) })
    const modal1 = screen.getByTestId('echo-agent-editor-modal')
    const overlay1 = modal1.parentElement!
    expect(overlay1.parentElement).toBe(document.body)
    cleanup()

    act(() => { useEchoTeamStore.getState().setLocalSearchOpen(true) })
    const { container: c2 } = render(<div style={{ backdropFilter: 'blur(10px)' }}><LocalSearchModal /></div>)
    expect(c2.querySelector('[data-testid="echo-local-search-modal"]')).toBeNull()
    const modal2 = screen.getByTestId('echo-local-search-modal')
    expect(modal2.parentElement!.parentElement).toBe(document.body)
  })

  it('F05/F06: 「聊聊这段」落到主群聊并挂载 chip，不再创建或改写旧会话文件', async () => {
    useEchoTeamStore.setState({ activeTarget: 'agent-write-starter' })
    await useEchoStore.getState().openMaterialChat('m-1')
    expect(useEchoTeamStore.getState().activeTarget).toBe('room')
    expect(useEchoStore.getState().tab).toBe('chat')
    expect(useEchoStore.getState().mountedMaterialId).toBe('m-1')
    expect(ipc.echoCreateSession).not.toHaveBeenCalled()
    expect(ipc.echoSetSessionMaterials).not.toHaveBeenCalled()
    expect(ipc.echoGetSession).not.toHaveBeenCalled()
  })

  it('F02: 「整理成卡」经 Team 可见会话发送指令并传 materialId，不走旧 echoSendTurn，完成后收起 chip', async () => {
    await useEchoStore.getState().organizeMaterial('m-1')
    expect(ipc.echoTeamSend).toHaveBeenCalledTimes(1)
    const arg = vi.mocked(ipc.echoTeamSend).mock.calls[0][0]
    expect(arg.target).toBe('room')
    expect(arg.materialId).toBe('m-1')
    expect(arg.text).toContain('录音整理成事件卡')
    expect(ipc.echoSendTurn).not.toHaveBeenCalled()
    expect(ipc.echoCreateSession).not.toHaveBeenCalled()
    expect(useEchoStore.getState().mountedMaterialId).toBeNull()
  })

  it('F07: 技能「去对话里试用」把提示词写入 Team 主群聊草稿，不新建旧会话', async () => {
    useEchoTeamStore.setState({ activeTarget: 'agent-write-starter' })
    await useEchoStore.getState().useSkillInChat(skill)
    expect(useEchoTeamStore.getState().activeTarget).toBe('room')
    expect(useEchoStore.getState().tab).toBe('chat')
    expect(useEchoTeamStore.getState().draftsByTarget.room).toContain('学习笔记与资料')
    expect(ipc.echoCreateSession).not.toHaveBeenCalled()
  })

  it('F13: 历史引用作为 chip 存储，发送时通过 contextRefs 传给模型而用户气泡 text 保持干净', async () => {
    useEchoTeamStore.getState().setDraft('room', '帮我接着分析')
    useEchoTeamStore.getState().insertQuotedReference('用户：灯火回声暗号')
    expect(useEchoTeamStore.getState().quotedRefsByTarget.room).toEqual(['用户：灯火回声暗号'])
    expect(useEchoTeamStore.getState().draftsByTarget.room).toBe('帮我接着分析')

    await useEchoTeamStore.getState().send()
    expect(ipc.echoTeamSend).toHaveBeenCalledWith(expect.objectContaining({
      text: '帮我接着分析', contextRefs: ['用户：灯火回声暗号'],
    }))
    const arg = vi.mocked(ipc.echoTeamSend).mock.calls[0][0]
    expect(arg.text).not.toContain('reference_from_local_history')
    expect(useEchoTeamStore.getState().quotedRefsByTarget.room).toEqual([])
  })

  it('F09/F10: 澄清/审批块按原时间顺序出现在结果文字之前，且气泡用 Markdown 渲染标题与列表', () => {
    const item: TeamRoomItem = {
      id: 'r-1', seq: 1, createdAt: 1, kind: 'agent', authorId: 'main-assistant', authorName: '主助理',
      text: '审批结果：accept', status: 'done',
      childTurn: {
        id: 't-1', userMessage: '触发审批', startedAt: 1, status: 'done',
        blocks: [
          { kind: 'clarify', id: 'c1', callId: 'call-1', question: '允许运行 ls 吗？', options: [{ label: '本次允许', value: 'accept' }], answered: '本次允许' } as never,
          { kind: 'assistant_text', text: '审批结果：accept\n\n## 后续步骤\n- 第一步核对原话\n- 第二步 @资料专家 汇总' },
        ],
      } as never,
    }
    useEchoTeamStore.setState({ roomItems: [item] })
    render(<EchoTeamRoomMain />)
    const card = screen.getByTestId('echo-team-clarify-card')
    const resultEl = screen.getByText('审批结果：accept')
    expect(card.compareDocumentPosition(resultEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('后续步骤').tagName.toLowerCase()).toBe('h4')
    expect(screen.getByText('第一步核对原话').closest('ul')).toBeTruthy()
  })

  it('F12: 预览 Markdown 组件显式设置标题与列表样式，不依赖缺失的 prose 插件', () => {
    render(<EchoMarkdown content={'# 标题一\n\n- 条目A\n- 条目B'} />)
    expect(screen.getByText('标题一').className).toContain('font-bold')
    expect(screen.getByText('条目A').closest('ul')!.className).toContain('list-disc')
  })

  it('F18: 缺少 auth.json 时 Codex 测试显示警告而非「连接正常」绿勾，成员名与身份标签不重复', async () => {
    useEchoTeamStore.setState({ agents: [{ id: 'main-assistant', name: '主助理', isMain: true, specialty: '统筹', skillNames: [] } as never] })
    useEchoStore.setState({ settings: { teamMaxDelegationsPerTurn: 6, teamDefaultPermissionPreset: 'workspace' } as never })
    render(<TeamConfigTab />)
    screen.getByTestId('echo-team-test-codex').click()
    await waitFor(() => expect(screen.getByTestId('echo-team-test-status').textContent).toContain('缺少登录凭证'))
    expect(screen.getByTestId('echo-team-test-status').textContent).not.toContain('✓ 连接正常')
    expect(screen.getByText('主助理').closest('div')!.textContent).not.toContain('主助理主助理')
  })

  it('F15: Echo 内嵌设置只展示 Echo 与卷宗相关入口，父子分组不再双高亮框，返回按钮文案明确', () => {
    render(<Settings embedded />)
    expect(screen.getByTestId('settings-primary-echo')).toBeTruthy()
    expect(screen.getByTestId('settings-primary-profile')).toBeTruthy()
    expect(screen.queryByTestId('settings-primary-general')).toBeNull()
    expect(screen.queryByTestId('settings-primary-extension')).toBeNull()
    expect(screen.getByTestId('settings-primary-echo').className).toContain('border-transparent')
    expect(screen.getByTestId('settings-echo-sub-service').className).not.toContain('border-transparent')
    expect(screen.getByTestId('settings-back-button').textContent).toBe('‹ 返回 Echo')
  })



  it('F14: 来源抽屉优先高亮包含原话时间戳的那一整段转写（而非下一段）', async () => {
    await useEchoStore.getState().openTranscriptSource('m-1', 12) // segment1 10~15s 覆盖 12s
    expect(useEchoStore.getState().sourceDrawer?.highlightIndex).toBe(0)
    await useEchoStore.getState().openTranscriptSource('m-1', 756)
    expect(useEchoStore.getState().sourceDrawer?.highlightIndex).toBe(1) // 第二段 754~760s 覆盖
  })

  it('补充：composer 下拉菜单点击外部或按 Escape 自动收起，不长期遮挡输入框', () => {
    useEchoTeamStore.setState({ agents: [{ id: 'main-assistant', name: '主助理', isMain: true } as never, { id: 'agent-a', name: '资料专家' } as never] })
    render(<EchoTeamRoomMain />)
    fireEvent.click(screen.getByTestId('echo-team-mention-btn'))
    expect(screen.getByTestId('echo-team-mention-menu')).toBeTruthy()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByTestId('echo-team-mention-menu')).toBeNull()

    fireEvent.click(screen.getByTestId('echo-team-mount-material-btn'))
    expect(document.querySelector('[data-echo-composer-popover]')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.querySelector('[data-echo-composer-popover]')).toBeNull()
  })

  it('F19: Echo dispose / 离开页面不会把主标签重置回对话，重进保持原标签与成员目标', () => {
    useEchoStore.getState().setTab('config')
    useEchoTeamStore.setState({ activeTarget: 'agent-write-starter' })
    useEchoStore.getState().dispose()
    expect(useEchoStore.getState().tab).toBe('config')
    expect(useEchoTeamStore.getState().activeTarget).toBe('agent-write-starter')
  })
})

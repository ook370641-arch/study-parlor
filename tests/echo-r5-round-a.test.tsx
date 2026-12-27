import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { Echo } from '@/pages/Echo'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined), getState: vi.fn().mockResolvedValue({}),
    echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: '/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
    echoOpenFolder: vi.fn(), echoListMaterials: vi.fn().mockResolvedValue([]), echoPickAndIngestAudio: vi.fn(),
    echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(), echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(),
    echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(), echoGetTranscript: vi.fn().mockResolvedValue(null),
    echoListCards: vi.fn().mockResolvedValue([]), echoListTodos: vi.fn().mockResolvedValue([]), echoToggleTodo: vi.fn(),
    echoListSessions: vi.fn().mockResolvedValue([]), echoGetSession: vi.fn(),
    echoCreateSession: vi.fn(), echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(), echoSendTurn: vi.fn(), echoAnswerClarify: vi.fn(),
    echoStopTurn: vi.fn(), echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
    echoSetSessionMaterials: vi.fn().mockResolvedValue({ materialIds: [] }),
    echoSkillsList: vi.fn().mockResolvedValue([]), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn().mockResolvedValue({ fullSystem: '', layers: [] }), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn().mockResolvedValue([]), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn().mockResolvedValue({ options: [] }),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    llmConfigList: vi.fn().mockResolvedValue({ configs: [], activeId: '' }), llmConfigListModels: vi.fn(), llmConfigSaveModels: vi.fn(),
    getConfig: vi.fn(), searchCheckConfig: vi.fn(), getPathForFile: vi.fn(),
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp' }),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true, resolvedCommand: 'codex' }),
    echoTeamUpsertAgent: vi.fn(), echoTeamDeleteAgent: vi.fn(), echoTeamSend: vi.fn().mockResolvedValue({ ok: true }), echoTeamStop: vi.fn(),
    echoTeamApprovalRespond: vi.fn(), echoTeamListArtifacts: vi.fn().mockResolvedValue([]), echoTeamReadFile: vi.fn().mockResolvedValue({ content: '' }),
    echoTeamOpenDir: vi.fn(), echoTeamModels: vi.fn().mockResolvedValue({ models: [] }),
    echoLocalSearch: vi.fn().mockResolvedValue({ items: [], indexedFiles: 0 }), echoLocalSearchPreview: vi.fn(),
    echoBriefingDiff: vi.fn().mockResolvedValue({ items: [], truncated: false }),
    echoMountMaterial: vi.fn(),
  },
}))

vi.mock('@/pages/Settings', () => ({ Settings: () => <div data-testid="mock-echo-settings" /> }))
vi.mock('@/components/echo/EchoMaterialsPanel', () => ({ EchoMaterialsPanel: () => <div data-testid="mock-materials-panel" /> }))
vi.mock('@/components/echo/EchoConfigPanel', () => ({ EchoConfigPanel: () => <div data-testid="mock-config-panel" /> }))
vi.mock('@/components/echo/team/EchoTeamSidebar', () => ({ EchoTeamSidebar: () => <div data-testid="mock-team-sidebar" /> }))

const mainAgent = { id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' }
const memberAgent = { id: 'agent-x', name: '成员X', avatarId: 'yier', specialty: '专长', isMain: false, harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' }
const mat1 = { id: 'm-1', title: '录音一', status: 'ready', sourceType: 'audio', provider: 'local' } as never
const mat2 = { id: 'm-2', title: '录音二', status: 'ready', sourceType: 'audio', provider: 'local' } as never
const originalGoto = useStore.getState().goto

describe('Round-5 Worker A：P2 透明度类 / P3 设置态左轨高亮 / P10 引用去重 / P11 分目标挂载隔离 / P16 气泡贴合宽度', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    localStorage.clear()
    useEchoTeamStore.setState({ activeTarget: 'room' } as never)
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', writingUIFontSize: 'base', goto: originalGoto } as never)
    useEchoStore.setState({
      initialized: true, tab: 'chat', session: null, sessionsMeta: [], streaming: false,
      materials: [mat1, mat2], mountedMaterialId: null, mountedMaterialTitle: '', mountedByTarget: {},
      error: null, sourceDrawer: null,
    } as never)
    useEchoTeamStore.setState({
      initialized: true, agents: [mainAgent, memberAgent], roomItems: [], privateThreads: {}, runningByKey: {},
      activeTarget: 'room', draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: {}, error: null,
      sidePanelOpen: false, sideTabsByTarget: {},
    } as never)
  })

  afterEach(() => {
    cleanup()
    useEchoTeamStore.setState({ activeTarget: 'room' } as never)
    useEchoStore.setState({ mountedByTarget: {}, mountedMaterialId: null, mountedMaterialTitle: '' } as never)
  })

  describe('P2 Echo.tsx 合法 Tailwind 透明度类', () => {
    it('学术主题非激活标签 hover 使用 bracket 透明度而不是 hover:bg-white/8', () => {
      useEchoStore.setState({ tab: 'chat' } as never)
      render(<Echo />)
      const inactive = screen.getByTestId('echo-tab-config')
      expect(inactive.className).toContain('hover:bg-white/[0.08]')
      expect(inactive.className).not.toContain('hover:bg-white/8 ')
      expect(inactive.className.split(/\s+/)).not.toContain('hover:bg-white/8')
    })
  })

  describe('P3 嵌入设置打开时左轨高亮归属设置入口', () => {
    it('学术主题：设置打开时当前 tab 不亮、底部设置按钮亮（bg-ember/20 + 文字色）', () => {
      useEchoStore.setState({ tab: 'config' } as never)
      useStore.setState({ briefingTheme: 'academic', currentPage: 'settings' } as never)
      render(<Echo />)
      expect(screen.getByTestId('mock-echo-settings')).toBeTruthy()
      for (const id of ['echo-tab-chat', 'echo-tab-materials', 'echo-tab-config']) {
        const cls = screen.getByTestId(id).className
        expect(cls).not.toContain('bg-ember/20')
        expect(cls).not.toContain('font-semibold')
      }
      const btn = screen.getByTestId('echo-bottom-settings-btn')
      expect(btn.className).toContain('bg-ember/20')
      expect(btn.className).toContain('text-[#f2a487]')
      expect(btn.className).toContain('font-semibold')
      expect(btn.className).not.toContain('bg-transparent')
      expect(btn.getAttribute('title')).toBe('设置（模型与语音识别）')
      expect(btn.getAttribute('aria-label')).toBe('设置')
    })

    it('报纸主题：设置打开时 tab 不亮 bg-white、底部设置按钮亮白底', () => {
      useEchoStore.setState({ tab: 'chat' } as never)
      useStore.setState({ briefingTheme: 'newspaper', currentPage: 'settings' } as never)
      render(<Echo />)
      for (const id of ['echo-tab-chat', 'echo-tab-materials', 'echo-tab-config']) {
        const cls = screen.getByTestId(id).className.split(/\s+/)
        expect(cls).not.toContain('bg-white')
        expect(cls).not.toContain('font-semibold')
      }
      const btn = screen.getByTestId('echo-bottom-settings-btn')
      expect(btn.className).toContain('bg-white')
      expect(btn.className).toContain('shadow-sm')
      expect(btn.className).toContain('font-semibold')
      expect(btn.className).not.toContain('bg-transparent')
    })

    it('设置打开时点击标签仍设置 tab 并 goto("echo") 退出设置', () => {
      const gotoMock = vi.fn().mockResolvedValue(undefined)
      useEchoStore.setState({ tab: 'chat' } as never)
      useStore.setState({ currentPage: 'settings', goto: gotoMock } as never)
      render(<Echo />)
      fireEvent.click(screen.getByTestId('echo-tab-config'))
      expect(useEchoStore.getState().tab).toBe('config')
      expect(gotoMock).toHaveBeenCalledWith('echo')
    })
  })

  describe('P10 insertQuotedReference 按目标去重', () => {
    it('同一 target 相同引用只保留一条，不同 target 各自保留，空白引用忽略', () => {
      const team = useEchoTeamStore.getState()
      team.insertQuotedReference('  灯火回声  ')
      team.insertQuotedReference('灯火回声')
      team.insertQuotedReference('   ')
      team.insertQuotedReference('第二条引用')
      expect(useEchoTeamStore.getState().quotedRefsByTarget.room).toEqual(['灯火回声', '第二条引用'])

      useEchoTeamStore.getState().selectTarget('agent-x')
      useEchoTeamStore.getState().insertQuotedReference('灯火回声')
      useEchoTeamStore.getState().insertQuotedReference('灯火回声')
      expect(useEchoTeamStore.getState().quotedRefsByTarget['agent-x']).toEqual(['灯火回声'])
      expect(useEchoTeamStore.getState().quotedRefsByTarget.room).toEqual(['灯火回声', '第二条引用'])
    })
  })

  describe('P11 素材挂载按 Team activeTarget 隔离', () => {
    it('room 与成员私聊各自挂载互串不污染，切回恢复各自 chip 与标题', () => {
      useEchoTeamStore.getState().selectTarget('room')
      useEchoStore.getState().mountMaterial('m-1')
      expect(useEchoStore.getState().mountedMaterialId).toBe('m-1')
      expect(useEchoStore.getState().mountedMaterialTitle).toBe('录音一')

      useEchoTeamStore.getState().selectTarget('agent-x')
      expect(useEchoStore.getState().mountedMaterialId).toBeNull()
      expect(useEchoStore.getState().mountedMaterialTitle).toBe('')

      useEchoStore.getState().mountMaterial('m-2')
      expect(useEchoStore.getState().mountedMaterialId).toBe('m-2')
      expect(useEchoStore.getState().mountedMaterialTitle).toBe('录音二')

      useEchoTeamStore.getState().selectTarget('room')
      expect(useEchoStore.getState().mountedMaterialId).toBe('m-1')
      expect(useEchoStore.getState().mountedMaterialTitle).toBe('录音一')

      useEchoTeamStore.getState().selectTarget('agent-x')
      expect(useEchoStore.getState().mountedMaterialId).toBe('m-2')
    })

    it('私聊 unmountMaterial 只清私聊挂载，room 挂载保留；openMaterialChat 写入 room 映射', async () => {
      useEchoTeamStore.getState().selectTarget('room')
      useEchoStore.getState().mountMaterial('m-1')
      useEchoTeamStore.getState().selectTarget('agent-x')
      useEchoStore.getState().mountMaterial('m-2')
      useEchoStore.getState().unmountMaterial()
      expect(useEchoStore.getState().mountedMaterialId).toBeNull()

      useEchoTeamStore.getState().selectTarget('room')
      expect(useEchoStore.getState().mountedMaterialId).toBe('m-1')

      useEchoTeamStore.getState().selectTarget('agent-x')
      await useEchoStore.getState().openMaterialChat('m-2')
      expect(useEchoTeamStore.getState().activeTarget).toBe('room')
      expect(useEchoStore.getState().tab).toBe('chat')
      expect(useEchoStore.getState().mountedMaterialId).toBe('m-2')
      expect(useEchoStore.getState().mountedByTarget.room).toBe('m-2')

      useEchoStore.getState().unmountMaterial()
      expect(useEchoStore.getState().mountedMaterialId).toBeNull()
      useEchoTeamStore.getState().selectTarget('agent-x')
      useEchoTeamStore.getState().selectTarget('room')
      expect(useEchoStore.getState().mountedMaterialId).toBeNull()
    })
  })

  describe('P16 助手气泡 shrink-to-fit 不拉伸满列宽', () => {
    it('主群短文本助手气泡含 self-start 与 w-fit、无 w-full/flex-1，max-w-[86%] 保留且 testid 不变', () => {
      useEchoTeamStore.setState({
        activeTarget: 'room',
        roomItems: [{ id: 'r-short', seq: 1, createdAt: 100, kind: 'agent', authorId: 'main-assistant', authorName: '主助理', text: '收到，九个字。', status: 'done' } as never],
      } as never)
      render(<EchoTeamRoomMain />)
      const bubble = screen.getByTestId('echo-agent-bubble')
      expect(bubble.className.split(/\s+/)).toEqual(expect.arrayContaining(['self-start', 'w-fit', 'max-w-[86%]']))
      expect(bubble.className.split(/\s+/)).not.toContain('w-full')
      expect(bubble.className.split(/\s+/)).not.toContain('flex-1')
    })

    it('成员私聊助手气泡同样 shrink-to-fit', () => {
      useEchoTeamStore.setState({
        activeTarget: 'agent-x',
        privateThreads: { 'agent-x': { turns: [{ id: 'pt-1', userMessage: '在吗', startedAt: 1, status: 'done', blocks: [{ kind: 'assistant_text', id: 'b1', text: '在的' }] }] } as never },
      } as never)
      render(<EchoTeamRoomMain />)
      const bubble = screen.getByTestId('echo-agent-bubble')
      expect(bubble.className.split(/\s+/)).toEqual(expect.arrayContaining(['self-start', 'w-fit', 'max-w-[86%]']))
      expect(bubble.className.split(/\s+/)).not.toContain('w-full')
    })
  })
})

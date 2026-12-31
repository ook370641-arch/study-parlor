import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import type { EchoAgentProfile, EchoTeamThreadView, RecordingMaterial } from '@shared/echo'

const ipcMock = vi.hoisted(() => ({
  getState: vi.fn().mockResolvedValue({}),
  patchState: vi.fn().mockResolvedValue(undefined),
  echoGetTranscript: vi.fn().mockResolvedValue(null),
  echoSettingsSave: vi.fn(async (patch: Record<string, unknown>) => ({ ...patch })),
  echoTeamListWorkspace: vi.fn().mockResolvedValue([]),
  echoTeamReadFile: vi.fn().mockResolvedValue({ content: '' }),
  echoTeamOpenDir: vi.fn().mockResolvedValue(undefined),
  echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: '/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
  echoListMaterials: vi.fn().mockResolvedValue([]), echoPickAndIngestAudio: vi.fn(),
  echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(), echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(),
  echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(),
  echoListCards: vi.fn().mockResolvedValue([]), echoListTodos: vi.fn().mockResolvedValue([]), echoToggleTodo: vi.fn(),
  echoListSessions: vi.fn().mockResolvedValue([]), echoGetSession: vi.fn(),
  echoCreateSession: vi.fn(), echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(), echoSendTurn: vi.fn(), echoAnswerClarify: vi.fn(),
  echoStopTurn: vi.fn(), echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
  echoSetSessionMaterials: vi.fn().mockResolvedValue({ materialIds: [] }),
  echoSkillsList: vi.fn().mockResolvedValue([]), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
  echoPromptGet: vi.fn().mockResolvedValue({ fullSystem: '', layers: [] }), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
  echoToolsList: vi.fn().mockResolvedValue([]), echoSettingsGet: vi.fn(), echoLlmOptions: vi.fn().mockResolvedValue({ options: [] }),
  echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
  llmConfigList: vi.fn().mockResolvedValue({ configs: [], activeId: '' }), getPathForFile: vi.fn(),
  echoOnTeamEvent: vi.fn(() => () => {}),
  echoTeamSnapshot: vi.fn().mockResolvedValue({
    agents: [], roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp',
  }),
  echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true, resolvedCommand: 'codex' }),
  echoTeamUpsertAgent: vi.fn(), echoTeamDeleteAgent: vi.fn(), echoTeamSend: vi.fn(), echoTeamStop: vi.fn(),
  echoTeamApprovalRespond: vi.fn(), echoTeamListArtifacts: vi.fn().mockResolvedValue([]), echoTeamModels: vi.fn(),
  echoLocalSearch: vi.fn(), echoLocalSearchPreview: vi.fn(),
  echoBriefingDiff: vi.fn().mockResolvedValue({ items: [], truncated: false }),
  echoBriefingEntrySync: vi.fn().mockResolvedValue(undefined), echoMountMaterial: vi.fn(),
}))
vi.mock('@/lib/ipc', () => ({ ipc: ipcMock }))
vi.mock('@/components/article-assistant/BrowserPanel', () => ({
  BrowserPanel: () => <div data-testid="browser-panel" />,
}))
vi.mock('@/pages/Settings', () => ({ Settings: () => <div data-testid="mock-embedded-settings" /> }))
vi.mock('@/components/echo/EchoConfigPanel', () => ({ EchoConfigPanel: () => <div data-testid="mock-config-panel" /> }))

import { Echo } from '@/pages/Echo'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { createEchoSideTabSet } from '@/lib/echo-side-tabs'
import { EchoSidePanel, clampEchoSidePanelWidth } from '@/components/echo/team/EchoSidePanel'

const mainAgent = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true,
  harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace',
  createdAt: '1', updatedAt: '1',
} as EchoAgentProfile
const libAgent = { ...mainAgent, id: 'agent-lib', name: '资料专家', avatarId: 'yier', isMain: false } as EchoAgentProfile

function thread(id: string, agentId: string, scope: 'room' | 'private', items: Array<{ id: string; text: string; status: 'pending' | 'in_progress' | 'completed' }>, updatedAt: string): EchoTeamThreadView {
  return { id, agentId, scope, title: id, turns: [], updatedAt, plan: { items, updatedAt: Date.parse(updatedAt) } }
}

function seed(open = true) {
  useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
  useEchoStore.setState({
    tab: 'chat', materials: [], settings: { briefingDailyTriggerEnabled: true, recordingEventTriggerEnabled: true } as never,
  } as never)
  useEchoTeamStore.setState({
    initialized: true, agents: [mainAgent, libAgent], roomItems: [], activeTarget: 'room',
    privateThreads: {}, sidePanelOpen: open, sideTabsByTarget: {},
  } as never)
}

describe('方案 A 精工标签栏（D42）', () => {
  beforeEach(() => {
    cleanup()
    localStorage.clear()
    seed()
  })
  afterEach(() => cleanup())

  it('默认宽 380、clamp 收敛到 300–880，双击拖拽条恢复 380 并持久化', () => {
    expect(clampEchoSidePanelWidth(100)).toBe(300)
    expect(clampEchoSidePanelWidth(900)).toBe(880)
    expect(clampEchoSidePanelWidth(NaN)).toBe(380)
    render(<EchoSidePanel />)
    const aside = screen.getByTestId('echo-side-panel')
    expect(aside.style.width).toBe('380px')
    expect(aside.style.flexBasis).toBe('380px')

    const handle = screen.getByTestId('echo-side-resize-handle')
    expect(handle.getAttribute('role')).toBe('separator')
    fireEvent.pointerDown(handle, { clientX: 400, pointerId: 1 })
    fireEvent.pointerMove(window, { clientX: 200, pointerId: 1 })
    fireEvent.pointerUp(window, { pointerId: 1 })
    expect(Number(aside.style.width.replace('px', ''))).toBeGreaterThan(380)

    fireEvent.doubleClick(handle)
    expect(aside.style.width).toBe('380px')
    expect(localStorage.getItem('studyparlor.echo.sidePanelWidth')).toBe('380')
  })

  it('顶栏 DOM 顺序：标签滚动容器 → + 紧跟 → flex-1 spacer → 最右收起钮，无 paddingRight 56', () => {
    useEchoTeamStore.setState({
      sideTabsByTarget: { room: { ...createEchoSideTabSet(), activeKey: 'special:events', tabs: [...createEchoSideTabSet().tabs, { key: 'special:events', kind: 'events', title: '录音与事件' }] } },
    } as never)
    render(<EchoSidePanel />)
    const panel = screen.getByTestId('echo-side-panel')
    expect(panel.className).toContain('font-sans')
    expect(panel.style.fontFamily).toContain('Source Han Sans SC')
    expect(panel.style.getPropertyValue('--echo-font-scale')).toBe('1')

    const plus = screen.getByTestId('echo-side-panel-new-tab')
    const header = plus.parentElement as HTMLElement
    expect(header.style.height).toBe('48px')
    expect(header.style.paddingRight).not.toBe('56px')
    expect(plus.className.split(/\s+/)).not.toContain('ml-auto')
    const strip = screen.getByRole('tablist', { name: '聊天标签' })
    expect(plus.previousElementSibling).toBe(strip)

    const spacer = plus.nextElementSibling as HTMLElement
    expect(spacer.className.split(/\s+/)).toContain('flex-1')

    const collapse = screen.getByTestId('echo-side-panel-toggle')
    expect(collapse.getAttribute('aria-label')).toBe('收起侧栏')
    expect(panel.contains(collapse)).toBe(true)
    expect(spacer.nextElementSibling === collapse || spacer.nextElementSibling?.nextElementSibling === collapse).toBe(true)
    expect(header.lastElementChild).toBe(collapse)
  })

  it('打开态页面只有一个 echo-side-panel-toggle 且在面板内，收起后变为展开浮钮且仍唯一', async () => {
    render(<Echo />)
    const panel = await screen.findByTestId('echo-side-panel')
    const togglesOpen = await screen.findAllByTestId('echo-side-panel-toggle')
    expect(togglesOpen).toHaveLength(1)
    expect(panel.contains(togglesOpen[0])).toBe(true)
    expect(togglesOpen[0].getAttribute('aria-label')).toBe('收起侧栏')

    fireEvent.click(togglesOpen[0])
    expect(useEchoTeamStore.getState().sidePanelOpen).toBe(false)
    expect(screen.queryByTestId('echo-side-panel')).toBeNull()
    const togglesClosed = screen.getAllByTestId('echo-side-panel-toggle')
    expect(togglesClosed).toHaveLength(1)
    expect(togglesClosed[0].getAttribute('aria-label')).toBe('展开侧栏')
    expect(togglesClosed[0].parentElement).toBe(document.body)

    fireEvent.click(togglesClosed[0])
    expect(useEchoTeamStore.getState().sidePanelOpen).toBe(true)
    expect(screen.getAllByTestId('echo-side-panel-toggle')).toHaveLength(1)
    expect((await screen.findByTestId('echo-side-panel')).contains(await screen.findByTestId('echo-side-panel-toggle'))).toBe(true)
  })

  it('空态主标题文案不变、无 calc 字体缩放，两个快捷按钮分别打开录音与事件和工作区标签', () => {
    render(<EchoSidePanel />)
    const view = screen.getByTestId('echo-side-session-tasks')
    const title = Array.from(view.querySelectorAll('*')).find(el => el.textContent === '当前会话暂无任务与事项' && el.children.length === 0) as HTMLElement
    expect(title).toBeTruthy()
    expect(title.style.fontSize).not.toContain('var(--echo-font-scale')
    expect(view.innerHTML).not.toContain('calc(12px * var(--echo-font-scale')

    fireEvent.click(screen.getByTestId('echo-side-empty-open-events'))
    let ts = useEchoTeamStore.getState().sideTabsByTarget.room!
    expect(ts.tabs.some(t => t.kind === 'events')).toBe(true)
    expect(ts.tabs.find(t => t.key === ts.activeKey)?.kind).toBe('events')

    fireEvent.click(screen.getByTestId('echo-side-tab-home'))
    fireEvent.click(screen.getByTestId('echo-side-empty-open-workspace'))
    ts = useEchoTeamStore.getState().sideTabsByTarget.room!
    expect(ts.tabs.some(t => t.kind === 'workspace')).toBe(true)
    expect(ts.tabs.find(t => t.key === ts.activeKey)?.kind).toBe('workspace')
  })

  it('任务首页保持 delegation 在前原顺序、显示负责人名与来源胶囊、计数文本契约不变', () => {
    useEchoTeamStore.setState({
      roomItems: [
        { id: 'd1', seq: 1, createdAt: 20, kind: 'delegation', authorId: 'main-assistant', authorName: '主助理', targetAgentId: 'agent-lib', targetAgentName: '资料专家', task: '委派核对原话', text: '', status: 'running' } as never,
      ],
      privateThreads: {
        r1: thread('r1', 'main-assistant', 'room', [
          { id: 'p1', text: '计划第一步', status: 'pending' },
          { id: 'p2', text: '计划第二步', status: 'completed' },
        ], '2026-12-30T10:00:00Z'),
      },
    } as never)
    render(<EchoSidePanel />)
    const items = Array.from(document.querySelectorAll('[data-testid^="echo-side-task-item-"]'))
    expect(items.map(el => el.getAttribute('data-testid'))).toEqual([
      'echo-side-task-item-dlg-d1', 'echo-side-task-item-p1', 'echo-side-task-item-p2',
    ])
    expect(screen.getByTestId('echo-side-task-count').textContent).toContain('1/3')
    const owner = screen.getByTestId('echo-side-task-owner-dlg-d1')
    expect(owner.textContent).toContain('资料专家')
    expect(items[0].textContent).toContain('委派')
    expect(items[1].textContent).toContain('计划')
    expect((items[1].querySelector('[data-task-title="1"]') as HTMLElement).style.fontSize).not.toContain('--echo-font-scale')
  })

  it('标签文字完整不截断（无压缩 minWidth/maxWidth 上限），激活标签与面板底色一致', () => {
    useEchoTeamStore.setState({
      sideTabsByTarget: {
        room: {
          activeKey: 'special:events',
          tabs: [
            { key: 'home', kind: 'home', title: '任务与事项', pinned: true },
            { key: 'special:events', kind: 'events', title: '录音与事件' },
            { key: 'special:workspace', kind: 'workspace', title: '工作区' },
          ],
        },
      },
    } as never)
    render(<EchoSidePanel />)
    for (const key of ['home', 'special:events', 'special:workspace']) {
      const btn = screen.getByTestId(`echo-side-tab-${key}`)
      const wrap = btn.parentElement as HTMLElement
      expect(wrap.style.flexShrink === '0' || wrap.style.flex.startsWith('0 0')).toBe(true)
      expect(wrap.style.maxWidth === '' || wrap.style.maxWidth === 'none').toBe(true)
    }
    const activeWrap = screen.getByTestId('echo-side-tab-special:events').parentElement as HTMLElement
    const surface = screen.getByTestId('echo-side-panel-surface')
    expect(activeWrap.style.background.replace(/\s/g, '')).toBe(surface.style.backgroundColor.replace(/\s/g, ''))
  })
})

describe('方案 A 录音与事件页样式升级', () => {
  beforeEach(() => {
    cleanup()
    localStorage.clear()
    seed()
  })
  afterEach(() => cleanup())

  it('保留录音行 testid 与开关 role=switch，状态胶囊为 rounded-full', () => {
    const mats = [
      { id: 'm1', title: '讨论录音', fileName: 'a.m4a', format: 'm4a', sizeBytes: 10, durationSec: 125, sourceType: 'pick', status: 'transcribing', progressText: '62%', provider: 'local', model: 'm', tags: [], cardIds: [], createdAt: '2026-12-30T10:00:00Z' },
      { id: 'm2', title: '复盘录音', fileName: 'b.m4a', format: 'm4a', sizeBytes: 10, durationSec: 65, sourceType: 'pick', status: 'ready', provider: 'local', model: 'm', tags: [], cardIds: [], createdAt: '2026-12-29T10:00:00Z' },
    ] as RecordingMaterial[]
    useEchoStore.setState({ materials: mats } as never)
    useEchoTeamStore.setState({
      sideTabsByTarget: { room: { activeKey: 'special:events', tabs: [...createEchoSideTabSet().tabs, { key: 'special:events', kind: 'events', title: '录音与事件' }] } },
    } as never)
    render(<EchoSidePanel />)
    expect(screen.getByTestId('echo-recordings-events-view')).toBeTruthy()
    expect(screen.getByTestId('echo-events-material-m1').textContent).toContain('转写中')
    const statusPill = Array.from(screen.getByTestId('echo-events-material-m2').querySelectorAll('span')).pop() as HTMLElement
    expect(statusPill.className).toContain('rounded-full')
    expect(screen.getByTestId('echo-event-source-briefing-switch').getAttribute('role')).toBe('switch')
    expect(screen.getByTestId('echo-event-source-recording-switch').getAttribute('aria-checked')).toBe('true')
  })
})

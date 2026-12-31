import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { EchoAgentProfile, EchoTeamThreadView, RecordingMaterial } from '@shared/echo'
import { listWorkspaceTree, resolveReadableFilePath } from '@electron/lib/echo/team/workspace-tree'

const ipcMock = vi.hoisted(() => ({
  getState: vi.fn().mockResolvedValue({}),
  patchState: vi.fn().mockResolvedValue(undefined),
  echoGetTranscript: vi.fn().mockResolvedValue(null),
  echoSettingsSave: vi.fn(async (patch: Record<string, unknown>) => ({ ...patch })),
  echoTeamListWorkspace: vi.fn().mockResolvedValue([]) as undefined | ReturnType<typeof vi.fn>,
  echoTeamReadFile: vi.fn().mockResolvedValue({ content: '' }),
  echoTeamOpenDir: vi.fn().mockResolvedValue(undefined),
  echoListCards: vi.fn().mockResolvedValue([]),
  echoListTodos: vi.fn().mockResolvedValue([]),
  echoToggleTodo: vi.fn(),
}))
vi.mock('@/lib/ipc', () => ({ ipc: ipcMock }))

vi.mock('@/components/article-assistant/BrowserPanel', () => ({
  BrowserPanel: () => <div data-testid="browser-panel" />,
}))

import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { createEchoSideTabSet } from '@/lib/echo-side-tabs'
import { EchoSidePanel } from '@/components/echo/team/EchoSidePanel'

const mainAgent = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true,
  harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace',
  createdAt: '1', updatedAt: '1',
} as EchoAgentProfile
const libAgent = {
  ...mainAgent, id: 'agent-lib', name: '资料专家', avatarId: 'yier', isMain: false,
} as EchoAgentProfile

function thread(id: string, agentId: string, scope: 'room' | 'private', items: Array<{ id: string; text: string; status: 'pending' | 'in_progress' | 'completed' }>, updatedAt: string): EchoTeamThreadView {
  return { id, agentId, scope, title: id, turns: [], updatedAt, plan: { items, updatedAt: Date.parse(updatedAt) } }
}

function material(partial: Partial<RecordingMaterial>): RecordingMaterial {
  return {
    id: 'm-1', title: '录音一', fileName: 'a.m4a', format: 'm4a', sizeBytes: 1024, durationSec: 125,
    sourceType: 'pick', status: 'ready', provider: 'local', model: 'm', tags: [], cardIds: [],
    createdAt: '2026-12-28T10:00:00.000Z', ...partial,
  } as RecordingMaterial
}

function seedTeam(overrides: Record<string, unknown> = {}) {
  const { materials, settings, ...teamOverrides } = overrides
  useStore.setState({ briefingTheme: 'academic' } as never)
  useEchoStore.setState({
    settings: (settings || { briefingDailyTriggerEnabled: true, recordingEventTriggerEnabled: false }) as never,
    materials: (materials || []) as never,
    cards: [], todos: [],
    mountedMaterialId: null,
  } as never)
  ipcMock.echoListCards.mockImplementation(async () => useEchoStore.getState().cards)
  ipcMock.echoListTodos.mockImplementation(async () => useEchoStore.getState().todos)
  useEchoTeamStore.setState({
    initialized: true, agents: [mainAgent, libAgent], roomItems: [], activeTarget: 'room',
    privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {},
    sidePanelOpen: true, sideTabsByTarget: {},
    ...teamOverrides,
  } as never)
}

describe('Echo 右栏工具第一期重构', () => {
  beforeEach(() => {
    cleanup()
    localStorage.clear()
    vi.clearAllMocks()
    ipcMock.echoTeamListWorkspace = vi.fn().mockResolvedValue([])
    ipcMock.echoTeamReadFile.mockResolvedValue({ content: '' })
    ipcMock.echoSettingsSave.mockImplementation(async (patch: Record<string, unknown>) => ({ ...(useEchoStore.getState().settings || {}), ...patch }))
    seedTeam()
  })
  afterEach(() => cleanup())

  it('首页固定标签显示「任务与事项」，内容只含整理事件卡与待办、不含 thread.plan 或委派计划，无旧分组与三卡', () => {
    expect(createEchoSideTabSet().tabs[0]).toMatchObject({ kind: 'home', title: '任务与事项', pinned: true })
    seedTeam({
      sideTabsByTarget: { room: { tabs: [{ key: 'home', kind: 'home', title: '概览', pinned: true }], activeKey: 'home' } },
      privateThreads: {
        r1: thread('r1', 'agent-lib', 'room', [{ id: 't1', text: '核对引文出处', status: 'in_progress' }], '2026-12-30T10:00:00Z'),
        p1: thread('p1', 'agent-lib', 'private', [{ id: 'tp', text: '私聊秘密任务', status: 'pending' }], '2026-12-30T11:00:00Z'),
      },
    })
    useEchoStore.setState({
      cards: [{ id: 'c1', title: '整理卡：用户访谈分歧', summary: '概要', category: 'event', createdAt: '2026-12-30T10:00:00Z', topics: [{ title: '话题甲', status: 'in_progress' }] }] as never,
      todos: [{ id: 'td1', text: '周五前交预算表', done: false, created_at: '2026-12-30T10:00:00Z' }] as never,
    })
    render(<EchoSidePanel />)
    const homeTab = screen.getByTestId('echo-side-tab-home')
    expect(homeTab.textContent).toContain('任务与事项')
    expect(homeTab.getAttribute('title')).toBe('任务与事项')
    expect((homeTab.parentElement as HTMLElement).style.flex).toBe('0 0 auto')
    const home = screen.getByTestId('echo-side-home')
    expect(home).toHaveTextContent('整理卡：用户访谈分歧')
    expect(home).toHaveTextContent('周五前交预算表')
    expect(home).not.toHaveTextContent('核对引文出处')
    expect(home).not.toHaveTextContent('私聊秘密任务')
    expect(screen.queryByText('空间与工具')).toBeNull()
    expect(screen.queryByTestId('echo-side-tool-browser')).toBeNull()
    expect(screen.queryByTestId('echo-side-tool-search')).toBeNull()
    expect(screen.queryByTestId('echo-side-home-tool-list')).toBeNull()
    expect(screen.queryByTestId('echo-side-group-plan')).toBeNull()
    expect(screen.queryByTestId('echo-side-scope')).toBeNull()
  })

  it('切私聊 activeTarget 后首页仍展示全局整理卡与待办，不随私聊 Codex 计划变化', () => {
    seedTeam({
      activeTarget: 'agent-lib',
      privateThreads: {
        r1: thread('r1', 'agent-lib', 'room', [{ id: 'tr', text: '主群任务', status: 'pending' }], '2026-12-30T10:00:00Z'),
        p1: thread('p1', 'agent-lib', 'private', [{ id: 'tp', text: '资料专家私聊任务', status: 'pending' }], '2026-12-30T11:00:00Z'),
      },
    })
    useEchoStore.setState({
      cards: [{ id: 'c1', title: '全局整理卡', summary: '概要', category: 'event', createdAt: '2026-12-30T10:00:00Z' }] as never,
    })
    render(<EchoSidePanel />)
    const home = screen.getByTestId('echo-side-home')
    expect(home).toHaveTextContent('全局整理卡')
    expect(home).not.toHaveTextContent('资料专家私聊任务')
    expect(home).not.toHaveTextContent('主群任务')
  })

  it('＋ 工具选择页只有新 3 个工具，分别激活首页、打开独立 events 与 workspace 标签（去重可并存）', () => {
    render(<EchoSidePanel />)
    fireEvent.click(screen.getByTestId('echo-side-panel-new-tab'))
    const list = screen.getByTestId('echo-side-newtab-tool-list')
    expect(list.children).toHaveLength(3)
    expect(screen.queryByTestId('echo-side-newtab-tool-browser')).toBeNull()
    expect(screen.queryByTestId('echo-side-newtab-tool-search')).toBeNull()

    fireEvent.click(screen.getByTestId('echo-side-newtab-tool-events'))
    let ts = useEchoTeamStore.getState().sideTabsByTarget.room!
    const eventsTab = ts.tabs.find(t => t.kind === 'events')!
    expect(eventsTab).toBeTruthy()
    expect(ts.activeKey).toBe(eventsTab.key)
    expect(eventsTab.title).toBe('录音与事件')

    fireEvent.click(screen.getByTestId('echo-side-panel-new-tab'))
    fireEvent.click(screen.getByTestId('echo-side-newtab-tool-workspace'))
    ts = useEchoTeamStore.getState().sideTabsByTarget.room!
    const wsTab = ts.tabs.find(t => t.kind === 'workspace')!
    expect(wsTab).toBeTruthy()
    expect(wsTab.key).not.toBe(eventsTab.key)
    expect(ts.activeKey).toBe(wsTab.key)

    // 再开一次 events：去重激活同一标签，并可通过标签栏切回 workspace
    fireEvent.click(screen.getByTestId('echo-side-panel-new-tab'))
    fireEvent.click(screen.getByTestId('echo-side-newtab-tool-events'))
    ts = useEchoTeamStore.getState().sideTabsByTarget.room!
    expect(ts.tabs.filter(t => t.kind === 'events')).toHaveLength(1)
    expect(ts.activeKey).toBe(eventsTab.key)
    fireEvent.click(screen.getByTestId(`echo-side-tab-${wsTab.key}`))
    expect(useEchoTeamStore.getState().sideTabsByTarget.room!.activeKey).toBe(wsTab.key)

    // 第一个工具聚焦回首页
    fireEvent.click(screen.getByTestId('echo-side-panel-new-tab'))
    fireEvent.click(screen.getByTestId('echo-side-newtab-tool-home'))
    expect(useEchoTeamStore.getState().sideTabsByTarget.room!.activeKey).toBe('home')
  })

  it('RecordingsEventsView：真实录音状态文案、点击打开 material 详情标签、两个事件源开关持久化', async () => {
    seedTeam({
      materials: [
        material({ id: 'm-old', title: '较早完成录音', status: 'ready', createdAt: '2026-12-28T10:00:00Z', durationSec: 65 }),
        material({ id: 'm-fail', title: '失败录音', status: 'failed', errorMessage: 'ASR 密钥无效', createdAt: '2026-12-29T10:00:00Z' }),
        material({ id: 'm-ing', title: '转写中录音', status: 'transcribing', progressText: '第 2 段', createdAt: '2026-12-30T10:00:00Z' }),
      ],
      settings: { briefingDailyTriggerEnabled: true, recordingEventTriggerEnabled: false } as never,
      sideTabsByTarget: { room: { tabs: [...createEchoSideTabSet().tabs, { key: 'special:events', kind: 'events', title: '录音与事件' }], activeKey: 'special:events' } },
    })
    render(<EchoSidePanel />)
    const view = await screen.findByTestId('echo-recordings-events-view')
    const texts = view.textContent || ''
    expect(texts).toContain('已完成')
    expect(texts).toContain('失败')
    expect(texts).toContain('转写中')
    expect(screen.getByTestId('echo-events-material-m-fail').getAttribute('title')).toContain('ASR 密钥无效')
    expect(screen.getByTestId('echo-events-material-m-ing').textContent).toContain('第 2 段')

    const briefSwitch = screen.getByTestId('echo-event-source-briefing-switch')
    const recSwitch = screen.getByTestId('echo-event-source-recording-switch')
    expect(briefSwitch.getAttribute('aria-checked')).toBe('true')
    expect(recSwitch.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(briefSwitch)
    await waitFor(() => expect(ipcMock.echoSettingsSave).toHaveBeenCalledWith({ briefingDailyTriggerEnabled: false }))
    await waitFor(() => expect(screen.getByTestId('echo-event-source-briefing-switch').getAttribute('aria-checked')).toBe('false'))
    fireEvent.click(recSwitch)
    await waitFor(() => expect(ipcMock.echoSettingsSave).toHaveBeenCalledWith({ recordingEventTriggerEnabled: true }))
    await waitFor(() => expect(screen.getByTestId('echo-event-source-recording-switch').getAttribute('aria-checked')).toBe('true'))

    fireEvent.click(screen.getByTestId('echo-events-material-m-old'))
    const ts = useEchoTeamStore.getState().sideTabsByTarget.room!
    const active = ts.tabs.find(t => t.key === ts.activeKey)!
    expect(active.kind).toBe('material')
    expect(active.refId).toBe('m-old')
    expect(await screen.findByTestId('echo-side-material-detail')).toHaveTextContent('较早完成录音')
  })

  it('RecordingsEventsView 素材行有整理卡时显示已整理徽标，点击直接开 digest 详情标签', async () => {
    seedTeam({
      materials: [material({ id: 'm-old', title: '较早完成录音', status: 'ready', createdAt: '2026-12-28T10:00:00Z', durationSec: 65 })],
      sideTabsByTarget: { room: { tabs: [...createEchoSideTabSet().tabs, { key: 'special:events', kind: 'events', title: '录音与事件' }], activeKey: 'special:events' } },
    })
    useEchoStore.setState({
      cards: [{ id: 'card-ev', recordingId: 'm-old', title: '素材整理卡', summary: 's', category: 'event', createdAt: '2026-12-28T11:00:00Z', topics: Array.from({ length: 6 }, (_, i) => ({ title: `话题${i}`, status: 'in_progress' as const })) }] as never,
    })
    render(<EchoSidePanel />)
    const badge = await screen.findByTestId('echo-events-card-badge-m-old')
    expect(badge.textContent).toContain('已整理 · 6 话题')
    fireEvent.click(badge)
    const ts = useEchoTeamStore.getState().sideTabsByTarget.room!
    const active = ts.tabs.find(t => t.key === ts.activeKey)!
    expect(active.kind).toBe('digest')
    expect(active.key).toBe('digest:card-ev')
    expect(active.refId).toBe('card-ev')
  })

  it('RecordingsEventsView 空态显示提示', async () => {
    useEchoTeamStore.setState({
      sideTabsByTarget: { room: { tabs: [...createEchoSideTabSet().tabs, { key: 'special:events', kind: 'events', title: '录音与事件' }], activeKey: 'special:events' } },
    } as never)
    render(<EchoSidePanel />)
    expect(await screen.findByText('暂无录音导入与解析记录')).toBeTruthy()
  })

  describe('listWorkspaceTree / resolveWorkspaceFileRead', () => {
    let root = ''
    beforeEach(() => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-ws-tree-'))
      fs.mkdirSync(path.join(root, 'z-dir', 'deep-1', 'deep-2', 'deep-3'), { recursive: true })
      fs.mkdirSync(path.join(root, 'a-dir'))
      fs.mkdirSync(path.join(root, '.git'))
      fs.mkdirSync(path.join(root, 'node_modules'))
      fs.writeFileSync(path.join(root, 'z-dir', 'deep-1', 'deep-2', 'deep-3', 'deep-file.txt'), 'deep')
      fs.writeFileSync(path.join(root, 'z-dir', 'inner.md'), 'inner')
      fs.writeFileSync(path.join(root, 'b.md'), 'b')
      fs.writeFileSync(path.join(root, 'a.txt'), 'hello workspace')
      fs.writeFileSync(path.join(root, '.hidden'), 'h')
    })
    afterEach(() => { fs.rmSync(root, { recursive: true, force: true }) })

    it('跳过隐藏与 node_modules、目录在前文件在后排序、深度截断与正斜杠 relPath', () => {
      const nodes = listWorkspaceTree(root, 4)
      expect(nodes.map(n => n.name)).toEqual(['a-dir', 'z-dir', 'a.txt', 'b.md'])
      expect(nodes.every(n => !n.name.startsWith('.') && n.name !== 'node_modules')).toBe(true)
      const zDir = nodes[1]
      expect(zDir.relPath).toBe('z-dir')
      const deep1 = zDir.children!.find(n => n.name === 'deep-1')!
      const deep2 = deep1.children!.find(n => n.name === 'deep-2')!
      const deep3 = deep2.children?.find(n => n.name === 'deep-3')
      expect(deep3).toBeTruthy()
      expect(deep3!.children || []).toHaveLength(0)
      expect(deep3!.relPath).toBe('z-dir/deep-1/deep-2/deep-3')
      expect(listWorkspaceTree(path.join(root, 'does-not-exist'))).toEqual([])
    })

    it('以 Agent 空间根 p.dir 列树时根目录 SOUL.md 与 MEMORY.md 排前两位、不伪造 skills/，子目录不特殊插队', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-space-tree-'))
      try {
        fs.mkdirSync(path.join(dir, 'memory'))
        fs.mkdirSync(path.join(dir, 'workspace'))
        fs.writeFileSync(path.join(dir, 'SOUL.md'), 'soul')
        fs.writeFileSync(path.join(dir, 'MEMORY.md'), 'mem')
        fs.writeFileSync(path.join(dir, 'agent.json'), '{}')
        fs.writeFileSync(path.join(dir, 'a.txt'), 'a')
        fs.writeFileSync(path.join(dir, 'memory', 'SOUL.md'), 'nested soul')
        fs.writeFileSync(path.join(dir, 'memory', 'a-note.md'), 'note')
        fs.writeFileSync(path.join(dir, '.hidden'), 'h')
        const nodes = listWorkspaceTree(dir)
        const names = nodes.map(n => n.name)
        expect(names).toEqual(['memory', 'workspace', 'SOUL.md', 'MEMORY.md', 'a.txt', 'agent.json'])
        expect(names).not.toContain('skills')
        const memDir = nodes.find(n => n.name === 'memory')!
        expect(memDir.children!.map(n => n.name)).toEqual(['a-note.md', 'SOUL.md'])
      } finally {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    })

    it('resolveReadableFilePath 允许点亮灯火内子路径读取，拒绝 ../ 越界与超大文件', () => {
      expect(resolveReadableFilePath(root, 'z-dir/inner.md')).toEqual({ content: 'inner' })
      expect(() => resolveReadableFilePath(root, '../outside.json')).toThrow()
      expect(() => resolveReadableFilePath(root, 'z-dir/../../outside.json')).toThrow()
      expect(() => resolveReadableFilePath(root, '.')).toThrow()
      fs.writeFileSync(path.join(root, 'big.bin'), Buffer.alloc(300 * 1024, 1))
      expect(() => resolveReadableFilePath(root, 'big.bin')).toThrow(/过大|大小|256/)
    })

    it('可读边界为整个点亮灯火根：能读 agents/<id>/SOUL.md 与点亮灯火内其他文件，越出到 ../notes/ 一律拒绝', () => {
      const libRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-lib-'))
      try {
        const echoDir = path.join(libRoot, '点亮灯火')
        const agentDir = path.join(echoDir, 'agents', 'agent-lib')
        fs.mkdirSync(path.join(agentDir, 'workspace'), { recursive: true })
        fs.mkdirSync(path.join(libRoot, 'notes'), { recursive: true })
        fs.writeFileSync(path.join(agentDir, 'SOUL.md'), 'soul text')
        fs.writeFileSync(path.join(agentDir, 'workspace', 'note.txt'), 'ws note')
        fs.writeFileSync(path.join(echoDir, 'cards.md'), 'cards in echo')
        fs.writeFileSync(path.join(libRoot, 'notes', 'a.md'), '学习库原笔记')
        // 可读整个点亮灯火目录内文件
        expect(resolveReadableFilePath(echoDir, 'agents/agent-lib/SOUL.md')).toEqual({ content: 'soul text' })
        expect(resolveReadableFilePath(echoDir, 'agents/agent-lib/workspace/note.txt')).toEqual({ content: 'ws note' })
        expect(resolveReadableFilePath(echoDir, 'cards.md')).toEqual({ content: 'cards in echo' })
        // 任何指向学习库 notes/ 或系统目录的越界都拒绝
        expect(() => resolveReadableFilePath(echoDir, '../notes/a.md')).toThrow()
        expect(() => resolveReadableFilePath(echoDir, 'agents/../../notes/a.md')).toThrow()
        expect(() => resolveReadableFilePath(echoDir, '../../../outside.txt')).toThrow()
      } finally {
        fs.rmSync(libRoot, { recursive: true, force: true })
      }
    })
  })

  describe('Agent 工作区文件树视图', () => {
    it('固定展示 Agent 空间根（根标题为 Agent 名、无目录范围下拉与身份摘要），支持预览与打开空间目录', async () => {
      ipcMock.echoTeamListWorkspace!.mockImplementation(async ({ agentId }: { agentId: string }) => (
        agentId === 'main-assistant'
          ? [{ name: 'notes', relPath: 'notes', type: 'dir', children: [{ name: 'plan.md', relPath: 'notes/plan.md', type: 'file' }] }, { name: 'root.txt', relPath: 'root.txt', type: 'file' }]
          : [{ name: 'lib-only.md', relPath: 'lib-only.md', type: 'file' }]
      ))
      ipcMock.echoTeamReadFile.mockResolvedValue({ content: '# 计划正文\n第一行' })
      useEchoTeamStore.getState().openSideTab('room', { key: 'special:workspace', kind: 'workspace', title: 'Agent 工作区' })
      render(<EchoSidePanel />)

      const select = await screen.findByTestId('echo-side-workspace-agent-select') as HTMLSelectElement
      expect(select.getAttribute('aria-label')).toBe('选择成员')
      expect(select.value).toBe('main-assistant')
      expect(ipcMock.echoTeamListWorkspace).toHaveBeenCalledWith({ agentId: 'main-assistant' })
      expect(screen.queryByTestId('echo-side-workspace-root-select')).toBeNull()
      expect(screen.getByTestId('echo-side-workspace-root-title').textContent).toBe('主助理')
      expect(screen.queryByTestId('echo-side-files-tab-artifacts')).toBeNull()
      expect(screen.queryByTestId('echo-side-files-artifact-owner')).toBeNull()
      expect(screen.queryByTestId('echo-side-workspace-summary')).toBeNull()

      const notesDir = await screen.findByTestId('echo-ws-node-notes')
      const fileRow = await screen.findByTestId('echo-ws-node-notes/plan.md')
      // 默认第一层展开，点击文件夹收起隐藏子文件，再点开恢复
      fireEvent.click(notesDir)
      expect(screen.queryByTestId('echo-ws-node-notes/plan.md')).toBeNull()
      fireEvent.click(screen.getByTestId('echo-ws-node-notes'))
      expect(screen.getByTestId('echo-ws-node-notes/plan.md')).toBeTruthy()
      void fileRow

      fireEvent.click(screen.getByTestId('echo-ws-node-notes/plan.md'))
      await waitFor(() => expect(ipcMock.echoTeamReadFile).toHaveBeenCalledWith({ agentId: 'main-assistant', subdir: 'workspace', name: 'agents/main-assistant/notes/plan.md' }))
      const preview = await screen.findByTestId('echo-side-workspace-preview')
      expect(preview.textContent).toContain('# 计划正文')
      fireEvent.click(screen.getByRole('button', { name: /返回目录/ }))
      expect(await screen.findByTestId('echo-ws-node-root.txt')).toBeTruthy()

      // 切换成员后根标题同步更新
      fireEvent.change(screen.getByTestId('echo-side-workspace-agent-select'), { target: { value: 'agent-lib' } })
      expect(await screen.findByTestId('echo-ws-node-lib-only.md')).toBeTruthy()
      expect(screen.queryByTestId('echo-ws-node-root.txt')).toBeNull()
      expect(screen.getByTestId('echo-side-workspace-root-title').textContent).toBe('资料专家')

      fireEvent.click(screen.getByTestId('echo-side-open-workspace-dir'))
      expect(screen.getByTestId('echo-side-open-workspace-dir').getAttribute('title')).toBe('打开 Agent 空间目录')
      expect(ipcMock.echoTeamOpenDir).toHaveBeenCalledWith({ agentId: 'agent-lib', subdir: 'root' })
    })

    it('私聊默认选中当前成员 Agent 空间根，空数组显示「该成员空间暂无文件」且无摘要 DOM', async () => {
      seedTeam({ activeTarget: 'agent-lib' })
      useEchoTeamStore.getState().openSideTab('agent-lib', { key: 'special:workspace', kind: 'workspace', title: 'Agent 工作区' })
      render(<EchoSidePanel />)
      await screen.findByText('该成员空间暂无文件')
      expect((screen.getByTestId('echo-side-workspace-agent-select') as HTMLSelectElement).value).toBe('agent-lib')
      expect(screen.getByTestId('echo-side-workspace-root-title').textContent).toBe('资料专家')
      expect(ipcMock.echoTeamListWorkspace).toHaveBeenCalledWith({ agentId: 'agent-lib' })
      expect(screen.queryByTestId('echo-side-workspace-summary')).toBeNull()
    })

    it('兼容未重启旧主进程：ipc.echoTeamListWorkspace 不存在时显示降级提示不白屏', async () => {
      ipcMock.echoTeamListWorkspace = undefined
      useEchoTeamStore.getState().openSideTab('room', { key: 'special:workspace', kind: 'workspace', title: 'Agent 工作区' })
      expect(() => render(<EchoSidePanel />)).not.toThrow()
      expect(await screen.findByText('重启应用后加载 Agent 工作区目录')).toBeTruthy()
    })
  })
})

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, within, act } from '@testing-library/react'
import type { EchoAgentProfile } from '@shared/echo'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    getState: vi.fn().mockResolvedValue({}),
    patchState: vi.fn().mockResolvedValue(undefined),
    getConfig: vi.fn().mockResolvedValue({}),
    echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: '/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
    echoListMaterials: vi.fn().mockResolvedValue([]), echoListCards: vi.fn().mockResolvedValue([]), echoListTodos: vi.fn().mockResolvedValue([]),
    echoListSessions: vi.fn().mockResolvedValue([]),
    echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}), echoOnTeamEvent: vi.fn(() => () => {}),
    echoSkillsList: vi.fn().mockResolvedValue([]), echoToolsList: vi.fn().mockResolvedValue([]),
    echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp' }),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true, resolvedCommand: 'codex' }),
    echoTeamUpsertAgent: vi.fn(async (input: Record<string, unknown>) => ({ ok: true, agent: { id: input.id || 'new-1', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1', ...input } })),
    echoTeamModels: vi.fn().mockResolvedValue({ models: [{ id: 'gpt-5.2-codex', label: 'GPT-5.2 Codex', efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' }] }),
    echoTeamListArtifacts: vi.fn().mockResolvedValue([]),
    echoTeamReadFile: vi.fn().mockResolvedValue({ content: '# 文件正文' }),
    echoLocalSearch: vi.fn().mockResolvedValue({ indexedFiles: 2, items: [] }),
    echoLocalSearchPreview: vi.fn().mockResolvedValue({ title: '', messages: [] }),
  },
}))

vi.mock('@/components/echo/team/EchoHoverControls', () => ({ EchoHoverControls: () => null }))
vi.mock('@/components/AcademicStageBackdrop', () => ({ AcademicStageBackdrop: () => null }))

import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { EchoSidePanel } from '@/components/echo/team/EchoSidePanel'
import { AgentEditorModal } from '@/components/echo/team/AgentEditorModal'

const mainAgent: EchoAgentProfile = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true,
  harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace',
  createdAt: '1', updatedAt: '1',
} as EchoAgentProfile
const agentLib: EchoAgentProfile = {
  id: 'agent-lib', name: '资料专家', avatarId: 'yier', specialty: '查资料', harness: 'codex',
  model: 'gpt-5.2-codex', reasoningEffort: 'low', soul: '原准则', skillNames: ['parlor-notes'], permissionPreset: 'workspace',
  createdAt: '2', updatedAt: '2',
} as EchoAgentProfile

function seedStores(teamOverrides: Record<string, unknown> = {}) {
  useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', toast: null } as never)
  useEchoStore.setState({ tab: 'chat', sourceDrawer: null, skills: [], materials: [], sessionsMeta: [], error: null, composerDraft: null } as never)
  useEchoTeamStore.setState({
    initialized: true,
    agents: [mainAgent, agentLib],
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

function setStripGeometry(scrollWidth: number, clientWidth: number) {
  const strip = document.querySelector('[data-testid="echo-side-panel"] .overflow-x-auto') as HTMLElement
  Object.defineProperty(strip, 'scrollWidth', { value: scrollWidth, configurable: true })
  Object.defineProperty(strip, 'clientWidth', { value: clientWidth, configurable: true })
  act(() => { window.dispatchEvent(new Event('resize')) })
  return strip
}

function seedOverflowTabs() {
  useEchoTeamStore.setState({
    activeTarget: 'room',
    sideTabsByTarget: {
      room: {
        activeKey: 'w-2',
        tabs: [
          { key: 'home', kind: 'home', title: '概览', pinned: true },
          { key: 'w-0', kind: 'work', title: '标签零号' },
          { key: 'w-1', kind: 'work', title: '标签一号' },
          { key: 'w-2', kind: 'work', title: '标签二号' },
        ],
      },
    },
  } as never)
}

describe('Round-6 Worker B: Echo 侧栏与成员编辑器 A5 修复', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    localStorage.clear()
    vi.mocked(ipc.echoTeamUpsertAgent).mockImplementation(async (input: Record<string, unknown>) => ({ ok: true, agent: { id: input.id || 'new-1', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1', ...input } } as never))
    vi.mocked(ipc.echoTeamModels).mockResolvedValue({ models: [{ id: 'gpt-5.2-codex', label: 'GPT-5.2 Codex', efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' }] } as never)
    vi.mocked(ipc.echoLocalSearch).mockReset().mockResolvedValue({ indexedFiles: 2, items: [] } as never)
    seedStores()
  })
  afterEach(() => { cleanup() })

  it('Z3 旧 agent-edit 标签不再渲染编辑表单，普通工作标签 × aria-label 与 title 保持纯净', async () => {
    act(() => {
      useEchoTeamStore.setState({
        sideTabsByTarget: { room: { activeKey: 'agent-edit:agent-lib', tabs: [
          { key: 'home', kind: 'home', title: '任务与事项', pinned: true },
          { key: 'agent-edit:agent-lib', kind: 'agent-edit', title: '成员设置' },
        ] } },
      } as never)
    })
    render(<EchoSidePanel />)
    expect(screen.queryByTestId('echo-side-agent-form')).toBeNull()
    expect(screen.queryByTestId('echo-side-tab-agent-edit:agent-lib')).toBeNull()
    expect(screen.getByTestId('echo-side-tab-home')).toHaveAttribute('aria-selected', 'true')

    act(() => { useEchoTeamStore.getState().openSideTab('room', { key: 'work:z3-check', kind: 'work', title: '普通工作' }) })
    const otherClose = screen.getByRole('button', { name: '关闭标签 普通工作' })
    expect(otherClose.getAttribute('aria-label')).toBe('关闭标签 普通工作')
    expect(otherClose.getAttribute('title')).toBeNull()
  })

  it('Z4 交接 draft 修改了字段时 Esc 弹放弃确认；draft 与已保存值一致时 Esc 直接关闭', async () => {
    render(<AgentEditorModal />)
    act(() => {
      useEchoTeamStore.getState().openEditor(agentLib, { name: '交接草稿名', specialty: '交接草稿专长' })
    })
    const nameInput = await screen.findByTestId('echo-agent-name-input') as HTMLInputElement
    await waitFor(() => expect(nameInput.value).toBe('交接草稿名'))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(await screen.findByTestId('echo-agent-discard-continue')).toBeTruthy()
    expect(useEchoTeamStore.getState().editorOpen).not.toBeNull()

    act(() => { useEchoTeamStore.getState().closeEditor() })
    act(() => {
      useEchoTeamStore.getState().openEditor(agentLib, { name: agentLib.name, specialty: agentLib.specialty })
    })
    const cleanInput = await screen.findByTestId('echo-agent-name-input') as HTMLInputElement
    await waitFor(() => expect(cleanInput.value).toBe(agentLib.name))
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(useEchoTeamStore.getState().editorOpen).toBeNull())
    expect(screen.queryByTestId('echo-agent-discard-continue')).toBeNull()
  })

  it('Z5 溢出菜单点击激活或关闭后经历 BODY 回落仍恢复焦点（含异步兜底）', async () => {
    seedOverflowTabs()
    render(<EchoSidePanel />)
    setStripGeometry(1400, 400)

    fireEvent.click(screen.getByTestId('echo-side-tab-overflow'))
    const menu = await screen.findByTestId('echo-side-tab-overflow-menu')
    fireEvent.click(within(menu).getByTestId('echo-side-tab-overflow-item-w-1'))
    const stripBtn = screen.getByTestId('echo-side-tab-w-1')
    expect(document.activeElement).toBe(stripBtn)
    // 模拟真机原生 click 默认焦点回落到 BODY
    ;(document.activeElement as HTMLElement).blur()
    expect(document.activeElement).toBe(document.body)
    await act(async () => { await new Promise(r => setTimeout(r, 20)) })
    expect(document.activeElement).toBe(stripBtn)

    fireEvent.click(screen.getByTestId('echo-side-tab-overflow'))
    const menu2 = await screen.findByTestId('echo-side-tab-overflow-menu')
    const overflowBtn = screen.getByTestId('echo-side-tab-overflow')
    fireEvent.click(within(menu2).getByRole('button', { name: '关闭标签 标签一号' }))
    ;(document.activeElement as HTMLElement | null)?.blur()
    await act(async () => { await new Promise(r => setTimeout(r, 20)) })
    const openMenu = screen.getByTestId('echo-side-tab-overflow-menu')
    expect(openMenu.contains(document.activeElement)).toBe(true)
    expect(document.activeElement?.getAttribute('role')).toBe('menuitem')
  })

  it('Z5b 溢出菜单选中工具列表新标签页后，timer 兜底不抢走已有焦点', async () => {
    seedOverflowTabs()
    act(() => {
      useEchoTeamStore.getState().openSideTab('room', { key: 'newtab:z5b', kind: 'newtab', title: '新标签页' })
    })
    render(<EchoSidePanel />)
    setStripGeometry(1400, 400)

    fireEvent.click(screen.getByTestId('echo-side-tab-overflow'))
    const menu = await screen.findByTestId('echo-side-tab-overflow-menu')
    fireEvent.click(within(menu).getByTestId('echo-side-tab-overflow-item-newtab:z5b'))

    const input = screen.getByTestId('echo-side-newtab-tool-events') as HTMLButtonElement
    act(() => { input.focus() })
    await act(async () => { await new Promise(r => setTimeout(r, 30)) })
    expect(document.activeElement).toBe(input)
  })

  it('Z6 溢出菜单 ArrowRight/ArrowLeft 在 menuitem 与 × 间移动，Tab/Shift+Tab 关闭并交焦到 ＋ 或 ▾', async () => {
    seedOverflowTabs()
    render(<EchoSidePanel />)
    setStripGeometry(1400, 400)
    const overflowBtn = screen.getByTestId('echo-side-tab-overflow')
    fireEvent.click(overflowBtn)
    const menu = await screen.findByTestId('echo-side-tab-overflow-menu')
    const items = within(menu).getAllByRole('menuitem')
    expect(items.length).toBe(3)
    expect(document.activeElement).toBe(items[0])

    fireEvent.keyDown(items[0], { key: 'ArrowRight' })
    const row = items[0].closest('[data-overflow-row="1"]') as HTMLElement
    const closeBtn = row.querySelector('[data-overflow-close="1"]') as HTMLButtonElement
    expect(closeBtn).toBeTruthy()
    expect(closeBtn.getAttribute('role')).not.toBe('menuitem')
    expect(closeBtn.tabIndex).toBe(-1)
    expect(document.activeElement).toBe(closeBtn)
    expect(within(menu).getAllByRole('menuitem').length).toBe(3)

    fireEvent.keyDown(closeBtn, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(items[0])

    fireEvent.keyDown(items[0], { key: 'Tab' })
    expect(screen.queryByTestId('echo-side-tab-overflow-menu')).toBeNull()
    expect(document.activeElement).toBe(screen.getByTestId('echo-side-panel-new-tab'))

    overflowBtn.focus()
    fireEvent.click(overflowBtn)
    const menu2 = await screen.findByTestId('echo-side-tab-overflow-menu')
    const item0 = within(menu2).getAllByRole('menuitem')[0]
    fireEvent.keyDown(item0, { key: 'Tab', shiftKey: true })
    expect(screen.queryByTestId('echo-side-tab-overflow-menu')).toBeNull()
    expect(document.activeElement).toBe(overflowBtn)
  })

  it('Z10 新标签工具列的录音与事件按钮可直接打开侧栏录音与事件标签', () => {
    useEchoTeamStore.getState().openNewSideTab('room')
    render(<EchoSidePanel />)
    fireEvent.click(screen.getByTestId('echo-side-newtab-tool-events'))
    const ts = useEchoTeamStore.getState().sideTabsByTarget.room
    expect(ts.tabs.find(t => t.key === ts.activeKey)?.kind).toBe('events')
    expect(ts.tabs.find(t => t.key === ts.activeKey)?.title).toBe('录音与事件')
  })

  it('Z11 成员弹窗校验与保存错误提示均为 role=alert 且触发 scrollIntoView', async () => {
    const scrollTargets: Element[] = []
    const orig = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function () { scrollTargets.push(this) }
    try {
      render(<AgentEditorModal />)
      act(() => { useEchoTeamStore.getState().openEditor(agentLib) })
      await screen.findByTestId('echo-agent-editor-modal')
      const nameInput = screen.getByTestId('echo-agent-name-input') as HTMLInputElement
      fireEvent.change(nameInput, { target: { value: '   ' } })
      fireEvent.click(screen.getByTestId('echo-agent-save'))
      const firstErr = await screen.findByTestId('echo-agent-editor-error')
      expect(firstErr.getAttribute('role')).toBe('alert')
      await waitFor(() => expect(scrollTargets.includes(firstErr)).toBe(true))

      scrollTargets.length = 0
      act(() => { useEchoTeamStore.getState().closeEditor() })
      act(() => { useEchoTeamStore.getState().openEditor(agentLib) })
      const nameInput2 = await screen.findByTestId('echo-agent-name-input') as HTMLInputElement
      fireEvent.change(nameInput2, { target: { value: '资料专家新名' } })
      act(() => { useEchoTeamStore.setState({ lastAgentError: '保存成员失败：重名' } as never) })
      const modalErr = screen.getByTestId('echo-agent-editor-error')
      expect(modalErr.getAttribute('role')).toBe('alert')
      expect(modalErr.textContent).toContain('保存成员失败：重名')
      await waitFor(() => expect(scrollTargets.includes(modalErr)).toBe(true))
    } finally {
      Element.prototype.scrollIntoView = orig
    }
  })

  it('Z15 丢弃确认为弹窗底栏内联条（不叠第二层 dialog），焦点定位且 Tab 圈定在弹窗内', async () => {
    render(<AgentEditorModal />)
    act(() => { useEchoTeamStore.getState().openEditor(agentLib) })
    const specialty = await screen.findByTestId('echo-agent-specialty-input') as HTMLInputElement
    fireEvent.change(specialty, { target: { value: '改过的专长' } })
    fireEvent.keyDown(window, { key: 'Escape' })

    const modalCard = await screen.findByTestId('echo-agent-editor-modal')
    const bar = await screen.findByTestId('echo-agent-discard-bar')
    expect(modalCard.contains(bar)).toBe(true)
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    const continueBtn = within(bar).getByTestId('echo-agent-discard-continue') as HTMLButtonElement
    await waitFor(() => expect(document.activeElement).toBe(continueBtn))

    fireEvent.keyDown(continueBtn, { key: 'Tab' })
    expect(modalCard.contains(document.activeElement)).toBe(true)
    fireEvent.keyDown(continueBtn, { key: 'Tab', shiftKey: true })
    expect(modalCard.contains(document.activeElement)).toBe(true)
  })
})

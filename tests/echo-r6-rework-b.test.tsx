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
  createdAt: '1', updatedAt: '1', includeGlobalProfile: true,
} as EchoAgentProfile
const agentLib: EchoAgentProfile = {
  id: 'agent-lib', name: '资料专家', avatarId: 'yier', specialty: '查资料', harness: 'codex',
  model: 'gpt-5.2-codex', reasoningEffort: 'low', soul: '原准则', skillNames: ['parlor-notes'], permissionPreset: 'workspace',
  createdAt: '2', updatedAt: '2', includeGlobalProfile: true,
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
    localSearchOpen: false,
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

function seedTabs(tabs: Array<{ key: string; kind: string; title: string; pinned?: boolean }>, activeKey: string) {
  useEchoTeamStore.setState({
    activeTarget: 'room',
    sideTabsByTarget: {
      room: {
        activeKey,
        tabs: [{ key: 'home', kind: 'home', title: '概览', pinned: true }, ...tabs],
      },
    },
  } as never)
}

function makeSearchItem(key: string, title: string) {
  return { key, title, snippet: `${title} 摘要`, source: 'codex', filePath: `/tmp/${key}.jsonl`, updatedAt: '2026-12-26' }
}

type Deferred = { args: { query: string }; resolve: (v: unknown) => void; reject: (e: unknown) => void }
function mockSearchDeferreds() {
  const deferreds: Deferred[] = []
  vi.mocked(ipc.echoLocalSearch).mockReset().mockImplementation((args: { query: string }) => new Promise((resolve, reject) => {
    deferreds.push({ args, resolve, reject })
  }) as never)
  return deferreds
}

describe('Round-6 Reviewer rework: Worker B (M2/M3/M4/Z9/m1/m2/m3/m7)', () => {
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

  it('M2 本地检索：初始空查询慢请求不覆盖新关键词结果、不重置 searching/hasSearched', async () => {
    const deferreds = mockSearchDeferreds()
    useEchoTeamStore.getState().openSideTab('room', { key: 'search:main', kind: 'search', title: '检索' })
    render(<EchoSidePanel />)

    await waitFor(() => expect(deferreds.length).toBe(1))
    expect(deferreds[0].args.query).toBe('')

    const input = screen.getByTestId('echo-local-search-input')
    fireEvent.change(input, { target: { value: '新关键词' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(deferreds.length).toBe(2)
    expect(deferreds[1].args.query).toBe('新关键词')

    // 新请求未完成时，旧空查询先返回也不能把 searching 提前置 false 或填入旧结果
    await act(async () => { deferreds[0].resolve({ indexedFiles: 99, items: [makeSearchItem('old-early', '旧空查询结果')] }) })
    expect(screen.getByTestId('echo-local-search-run').textContent).toBe('…')
    expect(screen.queryByText('旧空查询结果')).toBeNull()

    await act(async () => { deferreds[1].resolve({ indexedFiles: 5, items: [makeSearchItem('new-1', '新关键词命中')] }) })
    expect(screen.getByText('新关键词命中')).toBeTruthy()
    expect(screen.getByTestId('echo-local-search-run').textContent).toBe('搜索')
    expect((screen.getByTestId('echo-local-search-run') as HTMLButtonElement).disabled).toBe(false)
  })

  it('M2 本地检索：连续搜 A 再搜 B，B 空结果后迟到的 A 不覆盖 items 与 hasSearched', async () => {
    const deferreds = mockSearchDeferreds()
    useEchoTeamStore.getState().openSideTab('room', { key: 'search:main', kind: 'search', title: '检索' })
    render(<EchoSidePanel />)
    await waitFor(() => expect(deferreds.length).toBe(1))
    await act(async () => { deferreds[0].resolve({ indexedFiles: 2, items: [] }) })

    const input = screen.getByTestId('echo-local-search-input')
    fireEvent.change(input, { target: { value: 'A' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.change(input, { target: { value: 'B' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(deferreds.length).toBe(3)

    await act(async () => { deferreds[2].resolve({ indexedFiles: 8, items: [] }) })
    expect(screen.getByTestId('echo-local-search-no-results')).toBeTruthy()

    await act(async () => { deferreds[1].resolve({ indexedFiles: 8, items: [makeSearchItem('a-1', 'A的旧命中')] }) })
    expect(screen.queryByText('A的旧命中')).toBeNull()
    expect(screen.getByTestId('echo-local-search-no-results')).toBeTruthy()
    expect(screen.getByTestId('echo-local-search-run').textContent).toBe('搜索')
  })

  it('M3 溢出菜单选中带 autoFocus 的 newtab 后，定时器不把焦点抢回 strip tab', async () => {
    seedTabs([
      { key: 'w-0', kind: 'work', title: '标签零号' },
      { key: 'w-1', kind: 'work', title: '标签一号' },
      { key: 'nt-1', kind: 'newtab', title: '新标签页' },
    ], 'w-0')
    render(<EchoSidePanel />)
    setStripGeometry(1400, 400)

    fireEvent.click(screen.getByTestId('echo-side-tab-overflow'))
    const menu = await screen.findByTestId('echo-side-tab-overflow-menu')
    fireEvent.click(within(menu).getByTestId('echo-side-tab-overflow-item-nt-1'))

    const searchInput = screen.getByTestId('echo-side-newtab-search') as HTMLInputElement
    searchInput.focus()
    expect(document.activeElement).toBe(searchInput)
    await act(async () => { await new Promise(r => setTimeout(r, 30)) })
    expect(document.activeElement).toBe(searchInput)
  })

  it('M4 溢出菜单内因关闭标签不再溢出时立即清空 overflowOpen，之后重新溢出也不自动重开', async () => {
    seedTabs([
      { key: 'w-0', kind: 'work', title: '标签零号' },
      { key: 'w-1', kind: 'work', title: '标签一号' },
    ], 'w-0')
    render(<EchoSidePanel />)
    setStripGeometry(1000, 400)

    const overflowBtn = screen.getByTestId('echo-side-tab-overflow')
    expect(overflowBtn.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(overflowBtn)
    expect(await screen.findByTestId('echo-side-tab-overflow-menu')).toBeTruthy()
    expect(overflowBtn.getAttribute('aria-expanded')).toBe('true')

    // 预置关闭 1 个标签后 scrollWidth <= clientWidth + 1，点击菜单内 × 触发 tabSet.tabs.length 变化 -> measure
    const strip = document.querySelector('[data-testid="echo-side-panel"] .overflow-x-auto') as HTMLElement
    Object.defineProperty(strip, 'scrollWidth', { value: 300, configurable: true })
    Object.defineProperty(strip, 'clientWidth', { value: 400, configurable: true })
    fireEvent.click(within(screen.getByTestId('echo-side-tab-overflow-menu')).getByRole('button', { name: '关闭标签 标签一号' }))

    await waitFor(() => expect(screen.queryByTestId('echo-side-tab-overflow-menu')).toBeNull())

    // 再次加回普通标签并触发 overflow，菜单不得自动打开
    setStripGeometry(1200, 400)
    act(() => {
      useEchoTeamStore.getState().openSideTab('room', { key: 'w-2', kind: 'work', title: '标签二号' })
    })
    setStripGeometry(1200, 400)
    const btnAfter = screen.getByTestId('echo-side-tab-overflow')
    expect(btnAfter.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByTestId('echo-side-tab-overflow-menu')).toBeNull()
  })

  it('m1 AgentEditorModal draft.includeGlobalProfile 覆盖 agent 原值并带进 checkbox', async () => {
    render(<AgentEditorModal />)
    act(() => {
      useEchoTeamStore.getState().openEditor({ ...agentLib, includeGlobalProfile: true }, { includeGlobalProfile: false })
    })
    const checkbox = await screen.findByLabelText(/注入你的全局卷宗画像/) as HTMLInputElement
    await waitFor(() => expect(checkbox.checked).toBe(false))

    act(() => { useEchoTeamStore.getState().closeEditor() })
    act(() => {
      useEchoTeamStore.getState().openEditor({ ...agentLib, includeGlobalProfile: true }, { name: '只改名字' })
    })
    await waitFor(() => expect((screen.getByLabelText(/注入你的全局卷宗画像/) as HTMLInputElement).checked).toBe(true))
  })

  it('m2 内联表单不串显全局陈旧 lastAgentError，保存失败仍显示本次错误并滚动定位', async () => {
    const scrollSpy = vi.fn()
    const orig = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element, ...args: unknown[]) {
      if ((this as HTMLElement).getAttribute?.('data-testid') === 'echo-side-agent-error') scrollSpy(this)
      if (orig) return orig.apply(this, args as never)
    }
    try {
      seedStores({ lastAgentError: 'A成员旧错' })
      useEchoTeamStore.getState().openSideTab('room', { key: 'agent-edit:agent-lib', kind: 'agent-edit', title: '成员设置', refId: 'agent-lib' })
      render(<EchoSidePanel />)
      const nameInput = await screen.findByTestId('echo-side-agent-name') as HTMLInputElement
      expect(nameInput.value).toBe('资料专家')
      expect(screen.queryByTestId('echo-side-agent-error')).toBeNull()
      expect(screen.queryByText('A成员旧错')).toBeNull()
      expect(scrollSpy).not.toHaveBeenCalled()

      vi.mocked(ipc.echoTeamUpsertAgent).mockResolvedValueOnce({ ok: false, error: 'B成员保存失败' } as never)
      fireEvent.click(screen.getByTestId('echo-side-agent-save'))
      const errBox = await screen.findByTestId('echo-side-agent-error')
      expect(errBox.textContent).toBe('B成员保存失败')
      await waitFor(() => expect(scrollSpy).toHaveBeenCalledTimes(1))
    } finally {
      Element.prototype.scrollIntoView = orig
    }
  })

  it('m3 放弃确认弹出时焦点被背景输入框占走后按 Tab/Shift+Tab 仍回到确认按钮', async () => {
    render(<AgentEditorModal />)
    act(() => { useEchoTeamStore.getState().openEditor(agentLib) })
    const specialty = await screen.findByTestId('echo-agent-specialty-input') as HTMLInputElement
    fireEvent.change(specialty, { target: { value: '改过的专长' } })
    fireEvent.keyDown(window, { key: 'Escape' })

    const dialog = await screen.findByRole('alertdialog', { name: '放弃未保存修改确认' })
    const continueBtn = within(dialog).getByTestId('echo-agent-discard-continue') as HTMLButtonElement
    const confirmBtn = within(dialog).getByTestId('echo-agent-discard-confirm') as HTMLButtonElement
    await waitFor(() => expect(document.activeElement).toBe(continueBtn))

    const nameInput = screen.getByTestId('echo-agent-name-input') as HTMLInputElement
    act(() => { nameInput.focus() })
    expect(document.activeElement).toBe(nameInput)
    fireEvent.keyDown(nameInput, { key: 'Tab' })
    expect(document.activeElement === continueBtn || document.activeElement === confirmBtn).toBe(true)

    act(() => { nameInput.focus() })
    fireEvent.keyDown(nameInput, { key: 'Tab', shiftKey: true })
    expect(document.activeElement === continueBtn || document.activeElement === confirmBtn).toBe(true)

    fireEvent.keyDown(confirmBtn, { key: 'Tab' })
    expect(document.activeElement).toBe(continueBtn)
    fireEvent.keyDown(continueBtn, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(confirmBtn)
  })

  it('m7 成员弹窗三处说明文字使用 text-xs 而非 text-[11px]', async () => {
    render(<AgentEditorModal />)
    act(() => { useEchoTeamStore.getState().openEditor(agentLib) })
    await screen.findByTestId('echo-agent-editor-modal')
    const texts = [
      '成员完整配置：名字、专长、模型与思考强度、权限、技能与人设',
      '不同档位决定文件写入与命令是否需要逐次审批',
      '保存后写入成员的专属人设文件（SOUL.md）',
    ]
    for (const t of texts) {
      const el = screen.getByText(t)
      expect(el.className).not.toContain('text-[11px]')
      expect(el.className).toContain('text-xs')
    }
  })
})

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, within, act } from '@testing-library/react'
import fs from 'node:fs'
import path from 'node:path'
import type { EchoAgentProfile } from '@shared/echo'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    getState: vi.fn().mockResolvedValue({}),
    patchState: vi.fn().mockResolvedValue(undefined),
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
    echoSkillsList: vi.fn().mockResolvedValue([]), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn().mockResolvedValue({ fullSystem: '', layers: [] }), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn().mockResolvedValue([]), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn().mockResolvedValue({ options: [] }),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    llmConfigList: vi.fn().mockResolvedValue({ configs: [], activeId: '' }), getPathForFile: vi.fn(() => ''),
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp' }),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true, resolvedCommand: 'codex' }),
    echoTeamUpsertAgent: vi.fn(async (input: Record<string, unknown>) => ({ ok: true, agent: { id: input.id || 'new-1', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1', ...input } })),
    echoTeamDeleteAgent: vi.fn(), echoTeamSend: vi.fn(), echoTeamStop: vi.fn(), echoTeamApprovalRespond: vi.fn(),
    echoTeamListArtifacts: vi.fn().mockResolvedValue([]),
    echoTeamReadFile: vi.fn().mockResolvedValue({ content: '# 文件正文' }),
    echoTeamOpenDir: vi.fn().mockResolvedValue(undefined),
    echoTeamModels: vi.fn().mockResolvedValue({
      models: [
        { id: 'gpt-5.2-codex', label: 'GPT-5.2 Codex', efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' },
        { id: 'gpt-5-mini', label: 'GPT-5 Mini', efforts: ['low'] },
      ],
    }),
    echoLocalSearch: vi.fn().mockResolvedValue({ indexedFiles: 2, items: [] }),
    echoLocalSearchPreview: vi.fn().mockResolvedValue({
      title: '访谈核对会话',
      messages: [{ role: 'user', text: '灯火回声暗号是今晚的关键句' }, { role: 'assistant', text: '明白' }],
    }),
  },
}))

vi.mock('@/components/echo/team/EchoTeamRoomMain', () => ({ EchoTeamRoomMain: () => null }))
vi.mock('@/components/echo/EchoMaterialsPanel', () => ({ EchoMaterialsPanel: () => null }))
vi.mock('@/components/echo/EchoConfigPanel', () => ({ EchoConfigPanel: () => null }))
vi.mock('@/pages/Settings', () => ({ Settings: () => null }))
vi.mock('@/components/echo/team/EchoHoverControls', () => ({ EchoHoverControls: () => null }))
vi.mock('@/components/AcademicStageBackdrop', () => ({ AcademicStageBackdrop: () => null }))

import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { EchoSidePanel } from '@/components/echo/team/EchoSidePanel'
import { EchoTeamSidebar } from '@/components/echo/team/EchoTeamSidebar'
import { AgentEditorModal } from '@/components/echo/team/AgentEditorModal'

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

function seedOverflowTabs() {
  useEchoTeamStore.setState({
    sideTabsByTarget: {
      room: {
        activeKey: 'w-2',
        tabs: [
          { key: 'home', kind: 'home', title: '概览', pinned: true },
          { key: 'w-0', kind: 'work', title: '标签零号很长很长' },
          { key: 'w-1', kind: 'work', title: '标签一号很长很长' },
          { key: 'w-2', kind: 'work', title: '标签二号很长很长' },
        ],
      },
    },
  } as never)
}

describe('Round-5 Worker B', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    localStorage.clear()
    vi.mocked(ipc.echoTeamModels).mockReset().mockResolvedValue({
      models: [
        { id: 'gpt-5.2-codex', label: 'GPT-5.2 Codex', efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' },
        { id: 'gpt-5-mini', label: 'GPT-5 Mini', efforts: ['low'] },
      ],
    } as never)
    vi.mocked(ipc.echoLocalSearch).mockReset().mockResolvedValue({ indexedFiles: 2, items: [] } as never)
    vi.mocked(ipc.echoLocalSearchPreview).mockReset().mockResolvedValue({
      title: '访谈核对会话',
      messages: [{ role: 'user', text: '灯火回声暗号是今晚的关键句' }, { role: 'assistant', text: '明白' }],
    } as never)
    seedStores()
  })
  afterEach(() => { cleanup() })

  it('P2 学术侧栏选中态与悬停使用 Tailwind 方括号任意值透明度，无非法裸 /14 /8 类', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../src/components/echo/team/EchoTeamSidebar.tsx'), 'utf8')
    expect(src).not.toMatch(/bg-white\/14/)
    expect(src).not.toMatch(/bg-white\/8(?!\w)/)

    useEchoStore.setState({
      sessionsMeta: [{ id: 'legacy-1', title: '旧录音专题一', isMain: false, updatedAt: '2026-12-01', createdAt: '2026-12-01' } as never],
    })
    render(<EchoTeamSidebar />)
    const roomBtn = screen.getByTestId('echo-team-room-btn')
    expect(roomBtn.className).toContain('bg-white/[0.14]')
    fireEvent.click(screen.getByTestId('echo-legacy-sessions-toggle'))
    const item = screen.getByTestId('echo-legacy-session-item-legacy-1')
    expect(item.className).toContain('hover:bg-white/[0.08]')
  })

  it('P5 tabsOverflow 出现后重跑激活标签滚动补偿并调用 scrollIntoView 保持完整可见', () => {
    const scrollSpy = vi.fn()
    const prev = HTMLElement.prototype.scrollIntoView
    HTMLElement.prototype.scrollIntoView = scrollSpy
    try {
      seedOverflowTabs()
      render(<EchoSidePanel />)
      setStripGeometry(800, 800)
      scrollSpy.mockClear()

      setStripGeometry(1400, 400)
      expect(screen.getByTestId('echo-side-tab-overflow')).toBeTruthy()
      expect(scrollSpy).toHaveBeenCalled()
      const activeEl = document.querySelector('[data-tab-key="w-2"]') as HTMLElement
      expect(scrollSpy.mock.contexts).toContain(activeEl)
    } finally {
      if (prev) HTMLElement.prototype.scrollIntoView = prev
      else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView
    }
  })

  it('P6 溢出 ▾ 菜单支持完整键盘流：打开聚焦首项、ArrowDown 切换、单次 Esc 关闭并归还焦点', async () => {
    seedOverflowTabs()
    render(<EchoSidePanel />)
    setStripGeometry(1400, 400)
    const overflowBtn = screen.getByTestId('echo-side-tab-overflow') as HTMLButtonElement
    overflowBtn.focus()
    fireEvent.click(overflowBtn)
    expect(await screen.findByTestId('echo-side-tab-overflow-menu')).toBeTruthy()
    expect(document.activeElement).toBe(within(screen.getByTestId('echo-side-tab-overflow-menu')).getAllByRole('menuitem')[0])
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(screen.queryByTestId('echo-side-tab-overflow-menu')).toBeNull()
    expect(document.activeElement).toBe(overflowBtn)

    fireEvent.keyDown(overflowBtn, { key: 'ArrowDown' })
    const menu = await screen.findByTestId('echo-side-tab-overflow-menu')
    expect(menu.getAttribute('role')).toBe('menu')
    const items = within(menu).getAllByRole('menuitem')
    expect(document.activeElement).toBe(items[0])

    fireEvent.keyDown(items[0], { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[1])
    fireEvent.keyDown(items[1], { key: 'ArrowUp' })
    expect(document.activeElement).toBe(items[0])

    fireEvent.keyDown(items[0], { key: 'Escape' })
    expect(screen.queryByTestId('echo-side-tab-overflow-menu')).toBeNull()
    expect(document.activeElement).toBe(overflowBtn)

    overflowBtn.focus()
    fireEvent.keyDown(overflowBtn, { key: 'ArrowDown' })
    expect(await screen.findByTestId('echo-side-tab-overflow-menu')).toBeTruthy()
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(screen.queryByTestId('echo-side-tab-overflow-menu')).toBeNull()
    expect(document.activeElement).toBe(overflowBtn)
  })

  it('P7 内联表单点「取消」放弃草稿并清缓存，重开恢复原保存值且无恢复横幅；标签 × 仍保留草稿', async () => {
    useEchoTeamStore.getState().openSideTab('room', { key: 'agent-edit:agent-lib', kind: 'agent-edit', title: '成员设置', refId: 'agent-lib' })
    render(<EchoSidePanel />)
    const specInput = await screen.findByTestId('echo-side-agent-specialty') as HTMLInputElement
    expect(specInput.value).toBe('查资料')
    fireEvent.change(specInput, { target: { value: '取消前临时专长' } })

    const cancelBtn = screen.getByRole('button', { name: '放弃未保存修改并关闭' })
    expect(cancelBtn.textContent).toBe('取消')
    expect(cancelBtn.getAttribute('title')).toBe('放弃未保存修改并关闭')
    fireEvent.click(cancelBtn)
    expect(useEchoTeamStore.getState().sideTabsByTarget.room?.tabs.some(t => t.key === 'agent-edit:agent-lib')).toBe(false)

    act(() => {
      useEchoTeamStore.getState().openSideTab('room', { key: 'agent-edit:agent-lib', kind: 'agent-edit', title: '成员设置', refId: 'agent-lib' })
    })
    const reopenedSpec = await screen.findByTestId('echo-side-agent-specialty') as HTMLInputElement
    await waitFor(() => expect(reopenedSpec.value).toBe('查资料'))
    expect(screen.queryByTestId('echo-inline-draft-restored')).toBeNull()

    // 对比：标签 × 关闭仍保留草稿
    fireEvent.change(reopenedSpec, { target: { value: '标签叉关闭保留专长' } })
    fireEvent.click(screen.getByRole('button', { name: '关闭标签 成员设置' }))
    act(() => {
      useEchoTeamStore.getState().openSideTab('room', { key: 'agent-edit:agent-lib', kind: 'agent-edit', title: '成员设置', refId: 'agent-lib' })
    })
    const restoredSpec = await screen.findByTestId('echo-side-agent-specialty') as HTMLInputElement
    await waitFor(() => expect(restoredSpec.value).toBe('标签叉关闭保留专长'))

    // 新建成员草稿点取消后重开名字为空
    act(() => {
      useEchoTeamStore.getState().openSideTab('room', { key: 'agent-edit:new-r5', kind: 'agent-edit', title: '新增成员', refId: 'new-r5', meta: { isNew: true } })
    })
    const nameInput = await screen.findByTestId('echo-side-agent-name') as HTMLInputElement
    fireEvent.change(nameInput, { target: { value: '未保存新成员' } })
    fireEvent.click(screen.getByRole('button', { name: '放弃未保存修改并关闭' }))
    act(() => {
      useEchoTeamStore.getState().openSideTab('room', { key: 'agent-edit:new-r5', kind: 'agent-edit', title: '新增成员', refId: 'new-r5', meta: { isNew: true } })
    })
    const reopenedName = await screen.findByTestId('echo-side-agent-name') as HTMLInputElement
    expect(reopenedName.value).toBe('')
    expect(screen.queryByTestId('echo-inline-draft-restored')).toBeNull()
  })

  it('P10-UI 引用按钮状态派生自 store：未引用 -> 点击插入 -> 已引用 -> 再点取消；外部移除同步回退', async () => {
    useEchoTeamStore.getState().openSideTab('room', {
      key: 'search-result:/tmp/r5-quote.jsonl', kind: 'search-result', title: '访谈核对会话',
      meta: { filePath: '/tmp/r5-quote.jsonl', source: 'codex', snippet: '灯火回声暗号' },
    })
    render(<EchoSidePanel />)
    await screen.findByText(/灯火回声暗号是今晚的关键句/)
    const btn = screen.getByTestId('echo-local-search-quote-side')
    expect(btn.textContent).not.toContain('已引用')
    expect(btn.className).toContain('bg-[#a84627]')
    expect(useEchoTeamStore.getState().quotedRefsByTarget.room || []).toHaveLength(0)

    fireEvent.click(btn)
    await waitFor(() => expect(useEchoTeamStore.getState().quotedRefsByTarget.room || []).toHaveLength(1))
    expect(screen.getByTestId('echo-local-search-quote-side').textContent).toContain('已引用')
    expect(useEchoTeamStore.getState().quotedRefsByTarget.room![0]).toContain('灯火回声暗号')

    // 外部移除 chip 后按钮立即恢复未引用
    act(() => { useEchoTeamStore.setState({ quotedRefsByTarget: { room: [] } }) })
    expect(screen.getByTestId('echo-local-search-quote-side').textContent).not.toContain('已引用')

    // 再点一次插入，然后再点一次切换取消
    fireEvent.click(screen.getByTestId('echo-local-search-quote-side'))
    await waitFor(() => expect(useEchoTeamStore.getState().quotedRefsByTarget.room || []).toHaveLength(1))
    fireEvent.click(screen.getByTestId('echo-local-search-quote-side'))
    await waitFor(() => expect(useEchoTeamStore.getState().quotedRefsByTarget.room || []).toHaveLength(0))
    expect(screen.getByTestId('echo-local-search-quote-side').textContent).not.toContain('已引用')
  })

  it('P13 模型 combobox aria-activedescendant 指向真实 option，aria-selected 跟随高亮索引', async () => {
    render(<AgentEditorModal />)
    act(() => { useEchoTeamStore.getState().openEditor(agentLib) })
    const input = await screen.findByTestId('echo-agent-model-input') as HTMLInputElement
    expect(input.getAttribute('role')).toBe('combobox')
    expect(input.getAttribute('aria-controls')).toBe('echo-agent-model-listbox')
    fireEvent.focus(input)
    const listbox = await screen.findByTestId('echo-agent-model-options')
    await waitFor(() => expect(within(listbox).getAllByRole('option')).toHaveLength(2))

    await waitFor(() => {
      const activeId = input.getAttribute('aria-activedescendant')
      expect(activeId).toBeTruthy()
      const el = document.getElementById(activeId!)
      expect(el).not.toBeNull()
      expect(el!.getAttribute('role')).toBe('option')
      expect(el!.getAttribute('aria-selected')).toBe('true')
    })
    expect(input.getAttribute('aria-activedescendant')).toBe('echo-agent-model-opt-0')
    expect(screen.getByTestId('echo-agent-model-option-gpt-5.2-codex').getAttribute('aria-selected')).toBe('true')

    fireEvent.keyDown(input, { key: 'ArrowDown' })
    await waitFor(() => expect(input.getAttribute('aria-activedescendant')).toBe('echo-agent-model-opt-1'))
    const activeOpt = document.getElementById('echo-agent-model-opt-1')!
    expect(activeOpt.getAttribute('data-testid')).toBe('echo-agent-model-option-gpt-5-mini')
    expect(activeOpt.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('echo-agent-model-option-gpt-5.2-codex').getAttribute('aria-selected')).toBe('false')

    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByTestId('echo-agent-model-options')).toBeNull()
  })

  it('P15 模型与语音页侧栏入口文案统一为「Agent 团队运行参数 ›」', () => {
    useEchoTeamStore.getState().openSideTab('room', { key: 'special:service', kind: 'service', title: '模型语音' })
    render(<EchoSidePanel />)
    expect(screen.getByText('Agent 团队运行参数 ›')).toBeTruthy()
    expect(screen.queryByText('Agent Team 运行参数 ›')).toBeNull()
  })

  it('P17 历史检索空态区分未搜索提示与已搜索零结果', async () => {
    useEchoTeamStore.getState().openSideTab('room', { key: 'special:search', kind: 'search', title: '历史检索' })
    vi.mocked(ipc.echoLocalSearch).mockRejectedValueOnce(new Error('mock initial failure'))
    const r1 = render(<EchoSidePanel />)
    await waitFor(() => expect(screen.queryByText('输入关键词搜索，或点击「搜索」刷新')).not.toBeNull())
    expect(screen.queryByTestId('echo-local-search-no-results')).toBeNull()
    r1.unmount()

    render(<EchoSidePanel />)
    // 初始空查询加载不算已搜索，只有用户显式提交非空关键词才算
    await waitFor(() => expect(vi.mocked(ipc.echoLocalSearch).mock.calls.length).toBeGreaterThanOrEqual(2))
    expect(screen.queryByText('输入关键词搜索，或点击「搜索」刷新')).not.toBeNull()
    expect(screen.queryByTestId('echo-local-search-no-results')).toBeNull()

    const input = screen.getByTestId('echo-local-search-input')
    fireEvent.change(input, { target: { value: '绝不匹配的关键词xyz' } })
    fireEvent.click(screen.getByTestId('echo-local-search-run'))
    const noResults = await screen.findByTestId('echo-local-search-no-results')
    expect(noResults.textContent).toBe('没有找到匹配关键词的历史，试试缩短关键词或切换来源')
    expect(screen.queryByText('输入关键词搜索，或点击「搜索」刷新')).toBeNull()
  })
})

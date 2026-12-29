import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, within, act } from '@testing-library/react'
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
    echoGetTranscript: vi.fn().mockResolvedValue(null),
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
    echoTeamUpsertAgent: vi.fn(async (input: Record<string, unknown>) => ({ ok: true, agent: { ...agentLib, ...input } })),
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
    echoLocalSearch: vi.fn().mockResolvedValue({ indexedFiles: 1, items: [] }),
    echoLocalSearchPreview: vi.fn().mockResolvedValue({ title: '访谈核对会话', messages: [{ role: 'user', text: '灯火回声暗号是今晚的关键句' }, { role: 'assistant', text: '明白' }] }),
  },
}))

vi.mock('@/components/echo/team/EchoTeamRoomMain', () => ({ EchoTeamRoomMain: () => null }))
vi.mock('@/components/echo/EchoMaterialsPanel', () => ({ EchoMaterialsPanel: () => null }))
vi.mock('@/components/echo/EchoConfigPanel', () => ({ EchoConfigPanel: () => null }))
vi.mock('@/pages/Settings', () => ({ Settings: () => null }))
vi.mock('@/components/echo/team/EchoHoverControls', () => ({ EchoHoverControls: () => null }))

import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { Echo } from '@/pages/Echo'
import { EchoSidePanel, clampEchoSidePanelWidth } from '@/components/echo/team/EchoSidePanel'
import { EchoTeamSidebar } from '@/components/echo/team/EchoTeamSidebar'
import { AgentEditorModal } from '@/components/echo/team/AgentEditorModal'

const mainAgent = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true,
  harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace',
  createdAt: '1', updatedAt: '1',
}
const agentLib: EchoAgentProfile = {
  id: 'agent-lib', name: '资料专家', avatarId: 'yier', specialty: '查资料', harness: 'codex',
  model: null, reasoningEffort: null, soul: '原准则', skillNames: ['parlor-notes'], permissionPreset: 'workspace',
  createdAt: '2', updatedAt: '2',
} as EchoAgentProfile
const writerAgent = {
  ...agentLib, id: 'agent-w', name: '写作专家', avatarId: 'mochi', specialty: '润色',
} as EchoAgentProfile

function seedStores(overrides?: { team?: Record<string, unknown>; echo?: Record<string, unknown>; main?: Record<string, unknown> }) {
  useStore.setState({
    briefingTheme: 'academic', currentPage: 'echo', writingUIFontSize: 'base',
    paintingPlateEnabled: false, htmlDeleteFlush: null,
    ...overrides?.main,
  } as never)
  useEchoStore.setState({
    tab: 'chat', session: null, sessionsMeta: [], streaming: false,
    materials: [{ id: 'm-1', title: '访谈录音一号', status: 'ready', sourceType: 'pick', provider: 'local' }],
    mountedMaterialId: null, error: null, sourceDrawer: null, skills: [],
    ...overrides?.echo,
  } as never)
  useEchoTeamStore.setState({
    initialized: true, agents: [mainAgent, agentLib, writerAgent], roomItems: [],
    privateThreads: {}, runningByKey: {}, artifacts: { 'main-assistant': [{ name: '产物A.md', path: '/a.md', size: 1024, mtimeMs: 1 }] },
    memoryFiles: { 'main-assistant': ['MEMORY.md'] }, activeTarget: 'room', privateTab: 'chat',
    draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: {}, error: null, preview: null,
    editorOpen: null, sidePanelOpen: true, sideTabsByTarget: {},
    ...overrides?.team,
  } as never)
}

function openSideTabDirect(tab: { key: string; kind: EchoSideTabKindLike; title: string; refId?: string; meta?: Record<string, unknown> }) {
  useEchoTeamStore.getState().openSideTab('room', tab as never)
}
type EchoSideTabKindLike = Parameters<typeof useEchoTeamStore.getState.openSideTab>[1]['kind']

describe('Echo critique Worker 2 · 侧栏/标签/成员表单', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    localStorage.clear()
    seedStores()
  })
  afterEach(() => { cleanup() })

  describe('F7 SideRow 键盘与嵌套按钮', () => {
    it('挂载按钮与打开行是并列原生 button，Enter/点击只触发挂载不打开标签', () => {
      render(<EchoSidePanel />)
      const openBtn = screen.getByTestId('echo-side-material-m-1')
      expect(openBtn.tagName).toBe('BUTTON')
      expect(openBtn.closest('div[role="button"]')).toBeNull()
      expect(openBtn.querySelector('button')).toBeNull()

      const rowWrap = openBtn.parentElement!
      const actionBtn = within(rowWrap).getByRole('button', { name: '挂载' }) as HTMLButtonElement
      expect(actionBtn.tagName).toBe('BUTTON')
      expect(actionBtn.parentElement!.className).toContain('group-focus-within:opacity-100')
      expect(actionBtn.parentElement!.className).toContain('group-hover:opacity-100')

      actionBtn.focus()
      expect(actionBtn).toHaveFocus()
      fireEvent.keyDown(actionBtn, { key: 'Enter', bubbles: true })
      expect(useEchoTeamStore.getState().sideTabsByTarget.room?.activeKey || 'home').toBe('home')

      fireEvent.click(actionBtn)
      expect(useEchoStore.getState().mountedMaterialId).toBe('m-1')
      expect(useEchoTeamStore.getState().sideTabsByTarget.room?.activeKey || 'home').toBe('home')
    })
  })

  describe('F11 / F16 / F41 对比度与图标按钮', () => {
    it('报纸版内联高级设置为深字带边框按钮，文件夹图标按钮有 aria-label 与 28px 命中区', () => {
      seedStores({ main: { briefingTheme: 'newspaper' } })
      openSideTabDirect({ key: 'agent-edit:agent-lib', kind: 'agent-edit', title: '成员设置', refId: 'agent-lib' })
      const { rerender } = render(<EchoSidePanel />)
      const adv = screen.getByRole('button', { name: '高级设置' })
      expect(adv.className).toContain('text-[#5f5348]')
      expect(adv.className).not.toContain('text-parchment/55')
      expect(adv.className).toContain('border')
      expect(adv.className).toContain('px-2.5')
      expect(adv.className).toContain('py-1')
      expect(adv.className).toContain('rounded-lg')
      expect(adv.className).toMatch(/\bborder-black/)

      act(() => { openSideTabDirect({ key: 'artifact:main-assistant:产物A.md', kind: 'artifact', title: '产物A.md', refId: '产物A.md', meta: { agentId: 'main-assistant' } }) })
      const folderBtn = screen.getByRole('button', { name: '在文件夹中打开' })
      expect(folderBtn.getAttribute('aria-label')).toBe('在文件夹中打开')
      expect(folderBtn.className).toContain('w-7')
      expect(folderBtn.className).toContain('h-7')
      expect(folderBtn.className).toContain('text-[#5f5348]')
      expect(Number(folderBtn.querySelector('svg')?.getAttribute('width'))).toBeGreaterThanOrEqual(14)

      useStore.setState({ briefingTheme: 'academic' })
      act(() => { openSideTabDirect({ key: 'agent-edit:agent-lib', kind: 'agent-edit', title: '成员设置', refId: 'agent-lib' }) })
      rerender(<EchoSidePanel />)
      expect(screen.getByRole('button', { name: '高级设置' }).className).toContain('text-parchment/80')
    })

    it('F16 主对话行精简为 16px 线性图标+主对话名称，无成员数与掌管副标题；新增钮 hover 浮现', () => {
      seedStores({ main: { briefingTheme: 'newspaper' } })
      render(<EchoTeamSidebar />)
      const roomBtn = screen.getByTestId('echo-team-room-btn')
      expect(roomBtn.textContent).toContain('主对话')
      expect(roomBtn.textContent).not.toContain('位成员')
      expect(roomBtn.textContent).not.toContain('掌管')
      expect(roomBtn.querySelector('img')).toBeNull()
      expect(roomBtn.querySelector('svg')?.getAttribute('width')).toBe('16')
      const addBtn = screen.getByTestId('echo-team-add-agent')
      expect(addBtn.className).toContain('opacity-60')
      expect(addBtn.className).toContain('group-hover/side:opacity-100')
    })
  })

  describe('F12 / F22 / F39 内联成员表单模型与草稿', () => {
    it('内联表单提供成员模型与思考强度下拉并随保存提交，底部入口直接打开成员模型设置', async () => {
      openSideTabDirect({ key: 'agent-edit:agent-lib', kind: 'agent-edit', title: '成员设置', refId: 'agent-lib' })
      render(<EchoSidePanel />)
      const modelSelect = await screen.findByTestId('echo-side-agent-model') as HTMLSelectElement
      expect(modelSelect.tagName).toBe('SELECT')
      expect(screen.getByText('成员模型')).toBeTruthy()
      await waitFor(() => expect(within(modelSelect).getByRole('option', { name: 'GPT-5.2 Codex' })).toBeTruthy())
      expect(within(modelSelect).getByRole('option', { name: '跟随团队/默认模型' })).toBeTruthy()

      fireEvent.change(modelSelect, { target: { value: 'gpt-5.2-codex' } })
      const effortSelect = screen.getByTestId('echo-side-agent-effort') as HTMLSelectElement
      expect(effortSelect.tagName).toBe('SELECT')
      fireEvent.change(effortSelect, { target: { value: 'low' } })
      expect(screen.getByText(/常用设置/)).toBeTruthy()

      fireEvent.click(screen.getByTestId('echo-side-agent-save'))
      await waitFor(() => expect(ipc.echoTeamUpsertAgent).toHaveBeenCalledWith(expect.objectContaining({
        id: 'agent-lib', model: 'gpt-5.2-codex', reasoningEffort: 'low',
      })))
    })

    it('F12 成员编辑标签直接打开主助理模型设置而不离开聊天', async () => {
      openSideTabDirect({ key: 'agent-edit:main-assistant', kind: 'agent-edit', title: '主助理', refId: 'main-assistant' })
      render(<EchoSidePanel />)
      await screen.findByTestId('echo-side-agent-name')
      const ts = useEchoTeamStore.getState().sideTabsByTarget.room!
      const active = ts.tabs.find(t => t.key === ts.activeKey)!
      expect(active.kind).toBe('agent-edit')
      expect(active.refId).toBe('main-assistant')
      expect(useEchoStore.getState().tab).toBe('chat')
    })

    it('F39 未保存草稿卸载重挂后恢复并可清除，保存成功后清空缓存', async () => {
      openSideTabDirect({ key: 'agent-edit:agent-lib', kind: 'agent-edit', title: '成员设置', refId: 'agent-lib' })
      const r1 = render(<EchoSidePanel />)
      const input1 = await screen.findByTestId('echo-side-agent-name') as HTMLInputElement
      fireEvent.change(input1, { target: { value: '未保存的名字草稿' } })
      r1.unmount()

      render(<EchoSidePanel />)
      const input2 = await screen.findByTestId('echo-side-agent-name') as HTMLInputElement
      expect(input2.value).toBe('未保存的名字草稿')
      const restoredBanner = screen.getByTestId('echo-inline-draft-restored')
      expect(restoredBanner.textContent).toContain('恢复上次未保存草稿')

      fireEvent.click(within(restoredBanner).getByRole('button'))
      expect((screen.getByTestId('echo-side-agent-name') as HTMLInputElement).value).toBe('资料专家')
      expect(screen.queryByTestId('echo-inline-draft-restored')).toBeNull()

      fireEvent.change(screen.getByTestId('echo-side-agent-name'), { target: { value: '保存后的名字' } })
      vi.mocked(ipc.echoTeamUpsertAgent).mockResolvedValueOnce({ ok: true, agent: { ...agentLib, name: '资料专家' } } as never)
      fireEvent.click(screen.getByTestId('echo-side-agent-save'))
      await waitFor(() => expect(ipc.echoTeamUpsertAgent).toHaveBeenCalled())

      act(() => { openSideTabDirect({ key: 'agent-edit:agent-lib', kind: 'agent-edit', title: '成员设置', refId: 'agent-lib' }) })
      const reopenedInput = await screen.findByTestId('echo-side-agent-name') as HTMLInputElement
      await waitFor(() => expect(reopenedInput.value).toBe('资料专家'))
      expect(screen.queryByTestId('echo-inline-draft-restored')).toBeNull()
    })
  })

  describe('F14 逐字稿不再静默截断', () => {
    it('95 句逐字稿全部可读并显示总数', async () => {
      vi.mocked(ipc.echoGetTranscript).mockResolvedValueOnce({
        recordingId: 'm-1', title: '访谈录音一号', sourceType: 'audio', provider: 'local', model: 'm', durationSec: 600, createdAt: 'x',
        segments: Array.from({ length: 95 }, (_, i) => ({ index: i + 1, startSec: i * 5, endSec: i * 5 + 5, text: `逐字稿第${i + 1}句内容` })),
      } as never)
      openSideTabDirect({ key: 'material:m-1', kind: 'material', title: '访谈录音一号', refId: 'm-1' })
      render(<EchoSidePanel />)
      await screen.findByText('逐字稿第95句内容')
      expect(screen.getByText('逐字稿第1句内容')).toBeVisible()
      expect(screen.getByText(/共 95 句/)).toBeVisible()
    })
  })

  describe('F18 左栏运行状态不全员误亮', () => {
    it('仅 room running 时主群聊显示正在回复指示且成员不亮绿点，私聊 running 才亮成员点', () => {
      seedStores({ team: { runningByKey: { room: true } } })
      const { rerender } = render(<EchoTeamSidebar />)
      expect(screen.getByTestId('echo-room-running-indicator')).toBeTruthy()
      expect(screen.getByTestId('echo-room-running-indicator').getAttribute('title')).toBe('正在回复')
      expect(screen.getByTestId('echo-team-room-btn').textContent).not.toContain('正在回复')
      expect(screen.queryByTestId('echo-agent-running-dot-agent-lib')).toBeNull()
      expect(screen.queryByTestId('echo-agent-running-dot-agent-w')).toBeNull()

      useEchoTeamStore.setState({ runningByKey: { 'private:agent-lib': true } })
      rerender(<EchoTeamSidebar />)
      expect(screen.queryByTestId('echo-agent-running-dot-agent-lib')).not.toBeNull()
      expect(screen.queryByTestId('echo-agent-running-dot-agent-w')).toBeNull()
      expect(screen.queryByTestId('echo-room-running-indicator')).toBeNull()
    })
  })

  describe('F19 / F20 / F30 标签溢出、关闭键与完整标题', () => {
    it('溢出下拉列出全部非首页标签并可切换关闭菜单；非激活关闭键在 DOM 且 ≥24px；D26 顺序不变', () => {
      const tabTitles = [
        '第一段很长的任务标题需要完整展示在标签提示与下拉列表里甲',
        '第二段很长的任务标题需要完整展示在标签提示与下拉列表里乙',
        '第三段很长的任务标题需要完整展示在标签提示与下拉列表里丙',
        '第四段很长的任务标题需要完整展示在标签提示与下拉列表里丁',
      ]
      seedStores({
        team: {
          sideTabsByTarget: {
            room: {
              activeKey: 'w-0',
              tabs: [{ key: 'home', kind: 'home', title: '概览', pinned: true }, ...tabTitles.map((title, i) => ({ key: `w-${i}`, kind: 'work', title }))],
            },
          },
        },
      })
      render(<EchoSidePanel />)
      const plus = screen.getByTestId('echo-side-panel-new-tab')
      expect(plus.nextElementSibling).toBeNull()
      expect(screen.queryByTestId('echo-side-panel-toggle')).toBeNull()

      const strip = document.querySelector('[data-testid="echo-side-panel"] .overflow-x-auto') as HTMLElement
      Object.defineProperty(strip, 'scrollWidth', { value: 1200, configurable: true })
      Object.defineProperty(strip, 'clientWidth', { value: 320, configurable: true })
      fireEvent(window, new Event('resize'))
      const overflowBtn = screen.getByTestId('echo-side-tab-overflow')
      expect(overflowBtn).toBeVisible()
      expect(overflowBtn.className).toContain('shrink-0')
      fireEvent.click(overflowBtn)
      const menu = screen.getByTestId('echo-side-tab-overflow-menu')
      expect(menu).toBeVisible()
      for (const title of tabTitles) {
        expect(within(menu).getByText(title)).toBeTruthy()
      }
      fireEvent.click(within(menu).getByText(tabTitles[2]))
      expect(useEchoTeamStore.getState().sideTabsByTarget.room!.activeKey).toBe('w-2')
      expect(screen.queryByTestId('echo-side-tab-overflow-menu')).toBeNull()

      const nonActiveClose = screen.getByRole('button', { name: `关闭标签 ${tabTitles[0]}` })
      expect(getComputedStyle(nonActiveClose).display).not.toBe('none')
      expect(nonActiveClose.className).not.toContain('hidden')
      expect(nonActiveClose.className).toContain('opacity-0')
      expect(nonActiveClose.className).toContain('group-hover:opacity-100')
      expect(nonActiveClose.className).toContain('group-focus-within:opacity-100')
      expect(nonActiveClose.className).toContain('focus-visible:opacity-100')
      expect(nonActiveClose.className).toContain('min-w-6')
      expect(nonActiveClose.className).toContain('min-h-6')

      fireEvent.click(nonActiveClose)
      const afterClose = useEchoTeamStore.getState().sideTabsByTarget.room!
      expect(afterClose.tabs.some(t => t.key === 'w-0')).toBe(false)
      expect(afterClose.activeKey).toBe('w-2')
    })

    it('F30 点击工作记录打开完整任务标题标签并带 truncate 与 title 提示', () => {
      const longTask = '请核对访谈原话里关于注意力机制的完整表述并整理成引用卡'
      seedStores({
        team: {
          roomItems: [{ id: 'w-long', seq: 1, createdAt: 10, kind: 'delegation', authorId: 'main-assistant', authorName: '主助理', targetAgentId: 'agent-lib', targetAgentName: '资料专家', task: longTask, text: '', status: 'done' }],
        },
      })
      render(<EchoSidePanel />)
      fireEvent.click(screen.getByTestId('echo-side-work-row-w-long'))
      const ts = useEchoTeamStore.getState().sideTabsByTarget.room!
      const workTab = ts.tabs.find(t => t.kind === 'work')!
      expect(workTab.title).toBe(longTask)
      const tabBtn = screen.getByTestId(`echo-side-tab-${workTab.key}`)
      expect(tabBtn.getAttribute('title')).toBe(longTask)
      expect(tabBtn.querySelector('.truncate')).not.toBeNull()
    })
  })

  describe('F26 / F27 / F28 首页分组按钮语义', () => {
    it('录音组 ＋ 直接导入音频文件且不自动挂载第一条；≤3 产物无全部按钮；范围按钮文案与 ▾ 常显', () => {
      const mountSpy = vi.fn()
      const importSpy = vi.fn().mockResolvedValue({ materialIds: [] })
      useEchoStore.setState({ mountMaterial: mountSpy, importAudioFromSidebar: importSpy } as never)
      seedStores({ main: { currentPage: 'settings' } })
      useEchoStore.setState({ tab: 'chat', mountMaterial: mountSpy, importAudioFromSidebar: importSpy } as never)
      render(<EchoSidePanel />)

      const addBtn = screen.getByRole('button', { name: '添加录音素材' })
      expect(addBtn.getAttribute('title')).toBe('导入音频文件')
      fireEvent.click(addBtn)
      expect(mountSpy).not.toHaveBeenCalled()
      expect(importSpy).toHaveBeenCalledTimes(1)
      expect(useEchoStore.getState().tab).toBe('chat')
      expect(useStore.getState().currentPage).toBe('settings')

      const artGroup = screen.getByTestId('echo-side-group-artifacts')
      expect(within(artGroup).queryByRole('button', { name: /^全部$|^查看全部$|^收起$/ })).toBeNull()

      const scopeBtn = screen.getByTestId('echo-side-scope')
      expect(scopeBtn.textContent).toContain('产物：当前群聊')
      expect(scopeBtn.textContent).toContain('▾')
      fireEvent.click(scopeBtn)
      expect(scopeBtn.textContent).toContain('产物：全部成员')
      expect(scopeBtn.textContent).toContain('▾')
    })
  })

  describe('F29 侧栏拖拽调宽', () => {
    it('默认 312px，拖拽夹在 260–760 并持久化 localStorage，键盘方向键步进 24px', () => {
      render(<EchoSidePanel />)
      const aside = screen.getByTestId('echo-side-panel')
      expect(aside.style.width).toBe('312px')
      expect(aside.className).not.toContain('w-[312px]')
      expect(clampEchoSidePanelWidth(100)).toBe(260)
      expect(clampEchoSidePanelWidth(700)).toBe(700)
      expect(clampEchoSidePanelWidth(900)).toBe(760)
      expect(clampEchoSidePanelWidth(NaN)).toBe(312)

      const handle = screen.getByTestId('echo-side-resize-handle')
      expect(handle.getAttribute('role')).toBe('separator')
      expect(handle.getAttribute('aria-orientation')).toBe('vertical')

      fireEvent.pointerDown(handle, { clientX: 400, pointerId: 1 })
      fireEvent.pointerMove(window, { clientX: 300, pointerId: 1 })
      expect(aside.style.width).toBe('412px')
      fireEvent.pointerMove(window, { clientX: 900, pointerId: 1 })
      expect(aside.style.width).toBe('260px')
      fireEvent.pointerMove(window, { clientX: -300, pointerId: 1 })
      expect(aside.style.width).toBe('760px')
      fireEvent.pointerUp(window, { pointerId: 1 })
      expect(localStorage.getItem('studyparlor.echo.sidePanelWidth')).toBe('760')

      fireEvent.keyDown(handle, { key: 'ArrowLeft' })
      expect(aside.style.width).toBe('760px')
      fireEvent.keyDown(handle, { key: 'ArrowRight' })
      expect(aside.style.width).toBe('736px')
      expect(Number(localStorage.getItem('studyparlor.echo.sidePanelWidth'))).toBe(736)
    })
  })

  describe('F40 与字体缩放契约（Echo.tsx）', () => {
    it('底部图标与 11px 文字在同一 button 内，.echo-rail-theme button 单次点击切主题，根 div 带 --echo-font-scale', () => {
      render(<Echo />)
      const settingsBtn = screen.getByTestId('echo-bottom-settings-btn')
      const coverBtn = screen.getByTestId('echo-rail-back-cover')
      expect(settingsBtn.textContent).toContain('设置')
      expect(settingsBtn.className).toContain('flex-col')
      expect(within(settingsBtn).getByText('设置').className).toContain('text-[11px]')
      expect(coverBtn.textContent).toContain('封面')
      expect(within(coverBtn).getByText('封面').className).toContain('text-[11px]')
      expect(settingsBtn.querySelectorAll('span')).toHaveLength(1)

      const themeWrap = document.querySelector('.echo-rail-theme')!
      expect(themeWrap).not.toBeNull()
      expect(themeWrap.querySelectorAll('button')).toHaveLength(1)
      const themeBtn = themeWrap.querySelector('button')!
      expect(useStore.getState().briefingTheme).toBe('academic')
      fireEvent.click(themeBtn)
      expect(useStore.getState().briefingTheme).toBe('newspaper')

      const pageRoot = screen.getByTestId('echo-page')
      expect(pageRoot.style.getPropertyValue('--echo-font-scale')).toBe('1')
      act(() => { useStore.setState({ writingUIFontSize: 'lg' } as never) })
      expect(Number(pageRoot.style.getPropertyValue('--echo-font-scale'))).toBeGreaterThan(1)
    })
  })

  describe('F42 / F43 弹窗 combobox 与 effort select', () => {
    it('无 datalist，模型下拉可见过滤且键盘选择，Escape 只关列表，思考强度受控 select', async () => {
      act(() => { useEchoTeamStore.getState().openEditor(agentLib) })
      render(<AgentEditorModal />)
      const modal = await screen.findByTestId('echo-agent-editor-modal')
      expect(modal.querySelector('datalist')).toBeNull()
      await waitFor(() => expect(vi.mocked(ipc.echoTeamModels)).toHaveBeenCalled())

      const input = screen.getByTestId('echo-agent-model-input') as HTMLInputElement
      expect(input.getAttribute('role')).toBe('combobox')
      expect(input.getAttribute('placeholder')).toBe('Codex 默认模型')
      expect(screen.queryByTestId('echo-agent-model-options')).toBeNull()

      fireEvent.click(input)
      const listbox = await screen.findByTestId('echo-agent-model-options')
      expect(listbox).toBeVisible()
      expect(within(listbox).getByTestId('echo-agent-model-option-gpt-5.2-codex')).toBeVisible()

      fireEvent.change(input, { target: { value: 'mini' } })
      expect(screen.getByTestId('echo-agent-model-option-gpt-5-mini')).toBeVisible()
      expect(screen.queryByTestId('echo-agent-model-option-gpt-5.2-codex')).toBeNull()

      fireEvent.keyDown(input, { key: 'ArrowDown' })
      fireEvent.keyDown(input, { key: 'ArrowDown' })
      fireEvent.keyDown(input, { key: 'ArrowUp' })
      fireEvent.keyDown(input, { key: 'Enter' })
      expect((screen.getByTestId('echo-agent-model-input') as HTMLInputElement).value).toBe('gpt-5-mini')
      expect(screen.queryByTestId('echo-agent-model-options')).toBeNull()

      fireEvent.click(input)
      expect(await screen.findByTestId('echo-agent-model-options')).toBeVisible()
      fireEvent.keyDown(input, { key: 'Escape' })
      expect(screen.queryByTestId('echo-agent-model-options')).toBeNull()
      expect(screen.getByTestId('echo-agent-editor-modal')).toBeTruthy()
      expect(useEchoTeamStore.getState().editorOpen).not.toBeNull()

      // 切回完整模型以验证 efforts 选项
      fireEvent.change(input, { target: { value: 'gpt-5.2-codex' } })
      fireEvent.click(screen.getByTestId('echo-agent-model-option-gpt-5.2-codex'))
      const effortSelect = screen.getByTestId('echo-agent-effort-select') as HTMLSelectElement
      expect(effortSelect.tagName).toBe('SELECT')
      const values = Array.from(effortSelect.options).map(o => o.value)
      expect(values).toContain('')
      expect(values).toContain('low')
      expect(values).toContain('medium')
      expect(values).toContain('high')
      fireEvent.change(effortSelect, { target: { value: 'medium' } })
      expect(effortSelect.value).toBe('medium')

      fireEvent.change(screen.getByTestId('echo-agent-name-input'), { target: { value: '资料专家' } })
      vi.mocked(ipc.echoTeamUpsertAgent).mockResolvedValueOnce({ ok: true, agent: { ...agentLib } } as never)
      await act(async () => { fireEvent.click(screen.getByTestId('echo-agent-save')) })
      expect(ipc.echoTeamUpsertAgent).toHaveBeenCalledWith(expect.objectContaining({ model: 'gpt-5.2-codex', reasoningEffort: 'medium' }))
    })

    it('已有非标准 effort 保存值保留为选项不静默丢失', async () => {
      act(() => { useEchoTeamStore.getState().openEditor({ ...agentLib, reasoningEffort: 'custom-depth' } as EchoAgentProfile) })
      render(<AgentEditorModal />)
      const effortSelect = await screen.findByTestId('echo-agent-effort-select') as HTMLSelectElement
      await waitFor(() => expect(Array.from(effortSelect.options).map(o => o.value)).toContain('custom-depth'))
      expect(effortSelect.value).toBe('custom-depth')
    })
  })

  describe('F34 引用正文在前来源在后', () => {
    it('引用字符串以正文摘录开头、来源说明结尾', async () => {
      openSideTabDirect({ key: 'search-result:/tmp/s1.jsonl', kind: 'search-result', title: '访谈核对会话', meta: { filePath: '/tmp/s1.jsonl', source: 'codex', snippet: '灯火回声暗号' } })
      render(<EchoSidePanel />)
      await screen.findByText(/灯火回声暗号是今晚的关键句/)
      fireEvent.click(screen.getByTestId('echo-local-search-quote-side'))
      const refs = useEchoTeamStore.getState().quotedRefsByTarget.room || []
      const q = refs[refs.length - 1] || ''
      expect(q.indexOf('灯火回声暗号')).toBeGreaterThanOrEqual(0)
      expect(q.indexOf('灯火回声暗号')).toBeLessThan(q.indexOf('来源：'))
      expect(q.endsWith('只读参考）')).toBe(true)
      expect(q).toContain('《访谈核对会话》')
    })
  })

  describe('F47 / F49 / F50 / F53 展品、徽章与新标签页居中工具卡', () => {
    it('新标签页为居中的 3 张纵向工具卡，无顶部提示块与右侧 meta，无旧画框或服务跳转工具', () => {
      render(<EchoSidePanel />)
      fireEvent.click(screen.getByTestId('echo-side-panel-new-tab'))
      const nt = screen.getByTestId('echo-side-newtab-page')
      expect(within(nt).queryByText('工具页')).toBeNull()
      expect(within(nt).queryByText('工具与文件')).toBeNull()
      expect(within(nt).queryByText('点选后在当前标签页打开')).toBeNull()
      expect(within(nt).queryByText('侧栏工具')).toBeNull()
      expect(within(nt).queryByText('目录')).toBeNull()
      expect(within(nt).queryByText('网页')).toBeNull()
      expect(within(nt).queryByText('检索')).toBeNull()
      const list = screen.getByTestId('echo-side-newtab-tool-list')
      expect(list.children.length).toBe(3)
      expect(list.className).toContain('flex-col')
      const cards = [
        screen.getByTestId('echo-side-newtab-tool-workspace'),
        screen.getByTestId('echo-side-newtab-tool-browser'),
        screen.getByTestId('echo-side-newtab-tool-search'),
      ]
      const metas = ['目录', '网页', '检索']
      cards.forEach((card, i) => {
        expect(card.tagName).toBe('BUTTON')
        expect(card.type).toBe('button')
        expect(card.className).toContain('flex-col')
        expect(card.className).toContain('items-center')
        expect(card.className).toContain('text-center')
        expect(within(card).queryByText(metas[i])).toBeNull()
        expect(card.querySelectorAll('svg')).toHaveLength(1)
        const svg = card.querySelector('svg')
        expect(svg?.getAttribute('width')).toBe('22')
        const desc = i === 0 ? '浏览产物与记忆文件，打开工作区目录' : i === 1 ? '内置网页浏览与收藏，与夜航简报同源' : '检索 Codex / Claude 等本机会话并引用'
        const descEl = within(card).getByText(desc)
        expect(descEl.className).not.toContain('truncate')
      })
      expect(within(nt).getByText('常用文件与记忆')).toBeTruthy()
      expect(screen.getByTestId('echo-side-newtab-memory-index')).toBeTruthy()
      expect(screen.queryByTestId('echo-side-newtab-tool-exhibit')).toBeNull()
      expect(screen.queryByTestId('echo-side-newtab-tool-runtime')).toBeNull()
    })
  })
})


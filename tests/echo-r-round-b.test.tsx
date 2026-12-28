import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, within, act } from '@testing-library/react'
import fs from 'node:fs'
import os from 'node:os'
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
      models: [{ id: 'gpt-5.2-codex', label: 'GPT-5.2 Codex', efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' }],
    }),
    echoLocalSearch: vi.fn().mockResolvedValue({ indexedFiles: 2, items: [] }),
    echoLocalSearchPreview: vi.fn().mockResolvedValue({ title: '预览会话', messages: [] }),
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
import { LocalSearchService } from '@electron/lib/echo/local-search/service'
import { Echo } from '@/pages/Echo'
import { EchoSidePanel } from '@/components/echo/team/EchoSidePanel'
import { EchoTeamSidebar } from '@/components/echo/team/EchoTeamSidebar'
import { AgentEditorModal } from '@/components/echo/team/AgentEditorModal'
import { LocalSearchModal } from '@/components/echo/team/LocalSearchModal'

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

function seedStores(teamOverrides: Record<string, unknown> = {}, mainOverrides: Record<string, unknown> = {}) {
  useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', toast: null, ...mainOverrides } as never)
  useEchoStore.setState({
    tab: 'chat', sourceDrawer: null, skills: [], materials: [], error: null, composerDraft: null,
  } as never)
  useEchoTeamStore.setState({
    initialized: true, agents: [mainAgent, agentLib], roomItems: [], privateThreads: {}, runningByKey: {},
    artifacts: {}, memoryFiles: {}, activeTarget: 'room', privateTab: 'chat', draftsByTarget: {}, mentionsByTarget: {},
    quotedRefsByTarget: {}, error: null, preview: null, editorOpen: null, localSearchOpen: false, sidePanelOpen: true, sideTabsByTarget: {},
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

describe('Round-3 Worker B · R 项修复', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    localStorage.clear()
    seedStores()
  })
  afterEach(() => { cleanup() })

  describe('R7 后端 preview 命中窗口', () => {
    let home: string
    beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-preview-r3b-')) })
    afterEach(() => { fs.rmSync(home, { recursive: true, force: true }) })

    it('带 query 返回命中点前后窗口与正确 hitIndex；无 query 保持末 120 条；正文未命中省略 hitIndex', () => {
      const dir = path.join(home, 'codex', 'sessions')
      fs.mkdirSync(dir, { recursive: true })
      const file = path.join(dir, 'rollout-test-preview.jsonl')
      const lines = [
        JSON.stringify({ type: 'session_meta', payload: { id: 'p-1', cwd: '/demo' } }),
        ...Array.from({ length: 40 }, (_, i) => {
          const role = i % 2 ? 'assistant' : 'user'
          return JSON.stringify({
            type: 'response_item',
            payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text: i === 30 ? '昨晚想到一个灯火回声暗号，值得存进记忆。' : `普通对话内容第${i}句` }] },
          })
        }),
      ].join('\n')
      fs.writeFileSync(file, lines)
      const svc = new LocalSearchService({ roots: { codex: [path.join(home, 'codex', 'sessions')] } })

      const legacy = svc.preview(file, 'codex')
      expect(legacy.messages.length).toBe(40)
      expect(legacy.hitIndex).toBeUndefined()

      const hit = svc.preview(file, 'codex', '灯火回声暗号')
      expect(hit.hitIndex).toBeDefined()
      expect(hit.messages[hit.hitIndex!].text).toContain('灯火回声暗号')
      expect(hit.messages.length).toBe(24)
      expect(hit.hitIndex).toBe(14)

      const miss = svc.preview(file, 'codex', '完全不存在的句子xyz')
      expect(miss.hitIndex).toBeUndefined()
      expect(miss.messages.length).toBe(24)
    })
  })

  describe('R3 / R10 / R15 AgentEditorModal', () => {
    it('dialog 语义、aria-modal、标题关联、模型 aria-label、挂载聚焦与 Tab 焦点圈定', async () => {
      render(<button type="button" data-testid="outside-btn">外部按钮</button>)
      const outside = screen.getByTestId('outside-btn') as HTMLButtonElement
      outside.focus()
      act(() => { useEchoTeamStore.getState().openEditor(agentLib) })
      render(<AgentEditorModal />)
      const modal = await screen.findByTestId('echo-agent-editor-modal')
      expect(modal.getAttribute('role')).toBe('dialog')
      expect(modal.getAttribute('aria-modal')).toBe('true')
      const labelId = modal.getAttribute('aria-labelledby')!
      expect(document.getElementById(labelId)?.textContent).toContain('编辑团队成员')
      expect(screen.getByTestId('echo-agent-model-input').getAttribute('aria-label')).toBe('成员模型')
      await waitFor(() => expect(modal.contains(document.activeElement)).toBe(true))

      const focusables = Array.from(modal.querySelectorAll<HTMLElement>('button, input, select, textarea')).filter(el => !el.hasAttribute('disabled'))
      const last = focusables[focusables.length - 1]
      const first = focusables[0]
      last.focus()
      fireEvent.keyDown(last, { key: 'Tab' })
      expect(modal.contains(document.activeElement)).toBe(true)
      expect(document.activeElement).toBe(first)
      first.focus()
      fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
      expect(document.activeElement).toBe(last)

      // 干净状态 Esc 关闭（不会被 Echo 全局 Esc 抢关或重复触发）
      fireEvent.keyDown(window, { key: 'Escape' })
      await waitFor(() => expect(useEchoTeamStore.getState().editorOpen).toBeNull())
      await waitFor(() => expect(document.activeElement).toBe(outside))
    })

    it('关闭后恢复打开前焦点', async () => {
      render(<><button type="button" data-testid="trigger-outside">外部</button><AgentEditorModal /></>)
      const btn = screen.getByTestId('trigger-outside') as HTMLButtonElement
      btn.focus()
      act(() => { useEchoTeamStore.getState().openEditor(null) })
      await waitFor(() => expect(screen.getByTestId('echo-agent-editor-modal').contains(document.activeElement)).toBe(true))
      fireEvent.keyDown(window, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByTestId('echo-agent-editor-modal')).toBeNull())
      expect(document.activeElement).toBe(btn)
    })

    it('保存成功关闭弹窗并弹出已保存提示；保存抛错保持弹窗与草稿', async () => {
      const toastSpy = vi.fn()
      useStore.setState({ showToast: toastSpy } as never)
      render(<AgentEditorModal />)
      act(() => { useEchoTeamStore.getState().openEditor(null) })
      fireEvent.change(await screen.findByTestId('echo-agent-name-input'), { target: { value: '代码专家' } })
      await act(async () => { fireEvent.click(screen.getByTestId('echo-agent-save')) })
      await waitFor(() => expect(useEchoTeamStore.getState().editorOpen).toBeNull())
      expect(toastSpy).toHaveBeenCalledWith(expect.stringContaining('已保存'))

      act(() => { useEchoTeamStore.getState().openEditor(agentLib) })
      vi.mocked(ipc.echoTeamUpsertAgent).mockRejectedValueOnce(new Error('网络断开'))
      const nameInput = await screen.findByTestId('echo-agent-name-input') as HTMLInputElement
      fireEvent.change(nameInput, { target: { value: '改名失败保留' } })
      await act(async () => { fireEvent.click(screen.getByTestId('echo-agent-save')) })
      await waitFor(() => expect(screen.getByTestId('echo-agent-editor-error').textContent).toContain('网络断开'))
      expect(useEchoTeamStore.getState().editorOpen).not.toBeNull()
      expect(nameInput.value).toBe('改名失败保留')
    })

    it('脏表单遮罩/取消/✕/Esc 均弹内联放弃确认，继续编辑保留修改，放弃才关闭', async () => {
      render(<Echo />)
      fireEvent.click(await screen.findByTestId('echo-team-add-agent'))
      const nameInput = await screen.findByTestId('echo-agent-name-input') as HTMLInputElement
      fireEvent.change(nameInput, { target: { value: '未保存名字' } })

      const backdrop = screen.getByTestId('echo-agent-editor-modal').parentElement!
      fireEvent.click(backdrop)
      expect(useEchoTeamStore.getState().editorOpen).not.toBeNull()
      expect(screen.getByText('有未保存的修改，确定放弃吗？')).toBeTruthy()
      fireEvent.click(screen.getByTestId('echo-agent-discard-continue'))
      expect(screen.queryByText('有未保存的修改，确定放弃吗？')).toBeNull()
      expect(nameInput.value).toBe('未保存名字')

      fireEvent.keyDown(window, { key: 'Escape' })
      expect(useEchoTeamStore.getState().editorOpen).not.toBeNull()
      expect(screen.getByText('有未保存的修改，确定放弃吗？')).toBeTruthy()
      fireEvent.click(screen.getByTestId('echo-agent-discard-continue'))

      fireEvent.click(screen.getByRole('button', { name: '取消' }))
      expect(useEchoTeamStore.getState().editorOpen).not.toBeNull()
      fireEvent.click(screen.getByTestId('echo-agent-discard-confirm'))
      await waitFor(() => expect(useEchoTeamStore.getState().editorOpen).toBeNull())

      act(() => { useEchoTeamStore.getState().openEditor(agentLib) })
      fireEvent.change(screen.getByTestId('echo-agent-specialty-input'), { target: { value: '脏专长' } })
      fireEvent.click(screen.getByRole('button', { name: '关闭' }))
      expect(screen.getByText('有未保存的修改，确定放弃吗？')).toBeTruthy()
      fireEvent.click(screen.getByTestId('echo-agent-discard-confirm'))
      await waitFor(() => expect(useEchoTeamStore.getState().editorOpen).toBeNull())
    })

    it('模型下拉打开时 Esc 只关下拉不关弹窗', async () => {
      act(() => { useEchoTeamStore.getState().openEditor(agentLib) })
      render(<AgentEditorModal />)
      const input = await screen.findByTestId('echo-agent-model-input')
      fireEvent.click(input)
      expect(await screen.findByTestId('echo-agent-model-options')).toBeTruthy()
      fireEvent.keyDown(window, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByTestId('echo-agent-model-options')).toBeNull())
      expect(screen.getByTestId('echo-agent-editor-modal')).toBeTruthy()
    })

    it('R15 学术版暗色磨砂表面与浅色文字、头像插画选项与中文 effort 文案、保存按钮深陶土色', async () => {
      act(() => { useEchoTeamStore.getState().openEditor(agentLib) })
      render(<AgentEditorModal />)
      const modal = await screen.findByTestId('echo-agent-editor-modal')
      expect(modal.className).not.toContain('bg-[#fdfcf9]')
      expect(modal.style.backgroundColor || modal.style.getPropertyValue('background-color')).toBeTruthy()
      expect(screen.getByTestId('echo-agent-save').className).toContain('bg-[#a84627]')
      const avatarBtn = screen.getByRole('button', { name: '一二熊猫' })
      expect(avatarBtn.getAttribute('aria-pressed')).toBe('true')
      expect(avatarBtn.querySelector('svg')).not.toBeNull()
      fireEvent.click(screen.getByRole('button', { name: '布布小熊' }))
      expect(avatarBtn.getAttribute('aria-pressed')).toBe('false')
      const effort = screen.getByTestId('echo-agent-effort-select') as HTMLSelectElement
      const lowOpt = Array.from(effort.options).find(o => o.value === 'low')!
      expect(lowOpt.textContent).toBe('低（low）')
      expect(effort.value).toBe('low')
    })
  })

  describe('R12 / R13 / R19 / R20 内联表单与首页标签', () => {
    it('高级设置携带内联未保存草稿覆盖到弹窗字段', async () => {
      useEchoTeamStore.getState().openSideTab('room', { key: 'agent-edit:agent-lib', kind: 'agent-edit', title: '资料专家', refId: 'agent-lib' })
      render(<><EchoSidePanel /><AgentEditorModal /></>)
      fireEvent.change(await screen.findByTestId('echo-side-agent-name'), { target: { value: '内联新名字' } })
      fireEvent.change(screen.getByTestId('echo-side-agent-specialty'), { target: { value: '内联新专长' } })
      fireEvent.click(screen.getByRole('button', { name: '高级设置' }))
      const modal = await screen.findByTestId('echo-agent-editor-modal')
      await waitFor(() => expect((within(modal).getByTestId('echo-agent-name-input') as HTMLInputElement).value).toBe('内联新名字'))
      expect((within(modal).getByTestId('echo-agent-specialty-input') as HTMLInputElement).value).toBe('内联新专长')
      expect((within(modal).getByDisplayValue('原准则') as HTMLTextAreaElement).value).toBe('原准则')
    })

    it('R13 主助理标签为「主助理 · 掌管」；R19 标签与 effort 中文文案与头像 aria；R20 私聊产物范围诚实文案', () => {
      seedStores({ activeTarget: 'agent-lib' })
      render(<EchoSidePanel />)
      expect(screen.getByTestId('echo-side-scope').textContent).toContain('与 资料专家 私聊')
      expect(screen.getByTestId('echo-side-scope').textContent).toContain('▾')
      act(() => { useEchoTeamStore.getState().openSideTab('agent-lib', { key: 'special:members', kind: 'members', title: '成员列表' }) })
      expect(screen.getByText('主助理 · 掌管')).toBeTruthy()
      expect(screen.queryByText('主助理 · 主助理')).toBeNull()
      const ts = useEchoTeamStore.getState().sideTabsByTarget['agent-lib']!
      expect(ts.tabs.find(t => t.kind === 'members')?.title).toBe('成员列表')
      fireEvent.click(screen.getAllByRole('button', { name: /^编辑/ })[1])
      const ts2 = useEchoTeamStore.getState().sideTabsByTarget['agent-lib']!
      expect(ts2.tabs.find(t => t.key === ts2.activeKey)?.title).toBe('资料专家')
    })

    it('内联表单 R19/R14：人设与工作准则、effort 中文值、头像 aria 与按钮颜色', async () => {
      useEchoTeamStore.getState().openSideTab('room', { key: 'agent-edit:r19-check', kind: 'agent-edit', title: '资料专家', refId: 'agent-lib' })
      render(<EchoSidePanel />)
      expect(await screen.findByText('人设与工作准则')).toBeTruthy()
      expect(screen.queryByText('工作准则（SOUL）')).toBeNull()
      const effort = screen.getByTestId('echo-side-agent-effort') as HTMLSelectElement
      const lowOpt = Array.from(effort.options).find(o => o.value === 'low')!
      expect(lowOpt.textContent).toBe('低（low）')
      expect(screen.getByRole('button', { name: '头像 一二熊猫' }).getAttribute('aria-pressed')).toBe('true')
      expect(screen.getByTestId('echo-side-agent-save').className).toContain('bg-[#a84627]')
      useEchoTeamStore.getState().closeSideTab('room', 'agent-edit:r19-check')
    })

    it('R6 普通标签按激活态设置最小宽度，非激活关闭键默认透明，＋ 与收起键紧邻', () => {
      useEchoTeamStore.getState().openSideTab('room', { key: 'w-a', kind: 'work', title: '标签甲' })
      useEchoTeamStore.getState().openSideTab('room', { key: 'w-b', kind: 'work', title: '标签乙' })
      render(<EchoSidePanel />)
      const tabBtn = screen.getByTestId('echo-side-tab-w-b')
      const wrap = tabBtn.parentElement as HTMLElement
      expect(wrap.style.minWidth).toBe('104px')
      expect((screen.getByTestId('echo-side-tab-w-a').parentElement as HTMLElement).style.minWidth).toBe('104px')
      expect(screen.getByTestId('echo-side-panel-new-tab').nextElementSibling).toBe(screen.getByTestId('echo-side-panel-toggle'))
      const closeA = screen.getByRole('button', { name: '关闭标签 标签甲' })
      expect(closeA.className).toContain('opacity-0')
      expect(closeA.className).toContain('group-hover:opacity-100')
    })

    it('R6 溢出按钮仅在真实溢出时出现，菜单含完整标题与独立关闭按钮且关闭不激活', () => {
      seedStores({
        sideTabsByTarget: {
          room: {
            activeKey: 'w-0',
            tabs: [
              { key: 'home', kind: 'home', title: '概览', pinned: true },
              { key: 'w-0', kind: 'work', title: '完整标题零号很长很长' },
              { key: 'w-1', kind: 'work', title: '完整标题一号很长很长' },
              { key: 'w-2', kind: 'work', title: '完整标题二号很长很长' },
            ],
          },
        },
      })
      render(<EchoSidePanel />)
      setStripGeometry(800, 800)
      expect(screen.queryByTestId('echo-side-tab-overflow')).toBeNull()

      setStripGeometry(1400, 400)
      const overflowBtn = screen.getByTestId('echo-side-tab-overflow')
      expect(overflowBtn.getAttribute('aria-label')).toBe('全部标签列表')
      expect(screen.getByTestId('echo-side-panel-new-tab').nextElementSibling).toBe(screen.getByTestId('echo-side-panel-toggle'))
      fireEvent.click(overflowBtn)
      const menu = screen.getByTestId('echo-side-tab-overflow-menu')
      expect(within(menu).getByText('完整标题一号很长很长')).toBeTruthy()
      const closeBtn = within(menu).getByRole('button', { name: '关闭标签 完整标题一号很长很长' })
      fireEvent.click(closeBtn)
      expect(useEchoTeamStore.getState().sideTabsByTarget.room!.activeKey).toBe('w-0')
      expect(useEchoTeamStore.getState().sideTabsByTarget.room!.tabs.some(t => t.key === 'w-1')).toBe(false)
      expect(screen.getByTestId('echo-side-tab-overflow-menu')).toBeTruthy()
    })
  })

  describe('R7 / R8 / R14 本地历史检索预览与引用', () => {
    it('搜索结果为原生 button 可键盘触发，预览传 query 并高亮命中消息、引用命中原文而非尾部流水账', async () => {
      const filler = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `无关结尾闲聊第${i}条` })) as { role: string; text: string }[]
      const withHit = [...filler.slice(0, 10), { role: 'assistant', text: '找到注意力原话：这是注意力原话内容的完整解答' }, ...filler]
      vi.mocked(ipc.echoLocalSearch).mockResolvedValue({
        indexedFiles: 5, truncated: false,
        items: [{ key: 'k1', source: 'codex', sessionId: 's1', title: '注意力会话', snippet: '找到注意力原话', filePath: '/tmp/k1.jsonl' }],
      } as never)
      vi.mocked(ipc.echoLocalSearchPreview).mockResolvedValue({
        title: '注意力会话', messages: withHit as never, hitIndex: 10,
      })

      useEchoTeamStore.getState().openSideTab('room', { key: 'special:search', kind: 'search', title: '历史检索' })
      render(<EchoSidePanel />)
      const input = await screen.findByTestId('echo-local-search-input')
      fireEvent.change(input, { target: { value: '注意力' } })
      fireEvent.click(screen.getByTestId('echo-local-search-run'))
      const row = await screen.findByTestId('echo-local-search-result')
      expect(row.tagName).toBe('BUTTON')
      expect(screen.getByTestId('echo-local-search-run').className).toContain('bg-[#a84627]')
      fireEvent.click(row)

      await waitFor(() => expect(vi.mocked(ipc.echoLocalSearchPreview)).toHaveBeenCalledWith(expect.objectContaining({ filePath: '/tmp/k1.jsonl', query: '注意力' })))
      const hitEl = await screen.findByTestId('echo-search-hit-message')
      expect(hitEl.getAttribute('data-hit')).toBe('1')
      expect(hitEl.textContent).toContain('这是注意力原话内容的完整解答')
      expect(screen.getByText(/无关结尾闲聊第28条/)).toBeTruthy()

      fireEvent.click(screen.getByTestId('echo-local-search-quote-side'))
      const refs = useEchoTeamStore.getState().quotedRefsByTarget.room || []
      const q = refs[refs.length - 1]
      expect(q).toContain('这是注意力原话内容的完整解答')
      expect(q.indexOf('这是注意力原话内容的完整解答')).toBeLessThan(80)
      expect(q).not.toContain('无关结尾闲聊第28条')
      expect(q).toContain('来源：')
      expect(screen.getByTestId('echo-local-search-quote-side').className).toContain('bg-[#a84627]')
    })

    it('后端未给 hitIndex 时回退按 snippet 匹配命中消息（兼容 echo-room-redesign mock）', async () => {
      vi.mocked(ipc.echoLocalSearchPreview).mockResolvedValue({
        title: '原话核对会话',
        messages: [{ role: 'user', text: '找找原话' }, { role: 'assistant', text: '这是注意力原话内容' }],
      })
      useEchoTeamStore.getState().openSideTab('room', {
        key: 'search-result:/tmp/s1.jsonl', kind: 'search-result', title: '原话核对会话',
        meta: { filePath: '/tmp/s1.jsonl', source: 'codex', snippet: '找到注意力原话', query: '' },
      })
      render(<EchoSidePanel />)
      await screen.findByText('这是注意力原话内容')
      expect(screen.getByTestId('echo-search-hit-message').textContent).toContain('这是注意力原话内容')
      fireEvent.click(screen.getByTestId('echo-local-search-quote-side'))
      const refs = useEchoTeamStore.getState().quotedRefsByTarget.room || []
      expect(refs[refs.length - 1]).toContain('这是注意力原话内容')
      expect(refs[refs.length - 1].indexOf('这是注意力原话内容')).toBeLessThan(refs[refs.length - 1].indexOf('来源：'))
    })

    it('LocalSearchModal 传 query 给 preview、引用命中句且按钮为深陶土色', async () => {
      vi.mocked(ipc.echoLocalSearch).mockResolvedValue({
        indexedFiles: 1, truncated: false,
        items: [{ key: 'm-k1', source: 'claude', sessionId: 's', title: 'Claude 会话', snippet: '暗号片段', filePath: '/tmp/m1.jsonl' }],
      } as never)
      vi.mocked(ipc.echoLocalSearchPreview).mockResolvedValue({
        title: 'Claude 会话',
        messages: [{ role: 'user', text: '暗号片段正是这句核心回答' }, { role: 'assistant', text: '无关后续1' }, { role: 'assistant', text: '无关后续2' }],
      })
      useEchoTeamStore.setState({ localSearchOpen: true })
      render(<LocalSearchModal />)
      fireEvent.change(screen.getByTestId('echo-local-search-input'), { target: { value: '暗号' } })
      fireEvent.click(screen.getByTestId('echo-local-search-run'))
      fireEvent.click(await screen.findByTestId('echo-local-search-result'))
      await waitFor(() => expect(vi.mocked(ipc.echoLocalSearchPreview)).toHaveBeenCalledWith(expect.objectContaining({ query: '暗号' })))
      const quoteBtn = await screen.findByTestId('echo-local-search-quote')
      expect(quoteBtn.className).toContain('bg-[#a84627]')
      fireEvent.click(quoteBtn)
      const refs = useEchoTeamStore.getState().quotedRefsByTarget.room || []
      expect(refs[refs.length - 1]).toContain('暗号片段正是这句核心回答')
      expect(refs[refs.length - 1]).not.toContain('无关后续1')
    })
  })

  describe('R14 / R10 EchoTeamSidebar 与来源抽屉', () => {
    it('报纸版左栏 ＋ 新增按钮文字对比度升级', () => {
      seedStores({}, { briefingTheme: 'newspaper' })
      render(<EchoTeamSidebar />)
      expect(screen.getByTestId('echo-team-add-agent').className).toContain('text-[#a84627]')
    })

    it('sourceDrawer 有 dialog 语义、aria-label，打开聚焦关闭按钮并在关闭后恢复焦点', async () => {
      render(<Echo />)
      const settingsBtn = await screen.findByTestId('echo-bottom-settings-btn') as HTMLButtonElement
      settingsBtn.focus()
      act(() => { useEchoStore.setState({ sourceDrawer: { title: '访谈录音一号', text: '第一行\n第二行', highlightIndex: 1 } }) })
      const drawer = await screen.findByTestId('echo-source-drawer')
      expect(drawer.getAttribute('role')).toBe('dialog')
      expect(drawer.getAttribute('aria-modal')).toBe('true')
      expect(drawer.getAttribute('aria-label')).toBe('访谈录音一号')
      const closeBtn = screen.getByTestId('echo-source-close')
      expect(closeBtn.getAttribute('aria-label')).toBe('关闭来源原文')
      await waitFor(() => expect(document.activeElement).toBe(closeBtn))
      fireEvent.click(closeBtn)
      await waitFor(() => expect(screen.queryByTestId('echo-source-drawer')).toBeNull())
      expect(document.activeElement).toBe(settingsBtn)
    })
  })
})

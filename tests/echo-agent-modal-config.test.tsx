import { describe, expect, it, beforeEach, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react'
import type { EchoAgentProfile } from '@shared/echo'

const upsertAgentMock = vi.fn(async (a: Record<string, unknown>) => ({
  ok: true,
  agent: {
    id: 'agent-a', name: '成员A', avatarId: 'bubu', specialty: '', isMain: false,
    harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace',
    createdAt: '2026-12-24T00:00:01Z', updatedAt: '2026-12-30T02:00:00Z', ...a,
  },
}))
const listWorkspaceMock = vi.fn(async () => [
  { name: 'SOUL.md', relPath: 'SOUL.md', kind: 'file' },
  { name: 'MEMORY.md', relPath: 'MEMORY.md', kind: 'file' },
])

vi.mock('@/lib/ipc', () => ({
  ipc: {
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn(async () => ({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp' })),
    echoTeamCodexStatus: vi.fn(async () => ({ installed: true, codexHome: '/tmp', authPresent: true })),
    echoTeamModels: vi.fn(async () => ({ models: [
      { id: 'k3-test', label: 'K3 Test', efforts: ['low', 'max'], defaultEffort: 'low' },
      { id: 'gpt-x', label: 'GPT X', efforts: ['low', 'high', 'max'], defaultEffort: 'high' },
    ] })),
    echoTeamUpsertAgent: (a: Record<string, unknown>) => upsertAgentMock(a),
    echoTeamDeleteAgent: vi.fn(async () => ({ ok: true })),
    echoTeamListWorkspace: (arg: unknown) => listWorkspaceMock(arg as never),
    echoTeamReadFile: vi.fn(async () => ({ content: '# SOUL' })),
    echoTeamOpenDir: vi.fn(async () => {}),
    echoTeamStop: vi.fn(async () => ({ ok: true })),
    echoBriefingEntrySync: vi.fn(async () => ({ ok: true })),
    echoLocalSearch: vi.fn(async () => ({ items: [] })),
  },
}))

import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { AgentEditorModal } from '@/components/echo/team/AgentEditorModal'
import { Echo } from '@/pages/Echo'

const mainAgent: EchoAgentProfile = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹群聊', isMain: true,
  harness: 'codex', model: null, reasoningEffort: null, soul: '# 主助理', skillNames: ['parlor-notes'], permissionPreset: 'workspace',
  createdAt: '2026-12-24T00:00:00Z', updatedAt: '2026-12-24T00:00:00Z',
}
const agentA: EchoAgentProfile = {
  id: 'agent-a', name: '成员A', avatarId: 'bubu', specialty: '查资料', harness: 'codex',
  model: null, reasoningEffort: null, soul: '# 成员A', skillNames: ['parlor-notes'], permissionPreset: 'workspace',
  createdAt: '2026-12-24T00:00:01Z', updatedAt: '2026-12-24T00:00:01Z',
}
const agentB: EchoAgentProfile = {
  id: 'agent-b', name: '成员B', avatarId: 'yier', specialty: '写代码', harness: 'codex',
  model: null, reasoningEffort: null, soul: '# 成员B', skillNames: [], permissionPreset: 'readonly',
  createdAt: '2026-12-24T00:00:02Z', updatedAt: '2026-12-24T00:00:02Z',
}
const skillsFixture = [
  { name: 'parlor-notes', title: '学习笔记', description: '检索学习笔记资料', type: 'context' as const, enabled: true, overridden: false, tools: [], callCount: 0, content: '' },
  { name: 'daily-digest', title: '简报研判', description: '处理简报变化事件', type: 'task' as const, enabled: true, overridden: false, tools: [], callCount: 0, content: '' },
]

function resetStores() {
  useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', showToast: vi.fn() } as never)
  useEchoStore.setState({
    initialized: true, tab: 'chat', skills: skillsFixture as never, materials: [], settings: { disabledTools: ['save_todos'] },
  } as never)
  useEchoTeamStore.setState({
    initialized: true, agents: [mainAgent, agentA, agentB], roomItems: [], privateThreads: {}, runningByKey: {},
    activeTarget: 'room', privateTab: 'chat', draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: {},
    editorOpen: null, agentConfigPage: null, sidePanelOpen: false, sideTabsByTarget: {}, error: null, lastAgentError: null,
  } as never)
  useEchoTeamStore.getState().registerConfigPageLeaveGuard(null)
}

describe('M1 Agent 设置弹窗、成员级 disabledTools 开关与整页配置页', () => {
  beforeEach(() => { cleanup(); vi.clearAllMocks(); resetStores() })
  afterEach(() => cleanup())

  it('M1 五组左导航固定顺序，模型强度分段按所选模型 efforts 渲染且无「会话临时覆盖」旧口径', async () => {
    act(() => { useEchoTeamStore.getState().openEditor(agentA) })
    render(<AgentEditorModal />)
    const modal = await screen.findByTestId('echo-agent-editor-modal')
    const navIds = ['basic', 'model', 'skills', 'tools', 'soul'].map(k => screen.getByTestId(`echo-agent-modal-nav-${k}`))
    expect(navIds.map(b => b.textContent)).toEqual(['基础与简介', '模型与强度', '技能', '工具与权限', '人设准则'])
    expect(modal.className).toContain('font-sans')
    expect(document.querySelectorAll('[data-testid^="echo-agent-modal-dirty-"]')).toHaveLength(0)

    fireEvent.click(screen.getByTestId('echo-agent-modal-nav-model'))
    await waitFor(() => expect(screen.getByTestId('echo-agent-model-input')).toBeTruthy())
    // 选择 k3-test（只支持 low/max）
    fireEvent.focus(screen.getByTestId('echo-agent-model-input'))
    fireEvent.click(await screen.findByTestId('echo-agent-model-option-k3-test'))
    fireEvent.click(screen.getByTestId('echo-agent-effort-opt-max'))
    expect(screen.getByTestId('echo-agent-effort-opt-max')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('echo-agent-effort-opt-low')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByTestId('echo-agent-effort-opt-high')).toBeNull()
    expect(screen.getByTestId('echo-agent-effort-priority').textContent).not.toContain('会话临时覆盖')
    expect(modal.textContent).not.toContain('会话临时覆盖')
    // 未保存改动时模型分组导航右侧出现小圆点
    expect(screen.getByTestId('echo-agent-modal-dirty-model')).toBeTruthy()
  })

  it('工具与权限：disabledTools 跟随 null -> 拨动后自动单独定制数组并随保存提交；全局停用与角色锁定不可开', async () => {
    act(() => { useEchoTeamStore.getState().openEditor(agentA) })
    render(<AgentEditorModal />)
    fireEvent.click(await screen.findByTestId('echo-agent-modal-nav-tools'))

    // 全局停用 save_todos：关闭且锁定
    const globalLocked = screen.getByTestId('echo-agent-tool-switch-save_todos')
    expect(globalLocked).toBeDisabled()
    expect(globalLocked).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByTestId('echo-agent-tool-team-lock-save_todos').textContent).toContain('团队已停用')
    // 非主助理 invoke_agent：仅主助理锁定
    const invokeSwitch = screen.getByTestId('echo-agent-tool-switch-invoke_agent')
    expect(invokeSwitch).toBeDisabled()
    expect(screen.getByTestId('echo-agent-tool-role-lock-invoke_agent').textContent).toContain('仅主助理')

    expect(screen.getByTestId('echo-agent-tools-scope-global')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByTestId('echo-agent-tool-switch-save_artifact'))
    expect(screen.getByTestId('echo-agent-tools-custom-hint').textContent).toContain('已为该成员单独定制')
    expect(screen.getByTestId('echo-agent-tools-scope-global')).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(screen.getByTestId('echo-agent-permission-opt-readonly'))
    expect(screen.getByTestId('echo-agent-permission-opt-readonly')).toHaveAttribute('aria-pressed', 'true')

    await act(async () => { fireEvent.click(screen.getByTestId('echo-agent-save')) })
    await waitFor(() => expect(upsertAgentMock).toHaveBeenCalled())
    expect(upsertAgentMock.mock.calls[0][0]).toMatchObject({ disabledTools: ['save_artifact'], permissionPreset: 'readonly' })
  })

  it('主助理 invoke_agent 不锁，切回「跟随团队」将 disabledTools 归位 null', async () => {
    act(() => { useEchoTeamStore.getState().openEditor(mainAgent) })
    render(<AgentEditorModal />)
    fireEvent.click(await screen.findByTestId('echo-agent-modal-nav-tools'))
    const invokeSwitch = screen.getByTestId('echo-agent-tool-switch-invoke_agent')
    expect(invokeSwitch).not.toBeDisabled()
    fireEvent.click(invokeSwitch)
    expect(invokeSwitch).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(screen.getByTestId('echo-agent-tools-scope-global'))
    expect(invokeSwitch).toHaveAttribute('aria-checked', 'true')
    await act(async () => { fireEvent.click(screen.getByTestId('echo-agent-save')) })
    await waitFor(() => expect(upsertAgentMock).toHaveBeenCalled())
    expect(upsertAgentMock.mock.calls[0][0]).toMatchObject({ disabledTools: null })
  })

  it('人设准则编辑/预览无 innerHTML 注入，底栏内联放弃确认不叠第二层 dialog', async () => {
    act(() => { useEchoTeamStore.getState().openEditor(agentA) })
    render(<AgentEditorModal />)
    fireEvent.click(await screen.findByTestId('echo-agent-modal-nav-soul'))
    const soulBox = screen.getByTestId('echo-agent-soul-input') as HTMLTextAreaElement
    expect(soulBox.style.fontFamily).toContain('Cascadia Mono')
    expect(soulBox.style.fontFamily).toContain('monospace')
    fireEvent.change(soulBox, { target: { value: '## 准则\n- 第一项\n<b>raw</b>' } })
    fireEvent.click(screen.getByTestId('echo-agent-soul-mode-preview'))
    const preview = screen.getByTestId('echo-agent-soul-preview')
    expect(preview.textContent).toContain('<b>raw</b>')
    expect(preview.querySelector('b')).toBeNull()
    expect(preview.querySelector('h3')?.textContent).toBe('准则')

    // 有未保存改动时点取消 -> 底栏原地确认（仍在同一 dialog 内）
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1)
    expect(document.querySelectorAll('[role="alertdialog"]')).toHaveLength(0)
    expect(screen.getByTestId('echo-agent-discard-bar').textContent).toContain('有未保存的更改')
    fireEvent.click(screen.getByTestId('echo-agent-discard-continue'))
    expect(screen.getByTestId('echo-agent-soul-preview').textContent).toContain('<b>raw</b>')
  })

  it('技能组：搜索/类型筛选与开关绑定 draft.skillNames', async () => {
    act(() => { useEchoTeamStore.getState().openEditor(agentA) })
    render(<AgentEditorModal />)
    fireEvent.click(await screen.findByTestId('echo-agent-modal-nav-skills'))
    expect(screen.getByTestId('echo-agent-skill-count').textContent).toContain('已选 1 项')
    fireEvent.click(screen.getByTestId('echo-agent-skill-filter-task'))
    expect(screen.getByTestId('echo-agent-skill-row-daily-digest')).toBeTruthy()
    expect(screen.queryByTestId('echo-agent-skill-row-parlor-notes')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-agent-skill-toggle-daily-digest'))
    fireEvent.click(screen.getByTestId('echo-agent-skill-filter-all'))
    fireEvent.change(screen.getByTestId('echo-agent-skill-search'), { target: { value: '不存在的关键词xyz' } })
    expect(screen.getByText('没有匹配的技能')).toBeTruthy()
    await act(async () => { fireEvent.click(screen.getByTestId('echo-agent-save')) })
    await waitFor(() => expect(upsertAgentMock).toHaveBeenCalled())
    expect(upsertAgentMock.mock.calls[0][0].skillNames).toEqual(expect.arrayContaining(['parlor-notes', 'daily-digest']))
  })

  it('弹窗底栏「打开完整配置页」关闭弹窗并把未保存草稿带入配置页', async () => {
    render(<Echo />)
    await screen.findByTestId('echo-team-composer-input')
    act(() => { useEchoTeamStore.getState().openEditor(agentA) })
    const nameInput = await screen.findByTestId('echo-agent-name-input')
    fireEvent.change(nameInput, { target: { value: '成员A改' } })
    fireEvent.click(screen.getByTestId('echo-agent-open-full-config'))
    expect(useEchoTeamStore.getState().editorOpen).toBeNull()
    expect(useEchoTeamStore.getState().agentConfigPage?.agentId).toBe('agent-a')
    expect(await screen.findByTestId('echo-agent-config-page')).toBeTruthy()
    expect(screen.getAllByText('成员A改').length).toBeGreaterThan(0)
    expect(screen.getByText('未保存更改')).toBeTruthy()
  })

  it('点玩偶进配置页不改变 activeTarget，返回原会话，脏草稿离开先弹行内确认', async () => {
    render(<Echo />)
    await screen.findByTestId('echo-doll-open-config')
    // 私聊成员 A 后点其玩偶
    fireEvent.click(screen.getByTestId('echo-team-agent-item-agent-a'))
    expect(useEchoTeamStore.getState().activeTarget).toBe('agent-a')
    fireEvent.click(screen.getByTestId('echo-doll-open-config'))
    expect(useEchoTeamStore.getState().agentConfigPage?.agentId).toBe('agent-a')
    expect(useEchoTeamStore.getState().activeTarget).toBe('agent-a')
    expect(await screen.findByTestId('echo-agent-config-page')).toBeTruthy()
    expect(screen.queryByTestId('echo-team-composer-input')).toBeNull()

    // 制造脏草稿后点返回对话：先确认不静默丢
    fireEvent.click(screen.getByTestId('echo-agent-config-tab-soul'))
    fireEvent.change(screen.getByTestId('echo-agent-soul-input'), { target: { value: '# 未保存的人设修改' } })
    fireEvent.click(screen.getByTestId('echo-agent-config-back'))
    expect(screen.getByTestId('echo-agent-config-leave-bar')).toBeTruthy()
    expect(useEchoTeamStore.getState().agentConfigPage?.agentId).toBe('agent-a')

    fireEvent.click(screen.getByTestId('echo-agent-config-leave-continue'))
    expect(screen.queryByTestId('echo-agent-config-leave-bar')).toBeNull()

    // 脏草稿下点左栏另一成员名字也先拦下确认
    fireEvent.click(screen.getByTestId('echo-team-agent-item-agent-b'))
    expect(useEchoTeamStore.getState().activeTarget).toBe('agent-a')
    expect(screen.getByTestId('echo-agent-config-leave-bar')).toBeTruthy()
    fireEvent.click(screen.getByTestId('echo-agent-config-leave-confirm'))
    await waitFor(() => expect(useEchoTeamStore.getState().agentConfigPage).toBeNull())
    expect(useEchoTeamStore.getState().activeTarget).toBe('agent-b')
    expect(useEchoStore.getState().tab).toBe('chat')
    expect(await screen.findByTestId('echo-team-composer-input')).toBeTruthy()
  })

  it('配置页跨标签共用一份 draft 一次保存；概览按钮联动右栏 Agent 工作区定位该成员', async () => {
    useEchoTeamStore.setState({ activeTarget: 'agent-a' } as never)
    act(() => { useEchoTeamStore.getState().openAgentConfigPage('agent-a', 'agent-a') })
    render(<Echo />)
    expect(await screen.findByTestId('echo-agent-config-page')).toBeTruthy()
    expect(useEchoTeamStore.getState().activeTarget).toBe('agent-a')

    // 切 model 改强度，再切 soul 改正文，一次保存提交全部
    fireEvent.click(screen.getByTestId('echo-agent-config-tab-model'))
    fireEvent.click(await screen.findByTestId('echo-agent-effort-opt-low'))
    fireEvent.click(screen.getByTestId('echo-agent-config-tab-soul'))
    expect((screen.getByTestId('echo-agent-soul-input') as HTMLTextAreaElement).style.fontFamily).toContain('monospace')
    expect((screen.getByTestId('echo-agent-soul-input') as HTMLTextAreaElement).style.fontFamily).toContain('monospace')
    fireEvent.change(screen.getByTestId('echo-agent-soul-input'), { target: { value: '# 跨页保存的 SOUL' } })
    await act(async () => { fireEvent.click(screen.getByTestId('echo-agent-config-save')) })
    await waitFor(() => expect(upsertAgentMock).toHaveBeenCalledTimes(1))
    expect(upsertAgentMock.mock.calls[0][0]).toMatchObject({ reasoningEffort: 'low', soul: '# 跨页保存的 SOUL' })

    // 回到概览点「在右侧 Agent 工作区打开」
    fireEvent.click(screen.getByTestId('echo-agent-config-tab-overview'))
    fireEvent.click(screen.getByTestId('echo-agent-config-open-workspace'))
    expect(useEchoTeamStore.getState().sidePanelOpen).toBe(true)
    const sideSet = useEchoTeamStore.getState().sideTabsByTarget['agent-a']
    expect(sideSet.activeKey).toBe('special:workspace')
    expect(sideSet.tabs.find(t => t.key === 'special:workspace')).toMatchObject({ kind: 'workspace', meta: { agentId: 'agent-a' } })
    await waitFor(() => {
      const sel = screen.getByTestId('echo-side-workspace-agent-select') as HTMLSelectElement
      expect(sel.value).toBe('agent-a')
    })
    // 右侧下拉仍可自由切换
    fireEvent.change(screen.getByTestId('echo-side-workspace-agent-select'), { target: { value: 'agent-b' } })
    await waitFor(() => expect((screen.getByTestId('echo-side-workspace-agent-select') as HTMLSelectElement).value).toBe('agent-b'))
  })
})

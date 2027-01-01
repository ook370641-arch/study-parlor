import { describe, expect, it, beforeEach, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, act, waitFor, within } from '@testing-library/react'
import type { EchoAgentProfile } from '@shared/echo'

const uploadMock = vi.fn(async () => ({ materialIds: ['m-uploaded'] }))
const mountMaterialMock = vi.fn()

vi.mock('@/lib/ipc', () => ({
  ipc: {
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamCodexStatus: vi.fn(async () => ({ installed: true, codexHome: '/tmp', authPresent: true })),
    echoTeamModels: vi.fn(async () => ({ models: [{ id: 'gpt-test', label: 'GPT Test', efforts: ['low', 'high', 'max'], defaultEffort: 'high' }] })),
    echoTeamUpsertAgent: vi.fn(async (a: Record<string, unknown>) => ({ ok: true, agent: { id: 'agent-a', ...a } })),
    echoTeamDeleteAgent: vi.fn(async () => ({ ok: true })),
    echoTeamListWorkspace: vi.fn(async () => []),
    echoTeamReadFile: vi.fn(async () => ({ content: '' })),
    echoTeamStop: vi.fn(async () => ({ ok: true })),
    echoPickAndIngestAudio: vi.fn(async () => ({ materialIds: ['m-uploaded'] })),
    echoListMaterials: vi.fn(async () => []),
  },
}))

import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { EchoTeamSidebar } from '@/components/echo/team/EchoTeamSidebar'

const mainAgent: EchoAgentProfile = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹群聊', isMain: true,
  harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: ['parlor-notes'], permissionPreset: 'workspace',
  createdAt: '2026-12-24T00:00:00Z', updatedAt: '2026-12-24T00:00:00Z',
}
const agentA: EchoAgentProfile = {
  id: 'agent-a', name: '方案架构师', avatarId: 'bubu', specialty: '方案与信息架构', harness: 'codex',
  model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace',
  createdAt: '2026-12-24T00:00:01Z', updatedAt: '2026-12-24T00:00:01Z',
}
const agentB: EchoAgentProfile = {
  id: 'agent-b', name: '文学研究', avatarId: 'yier', specialty: '文学作品细读', harness: 'codex',
  model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace',
  createdAt: '2026-12-24T00:00:02Z', updatedAt: '2026-12-24T00:00:02Z',
}

describe('C 单加号胶囊 + B 成员浮层统一设置', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    useStore.setState({ briefingTheme: 'academic', showToast: vi.fn() } as never)
    useEchoStore.setState({
      tab: 'chat', onboardingStatus: 'completed', materials: [
        { id: 'mat-1', title: '周二复盘录音', status: 'ready', durationSec: 75 },
        { id: 'mat-busy', title: '转写中', status: 'transcribing' },
      ], mountedMaterialId: null, mountedMaterialTitle: null,
      skills: [], settings: { disabledTools: [] },
      mountMaterial: mountMaterialMock, unmountMaterial: vi.fn(),
      importAudioFromSidebar: uploadMock,
    } as never)
    useEchoTeamStore.setState({
      initialized: true, agents: [mainAgent, agentA, agentB], roomItems: [], privateThreads: {}, runningByKey: {},
      activeTarget: 'room', privateTab: 'chat', draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: {},
      editorOpen: null, agentConfigPage: null, sidePanelOpen: false, sideTabsByTarget: {}, error: null,
    } as never)
  })
  afterEach(() => cleanup())

  it('空态胶囊：栏上只有唯一 + 与发送 SVG，无独立 @ 按钮、无模型/强度文字，rows=1', () => {
    render(<EchoTeamRoomMain />)
    const textarea = screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement
    expect(textarea.rows).toBe(1)
    expect(textarea.placeholder).toBe('发消息给团队，@ 点名成员…')
    expect(screen.queryByTestId('echo-team-mention-btn')).toBeNull()
    expect(screen.getByTestId('echo-team-mount-material-btn')).toHaveAttribute('aria-label', '添加与上下文：点名成员或挂载素材')
    const plusBtn = screen.getByTestId('echo-team-mount-material-btn')
    expect(plusBtn.compareDocumentPosition(textarea) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(textarea.compareDocumentPosition(screen.getByTestId('echo-team-send')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const send = screen.getByTestId('echo-team-send')
    expect(send).toBeDisabled()
    expect(send.className).not.toContain('disabled:opacity-40')
    expect(send.querySelector('svg path')).not.toBeNull()
    expect(send.textContent?.trim()).toBe('')
    expect(screen.getByTestId('echo-doll-companion-name').textContent).toBe('主助理')
  })

  it('群聊 + 一级菜单三项齐全，进点名子页多选保持菜单打开并出现 chip，完成关闭并聚焦输入框', () => {
    render(<EchoTeamRoomMain />)
    fireEvent.click(screen.getByTestId('echo-team-mount-material-btn'))
    expect(screen.getByTestId('echo-team-plus-menu')).toBeTruthy()
    expect(screen.getByTestId('echo-composer-plus-mention-entry')).toBeTruthy()
    expect(screen.getByTestId('echo-composer-plus-material-entry')).toBeTruthy()
    expect(screen.getByTestId('echo-composer-plus-upload')).toBeTruthy()

    fireEvent.click(screen.getByTestId('echo-composer-plus-mention-entry'))
    expect(screen.getByText('点名成员（可多选）')).toBeTruthy()
    const rowA = screen.getByTestId('echo-team-mention-pick-agent-a')
    fireEvent.click(rowA)
    // 菜单保持打开，再选第二人
    expect(screen.getByTestId('echo-team-plus-menu')).toBeTruthy()
    fireEvent.click(screen.getByTestId('echo-team-mention-pick-agent-b'))
    expect(screen.getByTestId('echo-team-mention-pick-agent-b')).toHaveAttribute('aria-pressed', 'true')
    expect(useEchoTeamStore.getState().mentionsByTarget.room).toEqual(['agent-a', 'agent-b'])
    expect(screen.getByTestId('echo-composer-mention-chip-agent-a')).toBeTruthy()
    expect(screen.getByTestId('echo-composer-mention-chip-agent-b')).toBeTruthy()

    // 再点一次已选成员取消选中，其他选中不受影响
    fireEvent.click(screen.getByTestId('echo-team-mention-pick-agent-a'))
    expect(useEchoTeamStore.getState().mentionsByTarget.room).toEqual(['agent-b'])

    fireEvent.click(screen.getByTestId('echo-composer-plus-done'))
    expect(screen.queryByTestId('echo-team-plus-menu')).toBeNull()
    expect(document.activeElement).toBe(screen.getByTestId('echo-team-composer-input'))
  })

  it('回归：子页点击触发 React 重绘/节点脱离后，composedPath 判定不误判为外部点击关闭菜单', () => {
    render(<EchoTeamRoomMain />)
    fireEvent.click(screen.getByTestId('echo-team-mount-material-btn'))
    fireEvent.click(screen.getByTestId('echo-composer-plus-mention-entry'))
    const row = screen.getByTestId('echo-team-mention-pick-agent-a')
    const inner = row.querySelector('span span') as HTMLElement
    const composedSpy = vi.spyOn(Event.prototype, 'composedPath')
    // 模拟冒泡前节点已重绘脱离文档的旧病场景
    const onEarly = () => { try { (inner as HTMLElement).style.pointerEvents = 'none' } catch { /* ignore */ } }
    inner.addEventListener('pointerdown', onEarly, { once: true })
    fireEvent.pointerDown(inner)
    fireEvent.click(row)
    composedSpy.mockRestore()
    expect(screen.getByTestId('echo-team-plus-menu')).toBeTruthy()
    expect(screen.getByTestId('echo-team-mention-menu')).toBeTruthy()
    expect(useEchoTeamStore.getState().mentionsByTarget.room).toContain('agent-a')

    // 外部点击则关闭
    fireEvent.pointerDown(document.body)
    expect(screen.queryByTestId('echo-team-plus-menu')).toBeNull()
  })

  it('正文敲 @ 进入 mention 子页沿用单选插入清理 @query，Esc 在子页先回 root 再关闭', () => {
    render(<EchoTeamRoomMain />)
    const input = screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: '请 @方案', selectionStart: 4 } })
    expect(screen.getByTestId('echo-team-mention-menu')).toBeTruthy()
    expect(screen.getByTestId('echo-team-mention-pick-agent-a')).toBeTruthy()
    expect(screen.queryByTestId('echo-team-mention-pick-agent-b')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-team-mention-pick-agent-a'))
    expect(useEchoTeamStore.getState().draftsByTarget.room).toBe('请 @方案架构师 ')
    expect(useEchoTeamStore.getState().mentionsByTarget.room).toEqual(['agent-a'])
    expect(screen.queryByTestId('echo-team-plus-menu')).toBeNull()

    // 手动打开子页后 Esc 先退 root
    fireEvent.click(screen.getByTestId('echo-team-mount-material-btn'))
    fireEvent.click(screen.getByTestId('echo-composer-plus-mention-entry'))
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.getByTestId('echo-team-plus-menu')).toBeTruthy()
    expect(screen.getByTestId('echo-composer-plus-mention-entry')).toBeTruthy()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByTestId('echo-team-plus-menu')).toBeNull()
  })

  it('录音子页挂载真实就绪素材、空态提示真实、上传按钮调用真实导入动作', () => {
    render(<EchoTeamRoomMain />)
    fireEvent.click(screen.getByTestId('echo-team-mount-material-btn'))
    fireEvent.click(screen.getByTestId('echo-composer-plus-material-entry'))
    expect(screen.getByTestId('echo-team-material-mount-mat-1')).toBeTruthy()
    expect(screen.queryByTestId('echo-team-material-mount-mat-busy')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-team-material-mount-mat-1'))
    expect(mountMaterialMock).toHaveBeenCalledWith('mat-1')
    expect(screen.queryByTestId('echo-team-plus-menu')).toBeNull()

    // 空素材空态
    useEchoStore.setState({ materials: [] } as never)
    fireEvent.click(screen.getByTestId('echo-team-mount-material-btn'))
    fireEvent.click(screen.getByTestId('echo-composer-plus-material-entry'))
    expect(screen.getByText('还没有已转写完成的录音素材')).toBeTruthy()

    // 上传动作复用 importAudioFromSidebar
    fireEvent.click(screen.getByTestId('echo-composer-plus-back'))
    fireEvent.click(screen.getByTestId('echo-composer-plus-upload'))
    expect(uploadMock).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('echo-team-plus-menu')).toBeNull()
  })

  it('私聊视图：+ 菜单无「点名成员」入口，placeholder 与陪伴玩偶均为当前私聊成员', () => {
    useEchoTeamStore.setState({ activeTarget: 'agent-b' } as never)
    render(<EchoTeamRoomMain />)
    expect(screen.getByTestId('echo-doll-companion-name').textContent).toBe('文学研究')
    expect((screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement).placeholder).toBe('给 文学研究 发消息…')
    fireEvent.click(screen.getByTestId('echo-team-mount-material-btn'))
    expect(screen.queryByTestId('echo-composer-plus-mention-entry')).toBeNull()
    expect(screen.getByTestId('echo-composer-plus-material-entry')).toBeTruthy()
    expect(screen.getByTestId('echo-composer-plus-upload')).toBeTruthy()
  })

  it('B：成员浮层每行只有「设置」，点击直接开弹窗且右栏不新增标签；新增成员直开 openEditor(null)', () => {
    render(<><EchoTeamRoomMain /><EchoTeamSidebar /></>)
    fireEvent.click(screen.getByTestId('echo-room-member-cluster'))
    const pop = screen.getByTestId('echo-room-member-popover')
    expect(within(pop).queryByText('私聊')).toBeNull()
    expect(within(pop).queryByText('编辑')).toBeNull()
    expect(screen.queryByTestId('echo-member-popover-private-agent-a')).toBeNull()
    const rowBtn = screen.getByTestId('echo-member-popover-settings-agent-a')
    expect(rowBtn.tagName).toBe('BUTTON')
    expect(rowBtn.querySelector('button')).toBeNull()

    fireEvent.click(rowBtn)
    expect(useEchoTeamStore.getState().editorOpen?.agent?.id).toBe('agent-a')
    expect(screen.queryByTestId('echo-room-member-popover')).toBeNull()
    expect(useEchoTeamStore.getState().sideTabsByTarget.room?.tabs || []).toHaveLength(0)
    expect(useEchoTeamStore.getState().activeTarget).toBe('room')

    fireEvent.click(screen.getByTestId('echo-room-member-cluster'))
    fireEvent.click(screen.getByTestId('echo-member-popover-add'))
    expect(useEchoTeamStore.getState().editorOpen?.agent).toBeNull()

    // 左栏点名字仍进私聊
    fireEvent.click(screen.getByTestId('echo-team-agent-item-agent-b'))
    expect(useEchoTeamStore.getState().activeTarget).toBe('agent-b')
  })

  it('左栏追加契约：专属 Agent 标题 + 仅悬停标题行显示（无 opacity-60），行 ⋯ 点击开弹窗不新增右栏标签', () => {
    render(<EchoTeamSidebar />)
    const headerRow = screen.getByTestId('echo-agent-header-row')
    expect(headerRow.className).toContain('group/agent-header')
    const plusBtn = screen.getByTestId('echo-team-add-agent')
    expect(plusBtn.className).toContain('opacity-0')
    expect(plusBtn.className).toContain('group-hover/agent-header:opacity-100')
    expect(plusBtn.className).not.toContain('opacity-60')
    expect(plusBtn.className).not.toContain('group-hover/side:opacity-100')
    fireEvent.click(plusBtn)
    expect(useEchoTeamStore.getState().editorOpen).not.toBeNull()
    expect(useEchoTeamStore.getState().editorOpen?.agent).toBeNull()

    act(() => { useEchoTeamStore.getState().closeEditor() })
    const dotsBtn = screen.getByTestId('echo-team-edit-agent-agent-a')
    expect(dotsBtn.textContent).toBe('⋯')
    expect(dotsBtn.className).toContain('opacity-0')
    expect(dotsBtn.className).toContain('w-5')
    expect(dotsBtn.className).toContain('group-hover:opacity-100')
    const beforeTabs = JSON.stringify(useEchoTeamStore.getState().sideTabsByTarget)
    fireEvent.click(dotsBtn)
    expect(useEchoTeamStore.getState().editorOpen?.agent?.id).toBe('agent-a')
    expect(JSON.stringify(useEchoTeamStore.getState().sideTabsByTarget)).toBe(beforeTabs)
  })
})

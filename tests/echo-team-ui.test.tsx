import { describe, expect, it, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react'
import type { EchoAgentProfile, EchoTeamSnapshot, EchoTeamStreamEvent, TeamRoomItem } from '@shared/echo'

let teamEventCb: ((e: EchoTeamStreamEvent) => void) | null = null
const sendMock = vi.fn(async () => ({ ok: true }))
const openArtifactMock = vi.fn(async () => ({ content: '# 测试产物正文' }))
const echoActionMocks = { setTab: vi.fn(), setConfigSubTab: vi.fn() }
let mockBriefingTheme = 'newspaper'

const mainAgent: EchoAgentProfile = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹群聊', isMain: true,
  harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: ['parlor-notes'], permissionPreset: 'workspace',
  createdAt: '2026-12-24T00:00:00Z', updatedAt: '2026-12-24T00:00:00Z',
}
const libAgent: EchoAgentProfile = {
  id: 'agent-lib', name: '资料专家', avatarId: 'yier', specialty: '查原话', harness: 'codex', model: null, reasoningEffort: null,
  soul: '', skillNames: ['parlor-notes'], permissionPreset: 'workspace',
  createdAt: '2026-12-24T00:00:01Z', updatedAt: '2026-12-24T00:00:01Z',
}

function snapshot(): EchoTeamSnapshot {
  return {
    agents: [mainAgent, libAgent],
    roomItems: [],
    privateThreads: { 'agent-lib': { id: 'private-agent-lib', agentId: 'agent-lib', scope: 'private', title: '私聊', turns: [], updatedAt: '2026-12-24T00:00:00Z' } },
    runningByKey: {},
    artifacts: { 'agent-lib': [{ name: '主题报告.md', path: '/tmp/主题报告.md', size: 100, mtimeMs: 1 }] },
    memoryFiles: { 'agent-lib': ['topic.md'] },
    codexHome: '/tmp/echo-codex-home',
  }
}

vi.mock('@/store', () => ({
  useStore: (sel: (s: Record<string, unknown>) => unknown) => sel({ briefingTheme: mockBriefingTheme, goto: vi.fn() }),
}))
vi.mock('@/store/echo', () => ({
  useEchoStore: Object.assign((sel: (s: Record<string, unknown>) => unknown) => sel({
    tab: 'chat',
    skills: [{ name: 'parlor-notes', title: '学习笔记', description: 'd', enabled: true, overridden: false, type: 'context', tools: [], callCount: 0, content: '' }],
    materials: [],
    settings: { teamCodexCommand: '', teamMaxDelegationsPerTurn: 6 },
    setTab: vi.fn(), setConfigSubTab: vi.fn(),
  }), {
    setState: vi.fn(),
    getState: () => ({ setTab: echoActionMocks.setTab, setConfigSubTab: echoActionMocks.setConfigSubTab, clearError: vi.fn() }),
  }),
}))

vi.mock('@/lib/ipc', () => ({
  ipc: {
    echoOnTeamEvent: vi.fn((cb: (e: EchoTeamStreamEvent) => void) => { teamEventCb = cb; return () => {} }),
    echoTeamSnapshot: vi.fn(async () => snapshot()),
    echoTeamSend: (...a: unknown[]) => sendMock(...(a as [])),
    echoTeamStop: vi.fn(async () => ({ ok: true })),
    echoTeamApprovalRespond: vi.fn(async () => ({ ok: true })),
    echoTeamUpsertAgent: vi.fn(async (a: Record<string, unknown>) => ({ ok: true, agent: { ...libAgent, ...a } })),
    echoTeamDeleteAgent: vi.fn(async () => ({ ok: true })),
    echoTeamListArtifacts: vi.fn(async () => []),
    echoTeamReadFile: (...a: unknown[]) => openArtifactMock(...(a as [])),
    echoTeamOpenDir: vi.fn(async () => {}),
    echoLocalSearch: vi.fn(async () => ({ items: [], indexedFiles: 0 })),
    echoLocalSearchPreview: vi.fn(async () => ({ title: '', messages: [] })),
    echoTeamCodexStatus: vi.fn(async () => ({ installed: true, codexHome: '/tmp', authPresent: true })),
    echoBriefingDiff: vi.fn(async () => ({ items: [{ itemId: 'notes/a.md', title: '文章 A', changeType: 'modified', diff: '-旧\n+新' }], truncated: false })),
    echoTeamModels: vi.fn(async () => ({ models: [] })),
    echoAnswerClarify: vi.fn(async () => ({ ok: true })),
  },
}))

import { ipc } from '@/lib/ipc'
import { useEchoTeamStore } from '@/store/echo-team'
import { useEchoStore } from '@/store/echo'
import { MentionText } from '@/components/echo/team/MentionText'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { EchoTeamSidebar } from '@/components/echo/team/EchoTeamSidebar'
import { AgentEditorModal } from '@/components/echo/team/AgentEditorModal'

describe('方案 1 UI：醒目 @ 委派气泡、左栏固定窗口与三空间页签', () => {
  beforeEach(async () => {
    cleanup()
    useEchoTeamStore.getState().dispose()
    useEchoTeamStore.setState({
      initialized: false, agents: [], roomItems: [], privateThreads: {}, runningByKey: {},
      artifacts: {}, memoryFiles: {}, activeTarget: 'room', privateTab: 'chat',
      draftsByTarget: {}, mentionsByTarget: {}, error: null, preview: null, editorOpen: null,       sidePanelOpen: true, sideTabsByTarget: {},
    })
    sendMock.mockClear()
    mockBriefingTheme = 'newspaper'
    await useEchoTeamStore.getState().init()
  })

  it('MentionText 把正文中的 @成员名 渲染为高亮胶囊', () => {
    render(<div><MentionText text="我先请 @资料专家 核对，然后汇总。" names={['资料专家', '主助理']} /></div>)
    const chip = screen.getByTestId('echo-inline-mention')
    expect(chip.textContent).toBe('@资料专家')
    expect(chip.className).toContain('bg-[#a84627]')
  })

  it('委派在群聊里收成紧凑 @ 提示，点开后在右侧标签展示完整结果，成员回复用气泡分隔', async () => {
    mockBriefingTheme = 'academic'
    const items: TeamRoomItem[] = [
      { id: 'u1', seq: 1, createdAt: 1, kind: 'user', authorName: '你', text: '帮我整理' },
      {
        id: 'd1', seq: 2, createdAt: 2, kind: 'delegation', authorId: 'agent-lib', authorName: '资料专家',
        fromName: '主助理', targetAgentId: 'agent-lib', targetAgentName: '资料专家', task: '核对原话',
        text: '找到了 4 处原话', status: 'done', mentionAgentIds: ['agent-lib'],
      },
      {
        id: 'a1', seq: 3, createdAt: 3, kind: 'agent', authorId: 'main-assistant', authorName: '主助理',
        text: '我已请 @资料专家 核对完成，结论是注意力是交换来的。', status: 'done',
      },
      { id: 'a2', seq: 4, createdAt: 4, kind: 'agent', authorId: 'main-assistant', authorName: '主助理', text: '第二条成员气泡。', status: 'done' },
    ]
    act(() => { useEchoTeamStore.setState({ roomItems: items }) })
    render(<EchoTeamRoomMain />)
    const card = screen.getByTestId('echo-team-delegation-card')
    expect(screen.getByTestId('echo-delegation-mention-d1').textContent).toBe('@资料专家')
    // 主对话不再内联大段委派回答，保留成员气泡
    expect(card.textContent).not.toContain('找到了 4 处原话')
    const inlineChips = screen.getAllByTestId('echo-inline-mention')
    expect(inlineChips.some(el => el.textContent === '@资料专家')).toBe(true)
    expect(screen.getAllByTestId('echo-agent-bubble').length).toBeGreaterThanOrEqual(2)
    fireEvent.click(screen.getByTestId('echo-delegation-open-d1'))
    expect((await screen.findByTestId('echo-side-panel')).textContent).toContain('找到了 4 处原话')
    mockBriefingTheme = 'newspaper'
  })

  it('store 事件流实时更新委派条目；私聊窗口无旧子页签，侧栏保留产物与记忆标签真实读取分支', async () => {
    openArtifactMock.mockResolvedValue({ content: '# 产物正文' } as never)
    render(<><EchoTeamSidebar /><EchoTeamRoomMain /></>)
    expect(screen.getByTestId('echo-team-room-btn')).toBeTruthy()
    expect(screen.getByTestId('echo-team-agent-item-agent-lib')).toBeTruthy()

    const item: TeamRoomItem = { id: 'd-live', seq: 1, createdAt: Date.now(), kind: 'delegation', authorName: '资料专家', targetAgentId: 'agent-lib', targetAgentName: '资料专家', task: '测试任务', text: '', status: 'running' }
    act(() => { teamEventCb?.({ type: 'room_item', item }) })
    expect(screen.getByTestId('echo-delegation-mention-d-live').textContent).toBe('@资料专家')
    act(() => { teamEventCb?.({ type: 'room_item_update', item: { ...item, status: 'done', text: '完成结论' } }) })
    expect(screen.getByTestId('echo-team-delegation-card').textContent).not.toContain('完成结论')
    fireEvent.click(screen.getByTestId('echo-delegation-open-d-live'))
    await screen.findByText('完成结论')

    fireEvent.click(screen.getByTestId('echo-team-agent-item-agent-lib'))
    expect(screen.getByTestId('echo-team-agent-main')).toBeTruthy()
    expect(screen.queryByTestId('echo-team-subtab-artifacts')).toBeNull()
    expect(screen.getByTestId('echo-side-tab-home').textContent).toContain('任务与事项')
    expect(screen.queryByTestId('echo-side-group-artifacts')).toBeNull()
    act(() => {
      useEchoTeamStore.getState().openSideTab('agent-lib', {
        key: 'artifact:agent-lib:主题报告.md', kind: 'artifact', title: '主题报告.md', refId: '主题报告.md', meta: { agentId: 'agent-lib' },
      })
    })
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(openArtifactMock).toHaveBeenCalledWith({ agentId: 'agent-lib', subdir: 'artifacts', name: '主题报告.md' })
    expect(screen.getByTestId('echo-side-file-content').textContent).toContain('产物正文')

    fireEvent.click(screen.getByTestId('echo-side-tab-home'))
    act(() => {
      useEchoTeamStore.getState().openSideTab('agent-lib', {
        key: 'memory:agent-lib:topic.md', kind: 'memory', title: 'topic', refId: 'topic.md', meta: { agentId: 'agent-lib' },
      })
    })
    expect(openArtifactMock).toHaveBeenCalledWith({ agentId: 'agent-lib', subdir: 'memory', name: 'topic.md' })
  })

  it('Composer 可通过 @ 菜单添加成员胶囊并发送 mentionAgentIds', async () => {
    render(<EchoTeamRoomMain />)
    fireEvent.click(screen.getByTestId('echo-team-mount-material-btn'))
    fireEvent.click(screen.getByTestId('echo-composer-plus-mention-entry'))
    fireEvent.click(screen.getByTestId('echo-team-mention-pick-agent-lib'))
    fireEvent.click(screen.getByTestId('echo-composer-plus-done'))
    expect(screen.getByTestId('echo-composer-mention-chip-agent-lib')).toBeTruthy()
    fireEvent.change(screen.getByTestId('echo-team-composer-input'), { target: { value: '查一下注意力原话' } })
    await act(async () => { fireEvent.click(screen.getByTestId('echo-team-send')) })
    expect(sendMock).toHaveBeenCalledWith(expect.objectContaining({ target: 'room', text: '查一下注意力原话', mentionAgentIds: ['agent-lib'] }))
  })

  it('Agent 编辑弹窗校验保存参数', async () => {
    act(() => { useEchoTeamStore.getState().openEditor(null) })
    render(<AgentEditorModal />)
    fireEvent.change(screen.getByTestId('echo-agent-name-input'), { target: { value: '代码专家' } })
    fireEvent.change(screen.getByTestId('echo-agent-specialty-input'), { target: { value: '写代码与测试' } })
    await act(async () => { fireEvent.click(screen.getByTestId('echo-agent-save')) })
    const agents = useEchoTeamStore.getState().agents
    expect(agents.some(a => a.name === '代码专家')).toBe(true)
  })
})


describe('画作透出与 CLI 重新检测', () => {
  beforeEach(() => {
    cleanup()
    useEchoTeamStore.getState().dispose()
    vi.mocked(ipc.echoTeamCodexStatus).mockReset()
    vi.mocked(ipc.echoTeamCodexStatus).mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true } as never)
    echoActionMocks.setTab.mockClear()
    echoActionMocks.setConfigSubTab.mockClear()
  })

  it('学术版式下消息流/页签/输入栏透明继承 Echo 连续暗色磨砂面板，不再叠加割裂浅灰横条', () => {
    mockBriefingTheme = 'academic'
    render(<EchoTeamRoomMain />)
    const stream = screen.getByTestId('echo-team-stream')
    expect(stream.className).toContain('bg-transparent')
    expect(stream.className).not.toContain('bg-[#faf8f4]')
    expect(stream.style.backgroundColor).toBe('')
    cleanup()
    mockBriefingTheme = 'newspaper'
  })

  it('警告横幅点击「重新检测」后按最新状态收起', async () => {
    const mockStatus = vi.mocked(ipc.echoTeamCodexStatus)
    mockStatus.mockResolvedValueOnce({ installed: false, codexHome: '/tmp', authPresent: false, error: '测试握手错误' } as never)
    render(<EchoTeamRoomMain />)
    const banner = await screen.findByTestId('echo-team-codex-warning')
    expect(banner).toBeTruthy()
    fireEvent.click(screen.getByTestId('echo-team-recheck-codex'))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(screen.queryByTestId('echo-team-codex-warning')).toBeNull()
    mockStatus.mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true } as never)
  })

  it('警告横幅「详情」跳转配置页团队运行参数（承接原独立运行状态页）', async () => {
    vi.mocked(ipc.echoTeamCodexStatus).mockResolvedValueOnce({ installed: false, codexHome: '/tmp', authPresent: false, error: '测试握手错误' } as never)
    render(<EchoTeamRoomMain />)
    const banner = await screen.findByTestId('echo-team-codex-warning')
    fireEvent.click(Array.from(banner.querySelectorAll('button')).find(b => b.textContent === '详情')!)
    expect(echoActionMocks.setTab).toHaveBeenCalledWith('config')
    expect(echoActionMocks.setConfigSubTab).toHaveBeenCalledWith('team')
    vi.mocked(ipc.echoTeamCodexStatus).mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true } as never)
  })
})

describe('主群聊主动 Agent 事件卡', () => {
  beforeEach(() => { cleanup() })
  it('kind=event 显示事件类型、处理状态、变更摘要与可展开的前后 diff', async () => {
    mockBriefingTheme = 'newspaper'
    useEchoTeamStore.setState({
      activeTarget: 'room', agents: [mainAgent, libAgent],
      roomItems: [{
        id: 'evcard1', seq: 1, createdAt: Date.now(), kind: 'event', authorId: 'echo-event', authorName: '简报轮询事件',
        text: '夜航简报轮询发现 1 项变化', eventStatus: 'done',
        event: {
          eventId: 'briefing:b1', type: 'briefing.poll.changed', title: '夜航简报轮询发现 1 项变化', summary: '《文章 A》有修改',
          occurredAt: '2026-12-26T00:00:00Z', batchId: 'b1', changeCount: 1,
          changes: [{ eventId: 'e1', itemId: 'notes/a.md', title: '文章 A', changeType: 'modified' }],
        },
      } as TeamRoomItem],
    })
    render(<EchoTeamRoomMain />)
    const card = screen.getByTestId('echo-room-event-card') as HTMLDetailsElement
    expect(card.open).toBe(false)
    const summary = card.querySelector('summary')!
    expect(summary).toBeVisible()
    expect(card).toHaveTextContent('夜航简报轮询')
    expect(screen.getByTestId('echo-room-event-status')).toHaveTextContent('已回应')
    fireEvent.click(summary)
    expect(card.open).toBe(true)
    fireEvent.click(screen.getByTestId('echo-event-diff-toggle'))
    expect(await screen.findByTestId('echo-event-diff-box')).toHaveTextContent('-旧')
    cleanup()
  })
})

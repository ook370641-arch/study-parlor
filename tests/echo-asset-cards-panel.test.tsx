import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react'
import type { EchoEventCard, EchoTodo, RecordingMaterial, TeamRoomItem } from '@shared/echo'
import type { EchoOwnerFact } from '@/lib/echo-owner-facts'
import { createEchoSideTabSet } from '@/lib/echo-side-tabs'

vi.mock('@/components/article-assistant/BrowserPanel', () => ({
  BrowserPanel: () => <div data-testid="mock-browser-panel" />,
}))

import { EchoSidePanel } from '@/components/echo/team/EchoSidePanel'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import type { EchoAgentProfile } from '@shared/echo'

const mainAgent: EchoAgentProfile = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true,
  harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace',
  createdAt: '1', updatedAt: '1',
} as EchoAgentProfile

const material1 = {
  id: 'm-1', title: '2026年12月23日 午餐长聊', fileName: 'lunch.m4a', format: 'm4a', sizeBytes: 1024, durationSec: 4239,
  sourceType: 'pick', status: 'ready', provider: 'dashscope', model: 'qwen', tags: [], cardIds: ['card-6'],
  createdAt: '2026-12-30T16:52:00Z',
} as RecordingMaterial

function makeBigCard(): EchoEventCard & { brief: { oneLiner: string; keyPoints: string[]; decisionsNeeded?: string[]; suggestedNextStep?: string } } {
  return {
    id: 'card-6', recordingId: 'm-1', title: '午餐长聊：录音上下文 Agent、引用卡片与订阅方案分歧',
    summary: '午餐长聊围绕录音豆上下文 Agent、五种引用卡片方案与订阅引导分歧展开。',
    category: 'event', createdAt: '2026-12-30T16:57:52.000Z',
    brief: {
      oneLiner: '午间饭局定下了录音 Agent 原型方向，但订阅引导与新站排期仍需你拍板。',
      keyPoints: ['1 月 4 日前用 Vibe Coding 做出录音 Agent MVP 原型', '五种引用卡片方案交由邦迪出设计稿', 'PDE 站点 skill 扫描卡点需重新排期'],
      decisionsNeeded: ['订阅引导方案选 A 还是选 B？', '新站扫描排期是否延后一周？'],
      suggestedNextStep: '先确认订阅引导方向，再同步杨海洋与邦迪。',
    },
    topics: [
      { title: '录音豆与长时序上下文 Agent', status: 'in_progress', startSec: 801, endSec: 2260, ownerName: '主助理', ownerAgentId: 'main-assistant', conclusions: ['确认录音上下文 Agent 是核心硬需求'], todos: [{ text: '做出 Vibe Coding 原型', due: '1月4日前', owner: '老板' }] },
      { title: '订阅引导方案分歧', status: 'needs_user', startSec: 1839, endSec: 1925, ownerName: '主助理', pending: ['自然语言编辑与订阅入口如何取舍'], conclusions: ['暂定支持订阅资产编辑'] },
      { title: '五种引用卡片设计', status: 'in_progress', startSec: 259, endSec: 285, conclusions: ['由邦迪出五种卡片视觉方案'] },
      { title: '组织调整与人力精简', status: 'done', startSec: 1658, endSec: 3505, conclusions: ['各组保持精干编制'] },
      { title: '日常沉淀：书单与作息', status: 'daily_echo', startSec: 564, endSec: 900, conclusions: ['《安娜·卡列尼娜》与作息约定'] },
      { title: '站点与 PDE skill 扫描', status: 'in_progress', startSec: 2655, endSec: 2995, conclusions: ['扫描脚本能跑通但排期紧'] },
    ],
    todos: [{ text: '做出 Vibe Coding 原型', due: '1月4日前' }],
    quoteRefs: [
      { startSec: 802, quote: '可以处理我的录音上下文的 Agent 是我的硬需求' },
      { startSec: 1850, quote: '订阅这个事咱们得再商量一下' },
      { startSec: 4200, quote: '这段超过所有话题区间的闲聊原话' },
    ],
    ignoredSummary: '过滤了点外卖、电影传闻等约 8 分钟闲聊。',
  }
}

function makeOldCard(): EchoEventCard {
  return {
    id: 'card-old', recordingId: 'm-1', title: '旧卡：晚间复盘记录', summary: '这是没有 brief 字段的旧卡摘要，应直接回退展示。',
    category: 'event', createdAt: '2026-12-29T10:00:00Z',
    topics: [{ title: '晚间复盘话题', status: 'done' }],
  }
}

let db: { cards: EchoEventCard[]; todos: EchoTodo[]; facts: EchoOwnerFact[] }
let organizedCbs: Set<(p: { cardId?: string; recordingId?: string }) => void>

function emitOrganizedChanged(payload: { cardId?: string }) {
  for (const cb of organizedCbs) cb(payload)
}

beforeEach(() => {
  cleanup()
  localStorage.clear()
  db = {
    cards: [makeBigCard(), makeOldCard()],
    todos: [
      { id: 'td-1', text: '明确录音上下文 Agent MVP 原型', done: false, source_recording_id: 'm-1', card_id: 'card-6', due: '1月4日前' } as EchoTodo,
      { id: 'td-2', text: '订阅引导拍板并同步杨海洋', done: false, source_recording_id: 'm-1', card_id: 'card-6', created_at: '2026-12-30T16:57:53Z' },
      { id: 'td-3', text: '新 skill 站点扫描排期核对', done: false, cardId: 'card-6', created_at: '2026-12-30T16:57:54Z' } as EchoTodo,
      { id: 'td-4', text: '与邦迪对齐五种卡片', done: false, source_recording_id: 'm-1', created_at: '2026-12-30T16:57:55Z' },
      { id: 'td-5', text: '已完成的旧待办', done: true, source_recording_id: 'm-1', created_at: '2026-12-29T08:00:00Z' },
    ],
    facts: [
      { id: 'f-p1', topicKey: 'identity.role', fact: '老板持有录音豆，负责录音上下文 Agent 产品方向', category: 'role', status: 'pending', evidence: { recordingId: 'm-1', startSec: 806, quote: '我可以处理我的录音上下文' }, createdAt: '2026-12-31T01:00:00Z' },
      { id: 'f-p2', topicKey: 'pref.sleep', fact: '老板习惯凌晨一点后休息', category: 'habit', status: 'pending', evidence: { recordingId: 'm-1', startSec: 3610, quote: '我一般一点多才睡' }, createdAt: '2026-12-31T01:01:00Z' },
      { id: 'f-c1', topicKey: 'identity.job', fact: '老板在快手做 AI 产品经理', category: 'identity', status: 'confirmed', evidence: { recordingId: 'm-1', startSec: 120, quote: '我们做 AI 产品' }, createdAt: '2026-12-30T12:00:00Z' },
    ],
  }
  organizedCbs = new Set()
  ;(window as unknown as { api: Record<string, unknown> }).api = {
    echoListCards: vi.fn(async () => db.cards),
    echoListTodos: vi.fn(async () => db.todos),
    echoToggleTodo: vi.fn(async (id: string, done: boolean) => {
      db.todos = db.todos.map(t => t.id === id ? { ...t, done } : t)
      return db.todos
    }),
    echoGetTranscript: vi.fn(async () => ({ recordingId: 'm-1', title: material1.title, segments: [{ index: 1, startSec: 0, endSec: 5, text: '开场逐字稿内容' }] })),
    echoSettingsSave: vi.fn(async (p: Record<string, unknown>) => ({ ...useEchoStore.getState().settings, ...p })),
    echoTeamListWorkspace: vi.fn(async () => []),
    echoTeamReadFile: vi.fn(async () => ({ content: '' })),
    echoTeamOpenDir: vi.fn(async () => undefined),
    echoListOwnerFacts: vi.fn(async () => db.facts),
    echoSetOwnerFactStatus: vi.fn(async (id: string, status: 'confirmed' | 'rejected') => {
      db.facts = db.facts.map(f => f.id === id ? { ...f, status } : f)
      return db.facts
    }),
    echoDeleteOwnerFact: vi.fn(async (id: string) => {
      db.facts = db.facts.filter(f => f.id !== id)
      return db.facts
    }),
    onEchoOrganizedChanged: vi.fn((cb: (p: { cardId?: string }) => void) => {
      organizedCbs.add(cb)
      return () => organizedCbs.delete(cb)
    }),
  }

  useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
  useEchoStore.setState({
    cards: [], todos: [], materials: [material1], tab: 'chat',
    settings: { briefingDailyTriggerEnabled: true, recordingEventTriggerEnabled: true } as never,
  } as never)
  useEchoTeamStore.setState({
    initialized: true, agents: [mainAgent], activeTarget: 'room', sidePanelOpen: true,
    roomItems: [], privateThreads: {}, sideTabsByTarget: {}, agentConfigPage: null,
  } as never)
})

afterEach(() => { cleanup() })

describe('Echo 右栏资产区改版：整理事件卡 + 待办 + digest 详情 + 长期事实确认', () => {
  it('首页展示整理卡（brief 概要/待拍板/话题/待办徽标）、旧卡 summary 兜底、待办列表与已完成折叠、长期事实区，且不含 thread.plan/delegation', async () => {
    useEchoTeamStore.setState({
      roomItems: [{ id: 'd1', seq: 1, createdAt: 1, kind: 'delegation', authorName: '主助理', task: '委派旧卡内容', status: 'running' } as TeamRoomItem],
      privateThreads: { r1: { id: 'r1', agentId: 'main-assistant', scope: 'room', title: 'r', turns: [], updatedAt: '2026-12-30T00:00:00Z', plan: { updatedAt: 1, items: [{ id: 'p1', text: 'Codex 原生计划项', status: 'pending' }] } } as never },
    })
    render(<EchoSidePanel />)

    const home = screen.getByTestId('echo-side-home')
    await waitFor(() => expect(within(home).getByTestId('echo-home-card-card-6')).toBeTruthy())
    const card6 = screen.getByTestId('echo-home-card-card-6')
    expect(card6).toHaveTextContent('午餐长聊：录音上下文 Agent、引用卡片与订阅方案分歧')
    expect(card6).toHaveTextContent('午间饭局定下了录音 Agent 原型方向')
    expect(card6).toHaveTextContent('1 项待拍板')
    expect(card6).toHaveTextContent('6 话题')
    expect(card6).toHaveTextContent('2026年12月23日 午餐长聊')

    expect(screen.getByTestId('echo-home-card-card-old')).toHaveTextContent('这是没有 brief 字段的旧卡摘要')
    expect(home).toHaveTextContent('明确录音上下文 Agent MVP 原型')
    expect(home).toHaveTextContent('截止：1月4日前')
    expect(home).toHaveTextContent('4 项待办')
    expect(home).not.toHaveTextContent('Codex 原生计划项')
    expect(home).not.toHaveTextContent('委派旧卡内容')

    // 已完成默认折叠
    expect(screen.queryByText('已完成的旧待办')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-home-completed-todos-toggle'))
    expect(screen.getByText('已完成的旧待办')).toBeTruthy()

    // 长期事实候选区
    expect(screen.getByTestId('echo-owner-fact-f-p1')).toHaveTextContent('「我可以处理我的录音上下文」')
    expect(screen.getByTestId('echo-owner-facts-confirmed-toggle')).toHaveTextContent('已记住 1 条关于你的事实')
  })

  it('点击首页卡片打开去重的 digest 详情标签（home 保留可来回切），详情展示完整 brief、话题置顶、引用、勾选待办与来源跳转', async () => {
    render(<EchoSidePanel />)
    const cardBtn = await screen.findByTestId('echo-home-card-card-6')
    fireEvent.click(cardBtn)

    let ts = useEchoTeamStore.getState().sideTabsByTarget.room!
    expect(ts.activeKey).toBe('digest:card-6')
    expect(ts.tabs.some(t => t.key === 'home' && t.kind === 'home')).toBe(true)

    const view = await screen.findByTestId('echo-digest-card-view')
    expect(view).toHaveAttribute('data-card-id', 'card-6')
    expect(view).toHaveTextContent('午间饭局定下了录音 Agent 原型方向')
    expect(screen.getByTestId('echo-digest-decisions')).toHaveTextContent('订阅引导方案选 A 还是选 B？')
    expect(view).toHaveTextContent('建议下一步：')
    expect(view).toHaveTextContent('先确认订阅引导方向')

    // needs_user 话题置顶
    const topic0 = screen.getByTestId('echo-digest-topic-0')
    expect(topic0).toHaveAttribute('data-topic-status', 'needs_user')
    expect(topic0).toHaveTextContent('订阅引导方案分歧')
    expect(topic0.textContent).toContain('30:39–32:05')
    // 原话引用按时间段归到对应话题
    expect(topic0).toHaveTextContent('订阅这个事咱们得再商量一下')
    expect(screen.getByTestId('echo-digest-more-quotes')).toHaveTextContent('这段超过所有话题区间的闲聊原话')
    expect(screen.getByTestId('echo-digest-ignored')).toHaveTextContent('被过滤的日常闲聊')

    // 关联待办勾选
    const cb = screen.getByTestId('echo-digest-todo-td-1') as HTMLInputElement
    expect(cb.checked).toBe(false)
    fireEvent.click(cb)
    await waitFor(() => expect((window.api as unknown as Record<string, ReturnType<typeof vi.fn>>).echoToggleTodo).toHaveBeenCalledWith('td-1', true))
    await waitFor(() => expect((screen.getByTestId('echo-digest-todo-td-1') as HTMLInputElement).checked).toBe(true))

    // 切回首页再点一次同一张卡：按 digest:<id> 去重聚焦
    fireEvent.click(screen.getByTestId('echo-side-tab-home'))
    fireEvent.click(await screen.findByTestId('echo-home-card-card-6'))
    ts = useEchoTeamStore.getState().sideTabsByTarget.room!
    expect(ts.tabs.filter(t => t.kind === 'digest' && t.refId === 'card-6')).toHaveLength(1)
    expect(ts.activeKey).toBe('digest:card-6')

    // 来源录音跳 material 标签
    fireEvent.click(screen.getByTestId('echo-digest-source-material'))
    ts = useEchoTeamStore.getState().sideTabsByTarget.room!
    expect(ts.tabs.find(t => t.key === ts.activeKey)?.kind).toBe('material')

    // 旧卡（无 brief）在 digest 详情里展示 summary 兜底
    fireEvent.click(screen.getByTestId('echo-side-tab-home'))
    fireEvent.click(await screen.findByTestId('echo-home-card-card-old'))
    expect(await screen.findByTestId('echo-digest-fallback-summary')).toHaveTextContent('这是没有 brief 字段的旧卡摘要')
    expect(screen.queryByTestId('echo-digest-brief')).toBeNull()
  })

  it('todo 带 card_id 时点击待办文字跳转对应 digest 详情；勾选 checkbox 只切换完成不跳标签', async () => {
    render(<EchoSidePanel />)
    const openBtn = await screen.findByTestId('echo-home-todo-open-card-td-2')
    fireEvent.click(openBtn)
    expect(useEchoTeamStore.getState().sideTabsByTarget.room!.activeKey).toBe('digest:card-6')

    fireEvent.click(screen.getByTestId('echo-side-tab-home'))
    const cb = await screen.findByTestId('echo-home-todo-toggle-td-2')
    fireEvent.click(cb)
    await waitFor(() => expect(db.todos.find(t => t.id === 'td-2')?.done).toBe(true))
    expect(useEchoTeamStore.getState().sideTabsByTarget.room!.activeKey).toBe('home')
  })

  it('digest 标签指向不存在的卡时提示不存在并可一键返回任务与事项', async () => {
    useEchoTeamStore.setState({
      sideTabsByTarget: { room: { activeKey: 'digest:missing-card', tabs: [...createEchoSideTabSet().tabs, { key: 'digest:missing-card', kind: 'digest', title: '整理卡详情', refId: 'missing-card' }] } },
    } as never)
    render(<EchoSidePanel />)
    expect(await screen.findByTestId('echo-digest-card-missing')).toHaveTextContent('这张整理卡不存在或已被更新')
    fireEvent.click(screen.getByTestId('echo-digest-back-home'))
    expect(useEchoTeamStore.getState().sideTabsByTarget.room!.activeKey).toBe('home')
  })

  it('长期事实候选支持确认、忽略与已确认删除，事实清空后不占用空间', async () => {
    render(<EchoSidePanel />)
    await screen.findByTestId('echo-owner-fact-f-p1')

    fireEvent.click(screen.getByTestId('echo-owner-fact-confirm-f-p1'))
    await waitFor(() => expect(screen.queryByTestId('echo-owner-fact-f-p1')).toBeNull())
    expect(window.api && (window.api as unknown as Record<string, ReturnType<typeof vi.fn>>).echoSetOwnerFactStatus).toHaveBeenCalledWith('f-p1', 'confirmed')
    expect(screen.getByTestId('echo-owner-facts-confirmed-toggle')).toHaveTextContent('已记住 2 条关于你的事实')

    fireEvent.click(screen.getByTestId('echo-owner-fact-reject-f-p2'))
    await waitFor(() => expect(screen.queryByTestId('echo-owner-fact-f-p2')).toBeNull())
    // 现在没有任何 pending，但仍有 confirmed
    expect(screen.getByTestId('echo-owner-facts-section')).toBeTruthy()

    fireEvent.click(screen.getByTestId('echo-owner-facts-confirmed-toggle'))
    fireEvent.click(await screen.findByTestId('echo-owner-fact-delete-f-c1'))
    await waitFor(() => expect(screen.queryByTestId('echo-owner-fact-confirmed-f-c1')).toBeNull())
    fireEvent.click(await screen.findByTestId('echo-owner-fact-delete-f-p1'))
    await waitFor(() => expect(screen.queryByTestId('echo-owner-facts-section')).toBeNull())
  })

  it('后端广播 echo:organized-changed 后首页自动刷新出新整理卡与待办', async () => {
    db.cards = []
    db.todos = []
    render(<EchoSidePanel />)
    await screen.findByTestId('echo-home-organized-empty')

    db.cards = [makeBigCard()]
    emitOrganizedChanged({ cardId: 'card-6' })
    expect(await screen.findByTestId('echo-home-card-card-6')).toBeTruthy()
  })

  it('素材详情把话题整理区提到顶部显眼处（状态卡与逐字稿之前），浅色版式同样正常渲染首页与 digest 详情', async () => {
    useStore.setState({ briefingTheme: 'newspaper' } as never)
    useEchoStore.setState({
      cards: [makeBigCard()],
    } as never)
    useEchoTeamStore.setState({
      sideTabsByTarget: { room: { activeKey: 'special:material:m-1', tabs: [...createEchoSideTabSet().tabs, { key: 'special:material:m-1', kind: 'material', title: material1.title, refId: 'm-1' }] } },
    } as never)
    render(<EchoSidePanel />)
    const detail = await screen.findByTestId('echo-side-material-detail')
    const topicSec = await within(detail).findByTestId('echo-material-topic-section')
    const statusCard = within(detail).getByTestId('echo-material-status-card')
    expect(topicSec.compareDocumentPosition(statusCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    // 切浅色首页与 digest 详情各看一眼渲染
    fireEvent.click(screen.getByTestId('echo-side-tab-home'))
    const home = await screen.findByTestId('echo-organized-home')
    expect(home).toBeTruthy()
    fireEvent.click(await screen.findByTestId('echo-home-card-card-6'))
    expect(await screen.findByTestId('echo-digest-card-view')).toHaveAttribute('data-card-id', 'card-6')
  })

  it('D37/D42 标签栏外壳不变：+ 紧跟滚动标签条且无 ml-auto，最右仍是收起钮，openSpecial digest key 与聊天侧一致', async () => {
    render(<EchoSidePanel />)
    const plus = screen.getByTestId('echo-side-panel-new-tab')
    const strip = screen.getByRole('tablist', { name: '聊天标签' })
    expect(plus.previousElementSibling).toBe(strip)
    expect(plus.className.split(/\s+/)).not.toContain('ml-auto')
    const header = plus.parentElement as HTMLElement
    expect(header.lastElementChild).toBe(screen.getByTestId('echo-side-panel-toggle'))

    fireEvent.click(await screen.findByTestId('echo-home-card-card-6'))
    expect(screen.getByTestId('echo-side-tab-digest:card-6')).toBeTruthy()
  })
})

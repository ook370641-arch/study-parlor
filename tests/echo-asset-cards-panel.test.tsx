import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, within, act } from '@testing-library/react'
import type { EchoEventCard, EchoTodo, RecordingMaterial, TeamRoomItem } from '@shared/echo'
import type { EchoOwnerFact } from '@/lib/echo-owner-facts'
import { createEchoSideTabSet } from '@/lib/echo-side-tabs'
import { EchoDigestCardView } from '@/components/echo/team/EchoDigestCardView'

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
    roomItems: [], privateThreads: {}, sideTabsByTarget: { room: createEchoSideTabSet() }, agentConfigPage: null, assetModal: null, assetModalHistory: [],
  } as never)
})

afterEach(() => { cleanup() })

describe('Echo 右栏资产区：Muse 式轻行列表 + 单例详情浮卡 + 关于我 + 引用', () => {
  const getModal = () => screen.getByTestId('echo-asset-modal')
  const tabsOfRoom = () => useEchoTeamStore.getState().sideTabsByTarget.room!.tabs

  it('首页展示 Muse 式轻行整理卡与待办（去 4 胶囊堆叠、去假 tab 大标题、不再混长期事实区），不含 thread.plan/delegation', async () => {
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
    expect(card6).toHaveTextContent('6 个话题')
    expect(screen.getByTestId('echo-home-card-card-old')).toHaveTextContent('这是没有 brief 字段的旧卡摘要')
    expect(home).toHaveTextContent('明确录音上下文 Agent MVP 原型')
    expect(home).toHaveTextContent('截止：1月4日前')
    expect(home).toHaveTextContent('4 项待办')
    expect(home).not.toHaveTextContent('事件与待办') // 旧假 tab 胶囊已删
    expect(home).not.toHaveTextContent('Codex 原生计划项')
    expect(home).not.toHaveTextContent('委派旧卡内容')
    expect(within(home).queryByTestId('echo-owner-facts-section')).toBeNull()

    // 首页可折叠分组与「展开其余」
    expect(screen.getByTestId('echo-home-todos-group-toggle')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('echo-home-cards-group-toggle')).toHaveAttribute('aria-expanded', 'true')

    // 已完成默认折叠
    expect(screen.queryByText('已完成的旧待办')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-home-completed-todos-toggle'))
    expect(screen.getByText('已完成的旧待办')).toBeTruthy()

    // 顶部两个固定标签与「关于我」角标
    expect(screen.getByTestId('echo-side-tab-home')).toBeTruthy()
    expect(screen.getByTestId('echo-side-tab-about')).toHaveTextContent('关于我')
    expect(screen.getByTestId('echo-about-tab-badge').textContent).not.toMatch(/\d/)
    expect(screen.getByTestId('echo-side-tab-about')).toHaveAttribute('title', '有 2 条事实待你确认')
  })

  it('点击首页事件卡原地弹出单例事件卡浮卡：不新增顶部标签、不替换列表，展示 brief/话题置顶/原话折叠/待办勾选，来源逐字稿在浮卡内子视图打开', async () => {
    render(<EchoSidePanel />)
    const beforeTabs = tabsOfRoom().map(t => t.key)
    fireEvent.click(await screen.findByTestId('echo-home-card-card-6'))

    expect(tabsOfRoom().map(t => t.key)).toEqual(beforeTabs)
    expect(useEchoTeamStore.getState().assetModal).toMatchObject({ kind: 'card', id: 'card-6' })
    expect(screen.getByTestId('echo-side-home')).toBeTruthy() // 背后列表仍在

    const view = await screen.findByTestId('echo-asset-modal')
    expect(view).toHaveAttribute('data-kind', 'card')
    expect(view).toHaveTextContent('午间饭局定下了录音 Agent 原型方向')
    expect(within(view).getByTestId('echo-digest-decisions')).toHaveTextContent('订阅引导方案选 A 还是选 B？')
    expect(view).toHaveTextContent('建议：')
    expect(view).toHaveTextContent('先确认订阅引导方向')
    expect(within(view).getByTestId('echo-asset-modal-close')).toBeTruthy()

    // needs_user 话题置顶 + 原话默认折叠（点击展开可见）
    const topic0 = within(view).getByTestId('echo-digest-topic-0')
    expect(topic0).toHaveAttribute('data-topic-status', 'needs_user')
    expect(topic0).toHaveTextContent('订阅引导方案分歧')
    expect(topic0.textContent).toContain('30:39–32:05')
    expect(topic0).not.toHaveTextContent('订阅这个事咱们得再商量一下')
    fireEvent.click(within(topic0).getByText('原话 1 条'))
    expect(topic0).toHaveTextContent('订阅这个事咱们得再商量一下')
    expect(view).not.toHaveTextContent('跟进助理：')

    // 未归属话题的 todo 只进「其他待办」一次，底部不再有全量重复关联待办
    expect(within(view).queryByTestId('echo-digest-todos')).toBeNull()
    expect(within(view).getAllByTestId('echo-digest-todo-td-1')).toHaveLength(1)
    const cb = within(view).getByTestId('echo-digest-todo-td-1') as HTMLInputElement
    expect(cb.checked).toBe(false)
    fireEvent.click(cb)
    await waitFor(() => expect((window.api as unknown as Record<string, ReturnType<typeof vi.fn>>).echoToggleTodo).toHaveBeenCalledWith('td-1', true))
    await waitFor(() => expect((within(screen.getByTestId('echo-asset-modal')).getByTestId('echo-digest-todo-td-1') as HTMLInputElement).checked).toBe(true))

    // 来源逐字稿在浮卡内切子视图（不叠新浮卡、不新建 material 标签）
    fireEvent.click(within(view).getByTestId('echo-card-modal-open-transcript'))
    const transcriptModal = await screen.findByTestId('echo-asset-modal')
    expect(transcriptModal).toHaveAttribute('data-view', 'transcript')
    expect(screen.getAllByTestId('echo-asset-modal')).toHaveLength(1)
    expect(within(transcriptModal).getByTestId('echo-asset-modal-back')).toHaveTextContent('返回事件卡')
    expect(transcriptModal).toHaveTextContent('开场逐字稿内容')

    // 点左上后退回到事件卡视图，再 Esc 关闭浮卡
    fireEvent.click(within(transcriptModal).getByTestId('echo-asset-modal-back'))
    await waitFor(() => expect(screen.getByTestId('echo-asset-modal')).toHaveAttribute('data-view', 'detail'))
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('echo-asset-modal')).toBeNull())
    expect(tabsOfRoom().map(t => t.key)).toEqual(beforeTabs)

    // 旧卡（无 brief）浮卡内展示 summary 兜底
    fireEvent.click(await screen.findByTestId('echo-home-card-card-old'))
    const oldModal = await screen.findByTestId('echo-asset-modal')
    expect(within(oldModal).getByTestId('echo-digest-fallback-summary')).toHaveTextContent('这是没有 brief 字段的旧卡摘要')
  })

  it('点待办文字弹出待办浮卡，「所属事件卡/话题」在浮卡内切卡详情并支持「‹ 返回待办」；勾选只切完成不开浮卡', async () => {
    render(<EchoSidePanel />)
    const openBtn = await screen.findByTestId('echo-home-todo-open-card-td-2')
    fireEvent.click(openBtn)

    const todoModal = await screen.findByTestId('echo-asset-modal')
    expect(todoModal).toHaveAttribute('data-kind', 'todo')
    expect(todoModal).toHaveTextContent('订阅引导拍板并同步杨海洋')
    expect(within(todoModal).queryByTestId('echo-todo-modal-quote-stay')).toBeNull()
    const footerButtons = todoModal.querySelectorAll('div.shrink-0.relative.z-10 button')
    expect(footerButtons).toHaveLength(1)
    expect(tabsOfRoom()).toHaveLength(2)
    expect(useEchoTeamStore.getState().assetModal?.kind).toBe('todo')

    // 在待办浮卡内点所属事件卡 → 原地切到事件卡浮卡并带 ‹ 返回待办
    fireEvent.click(within(todoModal).getByTestId('echo-todo-modal-open-card'))
    const cardModal = await screen.findByTestId('echo-asset-modal')
    expect(cardModal).toHaveAttribute('data-kind', 'card')
    expect(screen.getAllByTestId('echo-asset-modal')).toHaveLength(1)
    fireEvent.click(within(cardModal).getByTestId('echo-asset-modal-back'))
    await waitFor(() => expect(screen.getByTestId('echo-asset-modal')).toHaveAttribute('data-kind', 'todo'))

    // 关闭浮卡后勾选 checkbox 只切完成不开新弹窗/浮卡
    fireEvent.click(screen.getByTestId('echo-asset-modal-close'))
    await waitFor(() => expect(screen.queryByTestId('echo-asset-modal')).toBeNull())
    fireEvent.click(screen.getByTestId('echo-home-todo-toggle-td-2'))
    await waitFor(() => expect(db.todos.find(t => t.id === 'td-2')?.done).toBe(true))
    expect(screen.queryByTestId('echo-asset-modal')).toBeNull()
    expect(tabsOfRoom()).toHaveLength(2)
  })

  it('行尾纯图标引用按钮点击真实写入/移除 quotedRefsByTarget 并触发右栏提示条，不出现文字', async () => {
    render(<EchoSidePanel />)
    const qbtn = await screen.findByTestId('echo-home-todo-quote-td-1')
    expect(qbtn.textContent).toBe('')
    expect(qbtn).toHaveAttribute('data-quoted', 'false')
    expect(qbtn).toHaveAttribute('aria-label', '引用到当前对话')

    fireEvent.click(qbtn)
    await waitFor(() => expect(screen.getByTestId('echo-home-todo-quote-td-1')).toHaveAttribute('data-quoted', 'true'))
    expect(screen.getByTestId('echo-home-todo-quote-td-1').textContent).toBe('')
    expect(screen.getByTestId('echo-home-todo-quote-td-1')).toHaveAttribute('aria-label', '已引用，点击取消引用')
    const refs = useEchoTeamStore.getState().quotedRefsByTarget.room || []
    expect(refs).toHaveLength(1)
    expect(refs[0]).toContain('【待办】明确录音上下文 Agent MVP 原型')
    expect(screen.getByTestId('echo-quote-feedback-bar')).toHaveTextContent('已加入引用到「主群聊」（本对话共 1 条引用）')

    fireEvent.click(screen.getByTestId('echo-home-todo-quote-td-1'))
    await waitFor(() => expect((useEchoTeamStore.getState().quotedRefsByTarget.room || [])).toHaveLength(0))
    expect(screen.getByTestId('echo-home-todo-quote-td-1')).toHaveAttribute('data-quoted', 'false')
  })

  it('每张卡浮卡底部无全量关联待办重复；卡级原话与闲聊过滤默认折叠；旧 EchoDigestCardView 兼容壳可返回', async () => {
    render(<EchoSidePanel />)
    fireEvent.click(await screen.findByTestId('echo-home-card-card-6'))
    const view = await screen.findByTestId('echo-asset-modal')
    expect(within(view).getByTestId('echo-digest-more-quotes')).toHaveTextContent('其他原话')
    expect(within(view).getByTestId('echo-digest-more-quotes')).not.toHaveTextContent('这段超过所有话题区间的闲聊原话')
    fireEvent.click(within(within(view).getByTestId('echo-digest-more-quotes')).getByRole('button'))
    expect(within(view).getByTestId('echo-digest-more-quotes')).toHaveTextContent('这段超过所有话题区间的闲聊原话')
    expect(within(view).getByTestId('echo-digest-ignored')).toHaveTextContent('过滤掉的闲聊')
    expect(within(view).queryByTestId('echo-digest-todos')).toBeNull()

    cleanup()
    render(<EchoDigestCardView cardId="missing-card" isAcademic={true} openSpecial={() => {}} />)
    await waitFor(() => expect(screen.getByTestId('echo-digest-card-missing')).toHaveTextContent('这张整理卡不存在或已被更新'))
  })

  it('关于我标签承载长期事实候选确认/忽略/已记住删除与角标联动，清空后显示安静空态；首页不再渲染事实', async () => {
    render(<EchoSidePanel />)
    expect(screen.getByTestId('echo-side-tab-home').parentElement).toBeTruthy()
    fireEvent.click(screen.getByTestId('echo-side-tab-about'))
    await screen.findByTestId('echo-about-me-view')
    await screen.findByTestId('echo-owner-fact-f-p1')
    expect(screen.getByTestId('echo-about-tab-badge').textContent).not.toMatch(/\d/)
    expect(screen.getByTestId('echo-side-tab-about')).toHaveAttribute('title', '有 2 条事实待你确认')

    fireEvent.click(screen.getByTestId('echo-owner-fact-confirm-f-p1'))
    await waitFor(() => expect(screen.queryByTestId('echo-owner-fact-f-p1')).toBeNull())
    expect((window.api as unknown as Record<string, ReturnType<typeof vi.fn>>).echoSetOwnerFactStatus).toHaveBeenCalledWith('f-p1', 'confirmed')
    await waitFor(() => expect(screen.getByTestId('echo-side-tab-about')).toHaveAttribute('title', '有 1 条事实待你确认'))
    expect(screen.getByTestId('echo-owner-facts-confirmed-toggle')).toHaveTextContent('已记住 (2)')

    fireEvent.click(screen.getByTestId('echo-owner-fact-reject-f-p2'))
    await waitFor(() => expect(screen.queryByTestId('echo-owner-fact-f-p2')).toBeNull())
    await waitFor(() => expect(screen.queryByTestId('echo-about-tab-badge')).toBeNull())

    fireEvent.click(screen.getByTestId('echo-owner-facts-confirmed-toggle'))
    fireEvent.click(await screen.findByTestId('echo-owner-fact-delete-f-c1'))
    await waitFor(() => expect(screen.queryByTestId('echo-owner-fact-confirmed-f-c1')).toBeNull())
    fireEvent.click(await screen.findByTestId('echo-owner-fact-delete-f-p1'))
    await waitFor(() => expect(screen.getByTestId('echo-about-me-empty')).toHaveTextContent('暂无待确认的事实'))
    expect(screen.queryByTestId('echo-about-tab-badge')).toBeNull()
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

  it('素材详情通过单例浮卡打开：分段「话题与待办｜逐字稿」，话题与事件卡同源，管理区折叠；浅色首页与卡片浮卡正常', async () => {
    useStore.setState({ briefingTheme: 'newspaper' } as never)
    useEchoStore.setState({ cards: [makeBigCard()], todos: db.todos } as never)
    render(<EchoSidePanel />)
    await screen.findByTestId('echo-organized-home')
    // 从聊天侧等价的 openAssetModal 打开录音详情浮卡
    act(() => { useEchoTeamStore.getState().openAssetModal({ kind: 'material', id: 'm-1' }) })
    const modal = await screen.findByTestId('echo-asset-modal')
    expect(modal).toHaveAttribute('data-kind', 'material')
    expect(within(modal).getByTestId('echo-material-seg-topics')).toHaveAttribute('aria-selected', 'true')
    expect(within(modal).queryByTestId('echo-material-status-card')).toBeNull() // 管理区默认收起

    fireEvent.click(within(modal).getByTestId('echo-material-seg-transcript'))
    expect(await within(modal).findByText('开场逐字稿内容')).toBeTruthy()
    fireEvent.click(screen.getByTestId('echo-asset-modal-close'))
    await waitFor(() => expect(screen.queryByTestId('echo-asset-modal')).toBeNull())

    fireEvent.click(await screen.findByTestId('echo-home-card-card-6'))
    expect(await screen.findByTestId('echo-asset-modal')).toHaveAttribute('data-kind', 'card')
  })

  it('D37/D42 标签栏外壳不变：+ 紧跟滚动标签条且无 ml-auto，最右仍是收起钮；点卡弹浮卡而不弹顶部新标签', async () => {
    render(<EchoSidePanel />)
    const plus = screen.getByTestId('echo-side-panel-new-tab')
    const strip = screen.getByRole('tablist', { name: '聊天标签' })
    expect(plus.previousElementSibling).toBe(strip)
    expect(plus.className.split(/\s+/)).not.toContain('ml-auto')
    const header = plus.parentElement as HTMLElement
    expect(header.lastElementChild).toBe(screen.getByTestId('echo-side-panel-toggle'))

    fireEvent.click(await screen.findByTestId('echo-home-card-card-6'))
    await screen.findByTestId('echo-asset-modal')
    expect(screen.queryByTestId('echo-side-tab-digest:card-6')).toBeNull()
    expect(tabsOfRoom()).toHaveLength(2)
  })
})

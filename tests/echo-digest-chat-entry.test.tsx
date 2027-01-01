import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import type { EchoAgentProfile, EchoEventCard, TeamRoomItem } from '@shared/echo'

vi.mock('@/components/article-assistant/BrowserPanel', () => ({
  BrowserPanel: () => null,
}))
vi.mock('@/components/echo/team/EchoHoverControls', () => ({
  EchoHoverControls: () => null,
}))

import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'

const mainAgent: EchoAgentProfile = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true,
  harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace',
  createdAt: '1', updatedAt: '1',
} as EchoAgentProfile

const fullCard: EchoEventCard = {
  id: 'card-live', recordingId: 'm-1', title: '午餐长聊：Agent 原型与订阅分歧', summary: '摘要', category: 'event',
  createdAt: '2026-12-31T01:00:00Z',
  topics: Array.from({ length: 6 }, (_, i) => ({ title: `话题 ${i + 1}`, status: i === 0 ? 'needs_user' as const : 'in_progress' as const })),
}

let dbCards: EchoEventCard[] = [fullCard]
let organizedCbs: Set<() => void> = new Set()

function emitOrganizedChanged() {
  for (const cb of organizedCbs) cb()
}

beforeEach(() => {
  cleanup()
  localStorage.clear()
  dbCards = [fullCard]
  organizedCbs = new Set()
  useEchoTeamStore.getState().dispose()
  ;(window as unknown as { api: Record<string, unknown> }).api = {
    echoListCards: vi.fn(async () => dbCards),
    echoListTodos: vi.fn(async () => []),
    echoToggleTodo: vi.fn(async () => []),
    echoTeamCodexStatus: vi.fn(async () => ({ installed: true, authPresent: true })),
    echoTeamSnapshot: vi.fn(async () => ({
      agents: [mainAgent], roomItems: useEchoTeamStore.getState().roomItems, privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp',
    })),
    echoOnTeamEvent: vi.fn(() => () => {}),
    onEchoOrganizedChanged: vi.fn((cb: () => void) => {
      organizedCbs.add(cb)
      return () => organizedCbs.delete(cb)
    }),
  }
  useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', writingUIFontSize: 'base' } as never)
  useEchoStore.setState({
    tab: 'chat', cards: [fullCard], todos: [], materials: [], settings: null,
  } as never)
  useEchoTeamStore.setState({
    initialized: true, agents: [mainAgent], activeTarget: 'room', roomItems: [],
    privateThreads: {}, runningByKey: {}, sidePanelOpen: true, sideTabsByTarget: {}, codexStatusCache: null, agentConfigPage: null, assetModal: null, assetModalHistory: [],
  } as never)
})

afterEach(() => {
  cleanup()
  useEchoTeamStore.getState().dispose()
})

function eventItem(partial: Record<string, unknown>): TeamRoomItem {
  return {
    id: 'ev-1', seq: 1, createdAt: 1000, kind: 'event', authorName: '录音事件', eventStatus: 'done', text: '',
    event: {
      eventId: 'recording:m-1', type: 'recording.ready', title: '录音转写就绪：《午餐长聊》',
      summary: '不是那种。研发用的是这样的。', occurredAt: '2026-12-31T00:57:00Z', materialId: 'm-1',
    },
    ...partial,
  } as unknown as TeamRoomItem
}

describe('聊天流事件条与主助理气泡的整理卡入口', () => {
  it('事件条支持 item.event.resultCardId 回链：副标题过滤坏碎句，展开显示入口按钮且点击在右栏打开 digest 标签，不关掉首页', async () => {
    useEchoTeamStore.setState({ roomItems: [eventItem({ event: { eventId: 'r1', type: 'recording.ready', title: '录音转写就绪：《午餐长聊》', summary: '不是那种。研发用的是这样的。', occurredAt: '2026-12-31T00:57:00Z', materialId: 'm-1', resultCardId: 'card-live' } })] } as never)
    render(<EchoTeamRoomMain />)

    const evCard = screen.getByTestId('echo-room-event-card') as HTMLDetailsElement
    const summaryEl = evCard.querySelector('summary') as HTMLElement
    expect(summaryEl.textContent).not.toContain('不是那种')
    expect(evCard).toHaveTextContent('已回应')

    fireEvent.click(summaryEl)
    expect(evCard.open).toBe(true)
    const btn = screen.getByTestId('echo-event-open-digest-card-live')
    expect(btn).toHaveTextContent('查看完整整理卡 ›')
    expect(screen.getByTestId('echo-event-digest-entry-card-live')).toHaveTextContent('6 话题')

    fireEvent.click(btn)
    const st = useEchoTeamStore.getState()
    expect(st.assetModal).toMatchObject({ kind: 'card', id: 'card-live' })
    expect(st.sideTabsByTarget.room).toBeUndefined()
    expect(st.sidePanelOpen).toBe(true)
    const modal = await screen.findByTestId('echo-asset-modal')
    expect(modal).toHaveAttribute('data-kind', 'card')
    expect(modal.textContent).toContain(fullCard.title)
  })

  it('事件条折叠副标题优先显示关联卡 brief.oneLiner；summary 为空且无卡时显示简洁整理中提示、展开区不留空白摘要块', () => {
    useEchoStore.setState({
      cards: [{ ...fullCard, brief: { oneLiner: '核心一句话：原型方向已拍板，预算待确认', keyPoints: ['原型'] } }],
      materials: [{ id: 'm-1', title: '午餐长聊', status: 'ready' }],
    } as never)
    useEchoTeamStore.setState({
      roomItems: [eventItem({
        resultCardId: 'card-live',
        event: { eventId: 'r1', type: 'recording.ready', title: '2026年12月23日 12点08分', summary: '', occurredAt: '2026-12-31T00:57:00Z', materialId: 'm-1', resultCardId: 'card-live' },
      } as Partial<TeamRoomItem> & Record<string, unknown>)],
    } as never)
    render(<EchoTeamRoomMain />)
    const evCard = screen.getByTestId('echo-room-event-card')
    expect(evCard.querySelector('summary')!.textContent).toContain('核心一句话：原型方向已拍板，预算待确认')
    fireEvent.click(evCard.querySelector('summary')!)
    expect(evCard.querySelectorAll('summary + div > div.text-xs')).toHaveLength(0)
    cleanup()

    // 无卡且 summary 为空、事件已结束：折叠态给简洁「转写完成 · 主助理整理中…」，不出现空白副标题碎块
    useEchoStore.setState({ cards: [], materials: [{ id: 'm-1', title: '午餐长聊', status: 'ready' }] } as never)
    useEchoTeamStore.setState({
      roomItems: [eventItem({
        eventStatus: 'done',
        event: { eventId: 'r2', type: 'recording.ready', title: '2026年12月23日 12点08分', summary: '', occurredAt: '2026-12-31T00:57:00Z', materialId: 'm-1' },
      })],
    } as never)
    render(<EchoTeamRoomMain />)
    const evCard2 = screen.getByTestId('echo-room-event-card')
    expect(evCard2.querySelector('summary')!.textContent).toContain('转写完成 · 主助理整理中…')
    fireEvent.click(evCard2.querySelector('summary')!)
    expect(evCard2.querySelectorAll('summary + div > div.text-xs')).toHaveLength(0)
  })

  it('非整理事件（无 resultCardId）保持原样：短副标题正常显示、无整理卡入口按钮', () => {
    useEchoTeamStore.setState({
      roomItems: [{
        id: 'ev-brief', seq: 1, createdAt: 1000, kind: 'event', authorName: '简报轮询', eventStatus: 'done', text: '',
        event: { eventId: 'b1', type: 'briefing.poll.changed', title: '夜航简报轮询发现 1 项变化', summary: '《A》有修改', occurredAt: '2026-12-31T00:00:00Z' },
      } as unknown as TeamRoomItem],
    } as never)
    render(<EchoTeamRoomMain />)
    const evCard = screen.getByTestId('echo-room-event-card')
    expect(evCard.querySelector('summary')!.textContent).toContain('《A》有修改')
    expect(screen.queryByText('查看完整整理卡 ›')).toBeNull()
    fireEvent.click(evCard.querySelector('summary')!)
    expect(evCard).not.toHaveTextContent('整理卡已生成')
  })

  it('主助理气泡带 resultCardId 时下方显示简洁入口条（含话题数），气泡内不展开话题详情，点击在右栏打开详情', async () => {
    useEchoTeamStore.setState({
      roomItems: [{
        id: 'asst-1', seq: 1, createdAt: 1000, kind: 'agent', authorId: 'main-assistant', authorName: '主助理', status: 'done', resultCardId: 'card-live',
        text: '午餐录音已整理好，核心是一句话通知摘要，详情请看右侧整理卡。',
      } as unknown as TeamRoomItem],
    } as never)
    render(<EchoTeamRoomMain />)

    const entry = screen.getByTestId('echo-bubble-open-digest-card-live')
    expect(entry).toHaveTextContent('整理卡已就绪 · 6 话题 · 查看完整整理卡 ›')
    expect(screen.queryByText('话题 1')).toBeNull()

    fireEvent.click(entry)
    const st = useEchoTeamStore.getState()
    expect(st.assetModal).toMatchObject({ kind: 'card', id: 'card-live' })
    expect(st.sideTabsByTarget.room).toBeUndefined()
    expect(await screen.findByTestId('echo-asset-modal')).toHaveTextContent('话题 1')
  })

  it('cards 尚未拉到该 resultCardId 时入口按钮兜底只显示「查看完整整理卡 ›」', () => {
    useEchoStore.setState({ cards: [] } as never)
    useEchoTeamStore.setState({
      roomItems: [{ id: 'asst-2', seq: 1, createdAt: 1000, kind: 'agent', authorId: 'main-assistant', authorName: '主助理', status: 'done', resultCardId: 'card-unknown', text: '整理好了' } as unknown as TeamRoomItem],
    } as never)
    render(<EchoTeamRoomMain />)
    expect(screen.getByTestId('echo-bubble-open-digest-card-unknown')).toHaveTextContent('查看完整整理卡 ›')
    expect(screen.getByTestId('echo-bubble-open-digest-card-unknown')).not.toHaveTextContent('话题')
  })

  it('挂载聊天流时订阅 echo:organized-changed：后端写卡广播后自动拉取 cards 并轻刷 room snapshot', async () => {
    dbCards = []
    useEchoStore.setState({ cards: [] } as never)
    useEchoTeamStore.setState({
      roomItems: [{ id: 'asst-3', seq: 1, createdAt: 1000, kind: 'agent', authorId: 'main-assistant', authorName: '主助理', status: 'done', resultCardId: 'card-live', text: '整理完成' } as unknown as TeamRoomItem],
    } as never)
    render(<EchoTeamRoomMain />)
    expect(screen.getByTestId('echo-bubble-open-digest-card-live')).toHaveTextContent('查看完整整理卡 ›')

    const snapshotBefore = ((window.api as unknown as Record<string, ReturnType<typeof vi.fn>>).echoTeamSnapshot).mock.calls.length
    dbCards = [fullCard]
    emitOrganizedChanged()

    await waitFor(() => expect(screen.getByTestId('echo-bubble-open-digest-card-live')).toHaveTextContent('整理卡已就绪 · 6 话题'))
    await waitFor(() => expect(((window.api as unknown as Record<string, ReturnType<typeof vi.fn>>).echoTeamSnapshot).mock.calls.length).toBeGreaterThan(snapshotBefore))
  })
})

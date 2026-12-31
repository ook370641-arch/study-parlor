import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, act, cleanup } from '@testing-library/react'
import type { EchoAgentProfile, TeamRoomItem } from '@shared/echo'

const mdSpy = vi.hoisted(() => vi.fn((props: { children?: unknown }) => <div className="mock-md">{props.children as never}</div>))
vi.mock('react-markdown', () => ({ default: mdSpy }))
vi.mock('remark-gfm', () => ({ default: () => {} }))
vi.mock('@/components/article-assistant/BrowserPanel', () => ({ BrowserPanel: () => null }))
vi.mock('@/components/echo/team/EchoHoverControls', () => ({ EchoHoverControls: () => null }))

import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import type { EchoTeamStreamEvent } from '@shared/echo'

const mainAgent: EchoAgentProfile = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true,
  harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace',
  createdAt: '1', updatedAt: '1',
} as EchoAgentProfile

function agentItem(id: string, seq: number, text: string, status: TeamRoomItem['status']): TeamRoomItem {
  return {
    id, seq, createdAt: seq * 1000, kind: 'agent', authorId: 'main-assistant', authorName: '主助理',
    text, status,
    childTurn: {
      id: `turn-${id}`, userMessage: '问', startedAt: seq * 1000, status: status === 'running' ? 'running' : 'done',
      blocks: [{ kind: 'assistant_text', text }],
    },
  }
}

function makeRafController() {
  let nextId = 1
  const callbacks = new Map<number, FrameRequestCallback>()
  return {
    callbacks,
    raf: (cb: FrameRequestCallback) => { const id = nextId++; callbacks.set(id, cb); return id },
    caf: (id: number) => { callbacks.delete(id) },
    flushAll: () => {
      const batch = [...callbacks.entries()]
      callbacks.clear()
      for (const [, cb] of batch) cb(performance.now())
    },
  }
}

describe('R3-3 前端 room_item_update rAF 合批与非流式立即 flush', () => {
  let rafCtl: ReturnType<typeof makeRafController>
  let teamCb: ((e: EchoTeamStreamEvent) => void) | null

  beforeEach(() => {
    cleanup()
    localStorage.clear()
    rafCtl = makeRafController()
    vi.stubGlobal('requestAnimationFrame', rafCtl.raf)
    vi.stubGlobal('cancelAnimationFrame', rafCtl.caf)
    teamCb = null
    useEchoTeamStore.getState().dispose()
    ;(window as unknown as { api: Record<string, unknown> }).api = {
      echoTeamSnapshot: vi.fn(async () => ({
        agents: [mainAgent], roomItems: [agentItem('r1', 1, '初始', 'done')], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp',
      })),
      echoOnTeamEvent: vi.fn((cb: (e: EchoTeamStreamEvent) => void) => { teamCb = cb; return () => { teamCb = null } }),
      echoTeamCodexStatus: vi.fn(async () => ({ installed: true, authPresent: true })),
      echoListCards: vi.fn(async () => []),
      echoListTodos: vi.fn(async () => []),
      onEchoOrganizedChanged: vi.fn(() => () => {}),
    }
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
    useEchoStore.setState({ tab: 'chat', materials: [], cards: [], todos: [] } as never)
    useEchoTeamStore.setState({
      initialized: false, agents: [mainAgent], roomItems: [], privateThreads: {}, runningByKey: {}, activeTarget: 'room',
    } as never)
  })

  afterEach(() => {
    useEchoTeamStore.getState().dispose()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('多条 running room_item_update 在一帧内合并为一次 set，非 running / 完成态立即按序 flush', async () => {
    await useEchoTeamStore.getState().init()
    const setCounts: number[] = []
    const unsub = useEchoTeamStore.subscribe(s => setCounts.push(s.roomItems[0]?.text.length || 0))
    const initialSets = setCounts.length

    for (let i = 1; i <= 5; i++) {
      teamCb!({ type: 'room_item_update', item: agentItem('live1', 2, '帧' + i, 'running') })
    }
    // running 事件入 rAF 队列，尚未提交到 store
    expect(rafCtl.callbacks.size).toBe(1)
    expect(useEchoTeamStore.getState().roomItems).toHaveLength(1)
    rafCtl.flushAll()
    expect(useEchoTeamStore.getState().roomItems).toHaveLength(2)
    expect(useEchoTeamStore.getState().roomItems.find(i => i.id === 'live1')?.text).toBe('帧5')
    expect(setCounts.length - initialSets).toBe(1)

    // 先发一条 running 更新（挂起 rAF），紧接着收到 done 终态 → 立即按顺序 flush 并落终态
    teamCb!({ type: 'room_item_update', item: agentItem('live1', 2, '帧5+中间帧', 'running') })
    expect(rafCtl.callbacks.size).toBe(1)
    teamCb!({ type: 'room_item_update', item: agentItem('live1', 2, '最终文本', 'done') })
    expect(rafCtl.callbacks.size).toBe(0)
    expect(useEchoTeamStore.getState().roomItems.find(i => i.id === 'live1')).toMatchObject({ text: '最终文本', status: 'done' })

    // running 状态切换 / thread_update 也先 flush 挂起批次
    teamCb!({ type: 'room_item_update', item: agentItem('live2', 3, '缓冲文本', 'running') })
    teamCb!({ type: 'running', key: 'room', running: true })
    expect(rafCtl.callbacks.size).toBe(0)
    expect(useEchoTeamStore.getState().roomItems.find(i => i.id === 'live2')?.text).toBe('缓冲文本')

    // dispose 取消未执行 rAF，防止后续覆盖重置后的状态
    teamCb?.({ type: 'room_item_update', item: agentItem('live2', 3, '不应写入', 'running') })
    useEchoTeamStore.getState().dispose()
    expect(rafCtl.callbacks.size).toBe(0)
    unsub()
  })

  it('20 条历史完成消息 + 1 条 running 流式消息连续更新 30 次：历史 Markdown 重解析为 0，流式最终文本完整显示', () => {
    const items = [
      ...Array.from({ length: 20 }, (_, i) => agentItem(`hist-${i}`, i + 1, `历史消息 ${i} 号`, 'done')),
      agentItem('stream-1', 21, '流式 0', 'running'),
    ]
    useEchoTeamStore.setState({ initialized: true, agents: [mainAgent], roomItems: items } as never)
    render(<EchoTeamRoomMain />)

    mdSpy.mockClear()
    for (let k = 1; k <= 30; k++) {
      act(() => {
        useEchoTeamStore.setState(s => ({
          roomItems: s.roomItems.map(i => i.id === 'stream-1' ? agentItem('stream-1', 21, `流式文本第 ${k} 段`, 'running') : i),
        }))
      })
    }

    const historyMarkdownCalls = mdSpy.mock.calls.filter(([props]) => typeof props?.children === 'string' && props.children.startsWith('历史消息'))
    const historyRendersBeforeMemoBaseline = 20 * 30
    console.log('[R3-bench markdown]', JSON.stringify({ historyMarkdownRerendersNew: historyMarkdownCalls.length, historyMarkdownRerendersUnmemoizedBaseline: historyRendersBeforeMemoBaseline }))
    expect(historyMarkdownCalls.length).toBe(0)
    expect(document.body.textContent).toContain('流式文本第 30 段')
    expect(screen.getByTestId('echo-room-item-stream-1').textContent).toContain('流式文本第 30 段')
  })
})

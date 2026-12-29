import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import type { EchoTurn, TeamRoomItem } from '@shared/echo'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined), getState: vi.fn().mockResolvedValue({}),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true }),
    echoTeamSend: vi.fn().mockResolvedValue({ ok: true }), echoTeamStop: vi.fn().mockResolvedValue({ ok: true }),
    echoTeamApprovalRespond: vi.fn().mockResolvedValue({ ok: true }),
    echoAnswerClarify: vi.fn().mockResolvedValue({ ok: true }),
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {} }),
    echoTeamListArtifacts: vi.fn().mockResolvedValue([]),
    echoTeamReadFile: vi.fn().mockResolvedValue({ content: '' }),
    echoTeamOpenDir: vi.fn(), echoTeamModels: vi.fn().mockResolvedValue({ models: [] }),
    echoTeamUpsertAgent: vi.fn(), echoTeamDeleteAgent: vi.fn(),
    echoLocalSearch: vi.fn().mockResolvedValue({ items: [], indexedFiles: 0 }),
    echoBriefingDiff: vi.fn().mockResolvedValue({ items: [], truncated: false }),
    echoMountMaterial: vi.fn(),
  },
}))

import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'

const mainAgent = { id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' }

function userItem(id: string, createdAt: number): TeamRoomItem {
  return { id, seq: 1, createdAt, kind: 'user', text: `消息-${id}`, authorName: '我' } as TeamRoomItem
}

function streamChildOrder(): (string | null)[] {
  const stream = screen.getByTestId('echo-team-stream').firstElementChild!
  return Array.from(stream.children).map(el => el.getAttribute('data-testid'))
}

describe('Echo 消息时间 hover 与时间分割线', () => {
  beforeEach(() => {
    cleanup()
    vi.mocked(ipc.echoTeamCodexStatus).mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true } as never)
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
    useEchoStore.setState({ tab: 'chat', materials: [], mountedMaterialId: null, mountedMaterialTitle: '', error: null } as never)
    useEchoTeamStore.setState({
      initialized: true, agents: [mainAgent], roomItems: [], privateThreads: {}, runningByKey: {},
      activeTarget: 'room', draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: {}, error: null,
      sidePanelOpen: false, sideTabsByTarget: {},
    } as never)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    cleanup()
  })

  it('群聊：第一条前无分割线，>=30min 或跨天处插入纯小灰字分割线，文案按今天/昨天/年内/跨年格式化', () => {
    const today = new Date()
    vi.spyOn(Date, 'now').mockReturnValue(new Date(today.getFullYear(), today.getMonth(), today.getDate(), 20, 0, 0).getTime())
    const at = (dayOffset: number, h: number, m: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + dayOffset, h, m, 0).getTime()
    // 用严格递增序列验证：m1 -> m2(不插) -> m3(17:59) -> 昨天23:50(不插，因倒序换为昨天序列更直观)
    useEchoTeamStore.setState({
      roomItems: [
        userItem('a', at(-2, 18, 11)),
        userItem('b', at(-2, 18, 20)), // 同日 9m：不插
        userItem('c', at(-1, 9, 5)), // 跨天且间隔大 -> 昨天 09:05
        userItem('d', at(0, 0, 5)), // 跨天仅 60m？-> 今天 00:05
        userItem('e', at(0, 0, 10)), // 5m 同日 -> 不插
        userItem('f', at(0, 0, 40)), // 30m -> 00:40
        userItem('g', at(-10, 8, 7)), // 乱序 -> 不插
      ],
    })
    render(<EchoTeamRoomMain />)
    const dividers = screen.getAllByTestId('echo-time-divider')
    expect(dividers.map(d => d.textContent)).toEqual(['昨天 09:05', '00:05', '00:40'])
    for (const d of dividers) {
      expect(d.className).toContain('text-center')
      expect(d.className).toContain('text-[11px]')
      expect(d.className).not.toContain('border')
      expect(d.className).not.toContain('rounded-full')
    }
    expect(streamChildOrder()).toEqual([
      'echo-room-item-a', 'echo-room-item-b',
      'echo-time-divider', 'echo-room-item-c',
      'echo-time-divider', 'echo-room-item-d', 'echo-room-item-e',
      'echo-time-divider', 'echo-room-item-f',
      'echo-room-item-g',
    ])
  })

  it('小时间保留 data-testid 且默认 opacity-0、group-hover/focus-within 淡入、外层带 group，无 hidden 或卸载', () => {
    useEchoTeamStore.setState({
      roomItems: [
        userItem('u1', Date.now()),
        { id: 'a1', seq: 2, createdAt: Date.now() + 1000, kind: 'agent', authorId: 'main-assistant', authorName: '主助理', text: '你好', status: 'done' } as TeamRoomItem,
      ],
    })
    render(<EchoTeamRoomMain />)
    const times = screen.getAllByTestId('echo-room-item-time')
    expect(times).toHaveLength(2)
    for (const t of times) {
      expect(t.className).toContain('opacity-0')
      expect(t.className).toContain('group-hover:opacity-100')
      expect(t.className).toContain('focus-within:opacity-100')
      expect(t.className).toContain('transition-opacity')
      expect(t.className).not.toContain('hidden')
      expect(t.closest('.group')).not.toBeNull()
      expect(t.textContent?.trim().length).toBeGreaterThan(0)
    }
  })

  it('私聊：无常驻小时间不额外添加；相邻 turn >=30min 时按 startedAt 插入时间分割线', () => {
    const t0 = Date.now()
    const mkTurn = (id: string, startedAt: number): EchoTurn => ({
      id, userMessage: `问-${id}`, startedAt, status: 'done', blocks: [{ kind: 'assistant_text', text: `答-${id}` }],
    })
    useEchoTeamStore.setState({
      activeTarget: 'main-assistant',
      privateThreads: { 'main-assistant': { agentId: 'main-assistant', turns: [mkTurn('t1', t0), mkTurn('t2', t0 + 5 * 60_000), mkTurn('t3', t0 + 40 * 60_000)] } } as never,
    })
    render(<EchoTeamRoomMain />)
    expect(screen.queryAllByTestId('echo-room-item-time')).toHaveLength(0)
    expect(screen.getAllByTestId('echo-time-divider')).toHaveLength(1)
  })
})

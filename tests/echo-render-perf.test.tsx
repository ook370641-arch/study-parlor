import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, act, cleanup } from '@testing-library/react'
import type { TeamRoomItem } from '@shared/echo'

const mdRenderSpy = vi.hoisted(() => vi.fn())

vi.mock('react-markdown', () => ({
  default: (props: { children?: unknown }) => {
    mdRenderSpy(props.children)
    return <div data-testid="mock-markdown">{String(props.children ?? '')}</div>
  },
}))

vi.mock('@/lib/ipc', () => {
  const explicit: Record<string, unknown> = {
    echoTeamCodexStatus: vi.fn(async () => ({ installed: true, codexHome: '/tmp', authPresent: true })),
    echoBriefingEntrySync: vi.fn(async () => ({ ran: false })),
  }
  return {
    ipc: new Proxy(explicit, {
      get(t, k: string) {
        if (k in t) return t[k]
        if (k.startsWith('on')) return () => () => {}
        const fn = () => Promise.resolve({})
        t[k] = fn
        return fn
      },
    }),
  }
})

import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { useEchoTeamStore } from '@/store/echo-team'
import { useEchoStore } from '@/store/echo'
import { useStore } from '@/store'

const agents = [
  { id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' },
  { id: 'writer', name: '写作专家', avatarId: 'yier', specialty: '写作', harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '2', updatedAt: '2' },
]

function seed() {
  const roomItems: TeamRoomItem[] = Array.from({ length: 12 }, (_, i) => ({
    id: `item-${i}`, seq: i + 1, createdAt: 1000 + i * 10000, kind: i % 2 === 0 ? 'agent' : 'user',
    authorId: i % 2 === 0 ? 'main-assistant' : undefined, authorName: i % 2 === 0 ? '主助理' : undefined,
    text: `**重点 ${i}**：这是一段需要 Markdown 渲染的正文，包含列表与代码 \`x=${i}\`。`, status: 'done',
  } as TeamRoomItem))
  useStore.setState({ briefingTheme: 'academic' } as never)
  useEchoStore.setState({ tab: 'chat', materials: [], mountedMaterialId: null } as never)
  useEchoTeamStore.setState({
    initialized: true, agents: agents as never, roomItems, privateThreads: {}, runningByKey: {},
    activeTarget: 'room', draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: {},
    sidePanelOpen: false, error: null,
  } as never)
}

describe('Echo 会话流渲染隔离（打字/后台事件不重解析历史 Markdown）', () => {
  beforeEach(() => {
    cleanup()
    seed()
  })
  afterEach(() => { cleanup(); useEchoTeamStore.getState().dispose() })

  it('输入框打字不触发任何已有消息 Markdown 重渲染', () => {
    render(<EchoTeamRoomMain />)
    expect(screen.getAllByTestId('mock-markdown').length).toBeGreaterThan(0)
    mdRenderSpy.mockClear()
    act(() => { useEchoTeamStore.getState().setDraft('room', '正在输入的一段文字') })
    expect(mdRenderSpy.mock.calls.length).toBe(0)
  })

  it('其他私聊 Agent 的 runningByKey / privateThreads 更新不触发群聊历史 Markdown 重渲染', () => {
    render(<EchoTeamRoomMain />)
    mdRenderSpy.mockClear()
    act(() => { useEchoTeamStore.setState(s => ({ runningByKey: { ...s.runningByKey, 'private:writer': true } })) })
    act(() => {
      useEchoTeamStore.setState(s => ({
        privateThreads: {
          ...s.privateThreads,
          writer: { id: 'private-writer', agentId: 'writer', scope: 'private', title: '私聊', lastRoomSeqDelivered: 0, createdAt: '1', updatedAt: '2', turns: [{ id: 't1', userMessage: 'hi', startedAt: 1, status: 'done', blocks: [] }] } as never,
        },
      }))
    })
    expect(mdRenderSpy.mock.calls.length).toBe(0)
  })
})

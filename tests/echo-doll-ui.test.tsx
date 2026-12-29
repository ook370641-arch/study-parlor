import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import { render, renderHook, screen, fireEvent, cleanup, act, within } from '@testing-library/react'
import type { EchoAgentProfile, EchoTeamSnapshot } from '@shared/echo'

const mainAgent: EchoAgentProfile = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹群聊', isMain: true,
  harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: ['parlor-notes'], permissionPreset: 'workspace',
  createdAt: '2026-12-24T00:00:00Z', updatedAt: '2026-12-24T00:00:00Z',
}
const libAgent: EchoAgentProfile = {
  id: 'agent-lib', name: '资料专家', avatarId: 'yier', specialty: '查原话', harness: 'codex', model: null, reasoningEffort: null,
  soul: '', skillNames: [], permissionPreset: 'workspace',
  createdAt: '2026-12-24T00:00:01Z', updatedAt: '2026-12-24T00:00:01Z',
}

function snapshot(): EchoTeamSnapshot {
  return {
    agents: [mainAgent, libAgent],
    roomItems: [], privateThreads: {}, runningByKey: {},
    artifacts: {}, memoryFiles: {}, codexHome: '/tmp/echo-codex-home',
  }
}

vi.mock('@/lib/ipc', () => ({
  ipc: {
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn(async () => snapshot()),
    echoTeamCodexStatus: vi.fn(async () => ({ installed: true, codexHome: '/tmp', authPresent: true })),
    echoTeamModels: vi.fn(async () => ({ models: [] })),
    echoTeamUpsertAgent: vi.fn(async (a: Record<string, unknown>) => ({ ok: true, agent: { ...libAgent, ...a } })),
  },
}))

import { useEchoTeamStore } from '@/store/echo-team'
import { useStore } from '@/store'
import { AgentEditorModal } from '@/components/echo/team/AgentEditorModal'
import { EchoTeamSidebar } from '@/components/echo/team/EchoTeamSidebar'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { ECHO_AVATARS } from '@/components/echo/EchoAvatar'
import { useEchoDollLiveState, selectLastToolActivityAt } from '@/components/echo/useEchoDollLiveState'

describe('玩偶集成 UI：衣柜预览、侧栏状态、主聊天陪伴胶囊', () => {
  beforeEach(() => {
    cleanup()
    useEchoTeamStore.setState({
      initialized: true, agents: [mainAgent, libAgent], roomItems: [], privateThreads: {}, runningByKey: {},
      activeTarget: 'room', editorOpen: null, sidePanelOpen: false,
    } as never)
    useStore.setState({ briefingTheme: 'academic' } as never)
  })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('AgentEditorModal 渲染 8 个 aria-pressed 玩偶按钮，点击切换 avatarId', () => {
    act(() => { useEchoTeamStore.getState().openEditor(libAgent) })
    render(<AgentEditorModal />)
    const modal = screen.getByTestId('echo-agent-editor-modal')
    const buttons = modal.querySelectorAll('button[aria-pressed]')
    const dollButtons = Array.from(buttons).filter(b => ECHO_AVATARS.some(a => a.label === b.getAttribute('aria-label')))
    expect(dollButtons).toHaveLength(8)

    const bubuBtn = screen.getByRole('button', { name: '布布小熊玩偶' })
    expect(bubuBtn.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(bubuBtn)
    expect(bubuBtn.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '一二熊猫玩偶' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('状态预览小台 6 个胶囊点击切换预览玩偶 data-doll-state', () => {
    act(() => { useEchoTeamStore.getState().openEditor(libAgent) })
    render(<AgentEditorModal />)
    const states: Array<[string, string]> = [
      ['idle', '陪伴'], ['warming', '热身'], ['working', '干活'],
      ['thinking', '思考'], ['resting', '小憩'], ['celebrating', '庆祝'],
    ]
    for (const [state, label] of states) {
      const btn = screen.getByTestId(`echo-avatar-preview-state-${state}`)
      expect(btn.textContent).toBe(label)
    }
    fireEvent.click(screen.getByTestId('echo-avatar-preview-state-celebrating'))
    const stage = screen.getByTestId('echo-avatar-preview-stage')
    const previewImg = stage.querySelector('img[data-testid="echo-avatar"]') as HTMLImageElement
    expect(previewImg.getAttribute('data-doll-state')).toBe('celebrating')
    expect(previewImg.src).toContain('celebrating.webp')

    fireEvent.click(screen.getByTestId('echo-avatar-preview-state-idle'))
    expect(previewImg.getAttribute('data-doll-state')).toBe('idle')
  })

  it('侧栏私聊状态只保留两态：非运行无状态文字，运行中仅运行图标无状态短语，头像仍随状态动画', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(1_700_000_000_000)
    render(<EchoTeamSidebar />)
    const idleRow = screen.getByTestId('echo-team-agent-item-agent-lib')
    expect(idleRow.textContent).not.toContain('热身中')
    expect(screen.queryByTestId('echo-agent-running-dot-agent-lib')).toBeNull()

    act(() => { useEchoTeamStore.setState({ runningByKey: { 'private:agent-lib': true } }) })
    const runIcon = screen.getByTestId('echo-agent-running-dot-agent-lib')
    expect(runIcon.getAttribute('title')).toBe('运行中')
    expect(idleRow.textContent).not.toContain('热身中')
    expect(idleRow.textContent).not.toContain('思考中')
    expect(screen.queryByTestId('echo-agent-doll-label-agent-lib')).toBeNull()
    const avatar = idleRow.querySelector('img[data-testid="echo-avatar"]')!
    expect(avatar.getAttribute('data-doll-state')).toBe('warming')

    act(() => { vi.advanceTimersByTime(2600) })
    expect(avatar.getAttribute('data-doll-state')).toBe('thinking')
    expect(idleRow.textContent).not.toContain('思考中')

    act(() => { useEchoTeamStore.setState({ runningByKey: { 'private:agent-lib': false } }) })
    expect(screen.queryByTestId('echo-agent-running-dot-agent-lib')).toBeNull()
    expect(idleRow.textContent).not.toContain('完成啦')
    expect(idleRow.textContent).toBe('资料专家')
  })

  it('Muse 陪伴徽章贴在私聊助理气泡左上：运行消息三层带状态文案，历史消息静态头像+名字，无陪伴横胶囊', () => {
    useEchoTeamStore.setState({
      activeTarget: 'agent-lib',
      privateThreads: {
        'agent-lib': {
          id: 'th1', agentId: 'agent-lib', scope: 'private', title: '私聊', updatedAt: '1',
          turns: [
            { id: 't1', userMessage: '你好', startedAt: 1, durationMs: 100, status: 'done', blocks: [{ kind: 'assistant_text', text: '旧回复' }] },
            { id: 't2', userMessage: '在吗', startedAt: 2, status: 'running', blocks: [{ kind: 'assistant_text', text: '正在写' }] },
          ],
        },
      },
      runningByKey: { 'private:agent-lib': true },
    } as never)
    render(<EchoTeamRoomMain />)
    expect(screen.queryByTestId('echo-doll-companion-capsule')).toBeNull()

    const t1 = screen.getByTestId('echo-private-turn-t1')
    const t2 = screen.getByTestId('echo-private-turn-t2')
    const runBadge = within(t2).getByTestId('echo-doll-companion-badge')
    expect(runBadge.getAttribute('data-running')).toBe('true')
    expect(runBadge.className).toContain('absolute')
    expect(runBadge.className).toContain('flex-col')
    const runImg = runBadge.querySelector('img') as HTMLImageElement
    expect(runImg.getAttribute('width')).toBe('40')
    expect(runImg.src).not.toContain('_anchor.webp')
    expect(runBadge.children[0].contains(runImg)).toBe(true)
    expect(runBadge.children[1]).toHaveAttribute('data-testid', 'echo-doll-companion-label')
    expect(runBadge.children[1].textContent).toBe('热身中')
    expect(runBadge.children[2]).toHaveAttribute('data-testid', 'echo-doll-companion-name')
    expect(runBadge.children[2].textContent).toBe('资料专家')
    expect(runBadge.textContent).not.toContain('陪伴中')

    const histBadge = within(t1).getByTestId('echo-doll-companion-badge')
    expect(histBadge.getAttribute('data-running')).toBe('false')
    expect(within(histBadge).queryByTestId('echo-doll-companion-label')).toBeNull()
    expect(within(histBadge).getByTestId('echo-doll-companion-name').textContent).toBe('资料专家')
    expect(histBadge.textContent).not.toContain('陪伴中')
    expect(t1.querySelector('img')!.src).toContain('_anchor.webp')
    expect(t2.querySelector('img')!.src).not.toContain('_anchor.webp')
  })

  it('Hook 纯 idle 只排一次到 180s 的 timeout，进入 resting 后无任何定时器', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(1_700_000_000_000)
    const { result } = renderHook(() => useEchoDollLiveState('private:agent-lib'))
    expect(result.current).toBe('idle')
    expect(vi.getTimerCount()).toBe(1)

    act(() => { vi.advanceTimersByTime(179000) })
    expect(result.current).toBe('idle')
    act(() => { vi.advanceTimersByTime(2000) })
    expect(result.current).toBe('resting')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('Hook 在运行轮询定时器挂起时卸载，清理后定时器数为 0', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(1_700_000_000_000)
    useEchoTeamStore.setState({ runningByKey: { 'private:agent-lib': true, room: true } })
    const priv = renderHook(() => useEchoDollLiveState('private:agent-lib'))
    const room = renderHook(() => useEchoDollLiveState('room'))
    expect(priv.result.current).toBe('warming')
    expect(room.result.current).toBe('warming')
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    priv.unmount()
    room.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('群聊 room 键驱动 warming/thinking，selectLastToolActivityAt 只取 running 群聊项与目标私聊最后一轮工具时间', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    const now = 1_700_000_000_000
    vi.setSystemTime(now)
    useEchoTeamStore.setState({
      runningByKey: { room: true },
      roomItems: [
        { id: 'old', status: 'done', childTurn: { blocks: [{ kind: 'tool_group', items: [{ startedAt: now - 100000 }] }] } },
        { id: 'r1', status: 'running', childTurn: { blocks: [{ kind: 'tool_group', items: [{ startedAt: now - 50 }] }] } },
      ],
      privateThreads: {
        'agent-lib': {
          id: 'p1', agentId: 'agent-lib', scope: 'private', title: '私聊', updatedAt: '1',
          turns: [
            { id: 'pt1', userMessage: '旧', startedAt: 1, durationMs: 10, status: 'done', blocks: [{ kind: 'tool_group', items: [{ startedAt: now - 50000 }] }] },
            { id: 'pt2', userMessage: '新', startedAt: 2, status: 'running', blocks: [{ kind: 'tool_group', items: [{ startedAt: now - 80 }] }] },
          ],
        },
        'other-agent': {
          id: 'p2', agentId: 'other-agent', scope: 'private', title: '别人', updatedAt: '1',
          turns: [{ id: 'ot1', userMessage: '别', startedAt: 3, status: 'running', blocks: [{ kind: 'tool_group', items: [{ startedAt: now }] }] }],
        },
      },
    } as never)
    expect(selectLastToolActivityAt(useEchoTeamStore.getState() as never, 'room')).toBe(now - 50)
    expect(selectLastToolActivityAt(useEchoTeamStore.getState() as never, 'private:agent-lib')).toBe(now - 80)

    const { result } = renderHook(() => useEchoDollLiveState('room'))
    expect(result.current).toBe('warming')
    act(() => { vi.advanceTimersByTime(2600) })
    expect(result.current).toBe('working')
  })
})

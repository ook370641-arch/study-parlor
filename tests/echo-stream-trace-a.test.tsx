import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import type { EchoTurn, TeamRoomItem, TraceBlock } from '@shared/echo'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined), getState: vi.fn().mockResolvedValue({}),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true }),
    echoTeamSend: vi.fn().mockResolvedValue({ ok: true }), echoTeamStop: vi.fn().mockResolvedValue({ ok: true }),
    echoTeamApprovalRespond: vi.fn().mockResolvedValue({ ok: true }), echoAnswerClarify: vi.fn().mockResolvedValue({ ok: true }),
    echoTeamRetryEvent: vi.fn().mockResolvedValue({ ok: true }),
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {} }),
    echoTeamListArtifacts: vi.fn().mockResolvedValue([]), echoTeamReadFile: vi.fn().mockResolvedValue({ content: '' }),
    echoTeamOpenDir: vi.fn(), echoTeamModels: vi.fn().mockResolvedValue({ models: [] }),
    echoLocalSearch: vi.fn().mockResolvedValue({ items: [], indexedFiles: 0 }),
    echoBriefingDiff: vi.fn().mockResolvedValue({ items: [{ title: '练习计划', diff: '+新方案\n-旧方案' }], truncated: false }),
    echoMountMaterial: vi.fn(),
  },
}))

const mainAgent = { id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' }
const subAgent = { id: 'agent-plan', name: '方案结构师', avatarId: 'yier', specialty: '结构', isMain: false, harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' }

function agentItem(id: string, blocks: TraceBlock[]): TeamRoomItem {
  return {
    id, seq: 1, createdAt: 1700000000000, kind: 'agent', authorId: mainAgent.id, authorName: mainAgent.name,
    text: '', status: 'running',
    childTurn: { id: `turn-${id}`, userMessage: 'hi', startedAt: 1000, durationMs: 14000, status: 'running', blocks } as EchoTurn,
  } as TeamRoomItem
}

describe('方案 A 会话流层级与渐进披露', () => {
  beforeEach(() => {
    cleanup()
    localStorage.clear()
    useStore.setState({ briefingTheme: 'newspaper', currentPage: 'echo' } as never)
    useEchoStore.setState({ tab: 'chat', materials: [], mountedByTarget: {}, mountedMaterialId: null, error: null } as never)
    useEchoTeamStore.setState({
      initialized: true, agents: [mainAgent, subAgent], activeTarget: 'room', roomItems: [],
      privateThreads: {}, runningByKey: {}, draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: {},
      sidePanelOpen: false, sideTabsByTarget: {}, error: null,
    } as never)
  })
  afterEach(() => cleanup())

  it('思考与工具多次交替时仍只渲染一条默认收起的轨迹，展开后按时间线展示', () => {
    useEchoTeamStore.setState({
      roomItems: [agentItem('a1', [
        { kind: 'reasoning', text: '先定位录音讨论' },
        { kind: 'tool_group', id: 'tg1', items: [{ callId: 'c1', name: 'read_file', label: '读取逐字稿', risk: 'read', phase: 'done', args: { path: 'transcript.md' }, durationMs: 3000 }] },
        { kind: 'reasoning', text: '再核对引用边界' },
        { kind: 'tool_group', id: 'tg2', items: [{ callId: 'c2', name: 'search', label: '搜索笔记', risk: 'read', phase: 'done', args: { query: '边界' }, durationMs: 2000 }] },
        { kind: 'reasoning', text: '整理委派结论' },
        { kind: 'assistant_text', text: '我已请方案结构师看边界。' },
      ])],
    } as never)
    render(<EchoTeamRoomMain />)

    const summaries = screen.getAllByTestId('echo-tool-trace-summary')
    expect(summaries).toHaveLength(1)
    const details = screen.getByTestId('echo-turn-trace-details') as HTMLDetailsElement
    expect(details.open).toBe(false)
    const summaryRow = details.querySelector('summary')!
    expect(summaryRow.textContent).toContain('思考 3 段')
    expect(summaryRow.textContent).toContain('已工作')
    expect(summaryRow.textContent).toContain('展开 ›')
    // 收起时不存在第二组「思考过程」框
    expect(screen.queryByText(/思考过程（/)).toBeNull()

    fireEvent.click(summaryRow)
    expect(details.open).toBe(true)
    expect(summaryRow.textContent).toContain('收起 ›')
    expect(details.textContent).toContain('先定位录音讨论')
    expect(details.textContent).toContain('再核对引用边界')
    expect(details.textContent).toContain('整理委派结论')
    const text = details.textContent || ''
    expect(text.indexOf('先定位录音讨论')).toBeLessThan(text.indexOf('transcript.md'))
    expect(text.indexOf('transcript.md')).toBeLessThan(text.indexOf('再核对引用边界'))
    expect(text.indexOf('再核对引用边界')).toBeLessThan(text.indexOf('整理委派结论'))

    const bubble = screen.getByTestId('echo-agent-bubble')
    expect(bubble.className).toContain('font-normal')
    expect(details.compareDocumentPosition(bubble) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('待处理审批卡位于轨迹之外且不展开轨迹也能直接操作；前言仍排在轨迹前', () => {
    useEchoTeamStore.setState({
      roomItems: [agentItem('a2', [
        { kind: 'assistant_text', text: '先说明一句前言' },
        { kind: 'reasoning', text: '准备执行写入' },
        {
          kind: 'clarify', id: 'ap-1', callId: 'call-ap-1', approval: true, question: '允许继续写入吗？',
          options: [{ label: '本次允许', value: 'accept' }, { label: '拒绝', value: 'decline' }],
        } as never,
        { kind: 'assistant_text', text: '等你确认后再继续' },
      ])],
    } as never)
    render(<EchoTeamRoomMain />)
    const trace = screen.getByTestId('echo-tool-trace-summary')
    const preface = screen.getByText('先说明一句前言')
    const clarify = screen.getByTestId('echo-team-clarify-card')
    expect(preface.compareDocumentPosition(trace) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(trace.contains(clarify)).toBe(false)
    expect(clarify).toBeVisible()
  })

  it('学习库轮询事件与录音事件默认折成单行状态条，点击展开详情与 diff', async () => {
    useEchoTeamStore.setState({
      roomItems: [
        {
          id: 'ev-brief', seq: 1, createdAt: 1, kind: 'event', eventStatus: 'done', text: '',
          event: {
            eventId: 'b1', type: 'briefing.poll.changed', title: '学习库轮询发现 1 项资料变化', summary: '新增《产品底层思维练习计划》',
            occurredAt: '2026-12-28T00:00:00Z', batchId: 'b', changeCount: 1,
            changes: [{ eventId: 'c1', itemId: 'w/a.md', title: '产品底层思维练习计划', changeType: 'added' }],
          },
        } as unknown as TeamRoomItem,
        {
          id: 'ev-rec', seq: 2, createdAt: 2, kind: 'event', eventStatus: 'done', text: '',
          event: {
            eventId: 'r1', type: 'recording.ready', title: '《产品例会》解析完成', summary: '已生成整理卡与 3 条待办',
            occurredAt: '2026-12-28T00:05:00Z',
          },
        } as unknown as TeamRoomItem,
      ],
    } as never)
    render(<EchoTeamRoomMain />)
    const cards = screen.getAllByTestId('echo-room-event-card') as HTMLDetailsElement[]
    expect(cards).toHaveLength(2)
    for (const c of cards) expect(c.open).toBe(false)
    expect(cards[0].querySelector('summary')!.textContent).toContain('已回应')
    expect(cards[1].querySelector('summary')!.textContent).toContain('《产品例会》解析完成')

    fireEvent.click(cards[0].querySelector('summary')!)
    expect(cards[0].open).toBe(true)
    fireEvent.click(screen.getByTestId('echo-event-diff-toggle'))
    expect(await screen.findByTestId('echo-event-diff-box')).toHaveTextContent('+新方案')
  })

  it('委派为无边框胶囊的轻量行，点击仍在右侧栏打开完整工作记录', () => {
    useEchoTeamStore.setState({
      roomItems: [{
        id: 'd1', seq: 1, createdAt: 1, kind: 'delegation', authorName: '主助理', authorId: 'main-assistant',
        targetAgentId: subAgent.id, targetAgentName: subAgent.name, task: '针对录音给出信息架构建议', text: '详细结论', status: 'done',
      } as TeamRoomItem],
    } as never)
    render(<EchoTeamRoomMain />)
    const btn = screen.getByTestId('echo-delegation-open-d1')
    expect(btn.className).toContain('bg-transparent')
    expect(btn.className).not.toContain('rounded-full')
    expect(btn.textContent).not.toContain('详细结论')
    fireEvent.click(btn)
    expect(useEchoTeamStore.getState().sideTabsByTarget.room!.tabs.some(t => t.key === 'work:d1')).toBe(true)
  })
})

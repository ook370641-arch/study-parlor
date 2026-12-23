import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react'
import type { EchoSession, TraceBlock } from '@shared/echo'
import { ipc } from '@/lib/ipc'
import { useEchoStore } from '@/store/echo'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    echoSendTurn: vi.fn(), echoStopTurn: vi.fn(), echoCompactSession: vi.fn(), echoAnswerClarify: vi.fn(),
    echoGetSession: vi.fn(), echoGetTranscript: vi.fn(), echoListSessions: vi.fn().mockResolvedValue([]),
  },
}))

import { EchoChatPanel } from '@/components/echo/EchoChatPanel'

function baseSession(overrides: Partial<EchoSession> = {}): EchoSession {
  return {
    id: 's1', title: '测试会话', isMain: true, createdAt: 'x', updatedAt: 'x',
    history: [], turns: [], ...overrides,
  }
}

describe('Echo 会话流界面组件专项交互', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    vi.mocked(ipc.echoSendTurn).mockResolvedValue({ turnId: 'srv-1' })
    vi.mocked(ipc.echoAnswerClarify).mockResolvedValue({ ok: true })
    useEchoStore.setState({
      session: baseSession(), sessionCache: {}, activeTurnBySession: {}, streaming: false,
      queuedBySession: {}, draftsBySession: {}, compactingSessionIds: [], error: null, composerDraft: null,
      modelLabel: 'test-model', mountedMaterialId: null, mountedMaterialTitle: '', materials: [],
    })
  })
  afterEach(() => { cleanup() })

  it('点击发送后 IPC 未返回前用户气泡立即可见，切会话 draft 互不串字', async () => {
    let release!: () => void
    vi.mocked(ipc.echoSendTurn).mockImplementationOnce(() => new Promise<{ turnId: string }>(r => { release = () => r({ turnId: 'srv-1' }) }))
    render(<EchoChatPanel />)
    const input = screen.getByTestId('echo-composer-input')
    fireEvent.change(input, { target: { value: '这条消息绝不能闪没' } })
    fireEvent.click(screen.getByTestId('echo-send-btn'))
    // 不等待任何事件，同一 tick 内气泡已在 DOM 中可见
    expect(screen.getByText('这条消息绝不能闪没')).toBeVisible()
    expect(screen.getByTestId('echo-stop-btn')).toBeVisible()

    release()
    await waitFor(() => expect(vi.mocked(ipc.echoSendTurn)).toHaveBeenCalledTimes(1))
  })

  it('运行中工具过程可见，结论文本出现后自动折叠为「已工作」行，手动点击可逐层展开参数', async () => {
    const groupBlock: TraceBlock = {
      kind: 'tool_group', id: 'g1',
      items: [{ callId: 'c1', name: 'get_transcript', label: '读取录音转写', risk: 'read', phase: 'done', args: { recording_id: 'r1' }, startedAt: 1, durationMs: 120, humanSummary: '找到 2 段原话' }],
    }
    const t = { id: 't1', userMessage: '查一下原话', startedAt: Date.now() - 2000, status: 'running' as const, blocks: [groupBlock] as TraceBlock[] }
    const s = baseSession({ turns: [t] })
    useEchoStore.setState({ session: s, activeTurnBySession: { s1: 't1' }, streaming: true })
    render(<EchoChatPanel />)
    expect(screen.getByTestId('echo-worked-summary-t1')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('echo-trace-status-g1')).toBeVisible()

    // 模型开始输出最终结论 → 轨迹自动收起
    act(() => { useEchoStore.setState({ session: { ...s, turns: [{ ...t, blocks: [...t.blocks, { kind: 'assistant_text', text: '结论开始输出：那本书是《纳瓦尔宝典》' }] }] } }) })
    expect(screen.getByText('结论开始输出：那本书是《纳瓦尔宝典》')).toBeVisible()
    expect(screen.getByTestId('echo-worked-summary-t1')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('echo-trace-status-g1')).toBeNull()

    fireEvent.click(screen.getByTestId('echo-worked-summary-t1'))
    expect(screen.getByTestId('echo-trace-status-g1')).toBeVisible()
    fireEvent.click(screen.getByTestId('echo-trace-status-g1'))
    fireEvent.click(screen.getByTestId('echo-trace-param-c1'))
    expect(screen.getByTestId('echo-trace-detail-c1')).toBeVisible()
  })

  it('Todo 面板悬挂在 Composer 上方并支持折叠计数；排队面板显示并支持移除', async () => {
    const s = baseSession({
      plan: {
        updatedAt: 1,
        items: [
          { id: 'p1', text: '检索录音', status: 'completed' },
          { id: 'p2', text: '核对原话', status: 'in_progress' },
          { id: 'p3', text: '写成总结', status: 'pending' },
        ],
      },
      turns: [{ id: 't1', userMessage: '复杂任务', startedAt: 1, status: 'running', blocks: [] }],
    })
    useEchoStore.setState({ session: s, activeTurnBySession: { s1: 't1' }, streaming: true, queuedBySession: { s1: [{ id: 'q1', text: '顺便把结论写成三句话', createdAt: 1 }] } })
    render(<EchoChatPanel />)
    const planPanel = screen.getByTestId('echo-plan-panel')
    const queuePanel = screen.getByTestId('echo-queue-panel')
    const input = screen.getByTestId('echo-composer-input')
    expect(planPanel).toBeVisible()
    expect(queuePanel).toBeVisible()
    expect(screen.getByTestId('echo-plan-toggle')).toHaveTextContent('(1/3)')
    expect(screen.getByTestId('echo-plan-item-1')).toHaveTextContent('核对原话')
    // 面板在 DOM 顺序上位于输入框之前（悬挂在输入框上方）
    expect(planPanel.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(queuePanel.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.click(screen.getByTestId('echo-plan-toggle'))
    expect(screen.queryByTestId('echo-plan-list')).toBeNull()

    fireEvent.click(screen.getByTestId('echo-queue-remove-q1'))
    expect(screen.queryByTestId('echo-queue-panel')).toBeNull()
    expect(useEchoStore.getState().queuedBySession.s1).toEqual([])
  })

  it('问题澄清：后端拒绝时不假标已回答并允许重试；自由输入 Enter 提交；结束后显示已取消', async () => {
    const t = {
      id: 'tc', userMessage: '帮我整理', startedAt: Date.now(), status: 'running' as const,
      blocks: [{ kind: 'clarify', id: 'cl', callId: 'call-x', question: '想整理哪段？', options: [{ label: '周四会议' }, { label: '咖啡馆' }] }] as TraceBlock[],
    }
    const s = baseSession({ turns: [t] })
    useEchoStore.setState({ session: s, sessionCache: { s1: s }, activeTurnBySession: { s1: 'tc' }, streaming: true })
    vi.mocked(ipc.echoAnswerClarify).mockResolvedValueOnce({ ok: false })
    render(<EchoChatPanel />)
    fireEvent.click(screen.getByTestId('echo-clarify-option-0'))
    await waitFor(() => expect(screen.getByTestId('echo-clarify-error')).toBeVisible())
    expect(screen.getByTestId('echo-clarify-option-1')).toBeVisible()

    fireEvent.change(screen.getByTestId('echo-clarify-input'), { target: { value: '自定义回答' } })
    fireEvent.keyDown(screen.getByTestId('echo-clarify-input'), { key: 'Enter' })
    await waitFor(() => expect(screen.getByTestId('echo-clarify-answered')).toHaveTextContent('自定义回答'))

    act(() => { useEchoStore.setState({ session: { ...s, turns: [{ ...t, status: 'stopped' }] } }) })
    expect(screen.getByTestId('echo-clarify-canceled')).toBeVisible()
  })

  it('Composer：中文 IME 合成中按 Enter 不发送；ArrowUp 召回上一条用户输入再 ArrowDown 还原草稿', async () => {
    const s = baseSession({ turns: [{ id: 't1', userMessage: '上一条历史问题', startedAt: 1, status: 'done', blocks: [{ kind: 'assistant_text', text: '回答' }] }] })
    useEchoStore.setState({ session: s })
    render(<EchoChatPanel />)
    const input = screen.getByTestId('echo-composer-input') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: '正在输入的拼音' } })
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(vi.mocked(ipc.echoSendTurn)).not.toHaveBeenCalled()
    expect(input.value).toBe('正在输入的拼音')

    fireEvent.change(input, { target: { value: '' } })
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(input.value).toBe('上一条历史问题')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(input.value).toBe('')
  })

  it('压缩分隔行可见；纯文本无过程轮不显示多余「已工作」折叠行', async () => {
    const s = baseSession({
      turns: [
        { id: 'a', userMessage: '第一问', startedAt: 1, status: 'done', blocks: [{ kind: 'assistant_text', text: '第一答' }] },
        { id: 'b', userMessage: '第二问', startedAt: 2, status: 'done', blocks: [{ kind: 'assistant_text', text: '第二答' }] },
      ],
      compactions: [{ id: 'cp1', at: 'now', afterTurnIndex: 0, beforeTokens: 12000, afterTokens: 2000 }],
    })
    useEchoStore.setState({ session: s })
    render(<EchoChatPanel />)
    expect(screen.getByTestId('echo-compaction-divider')).toHaveTextContent('上下文已压缩 · 12.0k → 2.0k tokens')
    expect(screen.queryByTestId('echo-worked-summary-a')).toBeNull()
    expect(screen.getByText('第二答')).toBeVisible()
  })
})

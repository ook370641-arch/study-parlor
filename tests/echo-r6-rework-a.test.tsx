import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import type { EchoTurn, TeamRoomItem, TraceBlock } from '@shared/echo'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { ToolTraceSummary } from '@/components/echo/team/TraceBlocksView'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined),
    getState: vi.fn().mockResolvedValue({}),
    getPathForFile: vi.fn((f: File) => `/tmp/${f.name}`),
    openExternal: vi.fn(),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true }),
    echoTeamSend: vi.fn().mockResolvedValue({ ok: true }), echoTeamStop: vi.fn().mockResolvedValue({ ok: true }),
    echoTeamApprovalRespond: vi.fn().mockResolvedValue({ ok: true }), echoAnswerClarify: vi.fn().mockResolvedValue({ ok: true }),
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {} }),
    echoTeamListArtifacts: vi.fn().mockResolvedValue([]), echoTeamReadFile: vi.fn().mockResolvedValue({ content: '' }),
    echoTeamOpenDir: vi.fn(), echoTeamModels: vi.fn().mockResolvedValue({ models: [] }),
  },
}))

const mainAgent = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex',
  model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1',
}
const subAgent = {
  id: 'agent-docs', name: '资料专家', avatarId: 'yier', specialty: '文献检索', isMain: false, harness: 'codex',
  model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1',
}
const writerAgent = { ...subAgent, id: 'agent-write', name: '写作伙伴', specialty: '长文润色' }

function agentItemWithBlocks(id: string, blocks: TraceBlock[]): TeamRoomItem {
  return {
    id, seq: 1, createdAt: 1700000000000, kind: 'agent', authorId: mainAgent.id, authorName: mainAgent.name,
    text: '', status: 'running',
    childTurn: { id: `turn-${id}`, userMessage: 'hi', startedAt: 1000, status: 'running', blocks } as EchoTurn,
  } as TeamRoomItem
}

describe('Echo r6 Reviewer 返工 A（M1/M5/M6/m4/m5/m6）', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    localStorage.clear()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
    useEchoStore.setState({
      tab: 'chat', materials: [], mountedByTarget: {},
      mountedMaterialId: null, mountedMaterialTitle: '', error: null,
    } as never)
    useEchoTeamStore.setState({
      initialized: true, agents: [mainAgent, subAgent, writerAgent], activeTarget: 'room', roomItems: [],
      privateThreads: {}, runningByKey: {}, draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: {},
      sidePanelOpen: false, sideTabsByTarget: {}, error: null,
    } as never)
  })

  afterEach(() => { cleanup() })

  it('M1: 同轮 reasoning/tool 合并为唯一收起轨迹，clarify 独立在原位渲染', () => {
    useEchoTeamStore.setState({
      roomItems: [agentItemWithBlocks('r-m1', [
        { kind: 'reasoning', text: '第一段思考' },
        { kind: 'tool_group', id: 'tg1', items: [{ callId: 'c1', name: 'tool_a', label: '工具A', risk: 'read', phase: 'done', args: { path: 'a.md' }, startedAt: 1, durationMs: 100, modelText: 'OUT_A' }] },
        { kind: 'clarify', id: 'cl-m1', callId: 'call-m1', question: '审批X：允许继续吗？', options: [{ label: '本次允许', value: 'accept' }], answered: '本次允许' },
        { kind: 'tool_group', id: 'tg2', items: [{ callId: 'c2', name: 'tool_b', label: '工具B', risk: 'write', phase: 'done', args: { path: 'b.md' }, startedAt: 2, durationMs: 120, modelText: 'OUT_B' }] },
        { kind: 'reasoning', text: '第二段思考' },
        { kind: 'assistant_text', text: '最终答复' },
      ])],
    } as never)
    render(<EchoTeamRoomMain />)

    const traces = screen.getAllByTestId('echo-tool-trace-summary')
    expect(traces).toHaveLength(1)
    expect(traces[0].className).toContain('w-full')
    const traceDetails = traces[0].querySelector(':scope > details') as HTMLDetailsElement
    expect(traceDetails.className).toContain('w-fit')
    expect(traceDetails.className).toContain('open:w-full')
    expect(traceDetails.open).toBe(false)
    fireEvent.click(traceDetails.querySelector('summary')!)
    expect(traceDetails.open).toBe(true)

    const toolA = screen.getByText('工具A')
    const toolB = screen.getByText('工具B')
    const clarifyCard = screen.getByTestId('echo-team-clarify-card')
    const answer = screen.getByText('最终答复')

    expect(traceDetails.textContent).toContain('第一段思考')
    expect(traceDetails.textContent).toContain('第二段思考')
    expect(traceDetails.contains(toolA)).toBe(true)
    expect(traceDetails.contains(toolB)).toBe(true)
    expect(clarifyCard.closest('[data-testid="echo-tool-trace-summary"]')).toBeNull()
    expect(traceDetails.compareDocumentPosition(clarifyCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(clarifyCard.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const text = traceDetails.textContent || ''
    expect(text.indexOf('第一段思考')).toBeLessThan(text.indexOf('工具A'))
    expect(text.indexOf('工具A')).toBeLessThan(text.indexOf('工具B'))
    expect(text.indexOf('工具B')).toBeLessThan(text.indexOf('第二段思考'))
  })

  it('M5: 中段 @文献 选资料专家不产生双空格且光标恢复到插入末尾；文末插入同样正确', () => {
    render(<EchoTeamRoomMain />)
    const input = screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement

    fireEvent.change(input, { target: { value: '请 @文献 看一下', selectionStart: 5 } })
    expect(screen.getByTestId('echo-team-mention-menu')).toBeTruthy()
    fireEvent.click(screen.getByTestId(`echo-team-mention-pick-${subAgent.id}`))

    expect(useEchoTeamStore.getState().draftsByTarget.room).toBe('请 @资料专家 看一下')
    expect(input.value).toBe('请 @资料专家 看一下')
    expect(input.selectionStart).toBe(8)
    expect(input.selectionEnd).toBe(8)
    expect(document.activeElement).toBe(input)

    fireEvent.change(input, { target: { value: '开头 @文献', selectionStart: 6 } })
    expect(screen.getByTestId('echo-team-mention-menu')).toBeTruthy()
    fireEvent.click(screen.getByTestId(`echo-team-mention-pick-${subAgent.id}`))

    const expectedEnd = '开头 @资料专家 '
    expect(useEchoTeamStore.getState().draftsByTarget.room).toBe(expectedEnd)
    expect(input.selectionStart).toBe(expectedEnd.length)
    expect(input.selectionEnd).toBe(expectedEnd.length)
  })

  it('M6: 原始参数与输出内层 details 具备紧凑内边距，summary 无负边距', () => {
    const turn: EchoTurn = {
      id: 't-m6', userMessage: 'hi', startedAt: 1, status: 'done',
      blocks: [{
        kind: 'tool_group', id: 'tg-m6',
        items: [{ callId: 'c1', name: 'read_file', label: '读取文件', risk: 'read', phase: 'done', args: { path: 'a.md' }, startedAt: 1, durationMs: 50, modelText: 'RAW' }],
      }],
    }
    render(<ToolTraceSummary turn={turn} defaultOpen />)
    const rawSummary = screen.getByText('原始参数与输出')
    const rawDetails = rawSummary.closest('details') as HTMLDetailsElement
    expect(rawDetails).toBeTruthy()
    expect(rawDetails.className).toContain('px-2.5')
    expect(rawDetails.className).toContain('py-1.5')
    expect(rawSummary.className).not.toMatch(/-m[trblxy]?-?/)
  })

  it('m4: mention 与 material 子页 role=menu 容器不挂 aria-activedescendant', () => {
    render(<EchoTeamRoomMain />)
    fireEvent.click(screen.getByTestId('echo-team-mount-material-btn'))
    fireEvent.click(screen.getByTestId('echo-composer-plus-mention-entry'))
    expect(screen.getByTestId('echo-team-mention-menu')).not.toHaveAttribute('aria-activedescendant')
    fireEvent.click(screen.getByTestId('echo-composer-plus-back'))
    fireEvent.click(screen.getByTestId('echo-composer-plus-material-entry'))
    expect(screen.getByTestId('echo-team-material-menu')).not.toHaveAttribute('aria-activedescendant')
  })

  it('m5-a: 中文紧邻 @（回复@资）触发过滤菜单，邮箱 a@b 不误触发', () => {
    render(<EchoTeamRoomMain />)
    const input = screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: '回复@资', selectionStart: 4 } })
    const menu = screen.getByTestId('echo-team-mention-menu')
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(1)
    expect(within(menu).getByText('@资料专家')).toBeTruthy()

    fireEvent.change(input, { target: { value: 'a@b', selectionStart: 3 } })
    expect(screen.queryByTestId('echo-team-mention-menu')).toBeNull()
  })

  it('m5-b: 输入 @资料 后 select 移走光标到 0 关闭菜单，再按 Enter 不替换旧位置且发送后菜单收起', async () => {
    render(<EchoTeamRoomMain />)
    const input = screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: '前文 @资料', selectionStart: 6 } })
    expect(screen.getByTestId('echo-team-mention-menu')).toBeTruthy()

    // singleFork 共享 react-dom SelectEventPlugin，前序文件若残留 mousedown 未 mouseup 会吞掉 select
    fireEvent.mouseUp(input)
    input.setSelectionRange(0, 0)
    fireEvent.mouseUp(input)
    fireEvent.select(input, { target: { selectionStart: 0, selectionEnd: 0 } })
    expect(screen.queryByTestId('echo-team-mention-menu')).toBeNull()

    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
    await waitFor(() => expect(ipc.echoTeamSend).toHaveBeenCalledTimes(1))
    expect(vi.mocked(ipc.echoTeamSend).mock.calls[0]?.[0]).toMatchObject({ text: '前文 @资料' })

    fireEvent.click(screen.getByTestId('echo-team-mount-material-btn'))
    fireEvent.click(screen.getByTestId('echo-composer-plus-material-entry'))
    expect(screen.getByTestId('echo-team-material-menu')).toBeTruthy()
    fireEvent.change(input, { target: { value: '再发一条' } })
    fireEvent.click(screen.getByTestId('echo-team-send'))
    await waitFor(() => expect(screen.queryByTestId('echo-team-plus-menu')).toBeNull())
  })

  it('m5-c: 重新从关闭状态打开 + 回 root 清空旧过滤词，手动点名子页列出全部候选', () => {
    render(<EchoTeamRoomMain />)
    const input = screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: '@资料', selectionStart: 3 } })
    expect(within(screen.getByTestId('echo-team-mention-menu')).getAllByRole('menuitem')).toHaveLength(1)

    const materialBtn = screen.getByTestId('echo-team-mount-material-btn')
    fireEvent.click(materialBtn) // 已打开 -> 关闭并清 mentionQuery
    expect(screen.queryByTestId('echo-team-plus-menu')).toBeNull()
    fireEvent.keyDown(materialBtn, { key: 'ArrowDown' }) // 关闭态键盘打开 -> 回到 root
    expect(screen.getByTestId('echo-team-plus-menu')).toBeTruthy()
    expect(screen.queryByTestId('echo-team-mention-menu')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-composer-plus-mention-entry'))
    const menu = screen.getByTestId('echo-team-mention-menu')
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(3)
  })

  it('m6: 报纸主题委派胶囊已完成状态使用 text-[#356346]', () => {
    useStore.setState({ briefingTheme: 'newspaper' } as never)
    useEchoTeamStore.setState({
      roomItems: [
        { id: 'dlg-m6', seq: 2, createdAt: 2, kind: 'delegation', authorName: '主助理', authorId: 'main-assistant', targetAgentId: 'agent-docs', targetAgentName: '资料专家', task: '核对引文', text: '', status: 'done' } as TeamRoomItem,
      ],
    } as never)
    render(<EchoTeamRoomMain />)
    const capsule = screen.getByTestId('echo-delegation-open-dlg-m6')
    const statusSpan = Array.from(capsule.querySelectorAll('span')).find(s => s.textContent === '已完成') as HTMLElement
    expect(statusSpan).toBeTruthy()
    expect(statusSpan.className).toContain('text-[#356346]')
    expect(statusSpan.className).not.toContain('text-[#3f7254]')
  })
})

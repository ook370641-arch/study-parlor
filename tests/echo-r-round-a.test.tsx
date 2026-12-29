import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { ApprovalBroker } from '@electron/lib/echo/team/approval-broker'
import { runCodexTurn } from '@electron/lib/echo/team/turn-runner'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { MentionText } from '@/components/echo/team/MentionText'
import { ToolTraceSummary } from '@/components/echo/team/TraceBlocksView'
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
    echoPickAndIngestAudio: vi.fn().mockResolvedValue({ materialIds: [] }),
    echoListMaterials: vi.fn().mockResolvedValue([]),
  },
}))

const mainAgent = { id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' }
const subAgents = [1, 2, 3, 4].map(n => ({
  id: `agent-${n}`, name: n === 1 ? '资料专家' : `成员${n}`, avatarId: 'yier', specialty: `专长${n}`, isMain: false, harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1',
}))
const originalSend = useEchoTeamStore.getState().send
const originalOpenSideTab = useEchoTeamStore.getState().openSideTab

const approvalBlock = {
  kind: 'clarify' as const, id: 'ap-1', callId: 'call-ap-1', approval: true,
  question: '🔐 需要审批：允许 Codex 运行这条命令吗？\n命令：npm run build',
  options: [{ label: '本次允许' }, { label: '本会话允许' }, { label: '拒绝' }, { label: '中止本轮' }],
}

function turnWith(blocks: EchoTurn['blocks']): EchoTurn {
  return { id: 'turn-a', userMessage: 'hi', startedAt: 1, status: 'running', blocks }
}

function setRoomBlocks(blocks: unknown[], id = 'r-a') {
  const item = {
    id, seq: 1, createdAt: 1000, kind: 'agent', authorId: 'main-assistant', authorName: '主助理',
    text: '', status: 'running',
    childTurn: { id: `turn-${id}`, userMessage: 'hi', startedAt: 1000, status: 'running', blocks },
  } as TeamRoomItem
  useEchoTeamStore.setState({ roomItems: [item], sidePanelOpen: false } as never)
}

describe('Round-3 Worker A：审批卡 / Composer / 引用 / 超时', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    vi.mocked(ipc.echoTeamCodexStatus).mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true })
    vi.mocked(ipc.echoTeamApprovalRespond).mockResolvedValue({ ok: true })
    vi.mocked(ipc.echoAnswerClarify).mockResolvedValue({ ok: true })
    localStorage.clear()
    sessionStorage.clear()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
    useEchoStore.setState({ tab: 'chat', materials: [], mountedMaterialId: null, mountedMaterialTitle: '', error: null } as never)
    useEchoTeamStore.setState({
      initialized: true, agents: [mainAgent, ...subAgents], roomItems: [], privateThreads: {}, runningByKey: {},
      activeTarget: 'room', draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: {}, error: null,
      sidePanelOpen: false, sideTabsByTarget: {},
      send: originalSend, openSideTab: originalOpenSideTab,
    } as never)
  })

  afterEach(() => {
    cleanup()
  })

  it('R1/R18：待审批卡与已回复卡视觉区分，按钮层级网格与分离的中止行', () => {
    render(<ToolTraceSummary turn={turnWith([approvalBlock])} dark={false} />)
    const pendingCard = screen.getByTestId('echo-team-clarify-card')
    expect(pendingCard.className).toContain('border-[#e07a52]')
    expect(pendingCard.className).not.toContain('opacity-85')
    expect(screen.getByTestId('echo-approval-pending-badge').textContent).toContain('待你决定')
    const pendingBg = pendingCard.style.backgroundColor

    expect(screen.getByTestId('echo-team-clarify-opt-0').textContent).toBe('本次允许')
    expect(screen.getByTestId('echo-team-clarify-opt-1').textContent).toBe('本会话允许')
    expect(screen.getByTestId('echo-team-clarify-opt-2').textContent).toBe('拒绝')
    expect(screen.getByTestId('echo-team-clarify-opt-3').textContent).toBe('中止本轮')
    expect(screen.getByTestId('echo-team-clarify-opt-1').className).toContain('min-h-[34px]')
    expect(screen.getByTestId('echo-team-clarify-opt-3').className).toContain('min-h-[32px]')
    const rejectBtns = Array.from(pendingCard.querySelectorAll('button')).filter(b => b.textContent?.includes('拒绝'))
    expect(rejectBtns).toHaveLength(1)
    const grid = pendingCard.querySelector('[data-testid="echo-approval-grid"]')!
    expect(grid.contains(screen.getByTestId('echo-team-clarify-opt-0'))).toBe(true)
    expect(grid.contains(screen.getByTestId('echo-team-clarify-opt-1'))).toBe(true)
    expect(grid.contains(screen.getByTestId('echo-team-clarify-opt-2'))).toBe(true)
    expect(grid.contains(screen.getByTestId('echo-team-clarify-opt-3'))).toBe(false)
    const cancelRow = screen.getByTestId('echo-approval-cancel-row')
    expect(cancelRow.className).toContain('border-t')
    expect(cancelRow.contains(screen.getByTestId('echo-team-clarify-opt-2'))).toBe(false)

    cleanup()
    render(<ToolTraceSummary turn={turnWith([{ ...approvalBlock, answered: '本次允许' }])} dark={false} />)
    const doneCard = screen.getByTestId('echo-team-clarify-card')
    expect(doneCard.className).not.toContain('opacity-85')
    expect(screen.getByText('已回复：本次允许').className).toContain('text-[#3f7254]')
    expect(doneCard.style.backgroundColor).not.toBe(pendingBg)
    expect(doneCard.textContent).toContain('已回复：本次允许')
    expect(screen.queryByTestId('echo-approval-pending-badge')).toBeNull()
    expect(screen.queryByTestId('echo-team-clarify-opt-0')).toBeNull()
  })

  it('R21：超时取消文案区分审批与提问，普通取消保持原文案', () => {
    const { rerender } = render(<ToolTraceSummary turn={turnWith([{ ...approvalBlock, canceled: true, timeout: true }])} dark={false} />)
    expect(screen.getByTestId('echo-team-clarify-card').textContent).toContain('超时未作答，已按拒绝处理')
    rerender(<ToolTraceSummary turn={turnWith([{ kind: 'clarify', id: 'q-t', callId: 'q-t', question: '选一章', approval: false, options: [], canceled: true, timeout: true }])} dark={false} />)
    expect(screen.getByTestId('echo-team-clarify-card').textContent).toContain('超时未作答，已跳过')
    rerender(<ToolTraceSummary turn={turnWith([{ ...approvalBlock, id: 'ap-c', canceled: true }])} dark={false} />)
    expect(screen.getByTestId('echo-team-clarify-card').textContent).toContain('已随本轮结束取消')
  })

  it('R21：broker 超时标记 timeout+canceled，提问解析内部哨兵而非自然语言答案', async () => {
    const broker = new ApprovalBroker({ timeoutMs: 20 })
    let approvalBlockCaptured: Extract<EchoTurn['blocks'][number], { kind: 'clarify' }> | undefined
    const approvalP = broker.askQuestion({
      scopeKey: 'room', question: '允许吗？', options: [{ label: '本次允许' }, { label: '拒绝' }], kind: 'approval-command',
      onBlockAdded: b => { approvalBlockCaptured = b }, onMutate: () => {},
    })
    expect(await approvalP).toBe('__TIMEOUT_SKIP__')
    expect(approvalBlockCaptured?.timeout).toBe(true)
    expect(approvalBlockCaptured?.canceled).toBe(true)

    let qBlock: Extract<EchoTurn['blocks'][number], { kind: 'clarify' }> | undefined
    const qP = broker.askQuestion({
      scopeKey: 'room', question: '选哪章？', options: [{ label: '第三章' }], kind: 'question',
      onBlockAdded: b => { qBlock = b }, onMutate: () => {},
    })
    const qAns = await qP
    expect(qAns).toBe('__TIMEOUT_SKIP__')
    expect(qAns).not.toContain('未在时限')
    expect(qBlock?.timeout).toBe(true)
    expect(qBlock?.answered).toBeUndefined()
    expect(broker.count()).toBe(0)
  })

  it('R21：turn-runner 将超时哨兵映射为安全拒绝与空答案数组', async () => {
    let handler: ((method: string, params: any) => Promise<unknown>) | undefined
    let notify: ((method: string, params: any) => void) | undefined
    const client = {
      request: vi.fn(async (method: string) => {
        if (method === 'thread/start') return { thread: { id: 'ext-a' } }
        if (method === 'turn/start') return { turn: { id: 't-a' } }
        return {}
      }),
      addNotificationListener: vi.fn((fn: (method: string, params: any) => void) => { notify = fn; return () => {} }),
    }
    const broker = new ApprovalBroker({ timeoutMs: 15 })
    const runP = runCodexTurn({
      client: client as never,
      thread: { externalThreadId: 'ext-a' } as never,
      agent: { permissionPreset: 'workspace' } as never,
      displayText: 'hi', promptText: 'hi', cwd: 'C:/tmp', writableRoots: [], threadConfig: {}, developerInstructions: '',
      approvalBroker: broker, scopeKey: 'room', signal: new AbortController().signal,
      onUpdate: () => {},
      registerServerRequestHandler: (_id, h) => { handler = h },
      unregisterServerRequestHandler: () => {},
    })
    await waitFor(() => expect(handler).toBeDefined())
    expect(await handler!('item/commandExecution/requestApproval', { command: 'ls' })).toEqual({ decision: 'decline' })
    expect(await handler!('item/permissions/requestApproval', { permissions: { file: true } })).toEqual({ permissions: {}, scope: 'turn' })
    const qRes = await handler!('item/tool/requestUserInput', { questions: [{ id: 'q1', question: '选哪个' }] }) as { answers: Record<string, { answers: string[] }> }
    expect(qRes).toEqual({ answers: { q1: { answers: [] } } })
    notify!('turn/completed', { threadId: 'ext-a', turn: { id: 't-a', status: 'completed' } })
    await runP
  })

  it('R4：busy hint 在流外正常文档流显示，running 结束后自动清除', async () => {
    useEchoTeamStore.setState({ draftsByTarget: { room: '保留草稿' }, runningByKey: { room: true } } as never)
    render(<EchoTeamRoomMain />)
    fireEvent.keyDown(screen.getByTestId('echo-team-composer-input'), { key: 'Enter', code: 'Enter', isComposing: false })
    const hint = await screen.findByTestId('echo-send-busy-hint')
    expect(hint.textContent).toContain('当前回复尚未结束')
    expect(hint.textContent).toContain('草稿已保留')
    expect(hint.textContent).not.toContain('正在回复')
    expect(hint.className).not.toContain('absolute')
    expect(hint.parentElement?.className).not.toContain('absolute')
    act(() => { useEchoTeamStore.setState({ runningByKey: { room: false } } as never) })
    await waitFor(() => expect(screen.queryByTestId('echo-send-busy-hint')).toBeNull())
  })

  it('R5：ResizeObserver 在贴近底部时把滚动容器吸到底部，卸载时断开', () => {
    const callbacks: ResizeObserverCallback[] = []
    const disconnect = vi.fn()
    class MockRO {
      constructor(cb: ResizeObserverCallback) { callbacks.push(cb) }
      observe() {}
      unobserve() {}
      disconnect() { disconnect() }
    }
    const prevRO = globalThis.ResizeObserver
    globalThis.ResizeObserver = MockRO as never
    try {
      const { unmount } = render(<EchoTeamRoomMain />)
      const stream = screen.getByTestId('echo-team-stream')
      Object.defineProperty(stream, 'clientHeight', { value: 400, configurable: true })
      Object.defineProperty(stream, 'scrollHeight', { value: 1400, configurable: true })
      stream.scrollTop = 980
      fireEvent.scroll(stream)
      stream.scrollTop = 500
      act(() => { callbacks.forEach(cb => cb([] as never, {} as never)) })
      expect(stream.scrollTop).toBe(1400)
      unmount()
      expect(disconnect).toHaveBeenCalled()
    } finally {
      globalThis.ResizeObserver = prevRO
    }
  })

  it('R9：@ 菜单支持方向键 + Enter 选择成员且不发送，Escape 关闭', () => {
    const sendSpy = vi.fn(async () => true)
    useEchoTeamStore.setState({ draftsByTarget: { room: '问一句' }, send: sendSpy } as never)
    render(<EchoTeamRoomMain />)
    const btn = screen.getByTestId('echo-team-mount-material-btn')
    expect(btn.getAttribute('aria-haspopup')).toBe('menu')
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(btn)
    expect(btn.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(screen.getByTestId('echo-composer-plus-mention-entry'))
    const menu = screen.getByTestId('echo-team-mention-menu')
    expect(menu.getAttribute('role')).toBe('menu')
    const input = screen.getByTestId('echo-team-composer-input')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    const highlighted = menu.querySelector('[data-highlighted="true"]') as HTMLElement
    expect(highlighted).toBeTruthy()
    const targetTestId = highlighted.getAttribute('data-testid')!
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
    // 手动子页多选：菜单保持打开、chip 已选中
    expect(screen.getByTestId('echo-team-mention-menu')).toBeTruthy()
    expect(sendSpy).not.toHaveBeenCalled()
    expect(ipc.echoTeamSend).not.toHaveBeenCalled()
    expect(screen.getByTestId(`echo-composer-mention-chip-${targetTestId!.replace('echo-team-mention-pick-', '')}`)).toBeTruthy()

    fireEvent.click(screen.getByTestId('echo-composer-plus-done'))
    expect(screen.queryByTestId('echo-team-plus-menu')).toBeNull()

    fireEvent.click(btn)
    fireEvent.keyDown(screen.getByTestId('echo-team-composer-input'), { key: 'Escape' })
    expect(screen.queryByTestId('echo-team-plus-menu')).toBeNull()
  })

  it('R9：⊕ 菜单仅挂载已有转写录音，不含上传/录音/文字导入项，键盘可达挂载', () => {
    useEchoStore.setState({
      materials: [{ id: 'm-r3', title: '周三录音', status: 'ready', sourceType: 'audio', provider: 'local' } as never],
    } as never)
    render(<EchoTeamRoomMain />)
    const mountBtn = screen.getByTestId('echo-team-mount-material-btn')
    expect(mountBtn.getAttribute('aria-haspopup')).toBe('menu')
    expect(mountBtn.getAttribute('aria-label')).toBe('添加与上下文：点名成员或挂载素材')
    fireEvent.click(mountBtn)
    fireEvent.click(screen.getByTestId('echo-composer-plus-material-entry'))
    expect(screen.queryByText('添加新材料')).toBeNull()
    expect(screen.queryByTestId('echo-material-action-record')).toBeNull()
    expect(screen.queryByTestId('echo-material-action-text')).toBeNull()
    expect(screen.getByRole('menuitem', { name: /挂载转写：周三录音/ })).toBeTruthy()
    expect(screen.getAllByRole('menuitem')).toHaveLength(1)

    const input = screen.getByTestId('echo-team-composer-input')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
    expect(useEchoStore.getState().mountedMaterialId).toBe('m-r3')
    expect(useEchoStore.getState().tab).toBe('chat')
  })

  it('R14：提及胶囊统一使用深陶红 #a84627，头像 +N 徽标为 text-xs', () => {
    useEchoTeamStore.setState({ mentionsByTarget: { room: ['agent-1'] } } as never)
    render(<div><MentionText text="请 @资料专家 核对" names={['资料专家']} /><EchoTeamRoomMain /></div>)
    for (const chip of screen.getAllByTestId('echo-inline-mention')) {
      expect(chip.textContent).toBe('@资料专家')
      expect(chip.className).toContain('bg-[#a84627]')
      expect(chip.className).not.toContain('bg-[#c96445]')
    }
    expect(screen.getByTestId('echo-composer-mention-chip-agent-1').className).not.toContain('bg-[#a84627]')
    expect(screen.getByTestId('echo-composer-mention-chip-agent-1').className).toContain('h-6')
    const overflow = screen.getByText('+1')
    expect(overflow.className).toContain('text-xs')
    expect(overflow.className).not.toContain('text-[10px]')
  })

  it('引用 chip 可键盘展开全文卡且移除按钮独立工作', () => {
    const body = '灯火回声暗号是一段很长很长的原话，包含不能省略的后半段细节，用来验证展开后的完整文本。'.repeat(3)
    const full = `${body}\n（来源：本机 CODEX 历史会话《引用测试》）`
    useEchoTeamStore.setState({ quotedRefsByTarget: { room: [full] } } as never)
    render(<EchoTeamRoomMain />)
    const chip = screen.getByTestId('echo-quoted-ref-chip-0')
    expect(chip.textContent).toContain('灯火回声暗号')
    expect(screen.queryByTestId('echo-quoted-ref-full-0')).toBeNull()
    const toggle = chip.querySelector('button[aria-expanded]') as HTMLButtonElement
    expect(toggle).toBeTruthy()
    expect(toggle.querySelector('button')).toBeNull()
    expect(within(toggle).queryByRole('button')).toBeNull()
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByTestId('echo-quoted-ref-full-0').textContent).toBe(full)
    expect(screen.getByTestId('echo-quoted-ref-full-0').className).toContain('whitespace-pre-wrap')
    fireEvent.click(within(chip).getByRole('button', { name: '移除引用' }))
    expect(useEchoTeamStore.getState().quotedRefsByTarget.room).toEqual([])
    expect(screen.queryByTestId('echo-quoted-ref-full-0')).toBeNull()
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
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
  question: '需要审批：允许运行命令吗？',
  options: [{ label: '本次允许' }, { label: '本会话允许' }, { label: '拒绝' }, { label: '中止本轮' }],
}

function turnWith(blocks: EchoTurn['blocks']): EchoTurn {
  return { id: 'turn-r4', userMessage: 'hi', startedAt: 1, status: 'done', durationMs: 1200, blocks }
}

function highlightedIndex(menu: HTMLElement): number {
  const items = Array.from(menu.querySelectorAll('[role="menuitem"]'))
  return items.findIndex(el => el.getAttribute('data-highlighted') === 'true')
}

describe('Round-4 Worker A：B1/Q1 轨迹与澄清卡、Q3 菜单键盘、Q9 胶囊/时间戳、Q12 引用与 chip', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
    useEchoStore.setState({
      tab: 'chat', materials: [], mountedMaterialId: null, mountedMaterialTitle: '', error: null,
    } as never)
    useEchoTeamStore.setState({
      initialized: true, agents: [mainAgent, ...subAgents], roomItems: [], privateThreads: {}, runningByKey: {},
      activeTarget: 'room', draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: {}, error: null,
      sidePanelOpen: false, sideTabsByTarget: {},
      send: originalSend, openSideTab: originalOpenSideTab,
    } as never)
  })

  afterEach(() => { cleanup() })

  it('B1：已回复/已取消卡去掉整卡 opacity-85，用柔和底色边框与可读文字色（学术与报纸双主题）', () => {
    const settledBlocks = [
      { ...approvalBlock, answered: '本次允许' },
      { kind: 'clarify', id: 'q-c', callId: 'q-c', question: '选哪章', approval: false, options: [{ label: '第三章' }], canceled: true },
    ] as EchoTurn['blocks']
    render(<ToolTraceSummary turn={turnWith(settledBlocks)} dark={true} />)
    const darkCards = screen.getAllByTestId('echo-team-clarify-card')
    expect(darkCards).toHaveLength(2)
    for (const card of darkCards) {
      expect(card.className).not.toContain('opacity-85')
      expect(card.className).not.toMatch(/\bopacity-/)
      expect(card.style.borderColor.replace(/\s/g, '')).toBe('rgba(245,226,199,0.08)')
    }
    expect(screen.getByText('已回复：本次允许').className).toContain('text-[#b9d8c4]')
    expect(screen.getByText('已随本轮结束取消').className).toContain('text-[#d8c9b2]')

    cleanup()
    useStore.setState({ briefingTheme: 'newspaper' } as never)
    render(<ToolTraceSummary turn={turnWith(settledBlocks)} dark={false} />)
    const lightCards = screen.getAllByTestId('echo-team-clarify-card')
    for (const card of lightCards) {
      expect(card.className).not.toContain('opacity-85')
      expect(card.className).not.toMatch(/\bopacity-/)
    }
    expect(screen.getByText('已回复：本次允许').className).toContain('text-[#3f7254]')
    expect(screen.getByText('已随本轮结束取消').className).toContain('text-[#5f5952]')

    cleanup()
    useStore.setState({ briefingTheme: 'academic' } as never)
    render(<ToolTraceSummary turn={turnWith([approvalBlock])} dark={true} />)
    expect(screen.getByTestId('echo-approval-pending-badge').textContent).toContain('待你决定')
    expect(screen.getByTestId('echo-team-clarify-card').className).toContain('border-[#e07a52]')
  })

  it('Q1：dark 模式工具轨迹 details 与内部条目使用显式深色类名，不再硬编码浅底 bg-[#f7f4ee]/bg-white', () => {
    const toolTurn = turnWith([
      { kind: 'reasoning', id: 'rs-1', text: '思考一下' } as never,
      {
        kind: 'tool_group', id: 'tg-1',
        items: [{ callId: 'tc-1', name: 'read_file', label: '读取文件', risk: 'read', phase: 'done', args: { path: 'notes/a.md' }, startedAt: 1, durationMs: 1200, modelText: '内容' }],
      } as never,
    ])
    render(<ToolTraceSummary turn={toolTurn} defaultOpen dark={true} />)
    const root = screen.getByTestId('echo-tool-trace-summary')
    const outerDetails = root.querySelectorAll(':scope > details')
    expect(outerDetails).toHaveLength(1)
    for (const d of outerDetails) {
      expect(d.className).toContain('bg-white/[0.05]')
      expect(d.className).toContain('border-white/10')
      expect(d.className.split(/\s+/)).not.toContain('bg-[#f7f4ee]')
      expect(d.className.split(/\s+/)).not.toContain('bg-white')
    }
    const summary = root.querySelector('details summary')!
    expect(summary.className).toContain('text-[#f3e7d3]')
    expect(root.textContent).toContain('已工作')

    const leafItem = root.querySelector('[data-testid="echo-trace-tool-item"]') as HTMLElement
    expect(leafItem).toBeTruthy()
    expect(leafItem.className).toContain('bg-black/25')
    expect(leafItem.className).toContain('border-white/5')
    expect(leafItem.className.split(/\s+/)).not.toContain('bg-white')
  })

  it('Q3：+ 素材菜单从触发按钮键盘导航/选择/关闭回焦，且不嵌套按钮、不发送消息', () => {
    const pickAudio = vi.fn(async () => ({ materialIds: [] }))
    useEchoStore.setState({
      pickAudio: pickAudio as never,
      materials: [
        { id: 'm1', title: '录音一', status: 'ready', sourceType: 'audio', provider: 'local' } as never,
        { id: 'm2', title: '录音二', status: 'ready', sourceType: 'audio', provider: 'local' } as never,
      ],
    } as never)
    const sendSpy = vi.fn(async () => true)
    useEchoTeamStore.setState({ draftsByTarget: { room: '别发出去' }, send: sendSpy } as never)
    render(<EchoTeamRoomMain />)

    const btn = screen.getByTestId('echo-team-mount-material-btn')
    btn.focus()
    fireEvent.keyDown(btn, { key: 'ArrowDown' })
    expect(btn.getAttribute('aria-expanded')).toBe('true')
    // 一级菜单：点名成员(index 0) -> 挂载已有录音(index 1)
    fireEvent.keyDown(btn, { key: 'ArrowDown' })
    expect(highlightedIndex(screen.getByTestId('echo-team-plus-menu'))).toBe(1)
    fireEvent.keyDown(btn, { key: 'Enter', code: 'Enter' })
    let menu = screen.getByTestId('echo-team-material-menu')
    expect(menu.querySelectorAll('[role="menuitem"] button')).toHaveLength(0)
    for (const item of menu.querySelectorAll('[role="menuitem"]')) {
      expect(item.tagName).toBe('BUTTON')
      expect((item as HTMLButtonElement).tabIndex).toBe(-1)
    }

    // 子页里 ArrowDown 到第 2 条录音（m2）
    fireEvent.keyDown(btn, { key: 'ArrowDown' })
    expect(highlightedIndex(menu)).toBe(1)
    fireEvent.keyDown(btn, { key: 'Enter', code: 'Enter' })
    expect(screen.queryByTestId('echo-team-material-menu')).toBeNull()
    expect(useEchoStore.getState().mountedMaterialId).toBe('m2')
    expect(sendSpy).not.toHaveBeenCalled()
    expect(ipc.echoTeamSend).not.toHaveBeenCalled()
    expect(pickAudio).not.toHaveBeenCalled()

    fireEvent.click(btn)
    // 点击 + 打开一级菜单，再键盘进入素材子页后 Escape 先退回一级
    fireEvent.keyDown(btn, { key: 'ArrowDown' })
    fireEvent.keyDown(btn, { key: 'Enter', code: 'Enter' })
    expect(screen.getByTestId('echo-team-material-menu')).toBeTruthy()
    fireEvent.keyDown(btn, { key: 'Escape' })
    expect(screen.queryByTestId('echo-team-material-menu')).toBeNull()
    expect(screen.getByTestId('echo-composer-plus-material-entry')).toBeTruthy()
    fireEvent.keyDown(btn, { key: 'Escape' })
    expect(screen.queryByTestId('echo-team-plus-menu')).toBeNull()
    expect(document.activeElement).toBe(btn)

    fireEvent.keyDown(btn, { key: 'ArrowDown' })
    fireEvent.keyDown(btn, { key: 'ArrowDown' })
    fireEvent.keyDown(btn, { key: 'Enter', code: 'Enter' })
    fireEvent.keyDown(btn, { key: 'Enter', code: 'Enter' })
    expect(useEchoStore.getState().mountedMaterialId).toBe('m1')
    expect(pickAudio).not.toHaveBeenCalled()
    expect(sendSpy).not.toHaveBeenCalled()
  })

  it('Q3：+ 点名子页方向键移动高亮、Enter 多选切换不发送、Escape 分级返回并回焦', () => {
    const sendSpy = vi.fn(async () => true)
    useEchoTeamStore.setState({ draftsByTarget: { room: '别发' }, send: sendSpy } as never)
    render(<EchoTeamRoomMain />)
    const btn = screen.getByTestId('echo-team-mount-material-btn')
    btn.focus()
    fireEvent.keyDown(btn, { key: 'ArrowDown' })
    fireEvent.keyDown(btn, { key: 'Enter', code: 'Enter' }) // root 第 0 项「点名成员」
    const menu = screen.getByTestId('echo-team-mention-menu')
    expect(menu.querySelectorAll('[role="menuitem"] button')).toHaveLength(0)
    expect(highlightedIndex(menu)).toBe(0)

    fireEvent.keyDown(btn, { key: 'ArrowDown' })
    expect(highlightedIndex(menu)).toBe(1)
    fireEvent.keyDown(btn, { key: 'ArrowUp' })
    expect(highlightedIndex(menu)).toBe(0)
    fireEvent.keyDown(btn, { key: 'ArrowDown' })
    const highlightedId = menu.querySelector('[data-highlighted="true"]')?.getAttribute('data-testid')!.replace('echo-team-mention-pick-', '')
    fireEvent.keyDown(btn, { key: 'Enter', code: 'Enter' })

    // 手动子页多选语义：菜单保持打开
    expect(screen.getByTestId('echo-team-mention-menu')).toBeTruthy()
    expect(screen.getByTestId(`echo-composer-mention-chip-${highlightedId}`)).toBeTruthy()
    expect(useEchoTeamStore.getState().mentionsByTarget.room).toEqual([highlightedId])
    expect(sendSpy).not.toHaveBeenCalled()
    expect(ipc.echoTeamSend).not.toHaveBeenCalled()

    fireEvent.keyDown(btn, { key: 'Escape' })
    expect(screen.queryByTestId('echo-team-mention-menu')).toBeNull() // 退回 root
    expect(screen.getByTestId('echo-team-plus-menu')).toBeTruthy()
    fireEvent.keyDown(btn, { key: 'Escape' })
    expect(screen.queryByTestId('echo-team-plus-menu')).toBeNull()
    expect(document.activeElement).toBe(btn)
  })

  it('Q3：textarea 内正文 @ 菜单键盘 Enter 一次只选一个且不冒泡发送', () => {
    render(<EchoTeamRoomMain />)
    const input = screen.getByTestId('echo-team-composer-input')
    fireEvent.change(input, { target: { value: '@', selectionStart: 1 } })
    expect(screen.getByTestId('echo-team-mention-menu')).toBeTruthy()
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
    expect(screen.queryByTestId('echo-team-mention-menu')).toBeNull()
    expect(useEchoTeamStore.getState().mentionsByTarget.room?.length).toBe(1)
    expect(ipc.echoTeamSend).not.toHaveBeenCalled()
  })

  it('Q9：委派轻量行透明底/亮色详情/12px 字号与时间戳对比度提升，报纸版保持深色字', () => {
    useEchoTeamStore.setState({
      roomItems: [
        { id: 'u-q9', seq: 1, createdAt: Date.UTC(2026, 11, 26, 12, 0), kind: 'user', text: '你好', authorName: '我' } as TeamRoomItem,
        { id: 'dlg-q9', seq: 2, createdAt: 2, kind: 'delegation', authorName: '主助理', authorId: 'main-assistant', targetAgentId: 'agent-1', targetAgentName: '资料专家', task: '核对引文', text: '', status: 'done' } as TeamRoomItem,
      ],
    } as never)
    render(<EchoTeamRoomMain />)
    const capsule = screen.getByTestId('echo-delegation-open-dlg-q9')
    expect(capsule.className).toContain('bg-transparent')
    expect(capsule.className).not.toContain('rounded-full')
    expect(capsule.className).not.toContain('bg-black/20')
    expect(capsule.className).toContain('text-xs')
    expect(screen.getByTestId('echo-delegation-mention-dlg-q9').textContent).toBe('@资料专家')
    expect(capsule.textContent).toContain('已完成')
    expect(capsule.textContent).toContain('详情 ›')
    expect(capsule.textContent).toContain('↳')
    const detailSpan = Array.from(capsule.querySelectorAll('span')).find(s => s.textContent === '详情 ›')!
    expect(detailSpan.className).toContain('text-[#f2a487]')
    expect(detailSpan.className).not.toContain('text-ember')
    const statusSpan = Array.from(capsule.querySelectorAll('span')).find(s => s.textContent === '已完成')!
    expect(statusSpan.className).not.toContain('text-[11px]')
    for (const t of screen.getAllByTestId('echo-room-item-time')) {
      expect(t.className).toContain('text-parchment/85')
      expect(t.className).not.toContain('text-parchment/70')
    }
  })

  it('Q12：quotedExcerpt 剥离（上文参考：…）与（来源：…）保留纯原话，展开仍是全文；@ chip × 扩大热区', () => {
    const quote = '“昨晚想到一个灯火回声暗号，值得存进记忆。”'
    const full = `${quote}\n\n（上文参考：上一条关于别的主题的长长背景说明文字）\n\n（来源：本机 CODEX 历史会话《灯火》）`
    const inline = `“灯火回声暗号第二句”（上文参考：无前置换行的上下文）\n（来源：会话）`
    useEchoTeamStore.setState({
      quotedRefsByTarget: { room: [full, inline] },
      mentionsByTarget: { room: ['agent-1'] },
    } as never)
    render(<EchoTeamRoomMain />)
    const chip0 = screen.getByTestId('echo-quoted-ref-chip-0')
    expect(chip0.textContent).toContain(quote)
    expect(chip0.textContent).not.toContain('上文参考')
    expect(chip0.textContent).not.toContain('来源')
    const chip1 = screen.getByTestId('echo-quoted-ref-chip-1')
    expect(chip1.textContent).toContain('灯火回声暗号第二句')
    expect(chip1.textContent).not.toContain('上文参考')

    fireEvent.click(screen.getByTestId('echo-quoted-ref-toggle-0'))
    expect(screen.getByTestId('echo-quoted-ref-full-0').textContent).toBe(full)

    const removeBtn = screen.getByRole('button', { name: '移除 @资料专家' })
    for (const cls of ['w-5', 'h-5', 'min-w-[20px]', 'min-h-[20px]', 'flex', 'items-center', 'justify-center']) {
      expect(removeBtn.className).toContain(cls)
    }
  })
})

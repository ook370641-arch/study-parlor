import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within, act } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'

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
import { ToolTraceSummary } from '@/components/echo/team/TraceBlocksView'
import type { EchoTurn, TeamRoomItem } from '@shared/echo'

const mainAgent = { id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' }
const subAgents = [1, 2, 3, 4].map(n => ({
  id: `agent-${n}`, name: `成员${n}`, avatarId: 'yier', specialty: `专长${n}`, isMain: false, harness: 'codex', model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1',
}))
const originalSend = useEchoTeamStore.getState().send
const originalOpenSideTab = useEchoTeamStore.getState().openSideTab

function setTheme(theme: 'academic' | 'newspaper') {
  useStore.setState({ briefingTheme: theme } as never)
}

function setRoomItems(items: TeamRoomItem[]) {
  useEchoTeamStore.setState({ roomItems: items, sidePanelOpen: false })
}

function agentItemWithBlocks(id: string, blocks: unknown[], extra: Record<string, unknown> = {}): TeamRoomItem {
  return {
    id, seq: 1, createdAt: Date.UTC(2026, 11, 26, 12, 0), kind: 'agent', authorId: 'main-assistant', authorName: '主助理',
    text: '', status: 'done',
    childTurn: { id: `turn-${id}`, userMessage: 'hi', startedAt: 1000, status: (extra.status as string) || 'done', blocks } as never,
    ...extra,
  } as TeamRoomItem
}

describe('Echo 对话流/审批卡/Composer/Hover 评审修复', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    localStorage.clear()
    vi.mocked(ipc.echoTeamApprovalRespond).mockResolvedValue({ ok: true })
    vi.mocked(ipc.echoAnswerClarify).mockResolvedValue({ ok: true })
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
    useEchoStore.setState({ tab: 'chat', materials: [], mountedMaterialId: null, mountedMaterialTitle: '', error: null } as never)
    useEchoTeamStore.setState({
      initialized: true, agents: [mainAgent, ...subAgents], roomItems: [], privateThreads: {}, runningByKey: {},
      activeTarget: 'room', draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: {}, error: null,
      sidePanelOpen: false, sideTabsByTarget: {},
      send: originalSend, openSideTab: originalOpenSideTab,
    } as never)
  })

  afterEach(() => { cleanup() })

  describe('F2 / F17 / F33 审批卡与普通澄清分离', () => {
    const approvalBlock = {
      kind: 'clarify', id: 'ap-1', callId: 'call-ap-1', approval: true,
      question: '🔐 需要审批：允许 Codex 运行这条命令吗？\n命令：npm run build\n目录：/Users/someone/projects/echo-critique-fixes/packages/app',
      options: [{ label: '本次允许' }, { label: '本会话允许' }, { label: '拒绝' }, { label: '中止本轮' }],
    }

    it('审批卡无自由文本输入，四个按钮映射结构化 decision 且不调 echoAnswerClarify', async () => {
      setRoomItems([agentItemWithBlocks('r1', [approvalBlock])])
      render(<EchoTeamRoomMain />)
      const card = screen.getByTestId('echo-team-clarify-card')
      expect(within(card).queryByRole('textbox')).toBeNull()
      expect(within(card).queryByText('回复')).toBeNull()

      expect(screen.getByTestId('echo-team-clarify-opt-0').textContent).toBe('本次允许')
      expect(screen.getByTestId('echo-team-clarify-opt-2').textContent).toBe('拒绝')
      expect(screen.getByTestId('echo-team-clarify-opt-1').textContent).toBe('本会话允许')
      expect(screen.getByTestId('echo-team-clarify-opt-3').textContent).toBe('中止本轮')
      const rejectButtons = Array.from(card.querySelectorAll('button')).filter(b => b.textContent?.includes('拒绝'))
      expect(rejectButtons).toHaveLength(1)

      expect(card.textContent).toContain('仅放行这一次操作')
      expect(card.textContent).toContain('本轮会话内同类操作自动允许')
      expect(card.textContent).toContain('不执行此操作但继续当前对话')
      expect(card.textContent).toContain('立即停止当前这一轮回复')
      expect(card.textContent).toContain('app')
      expect(card.textContent).not.toContain('🔐')

      const clickAndFlush = async (testId: string) => {
        await act(async () => { fireEvent.click(screen.getByTestId(testId)); await new Promise(r => setTimeout(r, 0)) })
      }
      await clickAndFlush('echo-team-clarify-opt-0')
      expect(ipc.echoTeamApprovalRespond).toHaveBeenCalledWith({ callId: 'call-ap-1', decision: 'accept' })
      await clickAndFlush('echo-team-clarify-opt-2')
      expect(ipc.echoTeamApprovalRespond).toHaveBeenCalledWith({ callId: 'call-ap-1', decision: 'decline' })
      await clickAndFlush('echo-team-clarify-opt-1')
      expect(ipc.echoTeamApprovalRespond).toHaveBeenCalledWith({ callId: 'call-ap-1', decision: 'acceptForSession' })
      await clickAndFlush('echo-team-clarify-opt-3')
      expect(ipc.echoTeamApprovalRespond).toHaveBeenCalledWith({ callId: 'call-ap-1', decision: 'cancel' })
      expect(ipc.echoAnswerClarify).not.toHaveBeenCalled()
      await waitFor(() => expect(card.querySelector('input')).toBeNull())
    })

    it('非自定义索引 options 也保留原 options 下标 testid', () => {
      const custom = {
        ...approvalBlock, id: 'ap-2', callId: 'call-ap-2',
        options: [{ label: '拒绝' }, { label: '本次允许' }],
      }
      setRoomItems([agentItemWithBlocks('r-custom', [custom])])
      render(<EchoTeamRoomMain />)
      expect(screen.getByTestId('echo-team-clarify-opt-1').textContent).toBe('本次允许')
      expect(screen.getByTestId('echo-team-clarify-opt-0').textContent).toBe('拒绝')
    })

    it('无 approval 标记但选项恰为审批标签时按兜底识别为审批卡', () => {
      const legacy = { ...approvalBlock, id: 'ap-legacy', callId: 'call-legacy', approval: undefined }
      setRoomItems([agentItemWithBlocks('r-legacy', [legacy])])
      render(<EchoTeamRoomMain />)
      const card = screen.getByTestId('echo-team-clarify-card')
      expect(within(card).queryByRole('textbox')).toBeNull()
      fireEvent.click(screen.getByTestId('echo-team-clarify-opt-2'))
      expect(ipc.echoTeamApprovalRespond).toHaveBeenCalledWith({ callId: 'call-legacy', decision: 'decline' })
    })

    it('审批提交 ok:false 或抛异常时显示错误、卡片仍可重试', async () => {
      vi.mocked(ipc.echoTeamApprovalRespond).mockResolvedValueOnce({ ok: false }).mockRejectedValueOnce(new Error('ipc down'))
      setRoomItems([agentItemWithBlocks('r-err', [approvalBlock])])
      render(<EchoTeamRoomMain />)
      fireEvent.click(screen.getByTestId('echo-team-clarify-opt-0'))
      const err = await screen.findByTestId('echo-approval-error')
      expect(err.textContent).toContain('提交失败，请点击重试')

      fireEvent.click(screen.getByTestId('echo-team-clarify-opt-0'))
      await waitFor(() => expect(screen.getByTestId('echo-approval-error').textContent).toContain('提交失败，请点击重试'))
      expect(screen.getByTestId('echo-team-clarify-opt-0')).not.toBeDisabled()

      fireEvent.click(screen.getByTestId('echo-team-clarify-opt-0'))
      await waitFor(() => expect(screen.queryByTestId('echo-approval-error')).toBeNull())
    })

    it('审批卡主题表面：学术暖暗磨砂、报纸暖白', () => {
      setRoomItems([agentItemWithBlocks('r-theme', [approvalBlock])])
      const { rerender } = render(<EchoTeamRoomMain />)
      let card = screen.getByTestId('echo-team-clarify-card')
      expect(card.style.backgroundColor.replace(/\s/g, '')).toMatch(/rgba\(27,20,14/)

      act(() => setTheme('newspaper'))
      rerender(<EchoTeamRoomMain />)
      card = screen.getByTestId('echo-team-clarify-card')
      expect(card.getAttribute('style') || '').toMatch(/#fffdf9|rgb\(255,\s*253,\s*249\)/i)
    })

    it('普通澄清保留自由文本并调用 echoAnswerClarify，ok:false 时提示重试', async () => {
      const clarify = {
        kind: 'clarify', id: 'cl-1', callId: 'call-cl-1', question: '你想先核对哪一章？',
        options: [{ label: '第三章' }, { label: '第五章' }], approval: false,
      }
      vi.mocked(ipc.echoAnswerClarify).mockResolvedValueOnce({ ok: false })
      setRoomItems([agentItemWithBlocks('r-cl', [clarify])])
      render(<EchoTeamRoomMain />)
      const card = screen.getByTestId('echo-team-clarify-card')
      const input = within(card).getByRole('textbox')
      fireEvent.change(input, { target: { value: '先看第七章' } })
      fireEvent.click(within(card).getByRole('button', { name: '回复' }))
      await waitFor(() => expect(ipc.echoAnswerClarify).toHaveBeenCalledWith('call-cl-1', '先看第七章'))
      await waitFor(() => expect(card.textContent).toContain('提交失败，请点击重试'))
      expect(ipc.echoTeamApprovalRespond).not.toHaveBeenCalled()
    })

    it('已回复状态只来自 b.answered 属性', () => {
      setRoomItems([agentItemWithBlocks('r-done', [{ ...approvalBlock, answered: '本次允许' }])])
      render(<EchoTeamRoomMain />)
      const card = screen.getByTestId('echo-team-clarify-card')
      expect(card.textContent).toContain('已回复：本次允许')
      expect(screen.queryByTestId('echo-team-clarify-opt-0')).toBeNull()
    })
  })

  it('F56 报纸版委派胶囊内部文字使用深陶红/深绿/深墨，学术版保留亮色', () => {
    const item = {
      id: 'dlg1', seq: 1, createdAt: 1, kind: 'delegation', authorName: '主助理', authorId: 'main-assistant',
      targetAgentId: 'agent-1', targetAgentName: '资料专家', task: '核对第三章引文出处', text: '', status: 'done',
    } as TeamRoomItem
    setTheme('newspaper')
    setRoomItems([item])
    render(<EchoTeamRoomMain />)
    expect(screen.getByTestId('echo-delegation-mention-dlg1').className).toContain('#a84627')
    expect(screen.getByTestId('echo-delegation-mention-dlg1').className).not.toContain('#f2a487')
    const card = screen.getByTestId('echo-team-delegation-card')
    expect(card.innerHTML).not.toContain('#91c49f')
    expect(card.innerHTML).toContain('#356346')
    expect(card.innerHTML).toContain('#8a4a2e')

    act(() => setTheme('academic'))
    expect(screen.getByTestId('echo-delegation-mention-dlg1').className).toContain('#f2a487')
  })

  describe('F1 忙碌/发送失败不吞草稿并给提示', () => {
    it('running 时按 Enter 不静默：显示 echo-send-busy-hint 且保留草稿', async () => {
      const sendMock = vi.fn(async () => true)
      useEchoTeamStore.setState({
        draftsByTarget: { room: '还没发出去的草稿' }, runningByKey: { room: true }, send: sendMock,
      } as never)
      render(<EchoTeamRoomMain />)
      const input = screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', isComposing: false })
      const hint = await screen.findByTestId('echo-send-busy-hint')
      expect(hint.textContent).toContain('草稿已保留')
      expect(hint.textContent).toContain('当前回复尚未结束')
      expect(input.value).toBe('还没发出去的草稿')
      expect(sendMock).not.toHaveBeenCalled()
    })

    it('IME 组合输入中按 Enter 不触发发送也不弹提示', () => {
      const sendMock = vi.fn(async () => true)
      useEchoTeamStore.setState({ draftsByTarget: { room: '拼音' }, runningByKey: {}, send: sendMock } as never)
      render(<EchoTeamRoomMain />)
      const input = screen.getByTestId('echo-team-composer-input')
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', isComposing: true })
      expect(sendMock).not.toHaveBeenCalled()
      expect(screen.queryByTestId('echo-send-busy-hint')).toBeNull()
    })

    it('send 返回 false 时保留草稿并提示，成功发送或切换目标后提示消失', async () => {
      const sendMock = vi.fn(async () => false)
      useEchoTeamStore.setState({ draftsByTarget: { room: '待重试草稿' }, runningByKey: {}, send: sendMock } as never)
      render(<EchoTeamRoomMain />)
      const input = screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
      await screen.findByTestId('echo-send-busy-hint')
      expect(input.value).toBe('待重试草稿')

      sendMock.mockImplementationOnce(async () => {
        useEchoTeamStore.setState({ draftsByTarget: { room: '' } } as never)
        return true
      })
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
      await waitFor(() => expect(screen.queryByTestId('echo-send-busy-hint')).toBeNull())
    })

    it('切换聊天目标后清除忙碌提示', async () => {
      useEchoTeamStore.setState({ draftsByTarget: { room: '草稿' }, runningByKey: { room: true } } as never)
      render(<EchoTeamRoomMain />)
      fireEvent.keyDown(screen.getByTestId('echo-team-composer-input'), { key: 'Enter' })
      await screen.findByTestId('echo-send-busy-hint')
      act(() => { useEchoTeamStore.setState({ activeTarget: 'agent-1' }) })
      await waitFor(() => expect(screen.queryByTestId('echo-send-busy-hint')).toBeNull())
    })
  })

  describe('F31 / F32 过程轨迹在结论之前 + 人类可读摘要', () => {
    it('工具在结论前时轨迹仍在结论前，且轨迹宽度收缩', () => {
      setRoomItems([agentItemWithBlocks('r-order', [
        { kind: 'tool_group', id: 'tg1', items: [{ callId: 'tc1', name: 'read_file', label: '读取文件', risk: 'read', phase: 'done', args: { path: 'notes/a.md' }, startedAt: 1, durationMs: 1200, modelText: 'RAW_SECRET_SNIPPET' }] },
        { kind: 'assistant_text', text: '最终结论句' },
      ], { status: 'running' })])
      render(<EchoTeamRoomMain />)
      const trace = screen.getByTestId('echo-tool-trace-summary')
      const conclusion = screen.getByText('最终结论句').closest('[data-testid="echo-agent-bubble"]')!
      expect(trace.compareDocumentPosition(conclusion) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(trace.className).toContain('w-full')
      expect(trace.parentElement?.className).toContain('w-full')
      expect(trace.querySelector('details')?.className).toContain('w-fit')
      expect(trace.querySelector('details')?.className).toContain('open:w-full')
    })

    it('assistant_text 前言 -> 工具 -> 最终结论按 block 原顺序自然交错', () => {
      setRoomItems([agentItemWithBlocks('r-interleaved', [
        { kind: 'assistant_text', text: '模型前言' },
        { kind: 'tool_group', id: 'tg-mid', items: [{ callId: 'tc-mid', name: 'read_file', label: '读取文件', risk: 'read', phase: 'done', args: { path: 'notes/a.md' }, startedAt: 1, durationMs: 1200 }] },
        { kind: 'assistant_text', text: '最终结论' },
      ], { status: 'running' })])
      render(<EchoTeamRoomMain />)
      const preface = screen.getByText('模型前言').closest('[data-testid="echo-agent-bubble"]')!
      const conclusion = screen.getByText('最终结论').closest('[data-testid="echo-agent-bubble"]')!
      const traces = screen.getAllByTestId('echo-tool-trace-summary')
      expect(traces).toHaveLength(1)
      expect(preface.compareDocumentPosition(traces[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(traces[0].compareDocumentPosition(conclusion) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('ToolTraceSummary 摘要含时长与动作分组、展开/收起文案切换、原始参数收二级折叠', () => {
      const turn: EchoTurn = {
        id: 't1', userMessage: '查资料', startedAt: 1, durationMs: 3800, status: 'done',
        blocks: [{
          kind: 'tool_group', id: 'tg1',
          items: [
            { callId: 'c1', name: 'read_file', label: '读取 notes/ch3.md', risk: 'read', phase: 'done', args: { path: 'notes/ch3.md' }, startedAt: 1, durationMs: 1500, modelText: 'RAW_SECRET_SNIPPET' },
            { callId: 'c2', name: 'search', label: '搜索注意力', risk: 'read', phase: 'done', args: { query: '注意力' }, startedAt: 2, durationMs: 2300 },
          ],
        }],
      }
      render(<ToolTraceSummary turn={turn} />)
      const summary = screen.getByTestId('echo-tool-trace-summary').querySelector('summary')!
      expect(summary.textContent).toMatch(/已工作/)
      expect(summary.textContent).not.toContain('已调用')
      expect(summary.textContent).toContain('展开')

      const details = summary.parentElement as HTMLDetailsElement
      details.open = true
      fireEvent(details, new Event('toggle'))
      expect(details.textContent).toContain('收起')
      expect(details.textContent).toContain('notes/ch3.md')
      const rawFold = Array.from(details.querySelectorAll('details')).find(d => d.textContent?.includes('原始参数与输出'))!
      expect(rawFold).toBeTruthy()
      expect(rawFold.textContent).toContain('RAW_SECRET_SNIPPET')
    })
  })

  it('F10 hover CSS：默认不再用 visibility:hidden，且 .echo-hover-zone:focus-within 可见', () => {
    const css = readFileSync('src/styles/globals.css', 'utf8')
    const baseMatch = css.match(/\.echo-hover-tools\s*\{([^}]*)\}/)
    expect(baseMatch).toBeTruthy()
    expect(baseMatch![1]).not.toContain('visibility:hidden')
    expect(baseMatch![1]).not.toContain('visibility: hidden')
    expect(baseMatch![1]).toContain('opacity')
    expect(css).toMatch(/\.echo-hover-zone:focus-within\s+\.echo-hover-tools/)

    render(<EchoTeamRoomMain />)
    const tools = screen.getByTestId('echo-hover-painting-controls') as HTMLElement
    const header = screen.getByTestId('echo-main-topbar')
    expect(header.contains(tools)).toBe(true)
    expect(tools.className).not.toContain('echo-hover-tools')
    expect(tools.className).toContain('opacity-0')
    expect(tools.className).toContain('group-hover/appear:opacity-100')
    expect(header.className).not.toContain('echo-hover-zone') // 悬停触发仅限菜单自身位置，不是整条顶栏
  })

  it('F34 引用 chip 显示正文摘要而非来源前缀，title 保留全文且可移除', () => {
    const full = '注意力像烛光一样只照亮桌面的一角，其余房间仍在暗处。\n\n（来源：本机 CODEX 历史会话《注意力研究》）'
    useEchoTeamStore.setState({ quotedRefsByTarget: { room: [full] } })
    render(<EchoTeamRoomMain />)
    const chip = screen.getByTestId('echo-quoted-ref-chip-0')
    expect(chip.textContent).toContain('注意力像烛光一样')
    expect(chip.textContent).not.toContain('来源')
    expect(chip.textContent).not.toContain('引用：')
    expect(chip.getAttribute('title')).toBe(full)
    fireEvent.click(within(chip).getByRole('button', { name: '移除引用' }))
    expect(useEchoTeamStore.getState().quotedRefsByTarget.room).toEqual([])
  })

  it('F34 兼容旧格式 [引自…] 前缀字符串', () => {
    useEchoTeamStore.setState({ quotedRefsByTarget: { room: ['[引自本机 CODEX 历史会话《旧会话》]\n这是真正的原话摘录内容'] } })
    render(<EchoTeamRoomMain />)
    const chip = screen.getByTestId('echo-quoted-ref-chip-0')
    expect(chip.textContent).toContain('这是真正的原话摘录内容')
    expect(chip.textContent).not.toContain('引自')
  })

  it('F30 打开工作记录标签传入完整任务标题而非 5 字截断', async () => {
    const fullTask = '核对注意力机制在第三章中的全部原始引用与页码出处'
    const item = {
      id: 'dlg-full', seq: 1, createdAt: 1, kind: 'delegation', authorName: '主助理',
      targetAgentId: 'agent-1', targetAgentName: '资料专家', task: fullTask, text: '', status: 'done',
    } as TeamRoomItem
    setRoomItems([item])
    render(<EchoTeamRoomMain />)
    fireEvent.click(screen.getByTestId('echo-delegation-open-dlg-full'))
    const tabs = useEchoTeamStore.getState().sideTabsByTarget.room!.tabs
    const workTab = tabs.find(t => t.key === 'work:dlg-full')!
    expect(workTab.title).toBe(fullTask)
    expect((await screen.findByTestId('echo-side-tab-work:dlg-full')).textContent).toContain(fullTask)
  })

  it('F21 / F23 房间顶栏不再显示人数副标题，保留成员叠放头像与成员浮层＋ 新增成员', () => {
    render(<EchoTeamRoomMain />)
    expect(screen.queryByTestId('echo-room-member-count')).toBeNull()
    fireEvent.click(screen.getByTestId('echo-room-member-cluster'))
    const pop = screen.getByTestId('echo-room-member-popover')
    expect(within(pop).queryByText('＋ 管理/新增')).toBeNull()
    fireEvent.click(within(pop).getByRole('button', { name: '＋ 新增成员' }))
    expect(useEchoTeamStore.getState().editorOpen?.agent).toBeNull()
    expect(useEchoTeamStore.getState().editorOpen).not.toBeNull()
    expect((useEchoTeamStore.getState().sideTabsByTarget.room?.tabs || []).some(t => (t.kind as string) === 'agent-edit')).toBe(false)
  })

  it('F24 / F49 挂载按钮为 + 附件图标与「挂载已有录音转写」文案，🎙/📄 emoji 替换为 SVG', () => {
    useEchoStore.setState({
      materials: [{ id: 'm1', title: '周二复盘录音', status: 'ready', sourceType: 'audio', provider: 'local' } as never],
      mountedMaterialId: 'm1', mountedMaterialTitle: '周二复盘录音',
    } as never)
    setRoomItems([agentItemWithBlocks('r-art', [{ kind: 'assistant_text', text: '好了' }], { artifactNames: ['结论卡.md'] })])
    render(<EchoTeamRoomMain />)
    const mountBtn = screen.getByTestId('echo-team-mount-material-btn')
    expect(mountBtn.getAttribute('aria-label')).toBe('添加与上下文：点名成员或挂载素材')
    expect(mountBtn.querySelector('svg')).toBeTruthy()

    fireEvent.click(mountBtn)
    fireEvent.click(screen.getByTestId('echo-composer-plus-material-entry'))
    expect(screen.getByRole('menuitem', { name: /挂载转写：周二复盘录音/ })).toBeTruthy()
    expect(document.querySelector('body')!.textContent).not.toContain('🎙')

    expect(screen.getByTestId('echo-mounted-line').innerHTML).toContain('<svg')
    expect(screen.getByTestId('echo-mounted-line').textContent).not.toContain('🎙')
    const artBtn = screen.getByText('结论卡.md')
    expect(artBtn.textContent).not.toContain('📄')
    expect(artBtn.querySelector('svg')).toBeTruthy()
  })

  it('F25 正文气泡按 --echo-body-scale 缩放，C 胶囊输入框固定 14px 基准字号', () => {
    setRoomItems([agentItemWithBlocks('r-font', [{ kind: 'assistant_text', text: '气泡正文' }])])
    render(<EchoTeamRoomMain />)
    const input = screen.getByTestId('echo-team-composer-input')
    expect(input.style.fontSize).toBe('14px')
    const bubble = screen.getByTestId('echo-agent-bubble')
    expect(bubble.style.fontSize).toBe('calc(14px * var(--echo-body-scale, 1))')
    const mdWrap = bubble.querySelector('.echo-markdown-dark')!
    expect(mdWrap.className).toMatch(/!text-\[length:inherit\]/)
  })

  it('F16 时间戳与 placeholder 对比度提升', () => {
    setRoomItems([
      { id: 'u1', seq: 1, createdAt: Date.UTC(2026, 11, 26, 12, 0), kind: 'user', text: '问题', authorName: '我' } as TeamRoomItem,
      agentItemWithBlocks('a-time', [{ kind: 'assistant_text', text: '答' }]),
    ])
    render(<EchoTeamRoomMain />)
    const input = screen.getByTestId('echo-team-composer-input')
    expect(input.className).toContain('placeholder:text-parchment/70')
    expect(input.className).not.toContain('placeholder:text-parchment/35')
    const times = screen.getAllByTestId('echo-room-item-time')
    for (const t of times) {
      expect(t.className).toContain('text-parchment/85')
      expect(t.className).not.toContain('text-parchment/40')
      expect(t.className).not.toContain('text-[10.5px]')
    }

    act(() => setTheme('newspaper'))
    expect(input.className).toContain('placeholder:text-[#6f6a62]')
    expect(input.className).not.toContain('placeholder:text-[#9b9287]')
    for (const t of screen.getAllByTestId('echo-room-item-time')) {
      expect(t.className).toContain('text-[#6f6a62]')
      expect(t.className).not.toContain('#9b9287')
    }
  })
})

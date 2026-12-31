import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { EchoEventCard, TeamRoomItem } from '@shared/echo'

const m = vi.hoisted(() => ({
  approve: vi.fn(),
  reject: vi.fn(),
  listCards: vi.fn(),
  listTodos: vi.fn(),
  toggleTodo: vi.fn(),
}))

vi.mock('@/lib/ipc', () => ({
  ipc: {
    echoTeamApproveAgentProposal: m.approve,
    echoTeamRejectAgentProposal: m.reject,
    echoListCards: m.listCards,
    echoListTodos: m.listTodos,
    echoToggleTodo: m.toggleTodo,
  },
}))

vi.mock('@electron/lib/credentials', () => ({
  getSearchApiKey: vi.fn(async () => ''),
  getAsrApiKey: vi.fn(async () => null),
}))

import { EchoTeamEngine } from '@electron/lib/echo/team/team-engine'
import { listAgents } from '@electron/lib/echo/team/agent-store'
import { listRoomItems } from '@electron/lib/echo/team/team-storage'
import { readJsonSafe } from '@electron/lib/echo/storage'
import { getEchoDir } from '@electron/lib/echo/storage'
import { toolsForRole, ECHO_TOOL_GROUPS, getTeamEchoToolDescriptors } from '@electron/lib/echo/team/mcp/tools-defs'
import { AgentProposalCard } from '@/components/echo/team/AgentProposalCard'
import { MaterialTopicSection } from '@/components/echo/team/TopicCardsView'
import { useEchoTeamStore } from '@/store/echo-team'
import type { EchoAgentProposal } from '@shared/echo'

const readStore = (lib: string) => readJsonSafe<{ proposals: EchoAgentProposal[]; dismissedKeys: string[] }>(path.join(getEchoDir(lib), 'agent-proposals.json'), { proposals: [], dismissedKeys: [] })

describe('propose_agent 引擎：非阻塞落卡、幂等去重与权限边界', () => {
  let lib: string
  const engines: EchoTeamEngine[] = []

  const makeEngine = () => {
    const emit = vi.fn()
    const engine = new EchoTeamEngine({ libraryPath: lib, emit })
    engines.push(engine)
    return { engine, emit }
  }
  const mainCtx = (threadKey: string, role: 'main' | 'member' = 'main') => ({
    token: 'tok-test', role, agentId: role === 'main' ? 'main-assistant' : 'member-x', threadKey, scopeKey: 'room', rootTurnId: 'r1', disabledTools: [] as string[],
  })

  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-propose-test-'))
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    while (engines.length) await engines.pop()!.close().catch(() => {})
    fs.rmSync(lib, { recursive: true, force: true })
  })

  it('非交互轮中主助理 propose_agent 落 agent-proposals.json 与 room item，不进 eventQueue、不触发模型轮', async () => {
    const { engine } = makeEngine()
    const turnSpy = vi.spyOn(engine as never, 'runMainAssistantRoomTurn' as never).mockResolvedValue({} as never)
    const delegateSpy = vi.spyOn(engine as never, 'invokeMemberFromMain' as never)
    const ctx = mainCtx('nonint-room-thread')
    ;(engine as unknown as { nonInteractiveThreadIds: Set<string> }).nonInteractiveThreadIds.add(ctx.threadKey)

    const res = await (engine as unknown as { handleMcpCall: (c: unknown, n: string, a: Record<string, unknown>) => Promise<{ isError?: boolean; content: { text: string }[] }> }).handleMcpCall(ctx, 'propose_agent', {
      name: '供应链侦探', specialty: '供应链成本与交付排期跟踪', reason: '现有成员专注文本写作，缺供应链长期跟踪角色', sourceMaterialId: 'mat-777', avatarId: 'jolly',
    })
    expect(res.isError).toBeFalsy()
    const body = JSON.parse(res.content[0].text)
    expect(body.ok).toBe(true)
    expect(body.message).toContain('非阻塞')

    const store = readStore(lib)
    expect(store.proposals).toHaveLength(1)
    expect(store.proposals[0]).toMatchObject({ id: body.proposalId, name: '供应链侦探', avatarId: 'jolly', sourceMaterialId: 'mat-777', status: 'pending', roomItemId: expect.any(String) })

    const items = listRoomItems(lib)
    const cardItem = items.find(i => i.id === store.proposals[0].roomItemId)!
    expect(cardItem).toBeTruthy()
    expect(cardItem.kind).toBe('agent')
    expect(cardItem.authorId).toBe('echo-proposal')
    expect(cardItem.agentProposal).toMatchObject({ proposalId: body.proposalId, status: 'pending', name: '供应链侦探', avatarId: 'jolly' })

    await expect(engine.waitForIdleEvents()).resolves.toBeUndefined()
    expect(turnSpy).not.toHaveBeenCalled()
    expect(delegateSpy).not.toHaveBeenCalled()

    // 同一 sourceMaterialId 第二张 pending 提案被去重，不新增卡也不新增 room item
    const dup = await (engine as unknown as { handleMcpCall: (c: unknown, n: string, a: Record<string, unknown>) => Promise<{ isError?: boolean; content: { text: string }[] }> }).handleMcpCall(ctx, 'propose_agent', {
      name: '另一个供应链角色', specialty: '供应链', reason: '换名再提一次', sourceMaterialId: 'mat-777',
    })
    const dupBody = JSON.parse(dup.content[0].text)
    expect(dupBody.deduplicated).toBe(true)
    expect(dupBody.proposalId).toBe(body.proposalId)
    expect(readStore(lib).proposals).toHaveLength(1)
    expect(listRoomItems(lib)).toHaveLength(items.length)

    // member 角色硬拒绝；create_agent 在非交互轮仍拒绝；toolsForRole 隔离
    const memberRes = await (engine as unknown as { handleMcpCall: (c: unknown, n: string, a: Record<string, unknown>) => Promise<{ isError?: boolean; content: { text: string }[] }> }).handleMcpCall(mainCtx('member-thread', 'member'), 'propose_agent', { name: 'X', specialty: 'Y', reason: 'Z' })
    expect(memberRes.isError).toBe(true)
    expect(toolsForRole('member').some(t => t.name === 'propose_agent')).toBe(false)
    expect(toolsForRole('main').some(t => t.name === 'propose_agent')).toBe(true)
    expect(getTeamEchoToolDescriptors().find(t => t.name === 'propose_agent')?.risk).toBe('write-own')
    expect(ECHO_TOOL_GROUPS.find(g => g.key === 'collab')?.tools).toContain('propose_agent')

    const createRes = await (engine as unknown as { handleMcpCall: (c: unknown, n: string, a: Record<string, unknown>) => Promise<{ isError?: boolean }> }).handleMcpCall(ctx, 'create_agent', { name: '偷跑成员', specialty: '测试' })
    expect(createRes.isError).toBe(true)
    expect(listAgents(lib).some(a => a.name === '偷跑成员')).toBe(false)
  })

  it('MCP bridge 对 member 角色调用 propose_agent 返回 403，对 main 开放', async () => {
    const { engine } = makeEngine()
    const url = await engine.bridge.start()
    const post = async (token: string, name: string, args: Record<string, unknown>) => {
      const r = await fetch(`${url}/tools/call`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ name, arguments: args }) })
      return r.status
    }
    const memberTok = engine.bridge.registerSession({ role: 'member', agentId: 'm1', threadKey: 'tm1', scopeKey: 's1', rootTurnId: 'r1', disabledTools: [] }).token
    const mainTok = engine.bridge.registerSession({ role: 'main', agentId: 'main-assistant', threadKey: 'tmain', scopeKey: 'room', rootTurnId: 'r2', disabledTools: [] }).token
    expect(await post(memberTok, 'propose_agent', { name: '角色', specialty: 's', reason: 'r' })).toBe(403)
    expect(await post(mainTok, 'propose_agent', { name: '角色', specialty: 's', reason: 'r' })).toBe(200)
  })

  it('create_agent 未传 skillNames 默认挂载 parlor-notes，支持 jolly/nailong 头像', async () => {
    const { engine } = makeEngine()
    const ctx = mainCtx('interactive-thread')
    const r = await (engine as unknown as { handleMcpCall: (c: unknown, n: string, a: Record<string, unknown>) => Promise<{ isError?: boolean; content: { text: string }[] }> }).handleMcpCall(ctx, 'create_agent', { name: '默认技能成员', specialty: '查资料', avatarId: 'nailong' })
    expect(r.isError).toBeFalsy()
    const b = JSON.parse(r.content[0].text)
    expect(b.ok).toBe(true)
    const agent = listAgents(lib).find(a => a.id === b.agentId)!
    expect(agent.skillNames).toEqual(['parlor-notes'])
    expect(agent.avatarId).toBe('nailong')
  })

  it('approveAgentProposal 真实建人补私聊、幂等防重复建人、patchRoom 更新状态并异步 kickoff；reject 写 dismissedKeys 拦截再提', async () => {
    const events: { type: string; [k: string]: unknown }[] = []
    const engine = new EchoTeamEngine({ libraryPath: lib, emit: e => events.push(e as never) })
    engines.push(engine)
    const kickoffSpy = vi.spyOn(engine as never, 'runApprovedProposalKickoff' as never).mockResolvedValue(undefined as never)
    const ctx = mainCtx('nonint-approve')
    ;(engine as unknown as { nonInteractiveThreadIds: Set<string> }).nonInteractiveThreadIds.add(ctx.threadKey)

    const handle = (n: string, a: Record<string, unknown>) => (engine as unknown as { handleMcpCall: (c: unknown, n: string, a: Record<string, unknown>) => Promise<{ content: { text: string }[] }> }).handleMcpCall(ctx, n, a)

    const p1 = JSON.parse((await handle('propose_agent', { name: '财报侦探', specialty: '财报与现金流跟踪', reason: '现有成员无人读财报', sourceMaterialId: 'm-88' })).content[0].text)
    const r1 = await engine.approveAgentProposal(p1.proposalId)
    expect(r1.ok).toBe(true)
    expect(r1.agentId).toBeTruthy()
    const agentId = r1.agentId!

    const newAgent = listAgents(lib).find(a => a.id === agentId)!
    expect(newAgent.name).toBe('财报侦探')
    expect(newAgent.skillNames).toContain('parlor-notes')
    expect(events.some(e => e.type === 'thread_update' && (e.thread as { agentId?: string })?.agentId === agentId && (e.thread as { scope?: string })?.scope === 'private')).toBe(true)

    const roomItem = listRoomItems(lib).find(i => i.agentProposal?.proposalId === p1.proposalId)!
    expect(roomItem.agentProposal?.status).toBe('approved')
    expect(roomItem.agentProposal?.createdAgentId).toBe(agentId)

    const r2 = await engine.approveAgentProposal(p1.proposalId)
    expect(r2).toEqual({ ok: true, agentId })
    expect(listAgents(lib).filter(a => a.name === '财报侦探')).toHaveLength(1)
    await new Promise(r => setTimeout(r, 20))
    expect(kickoffSpy).toHaveBeenCalledTimes(1)

    // 拒绝闭环
    const p2 = JSON.parse((await handle('propose_agent', { name: '塔罗观察员', specialty: '象征解读', reason: '长期兴趣方向' })).content[0].text)
    const rej = await engine.rejectAgentProposal(p2.proposalId)
    expect(rej).toEqual({ ok: true })
    expect(readStore(lib).dismissedKeys).toContain('塔罗观察员')
    const rejRoomItem = listRoomItems(lib).find(i => i.agentProposal?.proposalId === p2.proposalId)!
    expect(rejRoomItem.agentProposal?.status).toBe('rejected')

    const again = JSON.parse((await handle('propose_agent', { name: '塔罗观察员', specialty: '象征', reason: '再提' })).content[0].text)
    expect(again.skipped).toBe(true)
    expect(again.message).toContain('不再重复提议')
    expect(readStore(lib).proposals).toHaveLength(2)

    const approveRejected = await engine.approveAgentProposal(p2.proposalId)
    expect(approveRejected.ok).toBe(false)
    expect(approveRejected.error).toContain('已被忽略')

    // 与现有成员重名拒绝提案
    const dupAgent = JSON.parse((await handle('propose_agent', { name: '主助理', specialty: '统筹', reason: '重名测试' })).content[0].text)
    expect(dupAgent.ok).toBe(false)
  })
})

describe('AgentProposalCard 与 MaterialTopicSection 组件交互', () => {
  beforeEach(() => {
    cleanup()
    vi.resetAllMocks()
    useEchoTeamStore.setState({ activeTarget: 'room', agents: [{ id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', isMain: true } as never], agentConfigPage: null })
  })
  afterEach(() => cleanup())

  const baseItem = (status: 'pending' | 'approved' | 'rejected' = 'pending', createdAgentId?: string): TeamRoomItem => ({
    id: 'room-item-1', seq: 1, createdAt: Date.now(), kind: 'agent', authorId: 'echo-proposal', authorName: '团队提案',
    text: '建议新增成员 @财报侦探：财报与现金流跟踪',
    agentProposal: {
      proposalId: 'prop-1', status, name: '财报侦探', specialty: '财报与现金流跟踪', avatarId: 'jolly',
      reason: '现有成员专注写作，缺少长期跟踪上市公司财报与现金流的角色。', sourceMaterialId: 'm-1', ...(createdAgentId ? { createdAgentId } : {}),
    },
  })

  it('pending 点击批准调 approve IPC 并变 approved，再点「去私聊」selectTarget 到新成员', async () => {
    m.approve.mockResolvedValue({ ok: true, agentId: 'agent-finance-1' })
    render(<AgentProposalCard item={baseItem('pending')} isAcademic={true} />)
    fireEvent.click(screen.getByTestId('echo-proposal-approve-prop-1'))
    expect(m.approve).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('已加入团队 @财报侦探')).toBeTruthy()
    expect(screen.getByText('已加入团队 @财报侦探').closest('[data-status]')?.getAttribute('data-status')).toBe('approved')
    fireEvent.click(screen.getByTestId('echo-proposal-open-agent-prop-1'))
    expect(useEchoTeamStore.getState().activeTarget).toBe('agent-finance-1')
  })

  it('busy 期间防连点，失败时内联 role=alert 报错且保持 pending', async () => {
    let resolveFn!: (v: unknown) => void
    m.approve.mockImplementation(() => new Promise(r => { resolveFn = r }))
    render(<AgentProposalCard item={baseItem('pending')} isAcademic={false} />)
    fireEvent.click(screen.getByTestId('echo-proposal-approve-prop-1'))
    fireEvent.click(screen.getByTestId('echo-proposal-approve-prop-1'))
    expect(m.approve).toHaveBeenCalledTimes(1)
    await act(async () => { resolveFn({ ok: false, error: '名字已被占用' }) })
    expect(await screen.findByRole('alert')).toHaveTextContent('名字已被占用')
    expect(screen.getByTestId('echo-proposal-card-prop-1').getAttribute('data-status')).toBe('pending')
  })

  it('忽略调 reject IPC 变灰态；直接渲染 rejected prop 显示忽略说明', async () => {
    m.reject.mockResolvedValue({ ok: true })
    render(<AgentProposalCard item={baseItem('pending')} isAcademic={true} />)
    fireEvent.click(screen.getByTestId('echo-proposal-dismiss-prop-1'))
    expect(m.reject).toHaveBeenCalledWith('prop-1')
    expect(await screen.findByText('已忽略，后续不再重复提议该成员方向')).toBeTruthy()
    cleanup()

    render(<AgentProposalCard item={baseItem('rejected')} isAcademic={false} />)
    expect(screen.getByTestId('echo-proposal-card-prop-1').getAttribute('data-status')).toBe('rejected')
    expect(screen.queryByTestId('echo-proposal-approve-prop-1')).toBeNull()
  })

  it('MaterialTopicSection 渲染状态胶囊、负责人、时间段、引用折叠与关联待办勾选，过滤非本素材数据并支持手动刷新', async () => {
    const card1: EchoEventCard = {
      id: 'card-1', recordingId: 'm-1', title: '录音话题整理', summary: '整理摘要', category: 'event', createdAt: '2026-12-30T10:00:00Z',
      topics: [
        { title: '年度预算拍板', startSec: 65, endSec: 130, status: 'needs_user', ownerAgentId: 'ag-b', ownerName: '预算专员', collaboratorNames: ['产品观察'], conclusions: ['先按十万元预算框算'], pending: ['是否含海外差旅'] },
        { title: '合同盖章推进', startSec: 200, status: 'in_progress', conclusions: ['法务已审完'] },
        { title: '分享书单', status: 'daily_echo', conclusions: ['《置身事内》'] },
      ],
      quoteRefs: [{ quote: '那就先按十万走', startSec: 65 }],
      ignoredSummary: '点奶茶闲聊',
    }
    const otherCard: EchoEventCard = { id: 'card-other', recordingId: 'm-2', title: '别的录音卡', summary: 'x', category: 'event', createdAt: '2026-12-30T11:00:00Z', topics: [{ title: '不该出现的话题' }] }
    m.listCards.mockResolvedValue([card1, otherCard])
    m.listTodos.mockResolvedValueOnce([
      { id: 'todo-1', text: '周五前交预算表', done: false, source_recording_id: 'm-1', created_at: '2026-12-30T10:00:00Z' },
      { id: 'todo-2', text: '别的录音待办', done: false, source_recording_id: 'm-2', created_at: '2026-12-30T10:00:00Z' },
    ])
    m.toggleTodo.mockResolvedValue([])
    m.listTodos.mockResolvedValueOnce([
      { id: 'todo-1', text: '周五前交预算表', done: true, source_recording_id: 'm-1', created_at: '2026-12-30T10:00:00Z' },
    ])

    render(<MaterialTopicSection materialId="m-1" isAcademic={true} />)
    expect(await screen.findByText('话题整理与分流')).toBeTruthy()
    await waitFor(() => expect(screen.getByText('年度预算拍板')).toBeTruthy())
    expect(screen.getByText('待你确认')).toBeTruthy()
    expect(screen.getByText('待推进')).toBeTruthy()
    expect(screen.getByText('日常沉淀')).toBeTruthy()
    expect(screen.getByText('01:05–02:10')).toBeTruthy()
    expect(screen.getByText('跟进助理：@预算专员')).toBeTruthy()
    expect(screen.getByText('先按十万元预算框算')).toBeTruthy()
    expect(screen.getByText('过滤掉的闲聊：点奶茶闲聊')).toBeTruthy()
    expect(screen.queryByText('不该出现的话题')).toBeNull()
    expect(screen.queryByText('别的录音待办')).toBeNull()

    const details = screen.getByText('逐字原话引用（1 条）').closest('details') as HTMLDetailsElement
    expect(details.open).toBe(false)
    fireEvent.click(screen.getByText('逐字原话引用（1 条）'))
    expect(details.open).toBe(true)
    expect(screen.getByText('「那就先按十万走」')).toBeTruthy()

    const checkbox = screen.getByTestId('echo-material-todo-todo-1') as HTMLInputElement
    fireEvent.click(checkbox)
    await waitFor(() => expect(m.toggleTodo).toHaveBeenCalledWith('todo-1', true))
    await waitFor(() => expect((screen.getByTestId('echo-material-todo-todo-1') as HTMLInputElement).checked).toBe(true))

    m.listCards.mockResolvedValueOnce([{ ...card1, title: '刷新后的整理卡标题' }])
    fireEvent.click(screen.getByTestId('echo-topic-section-refresh'))
    await waitFor(() => expect(screen.getByText('刷新后的整理卡标题')).toBeTruthy())
  })

  it('MaterialTopicSection 空态展示克制提示', async () => {
    m.listCards.mockResolvedValueOnce([])
    m.listTodos.mockResolvedValueOnce([])
    render(<MaterialTopicSection materialId="m-empty" isAcademic={false} />)
    expect(await screen.findByText('主助理整理后的话题卡与待办会显示在这里')).toBeTruthy()
  })
})

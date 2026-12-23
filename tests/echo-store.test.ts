import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import type { EchoSession, EchoStreamPayload } from '@shared/echo'

let streamCb: ((p: EchoStreamPayload) => void) | null = null
const echoSendTurnMock = vi.fn()
const echoGetSessionMock = vi.fn()

vi.mock('@/lib/ipc', () => ({
  ipc: {
    echoOnStream: vi.fn((cb: (p: EchoStreamPayload) => void) => { streamCb = cb; return () => {} }),
    echoOnMaterials: vi.fn(() => () => {}),
    echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: '/tmp', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
    echoListSessions: vi.fn().mockResolvedValue([]),
    echoListMaterials: vi.fn().mockResolvedValue([]),
    echoSkillsList: vi.fn().mockResolvedValue([]),
    echoToolsList: vi.fn().mockResolvedValue([]),
    echoSettingsGet: vi.fn().mockResolvedValue({ followGlobalModel: true, disabledTools: [], disabledDomains: [], disabledSkills: [] }),
    echoGetSession: (...args: unknown[]) => echoGetSessionMock(...args),
    echoCreateSession: vi.fn(),
    echoSendTurn: (...args: unknown[]) => echoSendTurnMock(...args),
    echoListSessionsAsync: undefined,
    echoPromptGet: vi.fn().mockResolvedValue({ fullSystem: '', layers: [] }),
    echoPromptPreview: vi.fn(),
    llmConfigList: vi.fn().mockResolvedValue({ configs: [], activeId: '' }),
    echoAnswerClarify: vi.fn(),
    echoCompactSession: vi.fn(),
    echoStopTurn: vi.fn(),
  },
}))

import { ipc } from '@/lib/ipc'
import { useEchoStore } from '@/store/echo'

function makeSession(id: string, text = ''): EchoSession {
  return {
    id, title: id === 'A' ? '会话 A' : '会话 B', isMain: id === 'A',
    createdAt: '2026-12-23T00:00:00Z', updatedAt: '2026-12-23T00:00:00Z',
    history: text ? [{ role: 'user', content: text }] : [],
    turns: text ? [{ id: `old-${id}`, userMessage: text, startedAt: 1, status: 'done', blocks: [{ kind: 'assistant_text', text: '旧回答' }] }] : [],
  }
}

describe('Echo 会话流 store 状态机', () => {
  beforeEach(async () => {
    useEchoStore.getState().dispose()
    vi.clearAllMocks()
    streamCb = null
    useEchoStore.setState({
      initialized: false, session: null, sessionCache: {}, activeTurnBySession: {}, streaming: false,
      queuedBySession: {}, draftsBySession: {}, compactingSessionIds: [], sessionsMeta: [], error: null, composerDraft: null, mountedMaterialId: null,
    })
    echoGetSessionMock.mockImplementation(async (id: string) => makeSession(id))
    echoSendTurnMock.mockImplementation(async (a: { turnId?: string }) => ({ turnId: a.turnId ?? 'server-turn' }))
    vi.mocked(ipc.echoListSessions).mockResolvedValue([
      { id: 'A', title: '会话 A', isMain: true, createdAt: 'x', updatedAt: 'x' },
      { id: 'B', title: '会话 B', isMain: false, createdAt: 'x', updatedAt: 'x' },
    ])
    const a = makeSession('A')
    echoGetSessionMock.mockImplementation(async (id: string) => id === 'A' ? structuredClone(a) : makeSession(id))
  })

  afterEach(() => { useEchoStore.getState().dispose() })

  async function bootWithA() {
    await useEchoStore.getState().init()
    useEchoStore.setState({ session: makeSession('A'), activeTurnBySession: {}, streaming: false })
  }

  it('发送瞬间即同步出现用户气泡（IPC 未完成也不消失），turn_start 空 userMessage 不覆盖气泡', async () => {
    await useEchoStore.getState().init()
    let releaseSend!: (v: { turnId: string }) => void
    echoSendTurnMock.mockReturnValueOnce(new Promise<{ turnId: string }>(r => { releaseSend = r }))
    const p = useEchoStore.getState().sendMessage('你好，这是第一句')
    // 不 await：sendMessage 在调用 IPC 前已经同步写入乐观气泡
    const afterSendCall = useEchoStore.getState()
    expect(afterSendCall.session?.turns.at(-1)?.userMessage).toBe('你好，这是第一句')
    expect(afterSendCall.streaming).toBe(true)
    const optimisticId = afterSendCall.session!.turns.at(-1)!.id

    streamCb?.({ type: 'turn_start', sessionId: 'A', turnId: optimisticId, turn: { id: optimisticId, userMessage: '', startedAt: Date.now(), status: 'running', blocks: [] } })
    expect(useEchoStore.getState().session?.turns).toHaveLength(1)
    expect(useEchoStore.getState().session?.turns[0].userMessage).toBe('你好，这是第一句')

    releaseSend({ turnId: optimisticId })
    await p
    streamCb?.({ type: 'turn_update', sessionId: 'A', turn: { id: optimisticId, userMessage: '你好，这是第一句', startedAt: Date.now(), status: 'running', blocks: [{ kind: 'assistant_text', text: '流式片段' }] } })
    expect(useEchoStore.getState().session?.turns[0].blocks[0]).toMatchObject({ text: '流式片段' })
    const doneSession = makeSession('A')
    doneSession.turns = [{ ...useEchoStore.getState().session!.turns[0], status: 'done' }]
    streamCb?.({ type: 'turn_done', sessionId: 'A', turnId: optimisticId, session: doneSession })
    expect(useEchoStore.getState().streaming).toBe(false)
    expect(useEchoStore.getState().session?.turns).toHaveLength(1)
  })

  it('生成中 Enter 进入排队队列；turn_done 后自动续发下一条排队消息', async () => {
    await bootWithA()
    await useEchoStore.getState().sendMessage('第一轮问题')
    expect(echoSendTurnMock).toHaveBeenCalledTimes(1)
    const firstTurnId = useEchoStore.getState().activeTurnBySession['A']
    await useEchoStore.getState().sendMessage('排队问题 2')
    expect(echoSendTurnMock).toHaveBeenCalledTimes(1) // 不静默打断旧轮
    expect(useEchoStore.getState().queuedBySession['A']).toHaveLength(1)

    const doneA = makeSession('A')
    doneA.turns = [{ id: firstTurnId, userMessage: '第一轮问题', startedAt: Date.now(), status: 'done', blocks: [{ kind: 'assistant_text', text: '第一轮答案' }] }]
    streamCb?.({ type: 'turn_done', sessionId: 'A', turnId: firstTurnId, session: doneA })
    await vi.waitFor(() => expect(echoSendTurnMock).toHaveBeenCalledTimes(2))
    expect(echoSendTurnMock.mock.calls[1][0]).toMatchObject({ sessionId: 'A', text: '排队问题 2' })
    expect(useEchoStore.getState().queuedBySession['A']).toHaveLength(0)
    expect(useEchoStore.getState().session?.turns.at(-1)?.userMessage).toBe('排队问题 2')
  })

  it('后台会话 A 的流式事件与完成事件不串改正在看的会话 B 的 streaming 状态', async () => {
    await useEchoStore.getState().init()
    // A 先开始后台轮（主进程先落盘再发 turn_start），随后用户切到 B
    const tA = { id: 'ta-1', userMessage: '后台问题', startedAt: Date.now(), status: 'running' as const, blocks: [] }
    streamCb?.({ type: 'turn_start', sessionId: 'A', turnId: 'ta-1', turn: tA })
    streamCb?.({ type: 'turn_update', sessionId: 'A', turn: { id: 'ta-1', userMessage: '后台问题', startedAt: Date.now(), status: 'running', blocks: [{ kind: 'assistant_text', text: '后台片段' }] } })
    // 模拟主进程磁盘已保存 A 的 running turn（saveSession 先于事件）
    const savedA: EchoSession = { ...makeSession('A'), turns: [{ ...tA, blocks: [{ kind: 'assistant_text', text: '后台片段' }] }] }
    echoGetSessionMock.mockImplementation(async (id: string) => id === 'A' ? savedA : makeSession(id))

    await useEchoStore.getState().selectSession('B')
    expect(useEchoStore.getState().session?.id).toBe('B')
    expect(useEchoStore.getState().session?.id).toBe('B')
    expect(useEchoStore.getState().streaming).toBe(false)
    const cachedA = useEchoStore.getState().sessionCache['A']
    expect(cachedA?.turns.at(-1)?.blocks[0]).toMatchObject({ text: '后台片段' })

    // 切回 A 时合并 live 缓存块
    await useEchoStore.getState().selectSession('A')
    expect(useEchoStore.getState().streaming).toBe(true)
    expect(useEchoStore.getState().session?.turns.at(-1)?.blocks[0]).toMatchObject({ text: '后台片段' })
  })

  it('selectSession 慢响应后返回不会覆盖用户后选中的会话', async () => {
    await useEchoStore.getState().init()
    let resolveSlow!: (s: EchoSession) => void
    echoGetSessionMock.mockImplementation((id: string) => id === 'slow'
      ? new Promise<EchoSession>(r => { resolveSlow = r })
      : Promise.resolve(makeSession('fast')))
    const pSlow = useEchoStore.getState().selectSession('slow')
    const pFast = useEchoStore.getState().selectSession('fast')
    await pFast
    expect(useEchoStore.getState().session?.id).toBe('fast')
    resolveSlow(makeSession('slow'))
    await pSlow
    expect(useEchoStore.getState().session?.id).toBe('fast')
  })

  it('answerClarify 只有后端返回 ok:true 才标记已回答，失败保持可重试', async () => {
    const s = makeSession('A')
    s.turns = [{ id: 'tc', userMessage: '整理', startedAt: 1, status: 'running', blocks: [{ kind: 'clarify', id: 'cl', callId: 'call1', question: '选哪个？', options: [{ label: '甲' }] }] }]
    useEchoStore.setState({ session: s, sessionCache: { A: s } })
    vi.mocked(ipc.echoAnswerClarify).mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true })
    expect(await useEchoStore.getState().answerClarify('call1', '甲')).toBe(false)
    expect(useEchoStore.getState().session?.turns[0].blocks[0]).not.toHaveProperty('answered')
    expect(await useEchoStore.getState().answerClarify('call1', '甲')).toBe(true)
    expect(useEchoStore.getState().session?.turns[0].blocks[0]).toMatchObject({ answered: '甲' })
  })

  it('compactSession 调用 IPC 并把压缩摘要与分隔记录同步进当前会话', async () => {
    await bootWithA()
    const s = makeSession('A')
    const compacted: EchoSession = { ...s, contextSummary: '早期摘要', history: [s.history[0]], compactions: [{ id: 'cp1', at: 'now', afterTurnIndex: 0, beforeTokens: 500, afterTokens: 120 }] }
    vi.mocked(ipc.echoCompactSession).mockResolvedValue({ ok: true, session: compacted })
    expect(await useEchoStore.getState().compactSession()).toBe(true)
    expect(useEchoStore.getState().session?.contextSummary).toBe('早期摘要')
    expect(useEchoStore.getState().compactingSessionIds).toEqual([])
  })
})

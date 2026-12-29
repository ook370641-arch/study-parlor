import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import type { EchoSkillMeta, RecordingMaterial, TeamRoomItem } from '@shared/echo'
import { EchoMaterialsPanel } from '@/components/echo/EchoMaterialsPanel'
import { EchoConfigPanel } from '@/components/echo/EchoConfigPanel'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { Echo } from '@/pages/Echo'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined),
    getState: vi.fn().mockResolvedValue({}),
    getPathForFile: vi.fn((f: File) => `/tmp/${f.name}`),
    openExternal: vi.fn(),
    echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: '/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
    echoOpenFolder: vi.fn(), echoOpenDir: vi.fn(),
    echoListMaterials: vi.fn().mockResolvedValue([]), echoPickAndIngestAudio: vi.fn(), echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(),
    echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(), echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(),
    echoDeleteMaterial: vi.fn(), echoGetTranscript: vi.fn(), echoListCards: vi.fn().mockResolvedValue([]),
    echoListTodos: vi.fn().mockResolvedValue([]), echoToggleTodo: vi.fn(),
    echoListSessions: vi.fn().mockResolvedValue([]), echoGetSession: vi.fn(), echoCreateSession: vi.fn(),
    echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(), echoSendTurn: vi.fn(), echoSetSessionMaterials: vi.fn(),
    echoStopTurn: vi.fn(), echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
    echoSkillsList: vi.fn().mockResolvedValue([]), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(),
    echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn().mockResolvedValue({ fullSystem: '', layers: [] }), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn().mockResolvedValue([]), echoSettingsGet: vi.fn().mockResolvedValue({}), echoSettingsSave: vi.fn(async p => p),
    echoBriefingSyncStatus: vi.fn().mockResolvedValue({ enabled: true, time: '08:00', running: false, lastStartedAt: null, lastSuccessAt: null, nextRunAt: null, lastResult: null }),
    echoBriefingSyncNow: vi.fn(), echoBriefingChanges: vi.fn().mockResolvedValue({ events: [], nextCursor: null, total: 0 }), echoBriefingDiff: vi.fn().mockResolvedValue({ items: [] }),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    echoLocalAsrStatus: vi.fn(), echoLocalAsrPrepare: vi.fn(), echoLlmOptions: vi.fn(), llmConfigList: vi.fn(),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true }),
    echoTeamSend: vi.fn().mockResolvedValue({ ok: true }), echoTeamStop: vi.fn().mockResolvedValue({ ok: true }),
    echoTeamApprovalRespond: vi.fn().mockResolvedValue({ ok: true }), echoAnswerClarify: vi.fn().mockResolvedValue({ ok: true }),
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {} }),
    echoTeamListArtifacts: vi.fn().mockResolvedValue([]), echoTeamReadFile: vi.fn().mockResolvedValue({ content: '' }),
    echoTeamOpenDir: vi.fn(), echoTeamModels: vi.fn().mockResolvedValue({ models: [] }),
    echoTeamUpsertAgent: vi.fn(), echoTeamDeleteAgent: vi.fn(),
    echoLocalSearch: vi.fn().mockResolvedValue({ items: [], indexedFiles: 0 }), echoMountMaterial: vi.fn(),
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

const mkMat = (id: string, title: string): RecordingMaterial => ({
  id, title, fileName: `${id}.m4a`, format: 'm4a', sizeBytes: 100, durationSec: 60,
  sourceType: 'drop', status: 'ready', provider: 'local', model: 'm', tags: [], cardIds: [], createdAt: '2026-12-26T00:00:00Z',
})

const skills: EchoSkillMeta[] = [1, 2, 3, 4].map(n => ({
  name: `skill-${n}`, title: `技能${n}`, description: `说明${n}`, type: 'task',
  tools: [], enabled: true, overridden: false, callCount: 0, content: `内容${n}`,
}))

function toolBlock(id: string) {
  return {
    kind: 'tool_group' as const, id,
    items: [{ callId: `c-${id}`, name: 'read_file', label: '读取文件', risk: 'read' as const, phase: 'done' as const, args: { path: 'notes/a.md' }, startedAt: 1, durationMs: 800 }],
  }
}

function roomItemWithBlocks(id: string, blocks: unknown[]): TeamRoomItem {
  return {
    id, seq: 1, createdAt: 1700000000000, kind: 'agent', authorId: mainAgent.id, authorName: mainAgent.name,
    text: '', status: 'running',
    childTurn: { id: `turn-${id}`, userMessage: 'hi', startedAt: 1000, status: 'running', blocks } as never,
  } as TeamRoomItem
}

function expectBefore(first: HTMLElement, second: HTMLElement) {
  expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
}

describe('Echo 第 5 轮 A5 worker A 修复', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    localStorage.clear()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
    useEchoStore.setState({
      tab: 'chat', configSubTab: 'skills', materials: [], mountedByTarget: {},
      mountedMaterialId: null, mountedMaterialTitle: '', sourceDrawer: null, skills, settings: {} as never, error: null,
    } as never)
    useEchoTeamStore.setState({
      initialized: true, agents: [mainAgent, subAgent, writerAgent], activeTarget: 'room', roomItems: [],
      privateThreads: {}, runningByKey: {}, draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: {},
      sidePanelOpen: false, sideTabsByTarget: {}, error: null,
    } as never)
    vi.mocked(ipc.echoListMaterials).mockResolvedValue([])
    vi.mocked(ipc.echoSkillsList).mockResolvedValue(skills)
  })

  afterEach(() => { cleanup() })

  it('Z1: 删除已挂载素材经 refreshMaterials 剪枝其挂载，保留其它 target 的有效挂载', async () => {
    const m1 = mkMat('m1', '待删录音')
    const m2 = mkMat('m2', '保留录音')
    useEchoStore.setState({
      materials: [m1, m2], mountedByTarget: { room: 'm1', 'agent-docs': 'm2' },
      mountedMaterialId: 'm1', mountedMaterialTitle: m1.title,
    } as never)
    useEchoTeamStore.setState({ activeTarget: 'room' } as never)
    vi.mocked(ipc.echoDeleteMaterial).mockResolvedValue({ ok: true })
    vi.mocked(ipc.echoListMaterials).mockResolvedValue([m2])

    render(<EchoMaterialsPanel />)
    fireEvent.click(screen.getByTestId('echo-material-delete-m1'))
    fireEvent.click(screen.getByTestId('echo-material-delete-confirm-m1'))

    await waitFor(() => expect(useEchoStore.getState().materials.map(m => m.id)).toEqual(['m2']))
    const st = useEchoStore.getState()
    expect(st.mountedByTarget).toEqual({ 'agent-docs': 'm2' })
    expect(st.mountedMaterialId).toBeNull()
    expect(st.mountedMaterialTitle).toBe('')
  })

  it('Z7: 前言 -> 工具轨迹 -> 最终结论按原顺序交错，轨迹容器限宽且展开撑满', () => {
    useEchoTeamStore.setState({
      roomItems: [roomItemWithBlocks('r-z7', [
        { kind: 'assistant_text', text: '模型前言' },
        toolBlock('tg-z7'),
        { kind: 'assistant_text', text: '最终结论' },
      ])],
    } as never)
    const { container } = render(<EchoTeamRoomMain />)
    const preface = screen.getByText('模型前言').closest('[data-testid="echo-agent-bubble"]') as HTMLElement
    const conclusion = screen.getByText('最终结论').closest('[data-testid="echo-agent-bubble"]') as HTMLElement
    const traces = screen.getAllByTestId('echo-tool-trace-summary')
    expect(traces).toHaveLength(1)
    expectBefore(preface, traces[0])
    expectBefore(traces[0], conclusion)
    expect(traces[0].parentElement?.className).toContain('self-start')
    expect(traces[0].parentElement?.className).toContain('w-full')
    expect(traces[0].parentElement?.className).toContain('max-w-[86%]')
    expect(traces[0].className).toContain('w-full')
    expect(traces[0].className).toContain('max-w-full')
    const toolDetails = Array.from(traces[0].querySelectorAll('details')).find(d => d.querySelector('summary')?.textContent?.includes('展开'))!
    expect(toolDetails.className.split(/\s+/)).toEqual(expect.arrayContaining(['w-fit', 'open:w-full']))
    expect(container.querySelectorAll('[data-testid="echo-agent-bubble"]')).toHaveLength(2)
  })

  it('Z7: 相邻工具块间的空白 text 不产生气泡也不拆断工具 run', () => {
    useEchoTeamStore.setState({
      roomItems: [roomItemWithBlocks('r-z7-blank', [
        { kind: 'assistant_text', text: '前言' },
        toolBlock('tg-a'),
        { kind: 'assistant_text', text: '   ' },
        toolBlock('tg-b'),
        { kind: 'assistant_text', text: '收尾' },
      ])],
    } as never)
    render(<EchoTeamRoomMain />)
    const traces = screen.getAllByTestId('echo-tool-trace-summary')
    expect(traces).toHaveLength(1)
    const bubbles = screen.getAllByTestId('echo-agent-bubble')
    expect(bubbles).toHaveLength(2)
    expectBefore(bubbles[0], traces[0])
    expectBefore(traces[0], bubbles[1])
  })

  it('Z2/Z17: 输入 @查询 过滤成员并插入提及、恢复焦点光标且不重复 toggle chip；textbox 不挂 activedescendant', () => {
    useEchoTeamStore.setState({ mentionsByTarget: { room: ['agent-docs'] } } as never)
    render(<EchoTeamRoomMain />)
    const input = screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement
    expect(input).not.toHaveAttribute('aria-activedescendant')

    fireEvent.change(input, { target: { value: '请 @文献', selectionStart: 5 } })
    const menu = screen.getByTestId('echo-team-mention-menu')
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(1)
    expect(within(menu).getByText('@资料专家')).toBeTruthy()
    expect(input).not.toHaveAttribute('aria-activedescendant')

    fireEvent.keyDown(input, { key: 'Enter' })
    expect(useEchoTeamStore.getState().draftsByTarget.room).toBe('请 @资料专家 ')
    expect(useEchoTeamStore.getState().mentionsByTarget.room).toEqual(['agent-docs'])
    expect(screen.queryByTestId('echo-team-mention-menu')).toBeNull()
    expect(document.activeElement).toBe(input)
    expect(input.selectionStart).toBe('请 @资料专家 '.length)
    expect(input.selectionEnd).toBe('请 @资料专家 '.length)
    expect(ipc.echoTeamSend).not.toHaveBeenCalled()
  })

  it('Z2: @ 无匹配成员时显示普通提示，键盘 Enter/ArrowDown 不误选不发送；点外部与 @ 按钮重置过滤', () => {
    render(<EchoTeamRoomMain />)
    const input = screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: '@完全不存在的成员xyz', selectionStart: 12 } })
    let menu = screen.getByTestId('echo-team-mention-menu')
    expect(within(menu).queryAllByRole('menuitem')).toHaveLength(0)
    expect(menu.textContent).toContain('无匹配成员')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.getByTestId('echo-team-mention-menu')).toBeTruthy()
    expect(useEchoTeamStore.getState().draftsByTarget.room).toBe('@完全不存在的成员xyz')
    expect(ipc.echoTeamSend).not.toHaveBeenCalled()

    fireEvent.pointerDown(document.body)
    expect(screen.queryByTestId('echo-team-mention-menu')).toBeNull()

    fireEvent.click(screen.getByTestId('echo-team-mount-material-btn'))
    fireEvent.click(screen.getByTestId('echo-composer-plus-mention-entry'))
    menu = screen.getByTestId('echo-team-mention-menu')
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(3)
    fireEvent.click(screen.getByTestId(`echo-team-mention-pick-${subAgent.id}`))
    expect(useEchoTeamStore.getState().draftsByTarget.room).toBe('@完全不存在的成员xyz')
    expect(useEchoTeamStore.getState().mentionsByTarget.room).toEqual([subAgent.id])
  })

  it('Z2: 私聊目标下输入 @ 不弹成员菜单，Esc 关闭打字触发的菜单', () => {
    useEchoTeamStore.setState({ activeTarget: 'agent-docs' } as never)
    const { rerender } = render(<EchoTeamRoomMain />)
    let input = screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: '@资料' } })
    expect(screen.queryByTestId('echo-team-mention-menu')).toBeNull()

    act(() => { useEchoTeamStore.getState().selectTarget('room') })
    rerender(<EchoTeamRoomMain />)
    input = screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: '@资料' } })
    expect(screen.getByTestId('echo-team-mention-menu')).toBeTruthy()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByTestId('echo-team-mention-menu')).toBeNull()
  })

  it('Z10: 成员弹层主助理与普通成员统一为带成员名的「设置」按钮，无私聊/编辑分按钮', () => {
    render(<EchoTeamRoomMain />)
    fireEvent.click(screen.getByTestId('echo-room-member-cluster'))
    const popover = screen.getByTestId('echo-room-member-popover')
    expect(within(popover).getByRole('button', { name: `设置 ${mainAgent.name}` }).getAttribute('aria-label')).toBe(`设置 ${mainAgent.name}`)
    expect(within(popover).getByRole('button', { name: `设置 ${subAgent.name}` }).getAttribute('aria-label')).toBe(`设置 ${subAgent.name}`)
    expect(within(popover).queryByRole('button', { name: `私聊 ${subAgent.name}` })).toBeNull()
    expect(within(popover).queryByRole('button', { name: `编辑 ${subAgent.name}` })).toBeNull()
  })

  it('Z13: 24 小时同步周期与开关有可访问名称', () => {
    useEchoStore.setState({ configSubTab: 'context' } as never)
    render(<EchoConfigPanel />)
    expect(screen.getByTestId('echo-briefing-sync-interval')).toHaveTextContent('每 24 小时')
    expect(screen.getByRole('switch', { name: '24 小时轮询变更摘要' })).toBe(screen.getByTestId('echo-briefing-sync-switch'))
  })

  it('Z14: 技能卡方向键按网格列数步进（jsdom 回退 2 列）并保持横向 ±1', () => {
    render(<EchoConfigPanel />)
    const card = (n: number) => screen.getByTestId(`echo-skill-card-skill-${n}`)
    card(1).focus()
    fireEvent.keyDown(card(1), { key: 'ArrowDown' })
    expect(card(3)).toHaveAttribute('aria-pressed', 'true')
    expect(document.activeElement).toBe(card(3))

    fireEvent.keyDown(card(3), { key: 'ArrowRight' })
    expect(card(4)).toHaveAttribute('aria-pressed', 'true')
    expect(document.activeElement).toBe(card(4))

    fireEvent.keyDown(card(4), { key: 'ArrowLeft' })
    expect(card(3)).toHaveAttribute('aria-pressed', 'true')

    fireEvent.keyDown(card(3), { key: 'ArrowUp' })
    expect(card(1)).toHaveAttribute('aria-pressed', 'true')
    expect(document.activeElement).toBe(card(1))
  })

  it('Z16: 来源抽屉在学术与报纸主题下使用各自高对比配色', () => {
    const { unmount } = render(<Echo />)
    act(() => {
      useEchoStore.setState({ sourceDrawer: { title: '访谈原文', text: '普通行\n高亮行', highlightIndex: 1 } } as never)
    })
    let drawer = screen.getByTestId('echo-source-drawer')
    expect(drawer.className).toContain('bg-[#211913]')
    expect(drawer.className).toContain('text-[#f3e7d3]')
    expect(screen.getByTestId('echo-source-close').className).toContain('focus-visible:ring-2')
    const academicNormal = drawer.querySelector('[data-echo-source-hl="0"]') as HTMLElement
    const academicHl = drawer.querySelector('[data-echo-source-hl="1"]') as HTMLElement
    expect(academicNormal.className).toContain('text-[#f3e7d3]/90')
    expect(academicHl.className).toContain('bg-[#c96445]/25')
    expect(academicHl.className).toContain('text-[#ffd9c7]')
    unmount()

    act(() => { useStore.setState({ briefingTheme: 'newspaper' } as never) })
    render(<Echo />)
    act(() => {
      useEchoStore.setState({ sourceDrawer: { title: '访谈原文', text: '普通行\n高亮行', highlightIndex: 1 } } as never)
    })
    drawer = screen.getByTestId('echo-source-drawer')
    expect(drawer.className).toContain('bg-white')
    expect(drawer.className).toContain('text-[#262421]')
    expect((drawer.querySelector('[data-echo-source-hl="0"]') as HTMLElement).className).toContain('text-[#4b4741]')
    expect((drawer.querySelector('[data-echo-source-hl="1"]') as HTMLElement).className).toContain('bg-[#fbece5]')
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import type { EchoTurn, RecordingMaterial, TeamRoomItem } from '@shared/echo'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { ToolTraceSummary } from '@/components/echo/team/TraceBlocksView'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined),
    getState: vi.fn().mockResolvedValue({}),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true }),
    echoTeamSend: vi.fn().mockResolvedValue({ ok: true }), echoTeamStop: vi.fn().mockResolvedValue({ ok: true }),
    echoTeamApprovalRespond: vi.fn().mockResolvedValue({ ok: true }), echoAnswerClarify: vi.fn().mockResolvedValue({ ok: true }),
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {} }),
    echoTeamListArtifacts: vi.fn().mockResolvedValue([]), echoTeamReadFile: vi.fn().mockResolvedValue({ content: '' }),
    echoTeamOpenDir: vi.fn(), echoTeamModels: vi.fn().mockResolvedValue({ models: [] }),
    echoMountMaterial: vi.fn(), echoPickAndIngestAudio: vi.fn().mockResolvedValue({ materialIds: [] }),
    echoListMaterials: vi.fn().mockResolvedValue([]),
  },
}))

const mainAgent = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex',
  model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1',
}
const libAgent = {
  id: 'agent-lib', name: '资料专家', avatarId: 'yier', specialty: '文献检索', isMain: false, harness: 'codex',
  model: null, reasoningEffort: null, soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1',
}
const writerAgent = { ...libAgent, id: 'agent-write', name: '写作伙伴', specialty: '长文润色' }
const originalSend = useEchoTeamStore.getState().send

const mkMat = (id: string, durationSec: number): RecordingMaterial => ({
  id, title: '周三录音', fileName: `${id}.m4a`, format: 'm4a', sizeBytes: 100, durationSec,
  sourceType: 'drop', status: 'ready', provider: 'local', model: 'm', tags: [], cardIds: [], createdAt: '2026-12-26T00:00:00Z',
})

const traceTurn: EchoTurn = {
  id: 'turn-r7', userMessage: '查资料', startedAt: 1, durationMs: 3800, status: 'done',
  blocks: [
    { kind: 'reasoning', text: '先梳理检索线索' },
    { kind: 'tool_group', id: 'tg-r7', items: [{ callId: 'c-r7', name: 'read_file', label: '读取文件', risk: 'read', phase: 'done', args: { path: 'notes/a.md' }, startedAt: 1, durationMs: 1200, modelText: 'RAW_OUTPUT' }] },
  ],
}

function agentItemWithBlocks(id: string, blocks: EchoTurn['blocks']): TeamRoomItem {
  return {
    id, seq: 1, createdAt: 1700000000000, kind: 'agent', authorId: mainAgent.id, authorName: mainAgent.name,
    text: '', status: 'running',
    childTurn: { id: `turn-${id}`, userMessage: 'hi', startedAt: 1, durationMs: 1000, status: 'running', blocks } as EchoTurn,
  } as TeamRoomItem
}

describe('Echo 第 7 轮 A7 worker A（A1/A9/A13/A16）', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    localStorage.clear()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
    useEchoStore.setState({
      tab: 'chat', materials: [], mountedByTarget: {}, mountedMaterialId: null, mountedMaterialTitle: '', error: null,
    } as never)
    useEchoTeamStore.setState({
      initialized: true, agents: [mainAgent, libAgent, writerAgent], activeTarget: 'room', roomItems: [],
      privateThreads: {}, runningByKey: {}, draftsByTarget: {}, mentionsByTarget: {}, quotedRefsByTarget: {},
      sidePanelOpen: false, sideTabsByTarget: {}, error: null, send: originalSend,
    } as never)
  })

  afterEach(() => { cleanup() })

  it('A1: 仅 @ chip 或仅引用也可发送，按钮高亮与守卫一致，忙碌守卫仍保留', async () => {
    const sendSpy = vi.fn(async () => true)
    useEchoTeamStore.setState({
      mentionsByTarget: { room: ['agent-lib'] }, draftsByTarget: { room: '' }, send: sendSpy,
    } as never)
    render(<EchoTeamRoomMain />)
    const btn = screen.getByTestId('echo-team-send') as HTMLButtonElement
    expect(btn.disabled).toBe(false)
    expect(btn.className).toMatch(/bg-\[#(F3E7D3|2D261F)\]/)
    fireEvent.click(btn)
    await waitFor(() => expect(sendSpy).toHaveBeenCalledTimes(1))

    useEchoTeamStore.setState({ mentionsByTarget: {}, quotedRefsByTarget: { room: ['引用内容'] } } as never)
    await waitFor(() => expect(btn.disabled).toBe(false))
    fireEvent.click(btn)
    await waitFor(() => expect(sendSpy).toHaveBeenCalledTimes(2))

    useEchoTeamStore.setState({ runningByKey: { room: true } } as never)
    await waitFor(() => expect(screen.getByTestId('echo-team-stop')).toBeTruthy())
    fireEvent.keyDown(screen.getByTestId('echo-team-composer-input'), { key: 'Enter' })
    await waitFor(() => expect(screen.getByTestId('echo-send-busy-hint')).toBeTruthy())
    expect(sendSpy).toHaveBeenCalledTimes(2)
  })

  it('A1: + 子页多选点「完成」后焦点回 textarea 文末；打字选人保留文本与 chip', async () => {
    render(<EchoTeamRoomMain />)
    const input = screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement
    fireEvent.click(screen.getByTestId('echo-team-mount-material-btn'))
    fireEvent.click(screen.getByTestId('echo-composer-plus-mention-entry'))
    fireEvent.click(screen.getByTestId('echo-team-mention-pick-agent-lib'))
    expect(useEchoTeamStore.getState().mentionsByTarget.room).toEqual(['agent-lib'])
    expect(screen.getByTestId('echo-team-plus-menu')).toBeTruthy()
    fireEvent.click(screen.getByTestId('echo-composer-plus-done'))
    await waitFor(() => expect(document.activeElement).toBe(input))
    expect(input.selectionStart).toBe(input.value.length)
    expect(input.selectionEnd).toBe(input.value.length)

    fireEvent.change(input, { target: { value: '请 @写作', selectionStart: 5 } })
    fireEvent.click(screen.getByTestId('echo-team-mention-pick-agent-write'))
    expect(useEchoTeamStore.getState().draftsByTarget.room).toBe('请 @写作伙伴 ')
    expect(screen.getByTestId('echo-composer-mention-chip-agent-write')).toBeTruthy()
    expect(document.activeElement).toBe(input)
  })

  it('A1: chip × 移除 chip 与首个同名 @ 文本并清理双空格，焦点回 textarea', async () => {
    useEchoTeamStore.setState({
      mentionsByTarget: { room: ['agent-lib'] }, draftsByTarget: { room: '问 @资料专家 和 @资料专家' },
    } as never)
    render(<EchoTeamRoomMain />)
    fireEvent.click(screen.getByRole('button', { name: '移除 @资料专家' }))
    expect(screen.queryByTestId('echo-composer-mention-chip-agent-lib')).toBeNull()
    expect(useEchoTeamStore.getState().draftsByTarget.room).toBe('问 和 @资料专家')
    const input = screen.getByTestId('echo-team-composer-input') as HTMLTextAreaElement
    await waitFor(() => expect(document.activeElement).toBe(input))
  })

  it('A9: + 菜单同名素材按时长副标签区分，挂载 chip title 含时长', () => {
    useEchoStore.setState({
      materials: [mkMat('m-a', 65), mkMat('m-b', 185)],
      mountedByTarget: { room: 'm-a' }, mountedMaterialId: 'm-a', mountedMaterialTitle: '周三录音',
    } as never)
    render(<EchoTeamRoomMain />)
    fireEvent.click(screen.getByTestId('echo-team-mount-material-btn'))
    fireEvent.click(screen.getByTestId('echo-composer-plus-material-entry'))
    const a = screen.getByTestId('echo-team-material-mount-m-a')
    const b = screen.getByTestId('echo-team-material-mount-m-b')
    expect(a.textContent).toContain('挂载转写：周三录音')
    expect(a.textContent).toContain('1分05秒')
    expect(b.textContent).toContain('3分05秒')
    expect(a.textContent).not.toBe(b.textContent)
    expect(screen.getAllByRole('menuitem', { name: /挂载转写：周三录音/ }).length).toBeGreaterThanOrEqual(2)
    expect(screen.getByTestId('echo-mounted-line').getAttribute('title')).toContain('1分05秒')
  })

  it('A13: trace 外层 wrapper 与根节点撑满 max-w 容器，单条 details 收起 w-fit、open:w-full', () => {
    useEchoTeamStore.setState({
      roomItems: [agentItemWithBlocks('r-trace-r7', traceTurn.blocks)],
    } as never)
    render(<EchoTeamRoomMain />)
    for (const trace of screen.getAllByTestId('echo-tool-trace-summary')) {
      expect(trace.parentElement?.className.split(/\s+/)).toEqual(expect.arrayContaining(['self-start', 'w-full', 'max-w-[86%]']))
      expect(trace.parentElement?.className.split(/\s+/)).not.toContain('w-fit')
      expect(trace.className.split(/\s+/)).toEqual(expect.arrayContaining(['w-full', 'max-w-full']))
      expect(trace.className.split(/\s+/)).not.toContain('w-fit')
    }
    cleanup()
    render(<ToolTraceSummary turn={traceTurn} dark={true} />)
    const root = screen.getByTestId('echo-tool-trace-summary')
    expect(root.className.split(/\s+/)).toContain('w-full')
    expect(root.className.split(/\s+/)).not.toContain('w-fit')
    const traceDetails = root.querySelector(':scope > details') as HTMLDetailsElement
    expect(traceDetails).toBeTruthy()
    expect(root.querySelectorAll(':scope > details')).toHaveLength(1)
    expect(traceDetails.className.split(/\s+/)).toEqual(expect.arrayContaining(['w-fit', 'open:w-full']))
    expect(traceDetails.open).toBe(false)
    fireEvent.click(traceDetails.querySelector('summary')!)
    expect(traceDetails.open).toBe(true)
    const innerDetails = screen.getByText('原始参数与输出').closest('details')!
    expect(innerDetails.className.split(/\s+/)).not.toContain('w-fit')
  })

  it('A16: 成员叠放头像 36px 清晰放大、重叠 6px、chevron 间距 ml-1.5', () => {
    render(<EchoTeamRoomMain />)
    const cluster = screen.getByTestId('echo-room-member-cluster')
    const avatars = Array.from(cluster.children).filter(el => el.tagName === 'SPAN' && el.classList.contains('relative'))
    expect(avatars.length).toBeGreaterThan(1)
    expect((avatars[0] as HTMLElement).style.marginLeft).toBe('0px')
    expect((avatars[1] as HTMLElement).style.marginLeft).toBe('-6px')
    expect((avatars[0].querySelector('img') as HTMLImageElement).getAttribute('width')).toBe('36')
    const chevron = Array.from(cluster.children).find(el => el.tagName.toLowerCase() === 'svg')
    expect(chevron?.classList.contains('ml-1.5')).toBe(true)
  })
})

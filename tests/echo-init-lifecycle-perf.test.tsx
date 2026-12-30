import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, act, cleanup, waitFor } from '@testing-library/react'
import type { EchoSession } from '@shared/echo'

const calls: string[] = []
let releaseMaterials!: (v: unknown[]) => void
const teamUnsubSpy = vi.fn()
const echoTeamSnapshotMock = vi.fn(async () => ({
  agents: [{ id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' }],
  roomItems: [{ id: 'keep-1', seq: 1, createdAt: 1000, kind: 'user', text: '保留的主群聊历史' }],
  privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp',
}))

vi.mock('@/lib/ipc', () => {
  const mkSession = (): EchoSession => ({ id: 'echo-main', title: '主对话', isMain: true, createdAt: '2026-01-01', updatedAt: '2026-01-01', history: [], turns: [], materialIds: [] })
  const explicit: Record<string, unknown> = {
    echoOnStream: vi.fn(() => () => {}),
    echoOnMaterials: vi.fn(() => () => {}),
    echoOnTeamEvent: vi.fn(() => teamUnsubSpy),
    echoWorkspaceInfo: vi.fn(async () => { calls.push('workspace'); return {} }),
    echoListSessions: vi.fn(async () => { calls.push('sessions'); return [{ id: 'echo-main', title: '主对话', isMain: true, createdAt: '1', updatedAt: '1' }] }),
    echoListMaterials: vi.fn(() => { calls.push('materials'); return new Promise(r => { releaseMaterials = r }) }),
    echoSkillsList: vi.fn(async () => { calls.push('skills'); return [] }),
    echoToolsList: vi.fn(async () => { calls.push('tools'); return [] }),
    echoSettingsGet: vi.fn(async () => { calls.push('settings'); return { followGlobalModel: true, disabledTools: [], disabledDomains: [], disabledSkills: [] } }),
    echoGetSession: vi.fn(async () => { calls.push('getSession'); return mkSession() }),
    echoPromptGet: vi.fn(async () => { calls.push('promptGet'); return { fullSystem: '', layers: [] } }),
    llmConfigList: vi.fn(async () => { calls.push('llmConfigList'); return { configs: [], activeId: '' } }),
    echoListCards: vi.fn(async () => []),
    echoListTodos: vi.fn(async () => []),
    echoBriefingEntrySync: vi.fn(async () => ({ ran: false })),
    echoTeamSnapshot: (...args: unknown[]) => echoTeamSnapshotMock(...(args as [])),
    echoTeamCodexStatus: vi.fn(async () => ({ installed: true, codexHome: '/tmp', authPresent: true })),
  }
  return {
    ipc: new Proxy(explicit, {
      get(t, k: string) {
        if (k in t) return t[k]
        if (k.startsWith('on')) return () => () => {}
        const fn = () => Promise.resolve({})
        t[k] = fn
        return fn
      },
    }),
  }
})

import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { useStore } from '@/store'
import { Echo } from '@/pages/Echo'

describe('Echo 初始化并行度与跨页挂载生命周期', () => {
  beforeEach(() => {
    cleanup()
    calls.length = 0
    teamUnsubSpy.mockClear()
    echoTeamSnapshotMock.mockClear()
    useEchoStore.getState().dispose()
    useEchoTeamStore.getState().dispose()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo' } as never)
    useEchoTeamStore.setState({ sidePanelOpen: false } as never)
  })
  afterEach(() => {
    cleanup()
    useEchoStore.getState().dispose()
    useEchoTeamStore.getState().dispose()
  })

  it('会话元数据与 promptBundle 不被慢速 echoListMaterials 阻塞：先并行发出 getSession/promptGet', async () => {
    const p = useEchoStore.getState().init()
    await new Promise(r => setTimeout(r, 20))
    const early = [...calls]
    releaseMaterials([])
    await p
    expect(early).toContain('getSession')
    expect(early).toContain('promptGet')
    expect(useEchoStore.getState().session?.id).toBe('echo-main')
  })

  it('Echo 离开不销毁 store 订阅与 initialized 状态，重进首帧直接复用已有 roomItems 且不重复拉 snapshot', async () => {
    const { unmount } = render(<Echo />)
    await waitFor(() => expect(screen.queryByTestId('echo-team-room-main')).toBeTruthy())
    // 让首轮 echoListMaterials 等全部 init IPC 收尾，避免跨用例 pending
    releaseMaterials?.([])
    await act(async () => { await new Promise(r => setTimeout(r, 20)) })
    const callsAfterFirstMount = echoTeamSnapshotMock.mock.calls.length

    unmount()
    expect(useEchoTeamStore.getState().initialized).toBe(true)
    expect(useEchoStore.getState().initialized).toBe(true)
    expect(teamUnsubSpy).not.toHaveBeenCalled()

    render(<Echo />)
    expect(screen.getByTestId('echo-room-item-keep-1')).toBeTruthy()
    await act(async () => { await new Promise(r => setTimeout(r, 30)) })
    expect(echoTeamSnapshotMock.mock.calls.length).toBe(callsAfterFirstMount)
  })
})

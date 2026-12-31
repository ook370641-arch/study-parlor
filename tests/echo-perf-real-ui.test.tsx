import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, cleanup, act, waitFor } from '@testing-library/react'

let snapshotImpl: () => Promise<unknown> = async () => snapshotFixture()
const echoTeamSnapshotMock = vi.fn((..._a: unknown[]) => snapshotImpl())
const teamSubSpy = vi.fn(() => () => {})

function snapshotFixture() {
  return {
    agents: [{ id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' }],
    roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {},
  }
}

vi.mock('@/lib/ipc', () => ({
  ipc: new Proxy({
    echoOnTeamEvent: (...a: unknown[]) => { teamSubSpy(...a); return () => {} },
    echoTeamSnapshot: (...a: unknown[]) => echoTeamSnapshotMock(...a),
    echoBriefingEntrySync: vi.fn(async () => ({ ran: false })),
    echoOnStream: vi.fn(() => () => {}),
    echoOnMaterials: vi.fn(() => () => {}),
    echoListSessions: vi.fn(async () => []),
    echoListMaterials: vi.fn(async () => []),
    echoSettingsGet: vi.fn(async () => ({})),
    echoWorkspaceInfo: vi.fn(async () => ({})),
    echoSkillsList: vi.fn(async () => []),
    echoToolsList: vi.fn(async () => []),
  } as Record<string, unknown>, {
    get(t, k: string) {
      if (k in t) return t[k]
      const fn = vi.fn(async () => ({}))
      t[k] = fn
      return fn
    },
  }),
}))

// Replace lazy-loaded leaves with observable sentinels to verify mount conditions.
vi.mock('@/components/echo/team/AgentEditorModal', () => ({ AgentEditorModal: () => <div data-testid="lazy-agent-editor" /> }))
vi.mock('@/components/echo/EchoOnboardingModal', () => ({ EchoOnboardingModal: () => <div data-testid="lazy-onboarding" /> }))
vi.mock('@/components/echo/team/EchoAgentConfigPage', () => ({ EchoAgentConfigPage: () => <div data-testid="lazy-agent-config-page" /> }))
vi.mock('@/components/echo/EchoConfigPanel', () => ({ EchoConfigPanel: () => <div data-testid="lazy-echo-config" /> }))
vi.mock('@/pages/Settings', () => ({ Settings: () => <div data-testid="lazy-settings" /> }))
vi.mock('@/components/settings/SettingsNav', () => ({ SettingsNav: () => <div data-testid="lazy-settings-nav" /> }))
vi.mock('@/components/echo/team/EchoSidePanel', () => ({ EchoSidePanel: () => <div data-testid="lazy-side-panel" /> }))
vi.mock('@/components/echo/team/EchoTeamRoomMain', () => ({
  EchoTeamRoomMain: () => <div data-testid="room-main-sentinel"><textarea data-testid="echo-team-composer-input" /></div>,
}))
vi.mock('@/components/echo/team/EchoTeamSidebar', () => ({ EchoTeamSidebar: () => <div data-testid="echo-team-sidebar" /> }))

import { Echo, shouldMountEchoOnboarding } from '@/pages/Echo'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { useStore } from '@/store'
import { preloadEchoAnchorAvatars, ECHO_ANCHOR_IMAGE_URLS } from '@/lib/echo-avatar-preload'

describe('echo-team 快照失败不毒化 initialized 且可重试', () => {
  beforeEach(() => {
    useEchoTeamStore.getState().dispose()
    echoTeamSnapshotMock.mockClear()
    teamSubSpy.mockClear()
  })
  afterEach(() => { useEchoTeamStore.getState().dispose() })

  it('首次 snapshot reject 保持 initialized=false，重进 init 重新拉取成功且不重复订阅', async () => {
    snapshotImpl = async () => { throw new Error('snapshot ipc boom') }
    await useEchoTeamStore.getState().init()
    expect(useEchoTeamStore.getState().initialized).toBe(false)
    expect(useEchoTeamStore.getState().error).toContain('snapshot ipc boom')

    snapshotImpl = async () => snapshotFixture()
    await useEchoTeamStore.getState().init()
    expect(useEchoTeamStore.getState().initialized).toBe(true)
    expect(useEchoTeamStore.getState().agents).toHaveLength(1)
    expect(echoTeamSnapshotMock).toHaveBeenCalledTimes(2)
    expect(teamSubSpy).toHaveBeenCalledTimes(1)
  })
})

describe('Echo 按需懒加载挂载条件与头像预热', () => {
  let lsData: Map<string, string>
  beforeEach(() => {
    cleanup()
    lsData = new Map([['studyparlor.echo.onboarding.v1', '1']])
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => lsData.get(k) ?? null,
      setItem: (k: string, v: string) => { lsData.set(k, String(v)) },
      removeItem: (k: string) => { lsData.delete(k) },
    })
    useStore.setState({ currentPage: 'echo', briefingTheme: 'academic', settingsReturnTo: null } as never)
    useEchoTeamStore.getState().dispose()
    useEchoTeamStore.setState({ initialized: true, editorOpen: null, agentConfigPage: null, sidePanelOpen: false } as never)
    useEchoStore.setState({ tab: 'chat', onboardingOpen: false, sourceDrawer: null } as never)
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('首屏不挂载任何懒弹窗/设置/配置页/右侧栏，只渲染主聊天壳', async () => {
    render(<Echo />)
    expect(await screen.findByTestId('room-main-sentinel')).toBeTruthy()
    expect(screen.queryByTestId('lazy-agent-editor')).toBeNull()
    expect(screen.queryByTestId('lazy-onboarding')).toBeNull()
    expect(screen.queryByTestId('lazy-agent-config-page')).toBeNull()
    expect(screen.queryByTestId('lazy-echo-config')).toBeNull()
    expect(screen.queryByTestId('lazy-settings')).toBeNull()
    expect(screen.queryByTestId('lazy-settings-nav')).toBeNull()
    expect(screen.queryByTestId('lazy-side-panel')).toBeNull()
  })

  it('editorOpen、config tab、agentConfigPage、settings、sidePanelOpen 各自只打开对应懒模块', async () => {
    const { rerender } = render(<Echo />)
    await screen.findByTestId('room-main-sentinel')

    act(() => { useEchoTeamStore.setState({ editorOpen: { agent: null } as never }) })
    expect(await screen.findByTestId('lazy-agent-editor')).toBeTruthy()
    act(() => { useEchoTeamStore.setState({ editorOpen: null }) })

    act(() => { useEchoStore.setState({ tab: 'config' }) })
    expect(await screen.findByTestId('lazy-echo-config')).toBeTruthy()
    expect(screen.queryByTestId('room-main-sentinel')).toBeNull()
    act(() => { useEchoStore.setState({ tab: 'chat' }) })

    act(() => { useEchoTeamStore.setState({ agentConfigPage: { agentId: 'main-assistant', returnTarget: 'room' } }) })
    expect(await screen.findByTestId('lazy-agent-config-page')).toBeTruthy()
    act(() => { useEchoTeamStore.setState({ agentConfigPage: null }) })

    act(() => { useStore.setState({ currentPage: 'settings', settingsReturnTo: 'echo' } as never) })
    expect(await screen.findByTestId('lazy-settings')).toBeTruthy()
    expect(await screen.findByTestId('lazy-settings-nav')).toBeTruthy()
    act(() => { useStore.setState({ currentPage: 'echo', settingsReturnTo: null } as never) })

    act(() => { useEchoTeamStore.setState({ sidePanelOpen: true }) })
    rerender(<Echo />)
    // sidePanelOpen 在普通聊天态由 EchoTeamRoomMain 挂载；配置态由 Echo 挂载
    act(() => { useEchoStore.setState({ tab: 'config' }) })
    expect(await screen.findByTestId('lazy-side-panel')).toBeTruthy()
  })

  it('新手引导判定：已看标记不预挂载，未看且 teamReady 或 onboardingOpen 时挂载，editorOpen 时不抢弹', () => {
    const store = { getItem: () => '1' }
    expect(shouldMountEchoOnboarding({ editorOpen: false, onboardingOpen: false, teamReady: true, storage: store })).toBe(false)
    expect(shouldMountEchoOnboarding({ editorOpen: false, onboardingOpen: true, teamReady: true, storage: store })).toBe(true)
    const fresh = { getItem: () => null }
    expect(shouldMountEchoOnboarding({ editorOpen: false, onboardingOpen: false, teamReady: false, storage: fresh })).toBe(false)
    expect(shouldMountEchoOnboarding({ editorOpen: false, onboardingOpen: false, teamReady: true, storage: fresh })).toBe(true)
    expect(shouldMountEchoOnboarding({ editorOpen: true, onboardingOpen: true, teamReady: true, storage: fresh })).toBe(false)

    // 未看标记进入 Echo 时确实会懒挂载引导（不因为 lazy 永远不弹）
    lsData.delete('studyparlor.echo.onboarding.v1')
    render(<Echo />)
    return waitFor(() => expect(screen.getByTestId('lazy-onboarding')).toBeTruthy())
  })

  it('头像预热覆盖主助理 dengdeng 与成员 yier 等静态 anchor 图并调用 Image.decode', async () => {
    const made: Array<{ src: string; decode: () => Promise<void> }> = []
    class FakeImage {
      src = ''
      decode = vi.fn(async () => {})
      constructor() { made.push(this) }
    }
    vi.stubGlobal('Image', FakeImage)
    try {
      await preloadEchoAnchorAvatars()
      expect(ECHO_ANCHOR_IMAGE_URLS.some(u => u.includes('yier_anchor.webp'))).toBe(true)
      expect(made.some(i => i.src.includes('dengdeng_anchor.webp'))).toBe(true)
      expect(made.length).toBe(ECHO_ANCHOR_IMAGE_URLS.length)
      expect(made.every(i => i.decode.mock.calls.length === 1)).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

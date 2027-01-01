import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const ipcMocks = vi.hoisted(() => ({
  echoStartDemo: vi.fn(),
  echoStopDemo: vi.fn(),
  getState: vi.fn(),
  echoTeamStop: vi.fn(),
  echoStopTurn: vi.fn(),
  echoOnTeamEvent: vi.fn(() => () => {}),
  echoOnStream: vi.fn(() => () => {}),
  echoOnMaterials: vi.fn(() => () => {}),
  patchState: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/ipc', () => ({ ipc: ipcMocks }))
vi.mock('@/lib/page-preload', () => ({
  preloadBriefingPage: vi.fn(() => Promise.resolve()),
  preloadEchoPage: vi.fn(() => Promise.resolve()),
}))

import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import {
  ECHO_DEMO_STORAGE_KEYS,
  resetEchoSessionState,
  isEchoTopLevelView,
  isEchoDemoSessionActive,
  getEchoSessionEpoch,
  startEchoDemoFlow,
  exitEchoDemoFlow,
  enterFormalEchoFromCover,
} from '@/lib/echo-demo-session'
import { Cover } from '@/pages/Cover'

const makeMemStorage = () => {
  const m = new Map<string, string>()
  return {
    get length() { return m.size },
    key: (i: number) => Array.from(m.keys())[i] ?? null,
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
    removeItem: (k: string) => { m.delete(k) },
    clear: () => { m.clear() },
  }
}

let localMem: ReturnType<typeof makeMemStorage>
let sessionMem: ReturnType<typeof makeMemStorage>

beforeEach(() => {
  cleanup()
  localMem = makeMemStorage()
  sessionMem = makeMemStorage()
  Object.defineProperty(window, 'localStorage', { configurable: true, value: localMem })
  Object.defineProperty(window, 'sessionStorage', { configurable: true, value: sessionMem })

  vi.clearAllMocks()
  ipcMocks.echoStartDemo.mockResolvedValue({ ok: true, started: true })
  ipcMocks.echoStopDemo.mockResolvedValue({ ok: true, stopped: true })
  ipcMocks.getState.mockResolvedValue({ profile: { name: '真实老板', profile_text: '', preferred_topics: [] } })
  ipcMocks.echoTeamStop.mockResolvedValue({ ok: true })
  ipcMocks.echoStopTurn.mockResolvedValue(undefined)

  useStore.setState({
    currentPage: 'cover',
    settingsReturnTo: null,
    settingsTarget: null,
    briefingTheme: 'academic',
    profile: { name: '真实老板', profile_text: '', preferred_topics: [] },
    toast: null,
  })
  useEchoTeamStore.getState().dispose()
  useEchoStore.getState().dispose()
})

afterEach(() => {
  cleanup()
})

describe('Echo demo 渲染层会话重置与退出钩子', () => {
  it('resetEchoSessionState 清理 Echo 专属存储 key 但保留非 Echo key，并把 store 数据字段归零且保留 actions', () => {
    for (const k of ECHO_DEMO_STORAGE_KEYS) localStorage.setItem(k, '1')
    localStorage.setItem('studyparlor.echo.futureFlag', 'x')
    localStorage.setItem('briefing-dir-collapsed', '1')
    localStorage.setItem('studyparlor.theme', 'academic')
    sessionStorage.setItem('sp.echo.openTextImport', '1')
    sessionStorage.setItem('other-session-key', 'keep')

    useEchoTeamStore.setState({
      initialized: true,
      roomItems: [{ id: 'r1', text: '旧消息' } as never],
      activeTarget: 'child-1',
      agentConfigPage: { agentId: 'child-1', returnTarget: 'room' },
      draftsByTarget: { room: '草稿' },
    })
    useEchoStore.setState({
      initialized: true,
      materials: [{ id: 'm1' } as never],
      session: { id: 's1' } as never,
      composerDraft: '草稿',
      onboardingStatus: 'pending',
      streaming: true,
    })

    resetEchoSessionState()

    for (const k of ECHO_DEMO_STORAGE_KEYS) expect(localStorage.getItem(k)).toBeNull()
    expect(localStorage.getItem('studyparlor.echo.futureFlag')).toBeNull()
    expect(sessionStorage.getItem('sp.echo.openTextImport')).toBeNull()
    expect(localStorage.getItem('briefing-dir-collapsed')).toBe('1')
    expect(localStorage.getItem('studyparlor.theme')).toBe('academic')
    expect(sessionStorage.getItem('other-session-key')).toBe('keep')

    const ts = useEchoTeamStore.getState()
    expect(ts.roomItems).toEqual([])
    expect(ts.agents).toEqual([])
    expect(ts.activeTarget).toBe('room')
    expect(ts.agentConfigPage).toBeNull()
    expect(ts.draftsByTarget).toEqual({})
    expect(ts.initialized).toBe(false)
    expect(typeof ts.selectTarget).toBe('function')
    ts.selectTarget('room')
    expect(useEchoTeamStore.getState().activeTarget).toBe('room')

    const es = useEchoStore.getState()
    expect(es.materials).toEqual([])
    expect(es.session).toBeNull()
    expect(es.composerDraft).toBeNull()
    expect(es.streaming).toBe(false)
    expect(es.initialized).toBe(false)
    expect(typeof es.setTab).toBe('function')
  })

  it('isEchoTopLevelView 正确识别 Echo 主视图与 Echo 内嵌设置页', () => {
    expect(isEchoTopLevelView({ currentPage: 'echo', settingsReturnTo: null })).toBe(true)
    expect(isEchoTopLevelView({ currentPage: 'settings', settingsReturnTo: 'echo' })).toBe(true)
    expect(isEchoTopLevelView({ currentPage: 'settings', settingsReturnTo: 'cover' })).toBe(false)
    expect(isEchoTopLevelView({ currentPage: 'briefing', settingsReturnTo: 'echo' })).toBe(false)
    expect(isEchoTopLevelView({ currentPage: 'cover', settingsReturnTo: null })).toBe(false)
  })

  it('startEchoDemoFlow 全新进入真实 Echo 路由；Echo 内嵌设置切换不退出，离开 Echo 才触发退出清理并恢复本地存储快照', async () => {
    localStorage.setItem('studyparlor.echo.onboarding.v1', '1')
    localStorage.setItem('studyparlor.echo.sidePanelOpen', '0')
    localStorage.setItem('briefing-dir-collapsed', '1')
    const epochBefore = getEchoSessionEpoch()

    await startEchoDemoFlow()
    expect(ipcMocks.echoStartDemo).toHaveBeenCalledTimes(1)
    expect(isEchoDemoSessionActive()).toBe(true)
    expect(getEchoSessionEpoch()).toBeGreaterThan(epochBefore)
    expect(useStore.getState().currentPage).toBe('echo')
    expect(localStorage.getItem('studyparlor.echo.onboarding.v1')).toBeNull()
    expect(localStorage.getItem('briefing-dir-collapsed')).toBe('1')

    // 模拟演示中写入业务与 localStorage
    localStorage.setItem('studyparlor.echo.onboarding.v1', '1')
    useEchoTeamStore.setState({ roomItems: [{ id: 'demo-msg', text: '演示消息' } as never] })

    // Echo 内嵌设置页切换不算退出
    await useStore.getState().goto('settings')
    expect(useStore.getState().settingsReturnTo).toBe('echo')
    await new Promise(r => setTimeout(r, 30))
    expect(ipcMocks.echoStopDemo).not.toHaveBeenCalled()
    expect(isEchoDemoSessionActive()).toBe(true)

    // 离开 Echo 到夜航简报 → 触发退出
    await useStore.getState().goto('briefing')
    await waitFor(() => expect(ipcMocks.echoStopDemo).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(isEchoDemoSessionActive()).toBe(false))
    expect(useStore.getState().currentPage).toBe('briefing')
    expect(useEchoTeamStore.getState().roomItems).toEqual([])
    // 老板进入演示前的本地偏好与 onboarding 标记恢复
    expect(localStorage.getItem('studyparlor.echo.onboarding.v1')).toBe('1')
    expect(localStorage.getItem('studyparlor.echo.sidePanelOpen')).toBe('0')
    expect(localStorage.getItem('briefing-dir-collapsed')).toBe('1')
  })

  it('非 demo 状态下 Echo -> 非 Echo 顶层导航不触发 stopEchoDemo；正式入口兜底清残留沙盒', async () => {
    await useStore.getState().goto('echo')
    await useStore.getState().goto('cover')
    expect(ipcMocks.echoStopDemo).not.toHaveBeenCalled()

    // 正式封面按钮：即便渲染层不知道 demo 残留，也先调 stopEchoDemo 兜底再 goto('echo')
    window.api = { echoStopDemo: ipcMocks.echoStopDemo } as unknown as Window['api']
    ipcMocks.echoStopDemo.mockResolvedValueOnce({ ok: true, stopped: true })
    await enterFormalEchoFromCover(useStore.getState().goto)
    expect(ipcMocks.echoStopDemo).toHaveBeenCalledTimes(1)
    expect(useStore.getState().currentPage).toBe('echo')
    expect(isEchoDemoSessionActive()).toBe(false)
    delete (window as { api?: unknown }).api
  })

  it('Cover 在「点亮灯火」正上方渲染「点亮灯火（测试）」次级按钮，点击后进入演示 Echo', async () => {
    render(<Cover />)
    const demoBtn = screen.getByTestId('echo-demo-entry')
    const lightBtn = screen.getByTestId('cover-light-button')
    expect(demoBtn.textContent).toBe('点亮灯火（测试）')
    expect(demoBtn.nextElementSibling).toBe(lightBtn)
    expect(demoBtn.compareDocumentPosition(lightBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.click(demoBtn)
    await waitFor(() => expect(ipcMocks.echoStartDemo).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(useStore.getState().currentPage).toBe('echo'))
    await exitEchoDemoFlow()
  })
})

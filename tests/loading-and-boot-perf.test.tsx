import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, act, cleanup, waitFor } from '@testing-library/react'

const llmProbeMock = vi.fn().mockResolvedValue({ ok: true })
const runtimeMocks = vi.hoisted(() => ({
  assistant: vi.fn(),
  writing: vi.fn(),
  anthropic: vi.fn(),
  avatars: vi.fn(async () => {}),
}))
const bootListeners = new Set<() => void>()
const progressListeners = new Set<(stage: string, p: number) => void>()
let loadingOnComplete: (() => void) | undefined
let loadingReadyToExit: boolean | undefined

vi.mock('@/lib/ipc', () => ({
  ipc: {
    bootFatal: vi.fn().mockResolvedValue(null),
    bootNeedsSetup: vi.fn().mockResolvedValue(false),
    llmProbe: (...args: unknown[]) => llmProbeMock(...args),
  },
}))

vi.mock('@/components/LoadingScreen', () => ({
  LoadingScreen: ({ onComplete, readyToExit }: { onComplete?: () => void; readyToExit?: boolean }) => {
    loadingOnComplete = onComplete
    loadingReadyToExit = readyToExit
    return <div data-testid="mock-loading-screen" />
  },
}))
vi.mock('@/pages/Cover', () => ({ Cover: () => <div data-testid="mock-cover" /> }))
vi.mock('@/components/NotepadFab', () => ({ NotepadFab: () => null }))
vi.mock('@/components/PreStudyModal', () => ({ PreStudyModal: () => null }))
vi.mock('@/components/SetupWizard', () => ({ SetupWizard: () => <div data-testid="mock-setup" /> }))
vi.mock('@/lib/assistant-session-runtime', () => ({ attachAssistantSessionListeners: runtimeMocks.assistant }))
vi.mock('@/lib/writing-assistant-runtime', () => ({ attachWritingAssistantListeners: runtimeMocks.writing }))
vi.mock('@/lib/anthropic-runtime', () => ({ initAnthropicRuntime: runtimeMocks.anthropic }))
vi.mock('@/lib/echo-avatar-preload', () => ({ preloadEchoAnchorAvatars: runtimeMocks.avatars }))

import { App } from '@/App'
import { useStore } from '@/store'
import { BriefingLoadSkeleton, EchoLoadSkeleton } from '@/components/PageLoadSkeleton'

describe('启动揭示与路由 Suspense 骨架性能契约', () => {
  beforeEach(() => {
    cleanup()
    bootListeners.clear()
    progressListeners.clear()
    llmProbeMock.mockClear()
    Object.values(runtimeMocks).forEach(fn => fn.mockClear())
    loadingOnComplete = undefined
    loadingReadyToExit = undefined
    ;(window as unknown as { api?: unknown }).api = {
      onBootComplete: (cb: () => void) => { bootListeners.add(cb); return () => bootListeners.delete(cb) },
      onBootProgress: (cb: (stage: string, p: number) => void) => { progressListeners.add(cb); return () => progressListeners.delete(cb) },
      bootStart: vi.fn().mockResolvedValue({ alreadyCompleted: false }),
      bootWorkReady: vi.fn(),
      logTiming: vi.fn(),
      syncTitleBarTheme: vi.fn(),
    }
    useStore.setState({
      currentPage: 'cover', briefingTheme: 'academic', modal: null, settingsReturnTo: null,
      init: vi.fn().mockResolvedValue(undefined),
    } as never)
  })

  afterEach(() => { cleanup(); vi.clearAllMocks() })

  it('三个 runtime 动态 effect 挂载，startBootWork 就绪后只上报一次 bootWorkReady', async () => {
    render(<App />)
    await waitFor(() => {
      expect(runtimeMocks.assistant).toHaveBeenCalledTimes(1)
      expect(runtimeMocks.writing).toHaveBeenCalledTimes(1)
      expect(runtimeMocks.anthropic).toHaveBeenCalledTimes(1)
    })
    act(() => {
      progressListeners.forEach(cb => cb('加载模型配置', 15))
      progressListeners.forEach(cb => cb('扫描学习库', 45))
    })
    await waitFor(() => expect((window.api as unknown as { bootWorkReady: ReturnType<typeof vi.fn> }).bootWorkReady).toHaveBeenCalledTimes(1))
    expect(useStore.getState().init).toHaveBeenCalledTimes(1)
  })

  it('boot:complete 后 Cover 预挂载在 LoadingScreen 下方，自身 onComplete 切出时 Cover 不重挂，探活只发一次', async () => {
    render(<App />)
    expect(screen.getByTestId('mock-loading-screen')).toBeTruthy()
    act(() => {
      progressListeners.forEach(cb => cb('注册服务', 12))
      bootListeners.forEach(cb => cb())
    })
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
    expect(screen.getByTestId('mock-loading-screen')).toBeTruthy()
    expect(screen.getByTestId('mock-cover')).toBeTruthy()
    expect(useStore.getState().init).toHaveBeenCalledTimes(1)

    // 等封面图片就绪兜底（250ms）后 readyToExit 放行
    await waitFor(() => expect(loadingReadyToExit).toBe(true), { timeout: 1000 })
    const coverBefore = screen.getByTestId('mock-cover')

    act(() => { loadingOnComplete?.() })
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(screen.getByTestId('mock-cover')).toBe(coverBefore)
    expect(screen.queryByTestId('mock-loading-screen')).toBeNull()
    expect(llmProbeMock).toHaveBeenCalledTimes(1)
  })

  it('prework 未完成时不放行 readyToExit；prework 就绪后预挂载 Cover 且交接不重挂', async () => {
    let finishInit!: () => void
    const slowInit = vi.fn(() => new Promise<void>(r => { finishInit = r }))
    useStore.setState({ init: slowInit } as never)
    render(<App />)
    act(() => {
      progressListeners.forEach(cb => cb('注册服务', 10))
      bootListeners.forEach(cb => cb())
    })
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(screen.queryByTestId('mock-cover')).toBeNull()
    expect(loadingReadyToExit).toBe(false)
    expect(screen.getByTestId('cover-loading-shell')).toBeTruthy()

    await act(async () => { finishInit(); await Promise.resolve(); await Promise.resolve() })
    expect(screen.getByTestId('mock-cover')).toBeTruthy()
    await waitFor(() => expect(loadingReadyToExit).toBe(true), { timeout: 1000 })
    const coverBefore = screen.getByTestId('mock-cover')

    act(() => { loadingOnComplete?.() })
    expect(screen.getByTestId('mock-cover')).toBe(coverBefore)
    expect(screen.queryByTestId('cover-loading-shell')).toBeNull()
  })

  it('Briefing 骨架保留 64px 坞 / 256px 目录列 / 主工具栏与内容骨架，学术与报纸两版均有完整结构', () => {
    for (const theme of ['academic', 'newspaper'] as const) {
      useStore.setState({ briefingTheme: theme } as never)
      const { unmount } = render(<BriefingLoadSkeleton />)
      const root = screen.getByTestId('briefing-loading-shell')
      expect(root.getAttribute('data-briefing-theme')).toBe(theme)
      const dock = screen.getByTestId('briefing-loading-dock')
      const dir = screen.getByTestId('briefing-loading-dir')
      expect(Math.round(dock.getBoundingClientRect().width || 64)).toBe(64)
      expect(dock.style.width).toBe('64px')
      expect(dir.style.width === '256px' || dir.style.width === '0px').toBe(true)
      expect(screen.getByTestId('briefing-loading-toolbar')).toBeTruthy()
      expect(root.querySelectorAll('[data-skeleton-block="1"]').length).toBeGreaterThanOrEqual(8)
      unmount()
    }
  })

  it('Echo 骨架保留 264px 左栏 / 主区 / 输入胶囊位，学术与报纸两版完整结构', () => {
    for (const theme of ['academic', 'newspaper'] as const) {
      useStore.setState({ briefingTheme: theme } as never)
      const { unmount } = render(<EchoLoadSkeleton />)
      const root = screen.getByTestId('echo-loading-shell')
      expect(root.getAttribute('data-briefing-theme')).toBe(theme)
      const side = screen.queryByTestId('echo-loading-sidebar')
      if (side) expect(side.style.width).toBe('264px')
      expect(screen.getByTestId('echo-loading-composer')).toBeTruthy()
      expect(root.querySelectorAll('[data-skeleton-block="1"]').length).toBeGreaterThanOrEqual(6)
      unmount()
    }
  })
})

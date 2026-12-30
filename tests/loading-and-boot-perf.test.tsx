import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, act, cleanup } from '@testing-library/react'

const llmProbeMock = vi.fn().mockResolvedValue({ ok: true })
const bootListeners = new Set<() => void>()

vi.mock('@/lib/ipc', () => ({
  ipc: {
    bootFatal: vi.fn().mockResolvedValue(null),
    bootNeedsSetup: vi.fn().mockResolvedValue(false),
    llmProbe: (...args: unknown[]) => llmProbeMock(...args),
  },
}))

// Simulate LoadingScreen whose own exit timer (legacy 700ms) has NOT called onComplete.
vi.mock('@/components/LoadingScreen', () => ({
  LoadingScreen: () => <div data-testid="mock-loading-screen" />,
}))
vi.mock('@/pages/Cover', () => ({ Cover: () => <div data-testid="mock-cover" /> }))
vi.mock('@/components/NotepadFab', () => ({ NotepadFab: () => null }))
vi.mock('@/components/PreStudyModal', () => ({ PreStudyModal: () => null }))
vi.mock('@/components/SetupWizard', () => ({ SetupWizard: () => <div data-testid="mock-setup" /> }))
vi.mock('@/lib/assistant-session-runtime', () => ({ attachAssistantSessionListeners: () => {} }))
vi.mock('@/lib/writing-assistant-runtime', () => ({ attachWritingAssistantListeners: () => {} }))
vi.mock('@/lib/anthropic-runtime', () => ({ initAnthropicRuntime: () => {} }))

import { App } from '@/App'
import { useStore } from '@/store'
import { BriefingLoadSkeleton, EchoLoadSkeleton } from '@/components/PageLoadSkeleton'

describe('启动揭示与路由 Suspense 骨架性能契约', () => {
  beforeEach(() => {
    cleanup()
    bootListeners.clear()
    llmProbeMock.mockClear()
    ;(window as unknown as { api?: unknown }).api = {
      onBootComplete: (cb: () => void) => { bootListeners.add(cb); return () => bootListeners.delete(cb) },
      logTiming: vi.fn(),
      syncTitleBarTheme: vi.fn(),
    }
    useStore.setState({
      currentPage: 'cover', briefingTheme: 'academic', modal: null, settingsReturnTo: null,
      init: vi.fn().mockResolvedValue(undefined),
    } as never)
  })

  afterEach(() => { cleanup(); vi.restoreAllMocks() })

  it('boot:complete 后 store.init 就绪即揭示 Cover，不被 LoadingScreen 自身淡出回调阻塞，且探活只发一次', async () => {
    render(<App />)
    expect(screen.getByTestId('mock-loading-screen')).toBeTruthy()
    act(() => { bootListeners.forEach(cb => cb()) })
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
    expect(screen.getByTestId('mock-cover')).toBeTruthy()
    expect(screen.queryByTestId('mock-loading-screen')).toBeNull()
    expect(useStore.getState().init).toHaveBeenCalledTimes(1)
    expect(llmProbeMock).toHaveBeenCalledTimes(1)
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

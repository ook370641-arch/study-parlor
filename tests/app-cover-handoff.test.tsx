import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'

const llmProbeMock = vi.fn().mockResolvedValue({ ok: true })
const bootListeners = new Set<() => void>()
const progressListeners = new Set<(stage: string, p: number) => void>()
let coverMountCount = 0

vi.mock('@/lib/ipc', () => ({
  ipc: {
    bootFatal: vi.fn().mockResolvedValue(null),
    bootNeedsSetup: vi.fn().mockResolvedValue(false),
    llmProbe: (...args: unknown[]) => llmProbeMock(...args),
  },
}))

vi.mock('@/pages/Cover', async () => {
  const { useEffect } = await import('react')
  return {
    Cover: () => {
      useEffect(() => { coverMountCount += 1 }, [])
      return (
        <div data-testid="realish-cover-root">
          <img src="paintings/test.jpg" alt="" />
          <button data-testid="cover-light-button">点亮灯火</button>
        </div>
      )
    },
  }
})

vi.mock('@/components/NotepadFab', () => ({ NotepadFab: () => null }))
vi.mock('@/lib/assistant-session-runtime', () => ({ attachAssistantSessionListeners: () => {} }))
vi.mock('@/lib/writing-assistant-runtime', () => ({ attachWritingAssistantListeners: () => {} }))
vi.mock('@/lib/anthropic-runtime', () => ({ initAnthropicRuntime: () => {} }))
vi.mock('@/lib/page-preload', () => ({
  preloadBriefingPage: vi.fn(),
  preloadEchoPage: vi.fn(),
  preloadStudyPage: vi.fn(),
}))
vi.mock('@/lib/echo-avatar-preload', () => ({ preloadEchoAnchorAvatars: vi.fn() }))

import { App } from '@/App'
import { useStore } from '@/store'

describe('App 加载→封面同画渐亮叠化交接（真实 LoadingScreen）', () => {
  beforeEach(() => {
    cleanup()
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 16) as unknown as number)
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
    bootListeners.clear()
    progressListeners.clear()
    coverMountCount = 0
    llmProbeMock.mockClear()
    ;(window as unknown as { api?: unknown }).api = {
      onBootComplete: (cb: () => void) => { bootListeners.add(cb); return () => bootListeners.delete(cb) },
      onBootProgress: (cb: (stage: string, p: number) => void) => { progressListeners.add(cb); return () => progressListeners.delete(cb) },
      bootStart: vi.fn().mockResolvedValue({ alreadyCompleted: false }),
      logTiming: vi.fn(),
      syncTitleBarTheme: vi.fn(),
    }
    useStore.setState({
      currentPage: 'cover', briefingTheme: 'academic', modal: null, settingsReturnTo: null,
      init: vi.fn().mockResolvedValue(undefined),
    } as never)
  })

  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks() })

  it('叠化前 Cover 已预挂载，叠化全程无骨架闪现，onComplete 后封面按钮 DOM 引用严格不变', async () => {
    const { container } = render(<App />)
    act(() => {
      progressListeners.forEach(cb => cb('初始化状态', 70))
      bootListeners.forEach(cb => cb())
    })
    // 等 startBootWork 完成（init + Cover chunk import）
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
    await act(async () => { await vi.advanceTimersByTimeAsync(50) })

    // Cover 已挂载在 LoadingScreen 下方，LoadingScreen 仍不透明
    const coverButtonBefore = screen.getByTestId('cover-light-button')
    expect(screen.queryByTestId('cover-loading-shell')).toBeNull()
    const loadingEl = container.querySelector('.z-50') as HTMLElement
    expect(loadingEl).toBeTruthy()
    expect(loadingEl.style.opacity).toBe('1')

    // 放行 readyToExit（最多 250ms 兜底）
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    // 推进叠化至中段
    await act(async () => { await vi.advanceTimersByTimeAsync(550) })
    const midOpacity = parseFloat(loadingEl.style.opacity)
    expect(midOpacity).toBeGreaterThan(0.2)
    expect(midOpacity).toBeLessThan(0.8)
    expect(screen.getByTestId('cover-light-button')).toBe(coverButtonBefore)
    expect(screen.queryByTestId('cover-loading-shell')).toBeNull()

    // 叠化完成：LoadingScreen 卸载，Cover DOM 未重挂
    await act(async () => { await vi.advanceTimersByTimeAsync(700) })
    expect(container.querySelector('.z-50')).toBeNull()
    expect(screen.getByTestId('cover-light-button')).toBe(coverButtonBefore)
    expect(screen.queryByTestId('cover-loading-shell')).toBeNull()
    expect(coverMountCount).toBe(1)
    expect(llmProbeMock).toHaveBeenCalledTimes(1)
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from '@testing-library/react'

let mockRenderLoadingRoot = true
vi.mock('@/App', () => ({
  App: () => mockRenderLoadingRoot ? <div data-testid="loading-screen-root" /> : <div data-testid="other-page" />,
}))
vi.mock('@/lib/startup-diag', () => ({ reportStartupResources: vi.fn() }))

describe('main.tsx 原生 splash → React LoadingScreen 无缝交接', () => {
  let rafQueue: FrameRequestCallback[]
  let progressCbs: Set<(stage: string, p: number) => void>
  let tempUnsub: ReturnType<typeof vi.fn>
  let splashUnsub: ReturnType<typeof vi.fn>
  let bootStartMock: ReturnType<typeof vi.fn>

  const flushRafRound = () => {
    const batch = rafQueue.splice(0, rafQueue.length)
    batch.forEach(cb => cb(performance.now()))
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.resetModules()
    mockRenderLoadingRoot = true
    rafQueue = []
    progressCbs = new Set()
    tempUnsub = vi.fn(() => { progressCbs.clear() })
    splashUnsub = vi.fn()
    bootStartMock = vi.fn(() => Promise.resolve({ alreadyCompleted: false }))
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb)
      return rafQueue.length
    })
    document.body.innerHTML = '<div id="loading-splash"></div><div id="root"></div>'
    ;(window as unknown as Record<string, unknown>).__splashBootUnsub = splashUnsub
    vi.stubGlobal('api', {
      logTiming: vi.fn(),
      bootStart: bootStartMock,
      onBootProgress: (cb: (stage: string, p: number) => void) => {
        progressCbs.add(cb)
        return tempUnsub
      },
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    delete (window as unknown as Record<string, unknown>).__splashBootUnsub
  })

  it('收到真实进度回放且 React LoadingScreen 已挂载后才进双 rAF，随后淡出、退订并移除且幂等', async () => {
    await act(async () => {
      await import('@/main')
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    const splash = document.getElementById('loading-splash')!
    expect(splash.style.opacity).not.toBe('0')
    expect(splashUnsub).not.toHaveBeenCalled()
    expect(bootStartMock).toHaveBeenCalled() // 挂载后主动请求幂等回放

    // 收到进度回放后仍需等双 rAF，第一拍 rAF 前绝不提前 opacity=0
    act(() => {
      progressCbs.forEach(cb => cb('扫描学习库', 45))
    })
    expect(splash.style.opacity).not.toBe('0')
    expect(splashUnsub).not.toHaveBeenCalled()

    flushRafRound() // 第一拍 rAF 只排第二拍
    expect(splash.style.opacity).not.toBe('0')
    expect(splashUnsub).not.toHaveBeenCalled()

    flushRafRound() // 第二拍 rAF 才开始淡出并清理订阅
    expect(splash.style.opacity).toBe('0')
    expect(splash.style.transition).toContain('350ms')
    expect(splashUnsub).toHaveBeenCalledTimes(1)
    expect(tempUnsub).toHaveBeenCalledTimes(1)
    expect(progressCbs.size).toBe(0)
    expect((window as unknown as Record<string, unknown>).__splashBootUnsub).toBeNull()

    // 重复 rAF / 定时器兜底回调不重复执行，350ms 后移除 DOM
    flushRafRound()
    await act(async () => { await vi.advanceTimersByTimeAsync(360) })
    expect(splashUnsub).toHaveBeenCalledTimes(1)
    expect(document.getElementById('loading-splash')).toBeNull()
  })

  it('无真实进度或非 LoadingScreen 分支时 500ms 兜底交接，且同样先等双 rAF', async () => {
    mockRenderLoadingRoot = false
    await act(async () => {
      await import('@/main')
      await vi.advanceTimersByTimeAsync(499)
    })
    const splash = document.getElementById('loading-splash')!
    expect(splash.style.opacity).not.toBe('0')

    act(() => { vi.advanceTimersByTime(1) })
    expect(splash.style.opacity).not.toBe('0') // 已排双 rAF，但仍未画完前不撤遮羞
    flushRafRound()
    expect(splash.style.opacity).not.toBe('0')
    flushRafRound()
    expect(splash.style.opacity).toBe('0')
    expect(splashUnsub).toHaveBeenCalledTimes(1)
  })
})

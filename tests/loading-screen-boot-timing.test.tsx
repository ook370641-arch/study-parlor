import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { runBootSequenceCore } from '@electron/lib/boot-sequence'

// 验证真实 LoadingScreen（未改其源码）在 React effect 挂载监听后才触发 bootStart，
// 能逐帧收到多阶段 progress 并经历 700ms 淡出后才回调 onComplete。
describe('LoadingScreen 挂载时序与主进程编舞配合', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

  it('effect 先订阅再 bootStart，连续多 tick progress 不被批处理吞掉，700ms 淡出结束只 complete 一次', async () => {
    const progressCbs = new Set<(s: string, p: number) => void>()
    const completeCbs = new Set<() => void>()
    const calls: string[] = []
    const bootStartMock = vi.fn(async () => {
      // 模拟真实 main：bootStart 被调用后异步开始 runBootSequenceCore
      queueMicrotask(() => {
        void runBootSequenceCore({
          prepareAndRegisterIpc: () => { calls.push('ipc-ready') },
          sendProgress: (s, p) => progressCbs.forEach(cb => cb(s, p)),
          sendComplete: () => completeCbs.forEach(cb => cb()),
          syncNonCriticalReport: () => {},
          scheduleNonCritical: () => {},
        })
      })
      return { alreadyCompleted: false }
    })
    vi.stubGlobal('api', {
      onBootProgress: (cb: (s: string, p: number) => void) => { progressCbs.add(cb); return () => progressCbs.delete(cb) },
      onBootComplete: (cb: () => void) => { completeCbs.add(cb); return () => completeCbs.delete(cb) },
      bootStart: bootStartMock,
    })

    const onComplete = vi.fn()
    const { LoadingScreen } = await import('@/components/LoadingScreen')
    const { container } = render(<LoadingScreen onComplete={onComplete} />)
    expect(progressCbs.size).toBe(1)
    expect(bootStartMock).toHaveBeenCalledTimes(1)
    await act(async () => { await Promise.resolve() })
    expect(calls).toEqual(['ipc-ready'])

    // 播到一半：能看到中间进度条宽度，尚未进入淡出
    await act(async () => { await vi.advanceTimersByTimeAsync(900) })
    const widths = Array.from(container.querySelectorAll('div')).map(d => d.style.width).filter(w => /%$/.test(w))
    const midW = parseFloat(widths[widths.length - 1] || '0')
    expect(midW).toBeGreaterThan(20)
    expect(midW).toBeLessThan(80)
    expect(onComplete).not.toHaveBeenCalled()

    await act(async () => { await vi.advanceTimersByTimeAsync(1200) })
    const doneW = Array.from(container.querySelectorAll('div')).map(d => d.style.width).filter(w => /%$/.test(w))
    expect(doneW[doneW.length - 1]).toBe('100%')
    expect(onComplete).not.toHaveBeenCalled()

    await act(async () => { await vi.advanceTimersByTimeAsync(700) })
    expect(onComplete).toHaveBeenCalledTimes(1)
  })
})

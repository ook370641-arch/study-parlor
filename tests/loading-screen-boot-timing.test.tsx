import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { runBootSequenceCore } from '@electron/lib/boot-sequence'

const smoothstep = (t: number) => {
  const r = Math.min(1, Math.max(0, t))
  return r * r * (3 - 2 * r)
}

function getRootOpacity(container: HTMLElement): number {
  const el = container.firstElementChild as HTMLElement | null
  if (!el) return 0
  return parseFloat(el.style.opacity)
}

// 验证真实 LoadingScreen 在加载阶段保持原版视觉，boot:complete 后做 1100ms smoothstep
// 同画渐亮叠化（opacity 1→0 透出下层封面），onComplete 严格只回调一次。
describe('LoadingScreen 挂载时序与同画渐亮叠化交接', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 16) as unknown as number)
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
  })
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

  function setupApi(alreadyCompleted = false) {
    const progressCbs = new Set<(s: string, p: number) => void>()
    const completeCbs = new Set<() => void>()
    const bootStartMock = vi.fn(async () => {
      if (!alreadyCompleted) {
        queueMicrotask(() => {
          void runBootSequenceCore({
            prepareAndRegisterIpc: () => {},
            sendProgress: (s, p) => progressCbs.forEach(cb => cb(s, p)),
            sendComplete: () => completeCbs.forEach(cb => cb()),
            syncNonCriticalReport: () => {},
            scheduleNonCritical: () => {},
          })
        })
      }
      return { alreadyCompleted }
    })
    vi.stubGlobal('api', {
      onBootProgress: (cb: (s: string, p: number) => void) => { progressCbs.add(cb); return () => progressCbs.delete(cb) },
      onBootComplete: (cb: () => void) => { completeCbs.add(cb); return () => completeCbs.delete(cb) },
      bootStart: bootStartMock,
    })
    return { progressCbs, completeCbs }
  }

  it('加载阶段视觉不变，boot:complete 后 1100ms smoothstep 叠化渐隐，onComplete 只触发一次', async () => {
    setupApi()
    const onComplete = vi.fn()
    const { LoadingScreen } = await import('@/components/LoadingScreen')
    const { container } = render(<LoadingScreen onComplete={onComplete} />)
    const root = container.firstElementChild as HTMLElement

    await act(async () => { await vi.advanceTimersByTimeAsync(900) })
    expect(root.style.opacity).toBe('1')
    expect(root.style.transition).toBe('none')
    expect(onComplete).not.toHaveBeenCalled()

    // 2100ms 时 boot 编舞（2000ms）已结束，进入叠化
    await act(async () => { await vi.advanceTimersByTimeAsync(1200) })
    const widths = Array.from(container.querySelectorAll('div')).map(d => d.style.width).filter(w => /%$/.test(w))
    expect(widths[widths.length - 1]).toBe('100%')
    expect(onComplete).not.toHaveBeenCalled()

    // 叠化中点（约 550ms 处）：smoothstep(0.5)=0.5，opacity≈0.5，且单调递减
    const samples: number[] = [getRootOpacity(container)]
    for (let i = 0; i < 5; i++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(110) })
      samples.push(getRootOpacity(container))
    }
    const midOpacity = samples[samples.length - 1]
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i]).toBeLessThanOrEqual(samples[i - 1])
    }
    expect(midOpacity).toBeGreaterThan(0.35)
    expect(midOpacity).toBeLessThan(0.65)
    expect(Math.abs(midOpacity - (1 - smoothstep(0.5)))).toBeLessThan(0.05)
    expect(onComplete).not.toHaveBeenCalled()

    // 剩余叠化段完成（1100ms 结束后回调）
    await act(async () => { await vi.advanceTimersByTimeAsync(600) })
    expect(onComplete).toHaveBeenCalledTimes(1)

    // 多推时间不再重复触发
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(onComplete).toHaveBeenCalledTimes(1)
  })

  it('readyToExit=false 时就绪定格不提前淡出，翻为 true 后才开始 1100ms 叠化', async () => {
    const { progressCbs, completeCbs } = setupApi(true)
    const onComplete = vi.fn()
    const { LoadingScreen } = await import('@/components/LoadingScreen')
    const { container, rerender } = render(<LoadingScreen onComplete={onComplete} readyToExit={false} />)
    const root = container.firstElementChild as HTMLElement

    await act(async () => { await Promise.resolve() })
    act(() => { progressCbs.forEach(cb => cb('就绪', 100)); completeCbs.forEach(cb => cb()) })
    await act(async () => { await vi.advanceTimersByTimeAsync(500) })
    expect(root.style.opacity).toBe('1')
    expect(onComplete).not.toHaveBeenCalled()

    rerender(<LoadingScreen onComplete={onComplete} readyToExit={true} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(550) })
    expect(getRootOpacity(container)).toBeGreaterThan(0.3)
    expect(getRootOpacity(container)).toBeLessThan(0.7)
    await act(async () => { await vi.advanceTimersByTimeAsync(600) })
    expect(onComplete).toHaveBeenCalledTimes(1)
  })

  it('rAF 失效被节流时，1200ms setTimeout 兜底保证 onComplete 恰好一次', async () => {
    setupApi(true)
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const onComplete = vi.fn()
    const { LoadingScreen } = await import('@/components/LoadingScreen')
    render(<LoadingScreen onComplete={onComplete} />)

    await act(async () => { await Promise.resolve() })
    await act(async () => { await vi.advanceTimersByTimeAsync(1199) })
    expect(onComplete).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(2) })
    expect(onComplete).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(onComplete).toHaveBeenCalledTimes(1)
  })

  it('boot:complete 事件与 alreadyCompleted 双路径同时到达也只 onComplete 一次', async () => {
    const { progressCbs, completeCbs } = setupApi(true)
    void progressCbs
    const onComplete = vi.fn()
    const { LoadingScreen } = await import('@/components/LoadingScreen')
    render(<LoadingScreen onComplete={onComplete} />)

    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    act(() => { completeCbs.forEach(cb => cb()) })
    await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
    expect(onComplete).toHaveBeenCalledTimes(1)
  })
})

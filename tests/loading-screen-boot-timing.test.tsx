import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { runBootSequenceCore } from '@electron/lib/boot-sequence'

const smoothstep = (t: number) => {
  const r = Math.min(1, Math.max(0, t))
  return r * r * (3 - 2 * r)
}

function getVeilOpacity(container: HTMLElement): number {
  const el = container.querySelector('[data-testid="loading-veil-bg"]') as HTMLElement | null
  if (!el) return 0
  return parseFloat(el.style.opacity)
}

// 验证 LoadingScreen 加载期纯实色 #1a1410 底完全不透画；handoff 期间棕底层与加载元素层平行 1-u 渐隐。
describe('LoadingScreen 挂载时序与纯棕底渐亮交接', () => {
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

  it('加载期根背景透明但底棕层为实色 #1a1410 opacity=1 完全不透画；boot:complete 后 1100ms smoothstep 渐隐且只 complete 一次', async () => {
    setupApi()
    const onComplete = vi.fn()
    const handoffs: number[] = []
    const { LoadingScreen } = await import('@/components/LoadingScreen')
    const { container } = render(<LoadingScreen onComplete={onComplete} onHandoffProgress={h => handoffs.push(h)} />)
    const root = container.querySelector('[data-testid="loading-screen-root"]') as HTMLElement
    const bg = container.querySelector('[data-testid="loading-veil-bg"]') as HTMLElement
    const elements = container.querySelector('[data-testid="loading-veil-elements"]') as HTMLElement

    expect(root.style.opacity).toBe('1')
    expect(bg.style.backgroundColor).toBe('rgb(26, 20, 16)')
    expect(bg.style.opacity).toBe('1')
    expect(elements.style.opacity).toBe('1')

    await act(async () => { await vi.advanceTimersByTimeAsync(900) })
    expect(bg.style.opacity).toBe('1')
    expect(onComplete).not.toHaveBeenCalled()

    // 默认 6s 编舞结束（6060ms 发 complete），推进到 handoff 刚启动区间
    await act(async () => { await vi.advanceTimersByTimeAsync(5200) })
    expect(onComplete).not.toHaveBeenCalled()

    // 分帧推进覆盖 handoff 中点，断言 veil opacity 单调递减且中点≈0.5
    const samples: number[] = [getVeilOpacity(container)]
    for (let i = 0; i < 18; i++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(40) })
      samples.push(getVeilOpacity(container))
    }
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i]).toBeLessThanOrEqual(samples[i - 1])
    }
    const midOpacity = samples.reduce((best, s) => (Math.abs(s - 0.5) < Math.abs(best - 0.5) ? s : best), samples[0])
    expect(midOpacity).toBeGreaterThan(0.35)
    expect(midOpacity).toBeLessThan(0.65)
    expect(Math.abs(midOpacity - (1 - smoothstep(0.5)))).toBeLessThan(0.06)
    expect(onComplete).not.toHaveBeenCalled()

    await act(async () => { await vi.advanceTimersByTimeAsync(600) })
    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(handoffs[handoffs.length - 1]).toBe(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(onComplete).toHaveBeenCalledTimes(1)
  })

  it('readyToExit=false 时保持纯实色底不透画，翻为 true 后才开始 1100ms 平行渐隐', async () => {
    const { progressCbs, completeCbs } = setupApi(true)
    const onComplete = vi.fn()
    const { LoadingScreen } = await import('@/components/LoadingScreen')
    const { container, rerender } = render(<LoadingScreen onComplete={onComplete} readyToExit={false} />)
    const bg = container.querySelector('[data-testid="loading-veil-bg"]') as HTMLElement

    await act(async () => { await Promise.resolve() })
    act(() => { progressCbs.forEach(cb => cb('就绪', 100)); completeCbs.forEach(cb => cb()) })
    await act(async () => { await vi.advanceTimersByTimeAsync(500) })
    expect(bg.style.opacity).toBe('1')
    expect(bg.style.backgroundColor).toBe('rgb(26, 20, 16)')
    expect(onComplete).not.toHaveBeenCalled()

    rerender(<LoadingScreen onComplete={onComplete} readyToExit={true} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(550) })
    expect(getVeilOpacity(container)).toBeGreaterThan(0.3)
    expect(getVeilOpacity(container)).toBeLessThan(0.7)
    await act(async () => { await vi.advanceTimersByTimeAsync(600) })
    expect(onComplete).toHaveBeenCalledTimes(1)
  })

  it('rAF 失效被节流时，1200ms setTimeout 兜底保证 onHandoffProgress(1) 与 onComplete 恰好一次', async () => {
    setupApi(true)
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const onComplete = vi.fn()
    const onHandoffProgress = vi.fn()
    const { LoadingScreen } = await import('@/components/LoadingScreen')
    render(<LoadingScreen onComplete={onComplete} onHandoffProgress={onHandoffProgress} />)

    await act(async () => { await Promise.resolve() })
    await act(async () => { await vi.advanceTimersByTimeAsync(1199) })
    expect(onComplete).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(2) })
    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(onHandoffProgress).toHaveBeenCalledWith(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(onComplete).toHaveBeenCalledTimes(1)
  })

  it('testOverride 精确冻结 handoff 进度时 veilOpacity=1-smoothstep(h) 且不触发 onComplete', async () => {
    setupApi(true)
    const onComplete = vi.fn()
    const { LoadingScreen } = await import('@/components/LoadingScreen')
    const { container } = render(<LoadingScreen onComplete={onComplete} testOverride={{ progress: 96, handoff: 0 }} />)
    const bg = container.querySelector('[data-testid="loading-veil-bg"]') as HTMLElement
    expect(bg.style.opacity).toBe('1')
    expect(bg.style.backgroundColor).toBe('rgb(26, 20, 16)')

    await act(async () => { await vi.advanceTimersByTimeAsync(50) })
    expect(bg.style.opacity).toBe('1')
    expect(onComplete).not.toHaveBeenCalled()
  })
})

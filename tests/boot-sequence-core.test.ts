import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runBootSequenceCore } from '@electron/lib/boot-sequence'

describe('runBootSequenceCore：分阶段平滑编舞 + 非关键任务延后', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('约 2 秒内跨多个阈值分多 tick 推进进度，到 100 后才发 boot:complete，且不等待网络探活/报告同步', async () => {
    const progress: Array<{ stage: string; p: number; at: number }> = []
    const events: string[] = []
    const deferred: Array<() => void> = []
    const t0 = Date.now()

    const run = runBootSequenceCore({
      prepareAndRegisterIpc: () => { events.push('register-ipc') },
      sendProgress: (stage, p) => { progress.push({ stage, p, at: Date.now() - t0 }) },
      sendComplete: () => { events.push('complete') },
      syncNonCriticalReport: () => { events.push('report-sync') },
      scheduleNonCritical: fn => { deferred.push(fn) },
    })

    await vi.advanceTimersByTimeAsync(400)
    expect(events).not.toContain('complete')
    expect(progress.some(x => x.p > 0 && x.p < 15)).toBe(true)

    await vi.advanceTimersByTimeAsync(1700)
    await run

    expect(events[0]).toBe('register-ipc')
    expect(events).toContain('complete')
    expect(progress[progress.length - 1].p).toBe(100)
    expect(progress[progress.length - 1].at).toBeLessThan(2400)
    expect(progress[progress.length - 1].at).toBeGreaterThanOrEqual(1800)
    expect(progress.filter(x => x.p > 10 && x.p < 40).length).toBeGreaterThan(4)
    expect(progress.filter(x => x.p > 35 && x.p < 65).length).toBeGreaterThan(4)
    expect(progress.filter(x => x.p >= 75 && x.p < 100).length).toBeGreaterThan(3)
    expect(new Set(progress.map(x => x.p)).size).toBeGreaterThan(20)
    expect(new Set(progress.map(x => x.stage)).size).toBeGreaterThanOrEqual(4)
    expect(events).not.toContain('report-sync')
    expect(deferred).toHaveLength(1)
    deferred[0]()
    expect(events[events.length - 1]).toBe('report-sync')
  })

  it('非关键报告同步抛错不影响启动，IPC 注册失败则不误发 boot:complete', async () => {
    const onReportError = vi.fn()
    const sendComplete = vi.fn()
    const deferred: Array<() => void> = []
    const p = runBootSequenceCore({
      prepareAndRegisterIpc: () => {},
      sendProgress: () => {},
      sendComplete,
      syncNonCriticalReport: () => { throw new Error('report copy failed') },
      onReportError,
      scheduleNonCritical: fn => { deferred.push(fn) },
      durationMs: 180,
      intervalMs: 45,
    })
    await vi.advanceTimersByTimeAsync(200)
    await p
    expect(sendComplete).toHaveBeenCalledTimes(1)
    expect(() => deferred[0]()).not.toThrow()
    expect(onReportError).toHaveBeenCalledTimes(1)

    const sendComplete2 = vi.fn()
    await expect(runBootSequenceCore({
      prepareAndRegisterIpc: () => { throw new Error('ipc register failed') },
      sendProgress: () => {},
      sendComplete: sendComplete2,
      syncNonCriticalReport: () => {},
    })).rejects.toThrow('ipc register failed')
    expect(sendComplete2).not.toHaveBeenCalled()
  })

  it('prework 快：isWorkReady 立即为真时按原最短节奏到 100 并完成', async () => {
    const progress: number[] = []
    const events: string[] = []
    const run = runBootSequenceCore({
      prepareAndRegisterIpc: () => {},
      sendProgress: (_s, p) => progress.push(p),
      sendComplete: () => { events.push('complete') },
      syncNonCriticalReport: () => {},
      scheduleNonCritical: () => {},
      isWorkReady: () => true,
    })
    await vi.advanceTimersByTimeAsync(2000)
    await run
    expect(events).toEqual(['complete'])
    expect(progress[progress.length - 1]).toBe(100)
  })

  it('prework 慢：90% 后等待 work-ready，期间不超过 95%，就绪后才发 100 与 complete', async () => {
    let ready = false
    const progress: Array<{ p: number; at: number }> = []
    const completeAt: number[] = []
    const t0 = Date.now()
    const run = runBootSequenceCore({
      prepareAndRegisterIpc: () => {},
      sendProgress: (_s, p) => progress.push({ p, at: Date.now() - t0 }),
      sendComplete: () => completeAt.push(Date.now() - t0),
      syncNonCriticalReport: () => {},
      scheduleNonCritical: () => {},
      isWorkReady: () => ready,
    })
    await vi.advanceTimersByTimeAsync(2100)
    expect(completeAt).toEqual([])
    expect(Math.max(...progress.map(x => x.p))).toBeLessThanOrEqual(95)
    await vi.advanceTimersByTimeAsync(1200)
    expect(completeAt).toEqual([])
    ready = true
    await vi.advanceTimersByTimeAsync(150)
    await run
    expect(progress[progress.length - 1].p).toBe(100)
    expect(completeAt[0]).toBeGreaterThanOrEqual(3200)
  })

  it('work-ready 丢失：到达安全上限后兜底完成，不无限挂住 Loading', async () => {
    const completeAt: number[] = []
    const t0 = Date.now()
    const run = runBootSequenceCore({
      prepareAndRegisterIpc: () => {},
      sendProgress: () => {},
      sendComplete: () => completeAt.push(Date.now() - t0),
      syncNonCriticalReport: () => {},
      scheduleNonCritical: () => {},
      isWorkReady: () => false,
      workReadyTimeoutMs: 600,
    })
    await vi.advanceTimersByTimeAsync(2600)
    await run
    expect(completeAt).toHaveLength(1)
    expect(completeAt[0]).toBeLessThan(2800)
  })
})

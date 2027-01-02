import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runBootSequenceCore, bootStageForProgress } from '@electron/lib/boot-sequence'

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

describe('新编舞锚点与阶段文案契约（主进程 4.5s 显影曲线）', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('bootStageForProgress 分段单调且 p<99.5 绝不返回「就绪」', () => {
    expect(bootStageForProgress(0)).toBe('注册服务')
    expect(bootStageForProgress(14)).toBe('注册服务')
    expect(bootStageForProgress(15)).toBe('加载模型配置')
    expect(bootStageForProgress(44)).toBe('加载模型配置')
    expect(bootStageForProgress(45)).toBe('扫描学习库')
    expect(bootStageForProgress(69)).toBe('扫描学习库')
    expect(bootStageForProgress(70)).toBe('初始化状态')
    expect(bootStageForProgress(95)).toBe('初始化状态')
    expect(bootStageForProgress(99.4)).toBe('初始化状态')
    expect(bootStageForProgress(99.5)).toBe('就绪')
    expect(bootStageForProgress(100)).toBe('就绪')
  })

  it('4500ms/40ms 编舞平滑跨阈值推进且全程 p<99.5 不出现「就绪」；work-ready 迟滞 nudge 阶段字也不提前就绪', async () => {
    const progress: Array<{ stage: string; p: number; at: number }> = []
    const completeAt: number[] = []
    const t0 = Date.now()
    let ready = false
    const run = runBootSequenceCore({
      prepareAndRegisterIpc: () => {},
      sendProgress: (stage, p) => progress.push({ stage, p, at: Date.now() - t0 }),
      sendComplete: () => completeAt.push(Date.now() - t0),
      syncNonCriticalReport: () => {},
      scheduleNonCritical: fn => fn(),
      durationMs: 4500,
      intervalMs: 40,
      workReadyTimeoutMs: 5000,
      isWorkReady: () => ready,
    })
    await vi.advanceTimersByTimeAsync(1800)
    // 1.8s 时应在 p≈45 附近（前段球环展开快，45 处从容显影）
    const latestAt1800 = progress[progress.length - 1]
    expect(latestAt1800.p).toBeGreaterThanOrEqual(42)
    expect(latestAt1800.p).toBeLessThanOrEqual(49)
    expect(completeAt).toEqual([])

    // 让 work-ready 在 5.0s 后才就绪以触发 nudge 分支（p 封顶 95 且不显示就绪）
    await vi.advanceTimersByTimeAsync(3300)
    expect(completeAt).toEqual([])
    expect(Math.max(...progress.map(x => x.p))).toBeLessThanOrEqual(95)
    expect(progress.filter(x => x.p >= 90).every(x => x.stage !== '就绪')).toBe(true)
    ready = true
    await vi.advanceTimersByTimeAsync(300)
    await run

    expect(completeAt).toHaveLength(1)
    expect(progress[progress.length - 1]).toMatchObject({ p: 100, stage: '就绪' })
    for (const item of progress) {
      if (item.p < 99.5) expect(item.stage).not.toBe('就绪')
    }
    // 前段 0→45 用时不超 ~1.8s（45% 点在 40% 时间锚点）
    const first45 = progress.find(x => x.p >= 45)!
    expect(first45.at).toBeLessThan(2000)
  })
})

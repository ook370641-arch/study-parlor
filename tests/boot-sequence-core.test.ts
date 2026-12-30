import { describe, expect, it, vi } from 'vitest'
import { runBootSequenceCore } from '@electron/lib/boot-sequence'

describe('runBootSequenceCore：boot:complete 不等待模型网络探活与假进度动画', () => {
  it('立即完成 IPC 注册并发送 boot:complete，宪法报告同步延后到非关键任务，总耗时毫秒级', async () => {
    const events: string[] = []
    const deferred: Array<() => void> = []
    const t0 = performance.now()
    await runBootSequenceCore({
      prepareAndRegisterIpc: () => { events.push('register-ipc') },
      sendProgress: (stage, p) => { events.push(`progress:${stage}:${p}`) },
      sendComplete: () => { events.push('complete') },
      syncNonCriticalReport: () => { events.push('report-sync') },
      scheduleNonCritical: fn => { deferred.push(fn) },
    })
    const elapsed = performance.now() - t0
    expect(elapsed).toBeLessThan(30)
    expect(events[0]).toBe('register-ipc')
    expect(events).toContain('complete')
    expect(events.indexOf('complete')).toBeGreaterThan(events.indexOf('register-ipc'))
    // 非关键报告同步不在 boot:complete 关键路径上执行
    expect(events).not.toContain('report-sync')
    expect(deferred).toHaveLength(1)
    deferred[0]()
    expect(events[events.length - 1]).toBe('report-sync')
  })

  it('非关键报告同步抛错不影响已完成启动，IPC 注册失败则不误发 boot:complete', async () => {
    const onReportError = vi.fn()
    const sendComplete = vi.fn()
    const deferred: Array<() => void> = []
    await runBootSequenceCore({
      prepareAndRegisterIpc: () => {},
      sendProgress: () => {},
      sendComplete,
      syncNonCriticalReport: () => { throw new Error('report copy failed') },
      onReportError,
      scheduleNonCritical: fn => { deferred.push(fn) },
    })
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
})

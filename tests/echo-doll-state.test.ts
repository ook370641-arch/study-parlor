import { describe, expect, it } from 'vitest'
import {
  resolveEchoDollState,
  dollStateLabel,
  companionDollLabel,
  createEchoDollTracker,
  transitionEchoDollTracker,
  readEchoDollState,
  getEchoDollSchedule,
} from '@/lib/echo-doll-state'

describe('Echo 玩偶状态机 resolveEchoDollState', () => {
  it('celebratingRemainingMs > 0 优先级最高（覆盖运行中与休息）', () => {
    expect(resolveEchoDollState({ running: false, runningForMs: 0, sinceToolActivityMs: null, celebratingRemainingMs: 1200, idleForMs: 0 })).toBe('celebrating')
    expect(resolveEchoDollState({ running: true, runningForMs: 100, sinceToolActivityMs: 50, celebratingRemainingMs: 1, idleForMs: 999999 })).toBe('celebrating')
  })

  it('未运行时按 180 秒阈值区分 idle 与 resting', () => {
    expect(resolveEchoDollState({ running: false, runningForMs: 0, sinceToolActivityMs: null, celebratingRemainingMs: 0, idleForMs: 0 })).toBe('idle')
    expect(resolveEchoDollState({ running: false, runningForMs: 0, sinceToolActivityMs: null, celebratingRemainingMs: 0, idleForMs: 179999 })).toBe('idle')
    expect(resolveEchoDollState({ running: false, runningForMs: 0, sinceToolActivityMs: null, celebratingRemainingMs: 0, idleForMs: 180000 })).toBe('resting')
  })

  it('运行前 2200ms 为 warming（优先于工具活跃），之后近 4.5s 内有工具活动为 working', () => {
    expect(resolveEchoDollState({ running: true, runningForMs: 0, sinceToolActivityMs: 100, celebratingRemainingMs: 0, idleForMs: 0 })).toBe('warming')
    expect(resolveEchoDollState({ running: true, runningForMs: 2199, sinceToolActivityMs: null, celebratingRemainingMs: 0, idleForMs: 0 })).toBe('warming')
    expect(resolveEchoDollState({ running: true, runningForMs: 2200, sinceToolActivityMs: 100, celebratingRemainingMs: 0, idleForMs: 0 })).toBe('working')
    expect(resolveEchoDollState({ running: true, runningForMs: 2200, sinceToolActivityMs: 4499, celebratingRemainingMs: 0, idleForMs: 0 })).toBe('working')
  })

  it('其余运行态为 thinking；长期运行无工具活动仍保持 thinking 而非 resting/working', () => {
    expect(resolveEchoDollState({ running: true, runningForMs: 2200, sinceToolActivityMs: 4500, celebratingRemainingMs: 0, idleForMs: 0 })).toBe('thinking')
    expect(resolveEchoDollState({ running: true, runningForMs: 60000, sinceToolActivityMs: null, celebratingRemainingMs: 0, idleForMs: 0 })).toBe('thinking')
  })

  it('dollStateLabel 映射状态短语', () => {
    expect(dollStateLabel('idle')).toBe('')
    expect(dollStateLabel('warming')).toBe('热身中…')
    expect(dollStateLabel('working')).toBe('干活中…')
    expect(dollStateLabel('thinking')).toBe('思考中…')
    expect(dollStateLabel('resting')).toBe('小憩中')
    expect(dollStateLabel('celebrating')).toBe('完成啦！')
  })

  it('companionDollLabel 陪伴徽章映射覆盖 6 态且不用「陪伴中」，不影响 dollStateLabel', () => {
    expect(companionDollLabel('idle')).toBe('在呢')
    expect(companionDollLabel('warming')).toBe('热身中')
    expect(companionDollLabel('working')).toBe('干活中')
    expect(companionDollLabel('thinking')).toBe('思考中')
    expect(companionDollLabel('resting')).toBe('小憩中')
    expect(companionDollLabel('celebrating')).toBe('完成啦！')
    expect(dollStateLabel('warming')).toBe('热身中…')
  })
})

describe('Echo 玩偶生命周期纯迁移（假时钟可验证）', () => {
  it('warming → working/thinking → celebrating → idle → resting，且空闲休息后无轮询定时器', () => {
    const t0 = 100_000
    let t = createEchoDollTracker(t0, false)
    expect(readEchoDollState(t, t0)).toBe('idle')

    // 180 秒空闲一次性 timeout 调度
    const idleSchedule = getEchoDollSchedule(t, t0)
    expect(idleSchedule?.kind).toBe('timeout')
    expect(idleSchedule && idleSchedule.kind === 'timeout' ? idleSchedule.ms : 0).toBeLessThanOrEqual(180000)

    // 开始运行
    t = transitionEchoDollTracker(t, t0 + 1000, { running: true })
    expect(readEchoDollState(t, t0 + 1000)).toBe('warming')
    expect(readEchoDollState(t, t0 + 3200)).toBe('thinking')

    // 工具活跃
    t = transitionEchoDollTracker(t, t0 + 4000, { running: true, toolActivityAt: t0 + 4000 })
    expect(readEchoDollState(t, t0 + 4100)).toBe('working')
    expect(readEchoDollState(t, t0 + 9000)).toBe('thinking')

    // 回合结束进入 2.6s 庆祝窗口
    t = transitionEchoDollTracker(t, t0 + 12000, { running: false })
    expect(readEchoDollState(t, t0 + 12010)).toBe('celebrating')
    expect(readEchoDollState(t, t0 + 14599)).toBe('celebrating')
    expect(readEchoDollState(t, t0 + 14600)).toBe('idle')

    // 回合完成后 180s 进入小憩，此后调度为 null（不空转）
    expect(readEchoDollState(t, t0 + 12000 + 180000)).toBe('resting')
    const restingTracker = transitionEchoDollTracker(t, t0 + 12000 + 180000, { running: false })
    expect(getEchoDollSchedule(restingTracker, t0 + 12000 + 180000)).toBeNull()
  })
})

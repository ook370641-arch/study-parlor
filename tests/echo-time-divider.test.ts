import { describe, expect, it } from 'vitest'
import { formatTimeDivider, shouldShowTimeDivider } from '@/lib/echo-time-divider'

const MIN = 60 * 1000

describe('shouldShowTimeDivider', () => {
  it('30 分钟阈值边界：29m59s 不显示，30m 整显示', () => {
    const base = new Date(2026, 11, 29, 10, 0, 0).getTime()
    expect(shouldShowTimeDivider(base, base + 29 * MIN + 59 * 1000)).toBe(false)
    expect(shouldShowTimeDivider(base, base + 30 * MIN)).toBe(true)
  })

  it('跨本地日历日即使间隔小于 30 分钟也显示', () => {
    const prev = new Date(2026, 11, 28, 23, 50, 0).getTime()
    const next = new Date(2026, 11, 29, 0, 5, 0).getTime()
    expect(next - prev).toBe(15 * MIN)
    expect(shouldShowTimeDivider(prev, next)).toBe(true)
  })

  it('缺失、非有限数、同刻或倒序时间戳返回 false', () => {
    const ts = Date.now()
    expect(shouldShowTimeDivider(undefined, ts)).toBe(false)
    expect(shouldShowTimeDivider(ts, undefined)).toBe(false)
    expect(shouldShowTimeDivider(NaN, ts + 3600_000)).toBe(false)
    expect(shouldShowTimeDivider(ts, Infinity)).toBe(false)
    expect(shouldShowTimeDivider(ts, ts)).toBe(false)
    expect(shouldShowTimeDivider(ts, ts - 3600_000)).toBe(false)
  })
})

describe('formatTimeDivider', () => {
  const now = new Date(2026, 11, 29, 20, 0, 0).getTime()

  it('今天：24 小时制 HH:mm 并补零', () => {
    expect(formatTimeDivider(new Date(2026, 11, 29, 0, 5, 0).getTime(), now)).toBe('00:05')
    expect(formatTimeDivider(new Date(2026, 11, 29, 18, 11, 0).getTime(), now)).toBe('18:11')
  })

  it('昨天：昨天 HH:mm', () => {
    expect(formatTimeDivider(new Date(2026, 11, 28, 9, 5, 0).getTime(), now)).toBe('昨天 09:05')
  })

  it('昨天以前且同年：M月D日 HH:mm（月日不补零）', () => {
    expect(formatTimeDivider(new Date(2026, 11, 27, 18, 11, 0).getTime(), now)).toBe('12月27日 18:11')
    expect(formatTimeDivider(new Date(2026, 0, 3, 8, 7, 0).getTime(), now)).toBe('1月3日 08:07')
  })

  it('跨年（昨天以前且年份不同）：YYYY年M月D日 HH:mm', () => {
    expect(formatTimeDivider(new Date(2025, 11, 30, 18, 11, 0).getTime(), now)).toBe('2025年12月30日 18:11')
    const jan1Now = new Date(2027, 0, 1, 0, 10, 0).getTime()
    // 恰好是昨天时优先显示「昨天 HH:mm」，昨天以前才带年份
    expect(formatTimeDivider(new Date(2026, 11, 31, 23, 50, 0).getTime(), jan1Now)).toBe('昨天 23:50')
    expect(formatTimeDivider(new Date(2026, 11, 30, 23, 50, 0).getTime(), jan1Now)).toBe('2026年12月30日 23:50')
  })
})

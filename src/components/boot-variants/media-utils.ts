// 纯数学/曲线工具（与原型 round1 的 Ie / quint / lerp 及 smoothstep01 公式一致），零 React 依赖。
export const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v))
export const clamp01 = (v: number) => clamp(v, 0, 1)
export const Ie = (a: number, b: number, x: number) => {
  const r = clamp((x - a) / (b - a))
  return r * r * (3 - 2 * r)
}
export const quint = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * t * (t * (t * 6 - 15) + 10)
}
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

export function breath5(time: number, period = 5): number {
  return 0.5 + 0.5 * Math.sin((time / period) * Math.PI * 2 - Math.PI / 2)
}

export const COVER_VIGNETTE = [
  'linear-gradient(to right, rgba(15,10,8,0.55) 0%, rgba(15,10,8,0.08) 28%, rgba(15,10,8,0.08) 72%, rgba(15,10,8,0.55) 100%)',
  'linear-gradient(to bottom, rgba(15,10,8,0.55) 0%, rgba(15,10,8,0.05) 18%, rgba(15,10,8,0.05) 80%, rgba(15,10,8,0.55) 100%)',
  'radial-gradient(ellipse at center, transparent 35%, rgba(0,0,0,0.4) 100%)',
].join(', ')

export function parseFocus(focus?: string): [number, number] {
  const m = (focus ?? '').match(/([\d.]+)%\s+([\d.]+)%/)
  if (!m) return [0.5, 0.5]
  return [Number(m[1]) / 100, Number(m[2]) / 100]
}

/**
 * 视觉显影进度 visualP：单调不减、rawP 停滞时微爬升（封顶 97.5，绝不提前显示「就绪」）、rawP=100 后快速收敛 100。
 */
export function stepVisualProgress(
  prevVisualP: number,
  rawP: number,
  dtSec: number,
  secondsSinceRawAdvance: number,
): number {
  const prev = Number.isFinite(prevVisualP) ? clamp(prevVisualP, 0, 100) : 0
  const raw = Number.isFinite(rawP) ? clamp(rawP, 0, 100) : 0
  const dt = Math.max(0, Number.isFinite(dtSec) ? dtSec : 0)

  if (raw >= 99.5) {
    const next = prev + (100 - prev) * Math.min(1, dt * 8)
    return Math.max(prev, Math.min(100, next > 99.95 ? 100 : next))
  }

  let target = raw
  if (secondsSinceRawAdvance > 0.3) {
    const creep = Math.min(7.5, (secondsSinceRawAdvance - 0.3) * 2.2)
    target = Math.min(97.5, Math.max(raw, raw + creep))
  }
  const next = prev + (target - prev) * Math.min(1, dt * 6)
  return Math.max(prev, next)
}

export function formatBootStageLabel(p: number, stage: string): string {
  if (p >= 99.5) return '就绪'
  if (!stage || stage === '就绪') return '初始化中'
  return stage
}

/**
 * 视觉显影进度 visualP：跟随真实 rawP 平滑前推；等待 work-ready 导致 rawP 停滞时单调微爬升，
 * 目标封顶 97.5（绝不提前到「就绪」阈值 99.5）；rawP 达 100 后快速收敛到 100。单调不减绝不回跳。
 * 与 index.html 原生 splash 的 stepVisualP 规则保持一致。
 */
export function stepVisualProgress(
  prevVisualP: number,
  rawP: number,
  dtSec: number,
  secondsSinceRawAdvance: number,
): number {
  const prev = Math.max(0, Math.min(100, Number.isFinite(prevVisualP) ? prevVisualP : 0))
  const raw = Math.max(0, Math.min(100, Number.isFinite(rawP) ? rawP : 0))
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

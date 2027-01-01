// 原型 round1/data.ts 的 Ie / quint / lerp 公式 1:1 移植（与 smoothstep01 等价）
export const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v))
export const Ie = (a: number, b: number, x: number) => {
  const r = clamp((x - a) / (b - a))
  return r * r * (3 - 2 * r)
}
export const quint = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * t * (t * (t * 6 - 15) + 10)
}
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

// 与 SurfaceBackground 的 VIGNETTE_STYLE 完全一致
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

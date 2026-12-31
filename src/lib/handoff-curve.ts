// 与原型 baseline（Tp 组件 Ie）完全一致的 smoothstep 曲线：clamp 0..1 后 r*r*(3-2r)
export function smoothstep01(t: number): number {
  const r = Math.min(1, Math.max(0, t))
  return r * r * (3 - 2 * r)
}

// 右下语录：handoff <= 0 时完全为 0，随后按 Ie(0.2, 1, h) 延迟淡入
export function quoteOpacityForHandoff(handoff: number): number {
  return handoff > 0 ? smoothstep01((handoff - 0.2) / 0.8) : 0
}

// 左下问候与按钮：严格对齐原型 baseline，仅在末端 handoff >= 1 就就位
export function leftOpacityForHandoff(handoff: number): number {
  return handoff >= 1 ? 1 : 0
}

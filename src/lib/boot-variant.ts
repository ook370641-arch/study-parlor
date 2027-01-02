export const BOOT_VARIANTS = ['original', 'ink-a', 'bleed-b', 'bokeh-c'] as const

export type BootVariant = (typeof BOOT_VARIANTS)[number]

/** 四案冷启动轮播顺序：0=ink-a(旧墨池) → 1=bleed-b(晕染) → 2=bokeh-c(散景) → 3=original(线上原版) */
export const BOOT_CAROUSEL_ORDER: readonly BootVariant[] = ['ink-a', 'bleed-b', 'bokeh-c', 'original']

export function parseBootVariant(raw: unknown): BootVariant | null {
  if (typeof raw !== 'string') return null
  const v = raw.trim().toLowerCase()
  return (BOOT_VARIANTS as readonly string[]).includes(v) ? (v as BootVariant) : null
}

/** 将任意整数模 4 归一到合法槽位索引；非有限数字回落 3（原版兜底由调用方决定）。 */
export function normalizeCarouselIndex(index: unknown): number {
  if (typeof index !== 'number' || !Number.isFinite(index)) return 3
  return ((Math.trunc(index) % 4) + 4) % 4
}

export function bootCarouselIndexToVariant(index: number): BootVariant {
  return BOOT_CAROUSEL_ORDER[normalizeCarouselIndex(index)]
}

export function bootVariantToCarouselIndex(variant: BootVariant): number {
  const idx = BOOT_CAROUSEL_ORDER.indexOf(variant)
  return idx >= 0 ? idx : 3
}

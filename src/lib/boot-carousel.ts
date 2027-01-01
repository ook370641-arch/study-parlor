export type BootCarouselVariantId = 'ink-a' | 'bleed-b' | 'bokeh-c' | 'original'

export const BOOT_CAROUSEL_VARIANTS: readonly BootCarouselVariantId[] = [
  'ink-a',
  'bleed-b',
  'bokeh-c',
  'original',
]

/** 主进程索引 0..3 → 变体 id；非法或缺失回落 'original' */
export function bootCarouselVariantFromIndex(index: unknown): BootCarouselVariantId {
  if (typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < 4) {
    return BOOT_CAROUSEL_VARIANTS[index]
  }
  return 'original'
}

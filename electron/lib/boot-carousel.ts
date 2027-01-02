import fs from 'node:fs'
import path from 'node:path'
import { parseBootVariant, bootVariantToCarouselIndex } from '../../src/lib/boot-variant'

export interface BootCarouselState {
  nextIndex: number
}

export function carouselStatePath(configDir: string): string {
  return path.join(configDir, 'boot-carousel.json')
}

/** 读取持久化 nextIndex：文件缺失/JSON 损坏/非整数一律回落 0，模 4 归一。 */
export function readBootCarouselState(configDir: string): BootCarouselState {
  try {
    const raw = fs.readFileSync(carouselStatePath(configDir), 'utf8')
    const parsed = JSON.parse(raw) as { nextIndex?: unknown } | null
    const n = parsed?.nextIndex
    if (typeof n !== 'number' || !Number.isFinite(n)) return { nextIndex: 0 }
    return { nextIndex: ((Math.trunc(n) % 4) + 4) % 4 }
  } catch {
    return { nextIndex: 0 }
  }
}

/** 原子写入 nextIndex（同目录临时文件 rename 替换，避免半写损坏）。 */
export function writeBootCarouselState(configDir: string, state: BootCarouselState): void {
  const file = carouselStatePath(configDir)
  fs.mkdirSync(configDir, { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  const nextIndex = ((Math.trunc(state.nextIndex) % 4) + 4) % 4
  fs.writeFileSync(tmp, JSON.stringify({ nextIndex }), 'utf8')
  fs.renameSync(tmp, file)
}

/**
 * 创建一个模拟主进程生命周期的轮播计数器（测试与主进程各持有一个实例）：
 * - 首次 next() 读取 <configDir>/boot-carousel.json 的 nextIndex 作为本次槽位，
 *   并把 nextIndex+1（模 4）原子写回文件供下一次冷启动使用；
 * - 同一实例内重复调用 next() 直接返回 memo 值（同进程 reload / HMR 不递增不换案）。
 */
type CarouselCounter = ReturnType<typeof createBootCarouselCounter>

/**
 * 本次冷启动轮播槽位解析（进程内 memo 一次）：
 * - STUDY_BOOT_VARIANT 合法（original/ink-a/bleed-b/bokeh-c，大小写不敏感）时直接映射槽位，不读也不写计数文件；
 * - 否则（缺失/非法）走持久化轮播计数器 nextIndex（首次冷启动 0，之后 1,2,3,0...）。
 */
export function resolveColdStartBootIndex(opts: {
  envValue?: string | null
  configDir: string
  counter: CarouselCounter
}): number {
  const forced = parseBootVariant(opts.envValue)
  if (forced) return bootVariantToCarouselIndex(forced)
  return opts.counter.next(opts.configDir)
}

export function createBootCarouselCounter() {
  let memoIndex: number | null = null
  return {
    next(configDir: string): number {
      if (memoIndex !== null) return memoIndex
      const current = readBootCarouselState(configDir).nextIndex
      memoIndex = current
      try {
        writeBootCarouselState(configDir, { nextIndex: (current + 1) % 4 })
      } catch (err) {
        console.warn('[boot-carousel] failed to persist carousel state:', (err as Error)?.message)
      }
      return memoIndex
    },
    peekMemo(): number | null {
      return memoIndex
    },
  }
}

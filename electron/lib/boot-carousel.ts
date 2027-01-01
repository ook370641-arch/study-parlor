import fs from 'node:fs'
import path from 'node:path'

const FILE_NAME = 'boot-carousel.json'
const VARIANT_COUNT = 4

// 本次主进程生命周期内每个 configDir 只取一次并递增一次；reload / HMR / React 重挂载均复用 memo
const memoByDir = new Map<string, number>()

export function getBootCarouselVariantIndex(configDir: string): number {
  const key = path.resolve(configDir)
  const cached = memoByDir.get(key)
  if (cached !== undefined) return cached

  const filePath = path.join(key, FILE_NAME)
  let nextIndex = 0
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { nextIndex?: unknown } | null
    if (parsed && typeof parsed === 'object' && Number.isInteger(parsed.nextIndex)) {
      nextIndex = parsed.nextIndex as number
    }
  } catch {
    nextIndex = 0
  }

  const index = ((nextIndex % VARIANT_COUNT) + VARIANT_COUNT) % VARIANT_COUNT
  memoByDir.set(key, index)

  try {
    fs.mkdirSync(key, { recursive: true })
    const tmpPath = path.join(key, `${FILE_NAME}.${process.pid}.tmp`)
    fs.writeFileSync(tmpPath, JSON.stringify({ nextIndex: (index + 1) % VARIANT_COUNT }), 'utf8')
    fs.renameSync(tmpPath, filePath)
  } catch {
    // 写盘失败降级为本次进程内存轮播，不影响启动
  }
  return index
}

export function resetBootCarouselMemoForTests(): void {
  memoByDir.clear()
}

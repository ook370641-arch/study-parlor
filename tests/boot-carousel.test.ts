import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  createBootCarouselCounter,
  readBootCarouselState,
  resolveColdStartBootIndex,
  carouselStatePath,
} from '@electron/lib/boot-carousel'
import { parseBootVariant, bootCarouselIndexToVariant } from '@/lib/boot-variant'

describe('四案冷启动自动轮播计数器（A→B→C→D→A）', () => {
  let dir: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-boot-carousel-test-'))
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('连续 5 个独立冷启动进程依次得到 0,1,2,3,0（A→B→C→D→A）并映射到正确方案', () => {
    const slots: number[] = []
    for (let i = 0; i < 5; i++) {
      const counter = createBootCarouselCounter() // 每个冷启动进程一个新实例
      slots.push(counter.next(dir))
    }
    expect(slots).toEqual([0, 1, 2, 3, 0])
    expect(slots.map(bootCarouselIndexToVariant)).toEqual(['ink-a', 'bleed-b', 'bokeh-c', 'original', 'ink-a'])
  })

  it('同一进程内 memo 重复读取不递增（reload / HMR 不换案）', () => {
    const counter = createBootCarouselCounter()
    expect(counter.next(dir)).toBe(0)
    expect(counter.next(dir)).toBe(0)
    expect(counter.next(dir)).toBe(0)
    expect(readBootCarouselState(dir).nextIndex).toBe(1)
    // 模拟同进程第二次调用 resolveColdStartBootIndex（例如主进程重复取槽位）
    expect(resolveColdStartBootIndex({ envValue: undefined, configDir: dir, counter })).toBe(0)
  })

  it('文件损坏 / 非法 nextIndex 一律回落或模 4 归一，写入不产生残留 tmp 文件', () => {
    fs.writeFileSync(carouselStatePath(dir), '{broken json', 'utf8')
    expect(readBootCarouselState(dir).nextIndex).toBe(0)
    expect(createBootCarouselCounter().next(dir)).toBe(0)

    fs.writeFileSync(carouselStatePath(dir), '{"nextIndex": 7}', 'utf8')
    expect(readBootCarouselState(dir).nextIndex).toBe(3)

    fs.writeFileSync(carouselStatePath(dir), '{"nextIndex": -5}', 'utf8')
    expect(readBootCarouselState(dir).nextIndex).toBe(3)

    fs.writeFileSync(carouselStatePath(dir), '{"nextIndex": "abc"}', 'utf8')
    expect(readBootCarouselState(dir).nextIndex).toBe(0)

    const after = fs.readdirSync(dir)
    expect(after).toEqual(['boot-carousel.json'])
  })

  it('STUDY_BOOT_VARIANT 显式覆盖时不读也不递增轮播计数文件；非法 env 回落自然轮播', () => {
    // 先自然冷启动一次 → slot 0，文件 nextIndex=1
    expect(resolveColdStartBootIndex({ envValue: undefined, configDir: dir, counter: createBootCarouselCounter() })).toBe(0)

    // 强制覆盖 B（bleed-b → 槽位 1），不触碰计数器（仍 nextIndex=1）
    expect(resolveColdStartBootIndex({ envValue: 'Bleed-B', configDir: dir, counter: createBootCarouselCounter() })).toBe(1)
    expect(fs.existsSync(carouselStatePath(dir))).toBe(true)
    expect(readBootCarouselState(dir).nextIndex).toBe(1)

    // 非法 env 忽略，继续自然轮播：得到 slot 1 并把 nextIndex 推到 2
    expect(parseBootVariant('bogus')).toBeNull()
    expect(resolveColdStartBootIndex({ envValue: 'bogus', configDir: dir, counter: createBootCarouselCounter() })).toBe(1)
    expect(readBootCarouselState(dir).nextIndex).toBe(2)
  })
})

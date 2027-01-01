import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { getBootCarouselVariantIndex, resetBootCarouselMemoForTests } from '@electron/lib/boot-carousel'

describe('boot-carousel 冷启动轮播计数（每主进程一次 memo，ABCD 顺序）', () => {
  const tmpDirs: string[] = []

  function makeTmpDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'boot-carousel-'))
    tmpDirs.push(dir)
    return dir
  }

  afterEach(() => {
    resetBootCarouselMemoForTests()
    while (tmpDirs.length) {
      const d = tmpDirs.pop()!
      fs.rmSync(d, { recursive: true, force: true })
    }
  })

  it('连续 5 个新进程依次得到 0,1,2,3,0，文件 nextIndex 递增到 1', () => {
    const dir = makeTmpDir()
    const seq: number[] = []
    for (let i = 0; i < 5; i++) {
      resetBootCarouselMemoForTests() // 模拟新主进程
      seq.push(getBootCarouselVariantIndex(dir))
    }
    expect(seq).toEqual([0, 1, 2, 3, 0])
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'boot-carousel.json'), 'utf8'))
    expect(saved.nextIndex).toBe(1)
  })

  it('同一主进程 memo 连续调用 5 次返回同一值且 nextIndex 只递增 1 次', () => {
    const dir = makeTmpDir()
    const values = [0, 1, 2, 3, 4].map(() => getBootCarouselVariantIndex(dir))
    expect(new Set(values).size).toBe(1)
    expect(values[0]).toBe(0)
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'boot-carousel.json'), 'utf8'))
    expect(saved.nextIndex).toBe(1)
  })

  it('损坏 JSON / 非整数 nextIndex 回落 0；负数按模 4 归一', () => {
    const badJsonDir = makeTmpDir()
    fs.writeFileSync(path.join(badJsonDir, 'boot-carousel.json'), '{not valid json', 'utf8')
    resetBootCarouselMemoForTests()
    expect(getBootCarouselVariantIndex(badJsonDir)).toBe(0)
    expect(JSON.parse(fs.readFileSync(path.join(badJsonDir, 'boot-carousel.json'), 'utf8')).nextIndex).toBe(1)

    const floatDir = makeTmpDir()
    fs.writeFileSync(path.join(floatDir, 'boot-carousel.json'), '{"nextIndex":2.5}', 'utf8')
    resetBootCarouselMemoForTests()
    expect(getBootCarouselVariantIndex(floatDir)).toBe(0)

    const negDir = makeTmpDir()
    fs.writeFileSync(path.join(negDir, 'boot-carousel.json'), '{"nextIndex":-1}', 'utf8')
    resetBootCarouselMemoForTests()
    expect(getBootCarouselVariantIndex(negDir)).toBe(3)
    expect(JSON.parse(fs.readFileSync(path.join(negDir, 'boot-carousel.json'), 'utf8')).nextIndex).toBe(0)
  })

  it('不同 configDir 隔离目录各自独立计数', () => {
    const dirA = makeTmpDir()
    const dirB = makeTmpDir()
    expect(getBootCarouselVariantIndex(dirA)).toBe(0)
    expect(getBootCarouselVariantIndex(dirA)).toBe(0)
    expect(getBootCarouselVariantIndex(dirB)).toBe(0)
    resetBootCarouselMemoForTests()
    expect(getBootCarouselVariantIndex(dirA)).toBe(1)
    expect(getBootCarouselVariantIndex(dirB)).toBe(1)
  })
})

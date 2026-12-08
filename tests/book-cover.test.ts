import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bookCoverDataUrl, ensureBookCover, renderPdfCover, renderPdfPage } from '../electron/lib/book-cover'
import { readBookJson, withBookWriteLock, writeBookJson, type BookJson } from '../electron/lib/books'

const fixture = path.resolve(__dirname, 'fixtures/sample.pdf')
let dir: string

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-book-cover-'))
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('PDF 原封面', () => {
  it('按指定页渲染完整 PDF 页面，保留文字和矢量图形', async () => {
    const png = await renderPdfPage(fixture, 1, 720)

    expect(png.subarray(1, 4).toString()).toBe('PNG')
    expect(png.readUInt32BE(16)).toBe(720)
    expect(png.readUInt32BE(20)).toBeGreaterThan(0)
    expect(png.length).toBeGreaterThan(2_000)
    await expect(renderPdfPage(fixture, 0, 720)).rejects.toThrow()
    await expect(renderPdfPage(fixture, 999, 720)).rejects.toThrow('PDF page out of range')
  })

  it('把没有内嵌图片的矢量 PDF 首页渲染成非空 PNG', async () => {
    const output = path.join(dir, 'cover.png')
    await renderPdfCover(fixture, output)

    const png = fs.readFileSync(output)
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    expect(png.readUInt32BE(16)).toBe(360)
    expect(png.readUInt32BE(20)).toBeGreaterThan(0)
    // 纯白首页也能产生合法 PNG；真实文字渲染必须有明显更多的压缩数据。
    expect(png.length).toBeGreaterThan(2_000)
  })

  it('Electron 30 没有 process.getBuiltinModule 时仍能渲染文字', async () => {
    const original = process.getBuiltinModule
    const output = path.join(dir, 'legacy-electron.png')
    try {
      Object.defineProperty(process, 'getBuiltinModule', { value: undefined, configurable: true })
      await renderPdfCover(fixture, output)
      expect(fs.statSync(output).size).toBeGreaterThan(2_000)
    } finally {
      Object.defineProperty(process, 'getBuiltinModule', { value: original, configurable: true })
    }
  })

  it('只读取书目录内约定的 cover.png，并返回安全 data URL', () => {
    fs.writeFileSync(path.join(dir, 'cover.png'), 'real-cover')
    fs.writeFileSync(path.join(dir, 'other.png'), 'other')
    const cover = { file: 'cover.png', sourcePage: 1 }

    expect(bookCoverDataUrl(dir, cover)).toBe(`data:image/png;base64,${Buffer.from('real-cover').toString('base64')}`)
    expect(bookCoverDataUrl(dir, { file: 'other.png', sourcePage: 1 })).toBeNull()
    expect(bookCoverDataUrl(dir, { file: '../outside.png', sourcePage: 1 })).toBeNull()
  })

  it('旧书首次加载时补齐封面并持久化来源页', async () => {
    const json: BookJson = {
      title: 'Fixture', importedAt: new Date().toISOString(), sourceFile: 'source.pdf',
      hasToc: false, toc: [{ title: 'Fixture', chapterFile: 'chapters/01.md', pageStart: 1, pageEnd: 1 }],
    }
    fs.copyFileSync(fixture, path.join(dir, 'source.pdf'))
    writeBookJson(dir, json)

    const result = await ensureBookCover({ ...json, dir })

    expect(result.cover).toEqual({ file: 'cover.png', sourcePage: 1 })
    expect(readBookJson(dir)?.cover).toEqual(result.cover)
    expect(fs.existsSync(path.join(dir, 'cover.png'))).toBe(true)
  })

  it('封面渲染失败时保留原书籍数据且不抛出', async () => {
    const json: BookJson = {
      title: 'Broken', importedAt: new Date().toISOString(), sourceFile: 'source.pdf',
      hasToc: false, toc: [{ title: 'Broken', chapterFile: 'chapters/01.md', pageStart: 1, pageEnd: 1 }],
    }
    fs.writeFileSync(path.join(dir, 'source.pdf'), 'not a pdf')
    writeBookJson(dir, json)

    const result = await ensureBookCover({ ...json, dir })

    expect(result.cover).toBeUndefined()
    expect(readBookJson(dir)).toEqual(json)
  })

  it('其他元数据写入持锁时，封面补齐静默跳过且不阻断书籍列表', async () => {
    const json: BookJson = {
      title: 'Fixture', importedAt: new Date().toISOString(), sourceFile: 'source.pdf',
      hasToc: false, toc: [{ title: 'Fixture', chapterFile: 'chapters/01.md', pageStart: 1, pageEnd: 1 }],
    }
    fs.copyFileSync(fixture, path.join(dir, 'source.pdf'))
    writeBookJson(dir, json)
    const book = { ...json, dir }
    const write = withBookWriteLock(dir, () => new Promise<void>(resolve => setTimeout(resolve, 50)))

    await expect(ensureBookCover(book)).resolves.toEqual(book)
    await write
  })
})

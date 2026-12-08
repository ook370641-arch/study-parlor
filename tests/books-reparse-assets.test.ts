import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('../electron/lib/book-figures', async importOriginal => {
  const actual = await importOriginal<typeof import('../electron/lib/book-figures')>()
  return {
    ...actual,
    extractBookFigures: vi.fn(async (_pdf: string, pages: string[]) => ({
      pages,
      assets: [{ file: 'assets/p1-figure-1-1.png', data: Buffer.from('new-figure') }],
    })),
  }
})

import { importPdfBook, reparseBook, withBookWriteLock } from '../electron/lib/books'

let lib: string
beforeEach(() => { lib = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-reparse-assets-')) })
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(lib, { recursive: true, force: true }) })

describe('reparse assets rollback and locking', () => {
  it('资产复制失败时恢复 book.json、chapters 和已有同名资产', async () => {
    const dir = (await importPdfBook(lib, path.join(process.cwd(), 'tests/fixtures/sample.pdf'))).dir
    const assetPath = path.join(dir, 'assets/p1-figure-1-1.png')
    fs.writeFileSync(assetPath, 'old-figure')
    const jsonBefore = fs.readFileSync(path.join(dir, 'book.json'), 'utf8')
    const chapterBefore = fs.readFileSync(path.join(dir, 'chapters/01-sample.md'), 'utf8')
    const realCopy = fs.cpSync
    vi.spyOn(fs, 'cpSync').mockImplementation(((source: fs.PathLike, dest: fs.PathLike, options: fs.CopySyncOptions) => {
      if (path.basename(String(dest)) === 'assets') {
        fs.mkdirSync(path.dirname(assetPath), { recursive: true })
        fs.writeFileSync(assetPath, 'partial-new-figure')
        throw new Error('simulated assets copy failure')
      }
      return realCopy(source, dest, options)
    }) as typeof fs.cpSync)

    await expect(reparseBook(lib, dir)).rejects.toThrow(/simulated assets copy failure/)

    expect(fs.readFileSync(path.join(dir, 'book.json'), 'utf8')).toBe(jsonBefore)
    expect(fs.readFileSync(path.join(dir, 'chapters/01-sample.md'), 'utf8')).toBe(chapterBefore)
    expect(fs.readFileSync(assetPath, 'utf8')).toBe('old-figure')
  })

  it('同一本书已有重解析在途时拒绝并发写入', async () => {
    const dir = (await importPdfBook(lib, path.join(process.cwd(), 'tests/fixtures/sample.pdf'))).dir
    const first = reparseBook(lib, dir)
    await expect(reparseBook(lib, dir)).rejects.toThrow(/REPARSE_IN_PROGRESS/)
    await first
  })

  it('封面和全书导读与重解析共用同一把按书写入锁', async () => {
    const dir = (await importPdfBook(lib, path.join(process.cwd(), 'tests/fixtures/sample.pdf'))).dir
    const write = withBookWriteLock(dir, () => new Promise<void>(resolve => setTimeout(resolve, 50)))
    await expect(reparseBook(lib, dir)).rejects.toThrow(/REPARSE_IN_PROGRESS/)
    await write
  })
})

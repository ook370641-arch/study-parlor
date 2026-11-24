import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import matter from 'gray-matter'
import { scanNotes } from '../electron/lib/notes'
import { writeBookJson } from '../electron/lib/books'

let lib: string

beforeEach(() => {
  lib = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-book-note-cover-'))
  fs.mkdirSync(path.join(lib, 'notes', 'covers'), { recursive: true })
  fs.mkdirSync(path.join(lib, 'notes'), { recursive: true })
})

afterEach(() => {
  fs.rmSync(lib, { recursive: true, force: true })
})

describe('书籍笔记原封面', () => {
  it('PDF 原封面优先于书籍笔记已有的生成封面', () => {
    const bookDir = path.join(lib, 'books', 'My Book')
    fs.mkdirSync(bookDir, { recursive: true })
    fs.writeFileSync(path.join(bookDir, 'cover.png'), 'pdf-cover')
    writeBookJson(bookDir, {
      title: 'My Book', importedAt: new Date().toISOString(), sourceFile: 'source.pdf', hasToc: false,
      toc: [{ title: 'Chapter', chapterFile: 'chapters/01.md', pageStart: 1, pageEnd: 1 }],
      cover: { file: 'cover.png', sourcePage: 1 },
    })
    fs.writeFileSync(path.join(lib, 'notes', 'covers', 'generated.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
    fs.writeFileSync(path.join(lib, 'notes', 'note.md'), matter.stringify('body', {
      title: 'My Book · Chapter', url: '', source: 'book', book: 'My Book', chapter: 'Chapter',
      rating: 0, summary: '', highlight: '', collected_at: '2026-11-23', cover: 'notes/covers/generated.svg',
    }))

    const [note] = scanNotes(lib)

    expect(note.coverUrl).toBe(`data:image/png;base64,${Buffer.from('pdf-cover').toString('base64')}`)
  })
})

import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import matter from 'gray-matter'
import { sanitizeNoteFilename, serializeNote, parseNoteFile, scanNotes, createNoteFile, updateNoteMeta, importReadNotes, hashNoteRaw, composeAiNoteBody, applyAiNote } from '@electron/lib/notes'

let lib: string
beforeEach(() => { lib = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-test-')) })
afterEach(() => { fs.rmSync(lib, { recursive: true, force: true }) })

describe('sanitizeNoteFilename', () => {
  it('去除非法字符并截断', () => {
    expect(sanitizeNoteFilename('a/b\\c:d*e?f"g<h>i|j')).toBe('abcdefghij')
    expect(sanitizeNoteFilename('x'.repeat(100))).toHaveLength(80)
    expect(sanitizeNoteFilename('   ')).toBe('untitled')
  })
})

describe('serializeNote / parseNoteFile 往返', () => {
  it('字段全量往返', () => {
    const meta = { title: 'T', url: 'https://a.b/c', source: 'book' as const, book: '书', bookScope: 'whole' as const, rating: 4, summary: 's', highlight: 'h', collected_at: '2026-10-20T00:00:00.000Z', read_at: '2026-10-18T00:00:00.000Z', archived_at: '2026-12-08T00:00:00.000Z', cover: 'notes/covers/t.svg', ai_generated_at: '2026-11-05T00:00:00.000Z' }
    const raw = serializeNote(meta, '正文内容')
    const entry = parseNoteFile('notes/t.md', raw)
    expect(entry.meta).toEqual(meta)
    expect(entry.parseError).toBeUndefined()
  })
  it('缺省字段补默认：rating=0，summary/highlight 空串，source=unknown', () => {
    const entry = parseNoteFile('notes/x.md', '---\ntitle: X\n---\nbody')
    expect(entry.meta.rating).toBe(0)
    expect(entry.meta.source).toBe('unknown')
  })
  it('frontmatter 损坏 → parseError: true，不抛', () => {
    const entry = parseNoteFile('notes/bad.md', '---\n: [broken\n---\nx')
    expect(entry.parseError).toBe(true)
  })
})

describe('AI 笔记写回', () => {
  it('只在原笔迹非空时追加附录，且原 content 逐字保留', () => {
    const originalContent = '\n![内嵌](data:image/png;base64,AAAA)\n'
    expect(composeAiNoteBody('AI 正文', originalContent)).toBe(`AI 正文\n\n---\n\n## 原笔迹\n\n${originalContent}`)
    expect(composeAiNoteBody('AI 正文', '')).toBe('AI 正文')
  })

  it('原子写回保留未知 frontmatter，并同时写入正文和永久标记', () => {
    const created = createNoteFile(lib, { title: 'A', url: 'https://a' })
    const absolutePath = path.join(lib, created.path)
    const originalContent = '\n原笔迹  \n\n![图](data:image/png;base64,AAAA)\n'
    const raw = `---\ntitle: A\nurl: https://a\nsource: anthropic\ncustom_field: keep\n---\n${originalContent}`
    fs.writeFileSync(absolutePath, raw, 'utf8')
    const generatedAt = '2026-11-05T01:02:03.000Z'

    const result = applyAiNote(lib, created.path, { aiBody: 'AI 正文', baseRawHash: hashNoteRaw(raw), aiGeneratedAt: generatedAt })
    const written = fs.readFileSync(absolutePath, 'utf8')
    const parsed = matter(written)

    expect(result.body).toBe(composeAiNoteBody('AI 正文', originalContent))
    expect(parsed.data.custom_field).toBe('keep')
    expect(parsed.data.ai_generated_at).toBe(generatedAt)
    expect(parsed.content).toBe(result.body)
  })

  it('生成期间发生编辑时拒绝覆盖', () => {
    const created = createNoteFile(lib, { title: 'A', url: 'https://a', body: '原文' })
    const absolutePath = path.join(lib, created.path)
    const raw = fs.readFileSync(absolutePath, 'utf8')
    const baseRawHash = hashNoteRaw(raw)
    fs.writeFileSync(absolutePath, `${raw}\n新编辑`, 'utf8')

    expect(() => applyAiNote(lib, created.path, { aiBody: 'AI', baseRawHash, aiGeneratedAt: '2026-11-05T00:00:00.000Z' })).toThrow('NOTE_CHANGED')
    expect(fs.readFileSync(absolutePath, 'utf8')).toBe(`${raw}\n新编辑`)
  })

  it('整书笔记可再次生成，旧 AI 正文不会进入原笔迹', () => {
    const created = createNoteFile(lib, { title: '书 · 整书笔记', url: '', source: 'book', book: '书', bookScope: 'whole', body: '已有全书笔记' })
    const absolutePath = path.join(lib, created.path)
    const firstRaw = fs.readFileSync(absolutePath, 'utf8')
    applyAiNote(lib, created.path, { aiBody: '第一版 AI', baseRawHash: hashNoteRaw(firstRaw), aiGeneratedAt: '2026-11-05T00:00:00.000Z' })

    const secondRaw = fs.readFileSync(absolutePath, 'utf8')
    const result = applyAiNote(lib, created.path, { aiBody: '第二版 AI', baseRawHash: hashNoteRaw(secondRaw), aiGeneratedAt: '2026-11-06T00:00:00.000Z' })

    expect(result.body).toBe('第二版 AI\n\n---\n\n## 原笔迹\n\n已有全书笔记\n')
    expect(result.body).not.toContain('第一版 AI')
    expect(matter(fs.readFileSync(absolutePath, 'utf8')).data.ai_generated_at).toBe('2026-11-06T00:00:00.000Z')
  })

  it('整书原笔迹为空时，再次生成也不会吞入旧 AI 正文', () => {
    const created = createNoteFile(lib, { title: '书 · 整书笔记', url: '', source: 'book', book: '书', bookScope: 'whole' })
    const absolutePath = path.join(lib, created.path)
    const firstRaw = fs.readFileSync(absolutePath, 'utf8')
    const first = applyAiNote(lib, created.path, { aiBody: '第一版 AI', baseRawHash: hashNoteRaw(firstRaw), aiGeneratedAt: '2026-11-05T00:00:00.000Z' })
    expect(first.body).toBe('第一版 AI\n\n---\n\n## 原笔迹\n\n')

    const secondRaw = fs.readFileSync(absolutePath, 'utf8')
    const second = applyAiNote(lib, created.path, { aiBody: '第二版 AI', baseRawHash: hashNoteRaw(secondRaw), aiGeneratedAt: '2026-11-06T00:00:00.000Z' })
    expect(second.body).toBe('第二版 AI\n\n---\n\n## 原笔迹\n\n')
  })
})

describe('createNoteFile / scanNotes', () => {
  it('自动建 notes/ 目录，重名加 -HHMM 后缀，scan 按 collected_at 新→旧', () => {
    const a = createNoteFile(lib, { title: 'Hello', url: 'https://a/1' })
    const bname = createNoteFile(lib, { title: 'Hello', url: 'https://a/2' })
    expect(a.path).toBe('notes/Hello.md')
    expect(bname.path).toMatch(/^notes\/Hello-\d{4}\.md$/)
    const list = scanNotes(lib)
    expect(list).toHaveLength(2)
    expect(list.every(e => e.meta.title === 'Hello')).toBe(true)
  })
  it('过滤助手伴生文件（.assistant/.annotations/.guide.md）', () => {
    createNoteFile(lib, { title: 'Real', url: 'https://a/1' })
    fs.writeFileSync(path.join(lib, 'notes', 'Real.assistant.md'), '# 伴生', 'utf8')
    fs.writeFileSync(path.join(lib, 'notes', 'Real.annotations.md'), '# 批注', 'utf8')
    fs.writeFileSync(path.join(lib, 'notes', 'Real.guide.md'), '# 导读', 'utf8')
    const list = scanNotes(lib)
    expect(list).toHaveLength(1)
    expect(list[0].path).toBe('notes/Real.md')
  })

  it('远程封面缺失时，从已读原文的首张本地配图提供兜底封面', () => {
    const url = 'https://www.anthropic.com/research/components-of-agent-memory'
    const noteUrl = `${url}/`
    const articleDir = path.join(lib, 'Anthropic博客', '2026-11')
    const assetsDir = path.join(articleDir, '.assets')
    fs.mkdirSync(assetsDir, { recursive: true })
    const articlePath = path.join(articleDir, 'article.md')
    fs.writeFileSync(articlePath, '---\ntitle: Article\n---\n正文\n\n![封面](./.assets/first.png)\n', 'utf8')
    fs.writeFileSync(path.join(assetsDir, 'first.png'), 'local-image')
    fs.writeFileSync(path.join(lib, 'Anthropic博客', '.collection.json'), JSON.stringify({
      version: 1, entries: [], dismissed: [], history: [],
      read: [{ sourceUrl: url, title: 'Article', filePath: articlePath, readAt: '2026-12-08T00:00:00.000Z' }],
    }), 'utf8')
    createNoteFile(lib, { title: 'Article note', url: noteUrl, source: 'anthropic' })

    const readSpy = vi.spyOn(fs, 'readFileSync')
    try {
      const note = scanNotes(lib).find(entry => entry.meta.url === noteUrl)
      expect(note?.sourceCoverUrl).toBe(`data:image/png;base64,${Buffer.from('local-image').toString('base64')}`)
      const imagePath = path.join(assetsDir, 'first.png')
      const readsAfterFirstScan = readSpy.mock.calls.filter(([file]) => file === imagePath).length
      expect(readsAfterFirstScan).toBe(1)

      scanNotes(lib)
      expect(readSpy.mock.calls.filter(([file]) => file === imagePath)).toHaveLength(readsAfterFirstScan)
    } finally {
      readSpy.mockRestore()
    }
  })

  it('远程封面已存在时不生成本地 base64 兜底', () => {
    const url = 'https://www.anthropic.com/research/with-remote-cover'
    const articleDir = path.join(lib, 'Anthropic博客', '2026-11')
    const assetsDir = path.join(articleDir, '.assets')
    fs.mkdirSync(assetsDir, { recursive: true })
    const articlePath = path.join(articleDir, 'remote.md')
    fs.writeFileSync(articlePath, '---\ntitle: Remote\n---\n![封面](./.assets/remote.png)\n', 'utf8')
    fs.writeFileSync(path.join(assetsDir, 'remote.png'), 'local-image')
    fs.writeFileSync(path.join(lib, 'Anthropic博客', '.collection.json'), JSON.stringify({
      version: 1, entries: [], dismissed: [], history: [],
      read: [{ sourceUrl: url, title: 'Remote', filePath: articlePath, readAt: '2026-12-08T00:00:00.000Z' }],
    }), 'utf8')
    fs.writeFileSync(path.join(lib, 'Anthropic博客', '.cache.json'), JSON.stringify({
      articleMetaCache: { [url]: { title: 'Remote', publishedAt: null, summary: null, imageUrl: 'https://cdn.example.com/remote.png' } },
    }), 'utf8')
    createNoteFile(lib, { title: 'Remote note', url, source: 'anthropic' })

    const note = scanNotes(lib).find(entry => entry.meta.url === url)
    expect(note?.sourceCoverUrl).toBeUndefined()
  })

  it('博客列表已有原图时不使用正文配图代替封面', () => {
    const url = 'https://www.anthropic.com/research/with-listed-cover'
    const articleDir = path.join(lib, 'Anthropic博客', '2026-11')
    const assetsDir = path.join(articleDir, '.assets')
    fs.mkdirSync(assetsDir, { recursive: true })
    const articlePath = path.join(articleDir, 'listed.md')
    fs.writeFileSync(articlePath, '---\ntitle: Listed\n---\n![正文配图](./.assets/listed.png)\n', 'utf8')
    fs.writeFileSync(path.join(assetsDir, 'listed.png'), 'local-image')
    fs.writeFileSync(path.join(lib, 'Anthropic博客', '.collection.json'), JSON.stringify({
      version: 1, entries: [], dismissed: [], history: [],
      read: [{ sourceUrl: url, title: 'Listed', filePath: articlePath, readAt: '2026-12-08T00:00:00.000Z' }],
    }), 'utf8')
    fs.writeFileSync(path.join(lib, 'Anthropic博客', '.cache.json'), JSON.stringify({
      articles: [{ url, title: 'Listed', summary: null, publishedAt: null, imageUrl: 'https://assets.claude.com/listed.jpg', section: 'research', isSaved: true }],
      articleMetaCache: {},
    }), 'utf8')
    createNoteFile(lib, { title: 'Listed note', url, source: 'anthropic' })

    const note = scanNotes(lib).find(entry => entry.meta.url === url)
    expect(note).toBeDefined()
    expect(note?.sourceCoverUrl).toBeUndefined()
  })
})

describe('updateNoteMeta', () => {
  it('只改 frontmatter 指定字段，body 原样保留', () => {
    const { path: p } = createNoteFile(lib, { title: 'A', url: 'https://a' })
    fs.writeFileSync(path.join(lib, p), serializeNote(parseNoteFile(p, fs.readFileSync(path.join(lib, p), 'utf8')).meta, '我的正文'), 'utf8')
    updateNoteMeta(lib, p, { rating: 5, summary: '好文' })
    const raw = fs.readFileSync(path.join(lib, p), 'utf8')
    const entry = parseNoteFile(p, raw)
    expect(entry.meta.rating).toBe(5)
    expect(entry.meta.summary).toBe('好文')
    expect(raw).toContain('我的正文')
  })

  it('归档写入时间，恢复时移除归档字段且保留正文', () => {
    const { path: p } = createNoteFile(lib, { title: 'A', url: 'https://a', body: '正文' })
    updateNoteMeta(lib, p, { archived_at: '2026-12-08T00:00:00.000Z' })
    expect(parseNoteFile(p, fs.readFileSync(path.join(lib, p), 'utf8')).meta.archived_at).toBe('2026-12-08T00:00:00.000Z')

    updateNoteMeta(lib, p, { archived_at: undefined })
    const raw = fs.readFileSync(path.join(lib, p), 'utf8')
    expect(parseNoteFile(p, raw).meta.archived_at).toBeUndefined()
    expect(raw).toContain('正文')
  })
})

describe('importReadNotes', () => {
  it('从 .collection.json 导入 read 列表；幂等，第二次全 skip', () => {
    const dir = path.join(lib, 'Anthropic博客')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, '.collection.json'), JSON.stringify({
      version: 1, entries: [], dismissed: [], history: [],
      read: [
        { sourceUrl: 'https://anthropic.com/a', title: 'Article A', filePath: 'Anthropic博客/a.md', readAt: '2026-10-01T00:00:00.000Z' },
        { sourceUrl: 'https://anthropic.com/b', title: 'Article B', filePath: 'Anthropic博客/b.md', readAt: '2026-10-02T00:00:00.000Z' },
      ],
    }), 'utf8')
    const r1 = importReadNotes(lib)
    expect(r1).toEqual({ created: 2, skipped: 0 })
    const r2 = importReadNotes(lib)
    expect(r2).toEqual({ created: 0, skipped: 2 })
    const list = scanNotes(lib)
    expect(list.map(e => e.meta.url).sort()).toEqual(['https://anthropic.com/a', 'https://anthropic.com/b'])
    expect(list.every(e => e.meta.source === 'anthropic')).toBe(true)
    expect(list.find(e => e.meta.title === 'Article A')?.meta.read_at).toBe('2026-10-01T00:00:00.000Z')
  })
})

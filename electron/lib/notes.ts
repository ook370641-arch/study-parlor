import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import matter from 'gray-matter'
import type { NoteEntry, NoteMeta, NoteSource } from '@shared/index'
import { loadCollection } from './blog-collection'
import { assertInsideRoots } from './writing-tree'
import { noteCoverDataUrl } from './note-covers'
import { scanBooks } from './books'
import { bookCoverDataUrl } from './book-cover'
import { countTextWords } from './text-stats'
import { loadBlogCache } from './library-data'
import { noteCoverImageUrl } from '../../src/lib/note-cover'

export const NOTES_DIR = 'notes'

const ILLEGAL = /[\\/:*?"<>|]/g

const SIDECAR_PATTERN = /\.(assistant|annotations|guide)\.md$/

export function sanitizeNoteFilename(title: string): string {
  const cleaned = title.replace(ILLEGAL, '').trim().slice(0, 80)
  return cleaned || 'untitled'
}

export function serializeNote(meta: NoteMeta, body: string): string {
  return matter.stringify(body, meta as unknown as Record<string, unknown>)
}

function emptyMeta(): NoteMeta {
  return { title: '', url: '', source: 'unknown', rating: 0, summary: '', highlight: '', collected_at: '' }
}

function iso(v: unknown): string {
  if (typeof v === 'string') return v
  if (v instanceof Date) return v.toISOString()
  return ''
}

function validSource(v: unknown): NoteSource {
  return v === 'anthropic' || v === 'web' || v === 'book' || v === 'unknown' ? v : 'unknown'
}

function validRating(v: unknown): number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 5 ? v : 0
}

export function parseNoteFile(relPath: string, raw: string): NoteEntry {
  try {
    const d = matter(raw)
    const fm = (d.data ?? {}) as Record<string, unknown>
    const meta: NoteMeta = {
      title: typeof fm.title === 'string' ? fm.title : '',
      url: typeof fm.url === 'string' ? fm.url : '',
      source: validSource(fm.source),
      rating: validRating(fm.rating),
      summary: typeof fm.summary === 'string' ? fm.summary : '',
      highlight: typeof fm.highlight === 'string' ? fm.highlight : '',
      collected_at: iso(fm.collected_at),
    }
    const readAt = iso(fm.read_at)
    if (readAt) meta.read_at = readAt
    const archivedAt = iso(fm.archived_at)
    if (archivedAt) meta.archived_at = archivedAt
    if (typeof fm.book === 'string' && fm.book) meta.book = fm.book
    if (fm.bookScope === 'whole') meta.bookScope = 'whole'
    if (typeof fm.chapter === 'string' && fm.chapter) meta.chapter = fm.chapter
    if (typeof fm.cover === 'string' && fm.cover) meta.cover = fm.cover
    const aiGeneratedAt = iso(fm.ai_generated_at)
    if (aiGeneratedAt) meta.ai_generated_at = aiGeneratedAt
    return { path: relPath, meta, wordCount: countTextWords(d.content) }
  } catch {
    return { path: relPath, meta: emptyMeta(), parseError: true }
  }
}

export function hashNoteRaw(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex')
}

export function composeAiNoteBody(aiBody: string, originalContent: string): string {
  if (!originalContent) return aiBody
  return `${aiBody}\n\n---\n\n## 原笔迹\n\n${originalContent}`
}

const WHOLE_BOOK_ORIGINAL_MARKER = '\n\n---\n\n## 原笔迹\n\n'

function wholeBookOriginal(content: string): string {
  const markerIndex = content.indexOf(WHOLE_BOOK_ORIGINAL_MARKER)
  const original = markerIndex < 0 ? content : content.slice(markerIndex + WHOLE_BOOK_ORIGINAL_MARKER.length)
  return original.trim() ? original : ''
}

export function applyAiNote(
  lib: string,
  rel: string,
  args: { aiBody: string; baseRawHash: string; aiGeneratedAt: string },
): { body: string } {
  const absolutePath = assertInsideRoots(lib, rel)
  const raw = fs.readFileSync(absolutePath, 'utf8')
  const parsed = matter(raw)
  const wholeBook = parsed.data.bookScope === 'whole'
  if (!wholeBook && iso(parsed.data.ai_generated_at)) {
    const error = new Error('ALREADY_GENERATED') as Error & { code: string }
    error.code = 'ALREADY_GENERATED'
    throw error
  }
  if (hashNoteRaw(raw) !== args.baseRawHash) {
    const error = new Error('NOTE_CHANGED') as Error & { code: string }
    error.code = 'NOTE_CHANGED'
    throw error
  }
  const original = wholeBook ? wholeBookOriginal(parsed.content) : parsed.content
  const body = wholeBook ? `${args.aiBody}${WHOLE_BOOK_ORIGINAL_MARKER}${original}` : composeAiNoteBody(args.aiBody, original)
  const temporaryPath = `${absolutePath}.${process.pid}.${Date.now()}.tmp`
  try {
    fs.writeFileSync(temporaryPath, matter.stringify(body, { ...parsed.data, ai_generated_at: args.aiGeneratedAt }), 'utf8')
    fs.renameSync(temporaryPath, absolutePath)
  } catch (error) {
    fs.rmSync(temporaryPath, { force: true })
    throw error
  }
  return { body }
}

function notesDirAbs(lib: string): string {
  const dir = path.join(lib, NOTES_DIR)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  return dir
}

function uniqueNoteName(absDir: string, base: string): string {
  let candidate = `${base}.md`
  let n = 1
  while (fs.existsSync(path.join(absDir, candidate))) {
    const now = new Date()
    const pad = (v: number) => String(v).padStart(2, '0')
    const suffix = pad(now.getHours()) + pad(now.getMinutes())
    candidate = n === 1 ? `${base}-${suffix}.md` : `${base}-${suffix}-${n}.md`
    n++
  }
  return candidate
}

export function scanNotes(lib: string): NoteEntry[] {
  const dir = notesDirAbs(lib)
  const bookCovers = new Map(scanBooks(lib).map(book => [book.title, bookCoverDataUrl(book.dir, book.cover)]))
  const collection = loadCollection(lib)
  const blogCache = loadBlogCache(lib).cache
  const articleMetaCache = blogCache.articleMetaCache ?? {}
  const articleFiles = new Map<string, string>()
  for (const entry of [...collection.entries, ...collection.read, ...(collection.archived ?? [])]) {
    if (entry.filePath) {
      articleFiles.set(entry.sourceUrl, entry.filePath)
      articleFiles.set(entry.sourceUrl.endsWith('/') ? entry.sourceUrl.slice(0, -1) : `${entry.sourceUrl}/`, entry.filePath)
    }
  }
  const entries = fs
    .readdirSync(dir)
    .filter(f => f.endsWith('.md') && !f.startsWith('.') && !SIDECAR_PATTERN.test(f))
    .map(f => parseNoteFile(`${NOTES_DIR}/${f}`, fs.readFileSync(path.join(dir, f), 'utf8')))
    .map(entry => {
      const pdfCover = entry.meta.source === 'book' && entry.meta.book ? bookCovers.get(entry.meta.book) : null
      const coverUrl = pdfCover ?? (entry.meta.cover ? noteCoverDataUrl(lib, entry.meta.cover) : null)
      const sourceCoverUrl = !coverUrl && entry.meta.source === 'anthropic'
        && !noteCoverImageUrl(entry.meta.url, articleMetaCache, blogCache.articles)
        ? articleSourceCoverDataUrl(lib, articleFiles.get(entry.meta.url))
        : null
      return { ...entry, ...(coverUrl ? { coverUrl } : {}), ...(sourceCoverUrl ? { sourceCoverUrl } : {}) }
    })
  entries.sort((a, b) => b.meta.collected_at.localeCompare(a.meta.collected_at))
  return entries
}

const SOURCE_COVER_MIME: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
}

const sourceCoverCache = new Map<string, {
  articleMtimeMs: number
  assetPath: string
  assetMtimeMs: number
  assetSize: number
  dataUrl: string
}>()

function articleSourceCoverDataUrl(lib: string, articleFile?: string): string | null {
  if (!articleFile) return null
  try {
    const articlePath = assertInsideRoots(lib, articleFile)
    if (!fs.existsSync(articlePath)) return null
    const articleMtimeMs = fs.statSync(articlePath).mtimeMs
    const cached = sourceCoverCache.get(articlePath)
    if (cached && cached.articleMtimeMs === articleMtimeMs && fs.existsSync(cached.assetPath)) {
      const assetStat = fs.statSync(cached.assetPath)
      if (cached.assetMtimeMs === assetStat.mtimeMs && cached.assetSize === assetStat.size) return cached.dataUrl
    }
    const content = matter(fs.readFileSync(articlePath, 'utf8')).content
    for (const match of content.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
      const source = match[1].trim().replace(/^<|>$/g, '').split(/\s+/)[0]
      if (!source || /^(?:[a-z]+:|\/\/)/i.test(source)) continue
      const assetPath = assertInsideRoots(lib, path.resolve(path.dirname(articlePath), source))
      const mime = SOURCE_COVER_MIME[path.extname(assetPath).toLowerCase()]
      if (!mime || !fs.existsSync(assetPath) || !fs.statSync(assetPath).isFile()) continue
      const assetStat = fs.statSync(assetPath)
      const dataUrl = `data:${mime};base64,${fs.readFileSync(assetPath).toString('base64')}`
      sourceCoverCache.set(articlePath, { articleMtimeMs, assetPath, assetMtimeMs: assetStat.mtimeMs, assetSize: assetStat.size, dataUrl })
      return dataUrl
    }
    sourceCoverCache.delete(articlePath)
  } catch {
    // 原文或配图已移动时保留来源渐变，不影响笔记列表。
  }
  return null
}

export function createNoteFile(
  lib: string,
  a: { title: string; url: string; source?: NoteSource; book?: string; bookScope?: 'whole'; chapter?: string; body?: string }
): { path: string } {
  const dir = notesDirAbs(lib)
  const name = uniqueNoteName(dir, sanitizeNoteFilename(a.title))
  const meta: NoteMeta = {
    title: a.title,
    url: a.url,
    source: a.source ?? 'unknown',
    rating: 0,
    summary: '',
    highlight: '',
    collected_at: new Date().toISOString(),
    ...(a.book ? { book: a.book } : {}),
    ...(a.bookScope ? { bookScope: a.bookScope } : {}),
    ...(a.chapter ? { chapter: a.chapter } : {}),
  }
  fs.writeFileSync(path.join(dir, name), serializeNote(meta, a.body ?? ''), 'utf8')
  return { path: `${NOTES_DIR}/${name}` }
}

export function updateNoteMeta(lib: string, rel: string, patch: Partial<NoteMeta>): void {
  const abs = assertInsideRoots(lib, rel)
  const d = matter(fs.readFileSync(abs, 'utf8'))
  const merged = { ...d.data, ...patch }
  if ('archived_at' in patch && patch.archived_at === undefined) delete merged.archived_at
  const tmp = abs + '.tmp'
  fs.writeFileSync(tmp, matter.stringify(d.content, merged), 'utf8')
  fs.renameSync(tmp, abs)
}

export function deleteNoteFile(lib: string, rel: string): void {
  fs.rmSync(assertInsideRoots(lib, rel))
}

export function importReadNotes(lib: string): { created: number; skipped: number } {
  const read = loadCollection(lib).read
  const existingUrls = new Set(scanNotes(lib).map(e => e.meta.url))
  let created = 0
  let skipped = 0
  for (const entry of read) {
    if (existingUrls.has(entry.sourceUrl)) {
      skipped++
      continue
    }
    const title = entry.title || entry.sourceUrl.split('/').pop() || 'untitled'
    const { path: rel } = createNoteFile(lib, { title, url: entry.sourceUrl, source: 'anthropic' })
    updateNoteMeta(lib, rel, { source: 'anthropic', read_at: entry.readAt, collected_at: entry.readAt })
    existingUrls.add(entry.sourceUrl)
    created++
  }
  return { created, skipped }
}

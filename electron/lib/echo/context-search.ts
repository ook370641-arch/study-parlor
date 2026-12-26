import fs from 'node:fs'
import path from 'node:path'
import matter from 'gray-matter'
import type { EchoContextSearchItem, EchoDomainKey } from '@shared/echo'
import { ECHO_DOMAIN_OPTIONS } from '../../../src/types/echo'
import { assertAllowedLibraryRead } from './storage'
import { loadUnifiedSummaryEntries } from '../writing-catalog'
import { readBriefingCurrentSnapshot } from '../briefing/change-journal'

type IndexEntry = {
  itemId: string
  domain: EchoDomainKey
  relativePath: string
  absPath?: string
  title: string
  tags: string[]
  summary: string
  body: string
  mtimeMs: number
  size: number
  guideMtimeMs?: number
}
type CacheShape = { catalogStamp: string; entries: IndexEntry[] }
const indexCache = new Map<string, CacheShape>()
const SIDECAR_RE = /\.(guide|assistant|annotations)\.md$/i

function isSearchableMd(name: string): boolean {
  return !name.startsWith('.') && name.toLowerCase().endsWith('.md') && !SIDECAR_RE.test(name)
}

function collectFiles(dir: string, out: string[]): void {
  if (!fs.existsSync(dir)) return
  let entries: fs.Dirent[] = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) collectFiles(full, out)
    else if (e.isFile() && isSearchableMd(e.name)) out.push(full)
  }
}

function catalogStampOf(libraryPath: string): string {
  try {
    const st = fs.statSync(path.join(libraryPath, '.catalog.json'))
    return `${st.mtimeMs}|${st.size}`
  } catch { return '0' }
}

function guideSummaryOf(abs: string): { summary: string; mtimeMs?: number } {
  try {
    const gp = abs.replace(/\.md$/i, '.guide.md')
    if (!fs.existsSync(gp)) return { summary: '' }
    const st = fs.statSync(gp)
    const body = matter(fs.readFileSync(gp, 'utf8')).content.replace(/^\s*#\s+背景\s*\n+/, '')
    const bg = (body.split(/\n##\s+/)[0] || '').replace(/\s+/g, ' ').trim()
    return { summary: bg.slice(0, 320), mtimeMs: st.mtimeMs }
  } catch { return { summary: '' } }
}

function buildIndex(libraryPath: string): IndexEntry[] {
  const key = path.resolve(libraryPath)
  const prev = indexCache.get(key)
  const stamp = catalogStampOf(libraryPath)
  if (prev && prev.catalogStamp === stamp) {
    const allValid = prev.entries.every(e => {
      if (!e.absPath) return true
      try {
        const st = fs.statSync(e.absPath)
        let gm = 0
        try { gm = fs.statSync(e.absPath.replace(/\.md$/i, '.guide.md')).mtimeMs } catch { gm = 0 }
        return st.mtimeMs === e.mtimeMs && st.size === e.size && gm === (e.guideMtimeMs ?? 0)
      } catch { return false }
    })
    if (allValid) return prev.entries
  }
  const catalogEntries = new Map<string, { title?: string; summary?: string }>()
  for (const e of loadUnifiedSummaryEntries(libraryPath)) {
    if (e.relativePath) catalogEntries.set(e.relativePath, { title: e.title, summary: e.summary })
  }
  const prevByPath = new Map((prev?.entries ?? []).filter(e => e.absPath).map(e => [e.absPath!, e]))
  const next: IndexEntry[] = []
  for (const domain of ECHO_DOMAIN_OPTIONS) {
    const files: string[] = []
    for (const d of domain.dirs) collectFiles(path.join(libraryPath, d), files)
    for (const abs of files) {
      try {
        const st = fs.statSync(abs)
        const cached = prevByPath.get(abs)
        const rel = path.relative(libraryPath, abs).split(path.sep).join('/')
        const cat = catalogEntries.get(rel)
        const catSummary = cat?.summary?.trim() || ''
        let guideMtimeMs = 0
        try { guideMtimeMs = fs.statSync(abs.replace(/\.md$/i, '.guide.md')).mtimeMs } catch { guideMtimeMs = 0 }
        if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size && (cached.guideMtimeMs ?? 0) === guideMtimeMs && (!catSummary || cached.summary === catSummary)) {
          next.push(cached)
          continue
        }
        const raw = fs.readFileSync(abs, 'utf8')
        const parsed = matter(raw)
        const body = parsed.content.trim()
        const firstHeading = body.match(/^#\s+(.+)$/m)?.[1]?.trim()
        const title = cat?.title || (typeof parsed.data.title === 'string' && parsed.data.title) || firstHeading || path.basename(abs, '.md')
        const tags = Array.isArray(parsed.data.tags) ? parsed.data.tags.map(String) : []
        const fmSummary = (typeof parsed.data.progress_summary === 'string' && parsed.data.progress_summary.trim()) ? parsed.data.progress_summary.trim() : (typeof parsed.data.summary === 'string' && parsed.data.summary.trim() ? parsed.data.summary.trim() : '')
        const gs = guideSummaryOf(abs).summary
        const summary = catSummary || fmSummary || gs || body.replace(/\s+/g, ' ').slice(0, 160)
        next.push({ itemId: rel, domain: domain.key, relativePath: rel, absPath: abs, title, tags, summary, body: body.replace(/\s+/g, ' '), mtimeMs: st.mtimeMs, size: st.size, guideMtimeMs })
      } catch { /* 单文件失败跳过 */ }
    }
  }
  // 远端发现列表里尚未保存为本地 .md 的条目：摘要与正文快照都来自共享库。
  const existingPaths = new Set(next.map(n => n.relativePath))
  for (const e of loadUnifiedSummaryEntries(libraryPath)) {
    if (e.relativePath || existingPaths.has(e.itemId)) continue
    const body = readBriefingCurrentSnapshot(libraryPath, e.itemId) || e.summary
    next.push({
      itemId: e.itemId, domain: e.domain, relativePath: e.itemId, title: e.title,
      tags: e.tags ?? [], summary: e.summary, body: body.replace(/\s+/g, ' '),
      mtimeMs: e.mtimeMs ?? 0, size: body.length,
    })
  }
  indexCache.set(key, { catalogStamp: catalogStampOf(libraryPath), entries: next })
  return next
}

export function searchParlorContext(
  libraryPath: string,
  query: string,
  opts: { domains?: string[]; disabledDomains?: string[]; limit?: number } = {},
): EchoContextSearchItem[] {
  const q = query.trim()
  if (!q) return []
  const tokens = q.split(/[\s,，、]+/).filter(t => t.length >= 1).slice(0, 8)
  const limit = Math.min(Math.max(opts.limit ?? 6, 1), 20)
  const disabled = new Set(opts.disabledDomains ?? [])
  const allowed = opts.domains?.length ? opts.domains : ECHO_DOMAIN_OPTIONS.map(d => d.key)
  const results: { entry: IndexEntry; score: number }[] = []

  for (const entry of buildIndex(libraryPath)) {
    if (disabled.has(entry.domain) || !allowed.includes(entry.domain)) continue
    const title = entry.title.toLowerCase()
    const tags = entry.tags.join(' ').toLowerCase()
    const summary = entry.summary.toLowerCase()
    const body = entry.body.toLowerCase()
    let score = 0
    for (const t of tokens) {
      const tl = t.toLowerCase()
      if (title.includes(tl)) score += 12
      if (tags.includes(tl)) score += 8
      if (summary.includes(tl)) score += 7
      if (body.includes(tl)) score += 2
    }
    if (score <= 0) continue
    results.push({ entry, score })
  }

  results.sort((a, b) => b.score - a.score || b.entry.mtimeMs - a.entry.mtimeMs)
  return results.slice(0, limit).map(({ entry }) => {
    const body = entry.body
    const lower = body.toLowerCase()
    const hitToken = tokens.find(t => lower.includes(t.toLowerCase()))
    let snippet = entry.summary.slice(0, 220)
    if (hitToken) {
      const idx = lower.indexOf(hitToken.toLowerCase())
      snippet = body.slice(Math.max(0, idx - 70), idx + hitToken.length + 150)
    }
    return { itemId: entry.itemId, domain: entry.domain, relativePath: entry.relativePath, title: entry.title, summary: entry.summary, snippet }
  })
}

export function readParlorItems(
  libraryPath: string,
  itemIds: string[],
  maxCharsPerItem = 6000,
  offset = 0,
): { itemId: string; content: string; truncated: boolean; offset: number; totalChars: number }[] {
  const start = Math.max(0, Math.floor(offset) || 0)
  const cap = Math.min(Math.max(maxCharsPerItem, 500), 20000)
  return itemIds.slice(0, 8).map(id => {
    if (id.includes('..') || path.isAbsolute(id)) throw new Error('禁止读取学习库以外的路径')
    const candidate = path.resolve(libraryPath, id)
    let raw: string | null = null
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      const abs = assertAllowedLibraryRead(libraryPath, id)
      raw = fs.readFileSync(abs, 'utf8')
    } else {
      raw = readBriefingCurrentSnapshot(libraryPath, id)
      if (raw == null) throw new Error(`文件不存在且无可读快照：${id}`)
    }
    const slice = raw.slice(start, start + cap)
    const truncated = start + cap < raw.length
    return {
      itemId: id,
      content: slice + (truncated ? `\n\n[已截断，原文共 ${raw.length} 字，下一页 offset=${start + cap}]` : ''),
      truncated, offset: start, totalChars: raw.length,
    }
  })
}

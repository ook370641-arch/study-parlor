import fs from 'node:fs'
import path from 'node:path'
import matter from 'gray-matter'
import type { EchoContextSearchItem, EchoDomainKey } from '@shared/echo'
import { ECHO_DOMAIN_OPTIONS } from '../../../src/types/echo'
import { assertAllowedLibraryRead } from './storage'
import { loadCatalog } from '../writing-catalog'

type IndexEntry = { domain: EchoDomainKey; relativePath: string; absPath: string; title: string; tags: string[]; summary: string; body: string; mtimeMs: number; size: number }
type CacheShape = { catalogStamp: string; entries: IndexEntry[] }
const indexCache = new Map<string, CacheShape>()

function collectFiles(dir: string, out: string[]): void {
  if (!fs.existsSync(dir)) return
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) collectFiles(full, out)
    else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) out.push(full)
  }
}

function catalogStampOf(libraryPath: string): string {
  let s = ''
  for (const f of [path.join(libraryPath, 'writing', '.catalog.json'), path.join(libraryPath, 'repository', '.catalog.json')]) {
    try { s += fs.statSync(f).mtimeMs + '|' } catch { s += '0|' }
  }
  return s
}

function buildIndex(libraryPath: string): IndexEntry[] {
  const key = path.resolve(libraryPath)
  const prev = indexCache.get(key)
  const stamp = catalogStampOf(libraryPath)
  if (prev && prev.catalogStamp === stamp) {
    // 快速 mtime 校验不变则直接复用
    if (prev.entries.every(e => { try { const st = fs.statSync(e.absPath); return st.mtimeMs === e.mtimeMs && st.size === e.size } catch { return false } })) {
      return prev.entries
    }
  }
  // 直接调用夜航简报现有目录加载器，复用 .catalog.json 已生成的条目 AI 摘要
  const catalogEntries: Record<string, { title?: string; summary?: string }> = {
    ...loadCatalog(libraryPath, 'writing').entries,
    ...loadCatalog(libraryPath, 'repository').entries,
  }
  const prevByPath = new Map((prev?.entries ?? []).map(e => [e.absPath, e]))
  const next: IndexEntry[] = []
  for (const domain of ECHO_DOMAIN_OPTIONS) {
    const files: string[] = []
    for (const d of domain.dirs) collectFiles(path.join(libraryPath, d), files)
    for (const abs of files) {
      const st = fs.statSync(abs)
      const cached = prevByPath.get(abs)
      const rel = path.relative(libraryPath, abs).split(path.sep).join('/')
      const cat = catalogEntries[rel]
      const catSummary = cat?.summary?.trim() || ''
      if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size && (!catSummary || cached.summary === catSummary)) {
        next.push(cached)
        continue
      }
      try {
        const raw = fs.readFileSync(abs, 'utf8')
        const parsed = matter(raw)
        const body = parsed.content.trim()
        const firstHeading = body.match(/^#\s+(.+)$/m)?.[1]?.trim()
        const title = cat?.title || (typeof parsed.data.title === 'string' && parsed.data.title) || firstHeading || path.basename(abs, '.md')
        const tags = Array.isArray(parsed.data.tags) ? parsed.data.tags.map(String) : []
        const fmSummary = (typeof parsed.data.progress_summary === 'string' && parsed.data.progress_summary.trim()) ? parsed.data.progress_summary.trim() : (typeof parsed.data.summary === 'string' && parsed.data.summary.trim() ? parsed.data.summary.trim() : '')
        // 优先复用 .catalog.json 现成 AI 摘要，其次 progress_summary / frontmatter summary，最后正文截段
        const summary = catSummary || fmSummary || body.replace(/\s+/g, ' ').slice(0, 160)
        next.push({ domain: domain.key, relativePath: rel, absPath: abs, title, tags, summary, body: body.replace(/\s+/g, ' '), mtimeMs: st.mtimeMs, size: st.size })
      } catch { /* 单文件失败跳过 */ }
    }
  }
  indexCache.set(key, { catalogStamp: stamp, entries: next })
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
    return { itemId: entry.relativePath, domain: entry.domain, relativePath: entry.relativePath, title: entry.title, summary: entry.summary, snippet }
  })
}

export function readParlorItems(libraryPath: string, itemIds: string[], maxCharsPerItem = 6000): { itemId: string; content: string; truncated: boolean }[] {
  return itemIds.slice(0, 8).map(rel => {
    const abs = assertAllowedLibraryRead(libraryPath, rel)
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new Error(`文件不存在：${rel}`)
    const raw = fs.readFileSync(abs, 'utf8')
    const cap = Math.min(Math.max(maxCharsPerItem, 500), 20000)
    const truncated = raw.length > cap
    return { itemId: rel.split(path.sep).join('/'), content: truncated ? raw.slice(0, cap) + `\n\n[已截断，原文共 ${raw.length} 字]` : raw, truncated }
  })
}

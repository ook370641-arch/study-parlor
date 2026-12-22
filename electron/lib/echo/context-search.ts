import fs from 'node:fs'
import path from 'node:path'
import matter from 'gray-matter'
import type { EchoContextSearchItem, EchoDomainKey } from '@shared/echo'
import { ECHO_DOMAIN_OPTIONS } from '@shared/echo'
import { assertAllowedLibraryRead } from './storage'

type IndexEntry = { domain: EchoDomainKey; relativePath: string; absPath: string; title: string; tags: string[]; summary: string; mtimeMs: number; size: number }
const indexCache = new Map<string, IndexEntry[]>()

function collectFiles(dir: string, out: string[]): void {
  if (!fs.existsSync(dir)) return
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) collectFiles(full, out)
    else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) out.push(full)
  }
}

function buildIndex(libraryPath: string): IndexEntry[] {
  const key = path.resolve(libraryPath)
  const prevByPath = new Map((indexCache.get(key) ?? []).map(e => [e.absPath, e]))
  const next: IndexEntry[] = []
  for (const domain of ECHO_DOMAIN_OPTIONS) {
    const files: string[] = []
    for (const d of domain.dirs) collectFiles(path.join(libraryPath, d), files)
    for (const abs of files) {
      const st = fs.statSync(abs)
      const cached = prevByPath.get(abs)
      if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) { next.push(cached); continue }
      try {
        const raw = fs.readFileSync(abs, 'utf8')
        const parsed = matter(raw)
        const body = parsed.content.trim()
        const firstHeading = body.match(/^#\s+(.+)$/m)?.[1]?.trim()
        const title = (typeof parsed.data.title === 'string' && parsed.data.title) || firstHeading || path.basename(abs, '.md')
        const tags = Array.isArray(parsed.data.tags) ? parsed.data.tags.map(String) : []
        const fmSummary = typeof parsed.data.progress_summary === 'string' ? parsed.data.progress_summary : (typeof parsed.data.summary === 'string' ? parsed.data.summary : '')
        const summary = fmSummary || body.replace(/\s+/g, ' ').slice(0, 160)
        const rel = path.relative(libraryPath, abs).split(path.sep).join('/')
        next.push({ domain: domain.key, relativePath: rel, absPath: abs, title, tags, summary, mtimeMs: st.mtimeMs, size: st.size })
      } catch {
        // 单个文件读取失败跳过
      }
    }
  }
  indexCache.set(key, next)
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
    let score = 0
    for (const t of tokens) {
      const tl = t.toLowerCase()
      if (title.includes(tl)) score += 12
      if (tags.includes(tl)) score += 8
      if (summary.includes(tl)) score += 6
    }
    if (score <= 0) continue
    results.push({ entry, score })
  }

  results.sort((a, b) => b.score - a.score || b.entry.mtimeMs - a.entry.mtimeMs)
  return results.slice(0, limit).map(({ entry }) => {
    let snippet = entry.summary.slice(0, 220)
    try {
      const raw = fs.readFileSync(entry.absPath, 'utf8')
      const body = matter(raw).content.replace(/\s+/g, ' ')
      const lower = body.toLowerCase()
      const hitToken = tokens.find(t => lower.includes(t.toLowerCase()))
      if (hitToken) {
        const idx = lower.indexOf(hitToken.toLowerCase())
        snippet = body.slice(Math.max(0, idx - 70), idx + hitToken.length + 150)
      } else if (body) snippet = body.slice(0, 220)
    } catch { /* fallback summary */ }
    return {
      itemId: entry.relativePath,
      domain: entry.domain,
      relativePath: entry.relativePath,
      title: entry.title,
      summary: entry.summary,
      snippet,
    }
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
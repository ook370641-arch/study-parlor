import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import matter from 'gray-matter'
import type { AnthropicArticleMeta } from '@shared/index'
import type { BriefingDomain, BriefingSummarySource } from '../../../src/types/briefing'
import { ECHO_DOMAIN_OPTIONS } from '../../../src/types/echo'
import { loadUnifiedSummaryEntries } from '../writing-catalog'

export type ObservedBriefingItem = {
  itemId: string
  domain: BriefingDomain
  title: string
  body: string
  summary: string
  summarySource: BriefingSummarySource
  needsAiSummary: boolean
  contentHash?: string
  mtimeMs: number
  tags: string[]
  origin: 'local' | 'listing'
  scope: string
  relativePath?: string
  sourceUrl?: string
  publishedAt?: string | null
  section?: string
  hasLocalFile: boolean
}

const SIDECAR_SUFFIXES = ['.guide.md', '.assistant.md', '.annotations.md']

export function normalizeBriefingBody(body: string): string {
  return body.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim()
}

export function hashBriefingContent(body: string): string {
  return crypto.createHash('sha256').update(normalizeBriefingBody(body), 'utf8').digest('hex')
}

function isExcludedFile(name: string): boolean {
  if (name.startsWith('.')) return true
  const lower = name.toLowerCase()
  if (!lower.endsWith('.md')) return true
  return SIDECAR_SUFFIXES.some(s => lower.endsWith(s))
}

function collectMarkdownFiles(dir: string, out: string[], scopeErrors: { failed: boolean }): void {
  let entries: fs.Dirent[] = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { scopeErrors.failed = true; return }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) collectMarkdownFiles(full, out, scopeErrors)
    else if (e.isFile() && !isExcludedFile(e.name)) out.push(full)
  }
}

function compactText(s: string, max = 160): string {
  const clean = s.replace(/\s+/g, ' ').trim()
  return clean.length > max ? clean.slice(0, max) + '…' : clean
}

function extractGuideBackground(raw: string): string {
  try {
    const body = matter(raw).content.replace(/^\s*#\s+背景\s*\n+/, '')
    const bg = body.split(/\n##\s+/)[0] || ''
    return compactText(bg, 260)
  } catch { return '' }
}

function domainForRelativePath(rel: string, fallback: BriefingDomain): BriefingDomain {
  if (rel.startsWith('writing/')) return 'writing'
  if (rel.startsWith('repository/') || rel.startsWith('notes/')) return 'notes'
  if (rel.startsWith('books/')) return 'books'
  if (rel.startsWith('Anthropic博客/')) return 'anthropic'
  if (rel.startsWith('苏格拉底对话/')) return 'study'
  return fallback
}

export function collectObservedBriefingItems(
  libraryPath: string,
  opts: { listingArticles?: AnthropicArticleMeta[] } = {},
): { items: ObservedBriefingItem[]; completeLocalScopes: string[] } {
  const unified = loadUnifiedSummaryEntries(libraryPath)
  const summaryByRel = new Map<string, (typeof unified)[number]>()
  for (const e of unified) if (e.relativePath) summaryByRel.set(e.relativePath, e)
  const items: ObservedBriefingItem[] = []
  const completeLocalScopes: string[] = []
  const localAnthropicUrls = new Set<string>()

  for (const domain of ECHO_DOMAIN_OPTIONS) {
    let domainFailed = false
    for (const dirName of domain.dirs) {
      const dir = path.join(libraryPath, dirName)
      const files: string[] = []
      const errState = { failed: false }
      if (fs.existsSync(dir)) collectMarkdownFiles(dir, files, errState)
      if (errState.failed) domainFailed = true
      for (const abs of files) {
        try {
          const st = fs.statSync(abs)
          const rel = path.relative(libraryPath, abs).split(path.sep).join('/')
          const parsed = matter(fs.readFileSync(abs, 'utf8'))
          const body = normalizeBriefingBody(parsed.content)
          const hash = hashBriefingContent(body)
          const firstHeading = body.match(/^#\s+(.+)$/m)?.[1]?.trim()
          const title = (typeof parsed.data.title === 'string' && parsed.data.title.trim()) || firstHeading || path.basename(abs, '.md')
          const tags = Array.isArray(parsed.data.tags) ? parsed.data.tags.map(String) : []
          const fmSummary = typeof parsed.data.progress_summary === 'string' && parsed.data.progress_summary.trim()
            ? parsed.data.progress_summary.replace(/\s+/g, ' ').trim()
            : typeof parsed.data.summary === 'string' && parsed.data.summary.trim()
              ? parsed.data.summary.replace(/\s+/g, ' ').trim() : ''
          const cat = summaryByRel.get(rel)
          const catUsable = !!cat?.summary && (cat.contentHash ? cat.contentHash === hash : cat.mtimeMs != null && cat.mtimeMs >= st.mtimeMs)
          const guidePath = abs.replace(/\.md$/i, '.guide.md')
          const guideSummary = fs.existsSync(guidePath) ? extractGuideBackground(fs.readFileSync(guidePath, 'utf8')) : ''
          const itemDomain = domainForRelativePath(rel, domain.key)
          let summary = ''
          let summarySource: BriefingSummarySource = 'excerpt'
          if (catUsable && cat) { summary = cat.summary; summarySource = (cat.summarySource as BriefingSummarySource) || 'catalog' }
          else if (fmSummary) { summary = fmSummary; summarySource = parsed.data.progress_summary ? 'progress_summary' : 'frontmatter' }
          else if (itemDomain === 'books' && guideSummary) { summary = guideSummary; summarySource = 'guide' }
          else if (itemDomain === 'anthropic' && guideSummary) { summary = guideSummary; summarySource = 'guide' }
          else { summary = compactText(body); summarySource = 'excerpt' }

          const sourceUrl = itemDomain === 'anthropic' && typeof parsed.data.source_url === 'string' ? parsed.data.source_url.trim() : undefined
          if (sourceUrl) localAnthropicUrls.add(sourceUrl)
          items.push({
            itemId: rel, domain: itemDomain, title, body, summary,
            summarySource, needsAiSummary: summarySource === 'excerpt',
            contentHash: hash, mtimeMs: st.mtimeMs, tags,
            origin: 'local', scope: `local:${itemDomain}`, relativePath: rel,
            ...(sourceUrl ? { sourceUrl } : {}), hasLocalFile: true,
          })
        } catch { domainFailed = true /* 单文件读取失败也不把该域当完整扫描 */ }
      }
    }
    if (!domainFailed) completeLocalScopes.push(`local:${domain.key}`)
  }

  for (const a of opts.listingArticles ?? []) {
    if (!a.url || localAnthropicUrls.has(a.url)) continue
    const body = normalizeBriefingBody(`# ${a.title}\n\n摘要：${a.summary || '（无列表摘要）'}\n\n链接：${a.url}\n栏目：${a.section || ''}\n发布日期：${a.publishedAt || ''}`)
    items.push({
      itemId: `url:${a.url}`, domain: 'anthropic', title: a.title, body,
      summary: a.summary || a.title, summarySource: 'listing', needsAiSummary: false,
      contentHash: hashBriefingContent(body), mtimeMs: Date.parse(a.publishedAt || '') || Date.now(),
      tags: ['anthropic', ...(a.section ? [a.section] : [])],
      origin: 'listing', scope: `listing:${a.section || 'unknown'}`, sourceUrl: a.url,
      publishedAt: a.publishedAt, section: a.section, hasLocalFile: false,
    })
  }

  return { items, completeLocalScopes: Array.from(new Set(completeLocalScopes)) }
}

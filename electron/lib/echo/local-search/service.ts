import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { EchoLocalSearchSource, EchoLocalSearchResponse, EchoLocalSearchResultItem, EchoLocalSearchPreviewMessage } from '@shared/echo'
import { parseSessionFile, readDecompressedUtf8, parseSessionFileForPreview, type ParsedLocalSession } from './parsers'

const SOURCE_LABELS: Record<EchoLocalSearchSource, string> = { codex: 'Codex', claude: 'Claude', dsh: 'DSH', pi: 'Pi' }

export function getDefaultSearchRoots(homeDir = os.homedir()): Record<EchoLocalSearchSource, string[]> {
  const codexHome = process.env.ECHO_SEARCH_CODEX_HOME?.trim() || process.env.CODEX_HOME?.trim() || path.join(homeDir, '.codex')
  const dshHome = process.env.ECHO_SEARCH_DSH_HOME?.trim() || process.env.DSH_HOME?.trim() || path.join(homeDir, '.dsh')
  const piHome = process.env.PI_CODING_AGENT_DIR?.trim() || path.join(homeDir, '.pi', 'agent')
  return {
    codex: [path.join(codexHome, 'sessions'), path.join(codexHome, 'archived_sessions')],
    claude: [path.join(homeDir, '.claude', 'projects')],
    dsh: [path.join(dshHome, 'sessions')],
    pi: [path.join(piHome, 'sessions')],
  }
}

export function collectSessionFiles(source: EchoLocalSearchSource, roots: string[]): string[] {
  const out: string[] = []
  const maxDepth = source === 'dsh' ? 3 : source === 'codex' ? 5 : 8
  const walk = (dir: string, depth: number) => {
    if (depth > maxDepth) return
    let entries: fs.Dirent[] = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue
      const p = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (e.name === 'subagents' && source === 'pi') continue
        walk(p, depth + 1)
      } else if (e.isFile()) {
        const lower = e.name.toLowerCase()
        if (source === 'codex') {
          if (/^rollout-.+\.jsonl(\.zst)?$/i.test(e.name)) out.push(p)
        } else if (source === 'claude' || source === 'pi') {
          if (lower.endsWith('.jsonl')) out.push(p)
        } else if (source === 'dsh') {
          if (/^session(?:\.v\d+)?\.jsonl(?:\.zstd)?$/i.test(e.name)) out.push(p)
        }
      }
    }
  }
  for (const r of roots) if (r && fs.existsSync(r)) walk(r, 0)

  if (source === 'dsh') {
    // 同一目录多个版本只保留最高版本号（同版本优先最新 mtime）
    const byDir = new Map<string, string>()
    const versionOf = (f: string) => Number(/^session(?:\.v(\d+))?\.jsonl/i.exec(path.basename(f))?.[1] || '0')
    for (const f of out) {
      const dir = path.dirname(f)
      const prev = byDir.get(dir)
      if (!prev) { byDir.set(dir, f); continue }
      const vNew = versionOf(f), vOld = versionOf(prev)
      if (vNew > vOld || (vNew === vOld && fs.statSync(f).mtimeMs > fs.statSync(prev).mtimeMs)) byDir.set(dir, f)
    }
    return [...byDir.values()]
  }
  return out
}

function tokenizeQuery(raw: string): { repo: string[]; path: string[]; words: string[]; cjkPhrases: string[] } {
  const repo: string[] = [], pathTerms: string[] = [], words: string[] = [], cjkPhrases: string[] = []
  const s = raw || ''
  let i = 0
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++
    if (i >= s.length) break
    const rest = s.slice(i)
    const op = /^(repo|path):/iy.exec(rest)
    if (op) {
      let v = ''
      let j = i + op[0].length
      if (s[j] === '"' || s[j] === "'") {
        const q = s[j]; j++
        while (j < s.length && s[j] !== q) v += s[j++]
        if (s[j] === q) j++
      } else {
        while (j < s.length && !/\s/.test(s[j])) v += s[j++]
      }
      v = v.trim()
      if (v) (op[1].toLowerCase() === 'repo' ? repo : pathTerms).push(v.toLowerCase())
      i = j
      continue
    }
    if (s[i] === '"' || s[i] === "'") {
      const q = s[i]; let j = i + 1, v = ''
      while (j < s.length && s[j] !== q) v += s[j++]
      j++
      for (const w of v.trim().split(/\s+/)) if (w) words.push(w.toLowerCase())
      i = j
      continue
    }
    let tok = ''
    while (i < s.length && !/\s/.test(s[i])) tok += s[i++]
    // 混合英文和中文时拆开：连续英文数字一段、连续汉字一段
    const parts = tok.match(/[A-Za-z0-9_.\-/+#]+|[\u3040-\u30ff\u3400-\u9fff]+/g) || [tok]
    for (const p of parts) {
      const low = p.toLowerCase()
      words.push(low)
      if (/^[\u3400-\u9fff]+$/.test(low) && low.length >= 2) cjkPhrases.push(low)
    }
  }
  return { repo, path: pathTerms, words, cjkPhrases }
}

export class LocalSearchService {
  private cache = new Map<string, ParsedLocalSession>()
  private lastBuildAt = 0
  private roots: Record<EchoLocalSearchSource, string[]>

  constructor(private opts?: { roots?: Partial<Record<EchoLocalSearchSource, string[]>> }) {
    const def = getDefaultSearchRoots()
    this.roots = { ...def, ...(opts?.roots || {}) }
  }

  private allowedRoots(): string[] {
    return Object.values(this.roots).flat().map(r => path.resolve(r))
  }

  async ensureIndexed(force = false): Promise<{ indexedFiles: number; updatedAt: string }> {
    if (!force && this.cache.size > 0 && Date.now() - this.lastBuildAt < 15_000) {
      return { indexedFiles: this.cache.size, updatedAt: new Date(this.lastBuildAt).toISOString() }
    }
    const filesBySource = (Object.keys(this.roots) as EchoLocalSearchSource[]).map(src => ({
      src, files: collectSessionFiles(src, this.roots[src]).map(f => ({ f, mtime: safeMtime(f) })).sort((a, b) => b.mtime - a.mtime).slice(0, 4000),
    }))
    const seen = new Set<string>()
    const tasks: { src: EchoLocalSearchSource; f: string; mtime: number }[] = []
    for (const group of filesBySource) for (const x of group.files) { seen.add(x.f); tasks.push({ src: group.src, f: x.f, mtime: x.mtime }) }

    // 移除已不存在或已删除文件的缓存
    for (const k of [...this.cache.keys()]) if (!seen.has(this.cache.get(k)!.filePath)) this.cache.delete(k)

    const concurrency = 6
    let cursor = 0
    const worker = async () => {
      while (cursor < tasks.length) {
        const t = tasks[cursor++]
        const prev = this.cache.get(t.f)
        if (prev && Math.abs(prev.mtimeMs - t.mtime) < 1) continue
        try {
          const parsed = parseSessionFile(t.f, t.src)
          if (parsed && parsed.messages.length > 0) this.cache.set(t.f, parsed)
          else this.cache.delete(t.f)
        } catch {
          this.cache.delete(t.f)
        }
      }
    }
    await Promise.all(Array.from({ length: concurrency }, () => worker()))
    this.lastBuildAt = Date.now()
    return { indexedFiles: this.cache.size, updatedAt: new Date(this.lastBuildAt).toISOString() }
  }

  async search(opts: { query: string; sources?: EchoLocalSearchSource[]; includeSubagents?: boolean; limit?: number; refresh?: boolean }): Promise<EchoLocalSearchResponse> {
    await this.ensureIndexed(Boolean(opts.refresh))
    const q = tokenizeQuery(opts.query || '')
    const sources = opts.sources && opts.sources.length ? opts.sources : (['codex', 'claude', 'dsh', 'pi'] as EchoLocalSearchSource[])
    const limit = Math.min(Math.max(opts.limit || 30, 1), 100)
    const results: { item: EchoLocalSearchResultItem; score: number }[] = []

    for (const s of this.cache.values()) {
      if (!sources.includes(s.source)) continue
      if (s.isSubagent && !opts.includeSubagents) continue
      const cwdLow = (s.cwd || '').toLowerCase()
      const repoName = cwdLow.split(/[\\/]/).filter(Boolean).slice(-1)[0] || ''
      if (q.repo.length && !q.repo.every(r => repoName.includes(r) || cwdLow.includes(r))) continue
      if (q.path.length && !q.path.every(p => cwdLow.includes(p) || s.filePath.toLowerCase().includes(p))) continue

      const hay = `${s.title}\n${s.messages.filter(m => m.role !== 'tool').map(m => m.text).join('\n')}`.toLowerCase()
      if (q.words.length === 0 && !q.repo.length && !q.path.length) continue
      let allHit = true
      let score = 0
      for (const w of q.words) {
        if (w.length < 1) continue
        const inTitle = s.title.toLowerCase().includes(w)
        if (!hay.includes(w)) { allHit = false; break }
        score += inTitle ? 10 : (hay.split(w).length - 1 >= 2 ? 4 : 3)
      }
      if (!allHit) continue
      for (const ph of q.cjkPhrases) if (hay.includes(ph)) score += 6
      if (s.title.toLowerCase().includes(q.words.join(' ').toLowerCase()) && q.words.length) score += 15
      results.push({
        score,
        item: {
          key: s.key, source: s.source, sessionId: s.sessionId, title: s.title,
          ...(s.cwd ? { cwd: s.cwd } : {}), ...(s.updatedAt ? { updatedAt: s.updatedAt } : {}),
          ...(s.isSubagent ? { isSubagent: true, ...(s.subagentLabel ? { subagentLabel: s.subagentLabel } : {}) } : {}),
          snippet: makeSnippet(s, q.words[0] || ''),
          filePath: s.filePath,
        },
      })
    }

    results.sort((a, b) => b.score - a.score || (b.item.updatedAt || '').localeCompare(a.item.updatedAt || ''))
    return {
      items: results.slice(0, limit).map(r => r.item),
      truncated: results.length > limit,
      indexedFiles: this.cache.size,
      updatedAt: new Date(this.lastBuildAt).toISOString(),
    }
  }

  preview(filePath: string, source: EchoLocalSearchSource, query?: string): { messages: EchoLocalSearchPreviewMessage[]; title: string; isSubagent?: boolean; hitIndex?: number } {
    const full = path.resolve(filePath)
    if (!this.allowedRoots().some(root => full.startsWith(root + path.sep))) {
      throw new Error('禁止读取本机搜索允许目录之外的路径')
    }
    const text = readDecompressedUtf8(full)
    const parsed = parseSessionFileForPreview(text, full, source)
    if (!parsed) return { messages: [], title: path.basename(filePath) }
    const all = parsed.messages.filter(m => m.role === 'user' || m.role === 'assistant')
    const base = {
      title: parsed.title,
      ...(parsed.isSubagent ? { isSubagent: true } : {}),
    }
    const q = query?.trim()
    if (!q) return { ...base, messages: all.slice(-120) }
    const qLow = q.toLowerCase()
    const words = qLow.split(/\s+/).filter(w => w && !w.startsWith('repo:') && !w.startsWith('path:'))
    let idx = all.findIndex(m => m.text.toLowerCase().includes(qLow))
    if (idx < 0 && words.length) {
      idx = all.findIndex(m => {
        const low = m.text.toLowerCase()
        return words.every(w => low.includes(w))
      })
    }
    const anchor = idx >= 0 ? idx : all.length - 1
    const start = Math.max(0, anchor - 8)
    const winStart = Math.max(0, Math.min(start, all.length - 24))
    return {
      ...base,
      messages: all.slice(winStart, winStart + 24),
      ...(idx >= 0 && all.length ? { hitIndex: idx - winStart } : {}),
    }
  }

  clearCache() { this.cache.clear(); this.lastBuildAt = 0 }
}

function safeMtime(f: string): number { try { return fs.statSync(f).mtimeMs } catch { return 0 } }

function makeSnippet(s: ParsedLocalSession, term: string): string {
  const msgs = s.messages.filter(m => m.role !== 'tool')
  if (!msgs.length) return s.title.slice(0, 180)
  const tl = term.toLowerCase()
  if (tl) {
    for (const m of msgs) {
      const low = m.text.toLowerCase()
      const idx = low.indexOf(tl)
      if (idx >= 0) {
        const start = Math.max(0, idx - 60)
        const end = Math.min(m.text.length, idx + tl.length + 130)
        return (start > 0 ? '…' : '') + m.text.slice(start, end).replace(/\s+/g, ' ') + (end < m.text.length ? '…' : '')
      }
    }
  }
  const first = msgs[0].text
  return first.length > 180 ? first.slice(0, 180) + '…' : first
}

export { SOURCE_LABELS }

import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'
import type { BriefingSummaryDomain, BriefingSummaryEntry, WritingCatalog, WritingCatalogEntry, WritingGroupSummaryEntry, WritingRoot, WritingTreeNode } from '@shared/index'
import { isNonMdPath, scanRoot, compareWritingNames } from './writing-tree'

const EMPTY: WritingCatalog = { version: 2, entries: {}, groups: {}, stamped: {} }

export type UnifiedSummaryStore = {
  version: 3
  writing: WritingCatalog
  repository: WritingCatalog
  briefing: Record<string, BriefingSummaryEntry>
}

function emptyCatalog(): WritingCatalog {
  return { ...EMPTY, entries: {}, groups: {}, stamped: {} }
}

function normalizeCatalog(raw: unknown): WritingCatalog {
  if (!raw || typeof raw !== 'object') return emptyCatalog()
  const parsed = raw as { version?: number; entries?: Record<string, WritingCatalogEntry>; groups?: Record<string, WritingGroupSummaryEntry>; stamped?: Record<string, number> }
  if (!parsed.entries || typeof parsed.entries !== 'object') return emptyCatalog()
  if (parsed.version === 2 && parsed.groups && typeof parsed.groups === 'object') {
    return { version: 2, entries: parsed.entries, groups: parsed.groups, stamped: parsed.stamped && typeof parsed.stamped === 'object' ? parsed.stamped : {} }
  }
  if (parsed.version === 1 || parsed.version === 2) {
    return { version: 2, entries: parsed.entries, groups: parsed.groups ?? {}, stamped: parsed.stamped && typeof parsed.stamped === 'object' ? parsed.stamped : {} }
  }
  return emptyCatalog()
}

/** 写作/仓库/Agent 摘要共用的唯一物理文件：学习库根目录 .catalog.json。 */
export function catalogPath(lib: string, _root: WritingRoot = 'writing'): string {
  return path.join(lib, '.catalog.json')
}

function legacyCatalogPath(lib: string, root: WritingRoot): string {
  return path.join(lib, root, '.catalog.json')
}

function writeStoreAtomic(filePath: string, store: UnifiedSummaryStore): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  try {
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8')
    fs.renameSync(tmp, filePath)
  } finally {
    try { if (fs.existsSync(tmp)) fs.rmSync(tmp, { force: true }) } catch { /* ignore */ }
  }
}

function readJsonObject(filePath: string): unknown {
  if (!fs.existsSync(filePath)) return null
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')) } catch { return null }
}

function readStore(lib: string): UnifiedSummaryStore {
  const p = catalogPath(lib)
  const rootRaw = readJsonObject(p) as Record<string, unknown> | null
  const isV3 = rootRaw?.version === 3 && rootRaw.writing && rootRaw.repository
  const store: UnifiedSummaryStore = isV3
    ? {
        version: 3,
        writing: normalizeCatalog(rootRaw.writing),
        repository: normalizeCatalog(rootRaw.repository),
        briefing: rootRaw.briefing && typeof rootRaw.briefing === 'object' ? rootRaw.briefing as Record<string, BriefingSummaryEntry> : {},
      }
    : { version: 3, writing: normalizeCatalog(rootRaw), repository: emptyCatalog(), briefing: {} }

  // 旧位置（writing/.catalog.json、repository/.catalog.json）存在时合并迁移；成功后删除旧文件，不留双份。
  const wLegacyPath = legacyCatalogPath(lib, 'writing')
  const rLegacyPath = legacyCatalogPath(lib, 'repository')
  const wLegacyRaw = readJsonObject(wLegacyPath)
  const rLegacyRaw = readJsonObject(rLegacyPath)
  const wLegacy = wLegacyRaw ? normalizeCatalog(wLegacyRaw) : null
  const rLegacy = rLegacyRaw ? normalizeCatalog(rLegacyRaw) : null
  if (wLegacyRaw && wLegacy) {
    store.writing = {
      version: 2,
      entries: { ...store.writing.entries, ...wLegacy.entries },
      groups: { ...store.writing.groups, ...wLegacy.groups },
      stamped: { ...store.writing.stamped, ...wLegacy.stamped },
    }
  }
  if (rLegacyRaw && rLegacy) {
    store.repository = {
      version: 2,
      entries: { ...store.repository.entries, ...rLegacy.entries },
      groups: { ...store.repository.groups, ...rLegacy.groups },
      stamped: { ...store.repository.stamped, ...rLegacy.stamped },
    }
  }
  if (!isV3 || wLegacyRaw || rLegacyRaw) {
    writeStoreAtomic(p, store)
    // 原子写入根文件成功后再清理旧缓存文件；仅删除确认为 v1/v2 catalog 对象的文件。
    if (wLegacyRaw && wLegacy) { try { fs.unlinkSync(wLegacyPath) } catch { /* best effort */ } }
    if (rLegacyRaw && rLegacy) { try { fs.unlinkSync(rLegacyPath) } catch { /* best effort */ } }
  }
  return store
}

function writeStore(lib: string, store: UnifiedSummaryStore): void {
  writeStoreAtomic(catalogPath(lib), store)
}

export function loadCatalog(lib: string, root: WritingRoot): WritingCatalog {
  return readStore(lib)[root]
}

export function saveCatalog(lib: string, root: WritingRoot, catalog: WritingCatalog): void {
  const store = readStore(lib)
  store[root] = { version: 2, entries: { ...catalog.entries }, groups: { ...catalog.groups }, stamped: { ...(catalog.stamped ?? {}) } }
  writeStore(lib, store)
}

export function updateBriefingSummaryEntry(lib: string, itemId: string, entry: BriefingSummaryEntry): void {
  const store = readStore(lib)
  store.briefing[itemId] = { ...store.briefing[itemId], ...entry, itemId }
  writeStore(lib, store)
}

/** 批量写入统一摘要库：单次读合并、单次原子落盘，供每日轮询/扫描使用。 */
export function applyBriefingSummaryUpdates(
  lib: string,
  updates: { writing?: Array<[string, WritingCatalogEntry]>; briefing?: Array<[string, BriefingSummaryEntry]>; removeItemIds?: string[] },
): void {
  if (!updates.writing?.length && !updates.briefing?.length && !updates.removeItemIds?.length) return
  const store = readStore(lib)
  for (const [rel, entry] of updates.writing ?? []) {
    const target = rel.startsWith('repository/') ? store.repository : store.writing
    target.entries[rel] = { ...target.entries[rel], ...entry }
  }
  for (const [itemId, entry] of updates.briefing ?? []) {
    store.briefing[itemId] = { ...store.briefing[itemId], ...entry, itemId }
  }
  for (const id of updates.removeItemIds ?? []) {
    delete store.briefing[id]
  }
  writeStore(lib, store)
}

export function loadBriefingSummaryEntry(lib: string, itemId: string): BriefingSummaryEntry | undefined {
  const store = readStore(lib)
  if (store.briefing[itemId]) return store.briefing[itemId]
  const inWriting = store.writing.entries[itemId]
  if (inWriting) return { ...inWriting, itemId, domain: 'writing', relativePath: itemId }
  const inRepo = store.repository.entries[itemId]
  if (inRepo) return { ...inRepo, itemId, domain: 'notes', relativePath: itemId }
  return undefined
}

export function removeBriefingSummaryEntry(lib: string, itemId: string): void {
  const store = readStore(lib)
  if (!(itemId in store.briefing)) return
  delete store.briefing[itemId]
  writeStore(lib, store)
}

export function loadUnifiedSummaryEntries(lib: string): BriefingSummaryEntry[] {
  const store = readStore(lib)
  const out: BriefingSummaryEntry[] = []
  const pushCatalog = (c: WritingCatalog, fallbackDomain: BriefingSummaryDomain) => {
    for (const [rel, e] of Object.entries(c.entries)) {
      const domain: BriefingSummaryDomain = rel.startsWith('writing/') ? 'writing'
        : rel.startsWith('repository/') || rel.startsWith('notes/') ? 'notes'
        : fallbackDomain
      out.push({ ...e, itemId: rel, relativePath: rel, domain })
    }
  }
  pushCatalog(store.writing, 'writing')
  pushCatalog(store.repository, 'notes')
  out.push(...Object.values(store.briefing))
  return out
}

export function updateEntry(lib: string, root: WritingRoot, rel: string, entry: WritingCatalogEntry): void {
  const c = loadCatalog(lib, root)
  c.entries[rel] = { ...c.entries[rel], ...entry }
  saveCatalog(lib, root, c)
}

export function updateWallMetadata(lib: string, root: WritingRoot, rel: string, metadata: { wallMtimeMs: number; wordCount: number; cover?: string }): void {
  const catalog = loadCatalog(lib, root)
  const existing = catalog.entries[rel]
  catalog.entries[rel] = {
    ...existing,
    title: existing?.title ?? path.basename(rel, '.md'),
    summary: existing?.summary ?? '',
    ...metadata,
  }
  saveCatalog(lib, root, catalog)
}

export function removeEntry(lib: string, root: WritingRoot, rel: string): void {
  const c = loadCatalog(lib, root)
  delete c.entries[rel]
  saveCatalog(lib, root, c)
}

export function updateGroupSummary(lib: string, root: WritingRoot, dir: string, entry: WritingGroupSummaryEntry): void {
  const c = loadCatalog(lib, root)
  c.groups[dir] = entry
  saveCatalog(lib, root, c)
}

export function removeGroupSummary(lib: string, root: WritingRoot, dir: string): void {
  const c = loadCatalog(lib, root)
  let changed = false
  for (const k of Object.keys(c.groups)) {
    if (k === dir || k.startsWith(dir + '/')) {
      delete c.groups[k]
      changed = true
    }
  }
  if (changed) saveCatalog(lib, root, c)
}

// Move/rename: remove old path, add new entry (caller provides new entry or copies old)
export function migrateEntry(lib: string, root: WritingRoot, oldRel: string, newRel: string): void {
  const c = loadCatalog(lib, root)
  const entry = c.entries[oldRel]
  if (entry) {
    delete c.entries[oldRel]
    c.entries[newRel] = entry
    saveCatalog(lib, root, c)
  }
}

// 目录改名:把所有 key 以 oldRel 为前缀(含 oldRel 自身)的摘要条目改写为 newRel 前缀。
// 仅在有改动时写盘;无子条目的单文件路径等价 migrateEntry。
export function migratePrefix(lib: string, root: WritingRoot, oldRel: string, newRel: string): void {
  const c = loadCatalog(lib, root)
  let changed = false
  for (const k of Object.keys(c.entries)) {
    if (k === oldRel || k.startsWith(oldRel + '/')) {
      const entry = c.entries[k]
      delete c.entries[k]
      c.entries[newRel + k.slice(oldRel.length)] = entry
      changed = true
    }
  }
  for (const k of Object.keys(c.groups)) {
    if (k === oldRel || k.startsWith(oldRel + '/')) {
      const g = c.groups[k]
      delete c.groups[k]
      c.groups[newRel + k.slice(oldRel.length)] = g
      changed = true
    }
  }
  if (changed) saveCatalog(lib, root, c)
}

function collectMdPaths(nodes: WritingTreeNode[]): string[] {
  const result: string[] = []
  for (const n of nodes) {
    if (n.kind === 'file' && !isNonMdPath(n.path)) result.push(n.path)
    if (n.children) result.push(...collectMdPaths(n.children))
  }
  return result
}

/** nodes 缺省时现扫；调用方若刚扫过（如 scanTree 后紧跟 refreshCatalog）应传入复用，避免重复扫描。 */
export function diffStale(lib: string, root: WritingRoot, nodes?: WritingTreeNode[]): string[] {
  const files = collectMdPaths(nodes ?? scanRoot(lib, root))
  const c = loadCatalog(lib, root)
  return files.filter(f => {
    const entry = c.entries[f]
    if (!entry || entry.mtimeMs == null) return true
    try {
      return fs.statSync(path.join(lib, f)).mtimeMs > entry.mtimeMs
    } catch { return true }
  })
}

function collectDescendantFiles(node: WritingTreeNode): string[] {
  const out: string[] = []
  const walk = (n: WritingTreeNode) => {
    if (n.kind === 'file') { if (!isNonMdPath(n.path)) out.push(n.path); return }
    for (const c of n.children ?? []) walk(c)
  }
  walk(node)
  return out
}

/** 目录中所有含 md 文件的分组（含递归子分组）；memberPaths 为全后代文件路径（排序后）。 */
export function collectGroupDirs(nodes: WritingTreeNode[]): { rel: string; memberPaths: string[] }[] {
  const out: { rel: string; memberPaths: string[] }[] = []
  const walk = (ns: WritingTreeNode[]) => {
    for (const n of ns) {
      if (n.kind !== 'dir') continue
      const memberPaths = collectDescendantFiles(n).sort(compareWritingNames)
      if (memberPaths.length > 0) out.push({ rel: n.path, memberPaths })
      walk(n.children ?? [])
    }
  }
  walk(nodes)
  return out
}

/** 分组摘要签名：基于 catalog 条目 mtime（成员摘要变了才重算），未生成条目为 '?'。 */
export function groupSignature(catalog: WritingCatalog, memberPaths: string[]): string {
  return memberPaths.map(p => `${p}:${catalog.entries[p]?.mtimeMs ?? '?'}`).join('|')
}

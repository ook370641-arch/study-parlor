import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type {
  BriefingChangeBatch, BriefingChangeEvent, BriefingChangeType, BriefingDomain, BriefingTriggerKind,
} from '../../../src/types/briefing'
import type { WritingCatalogEntry, BriefingSummaryEntry } from '../../../src/types/index'
import { applyBriefingSummaryUpdates } from '../writing-catalog'
import { hashBriefingContent, type ObservedBriefingItem } from './source-scanner'
import { buildLineDiff } from './diff'
import { writeJsonAtomic } from '../echo/storage'

type StoredItem = {
  itemId: string
  domain: BriefingDomain
  title: string
  origin: 'local' | 'listing'
  scope: string
  relativePath?: string
  sourceUrl?: string
  hash: string
  mtimeMs: number
  summary: string
}

type JournalFile = {
  version: 1
  initialized: boolean
  lastSeq: number
  items: Record<string, StoredItem>
  events: BriefingChangeEvent[]
  batches: BriefingChangeBatch[]
}

const MAX_EVENTS = 5000
const MAX_BATCHES = 300

function journalDir(lib: string): string { return path.join(lib, '.briefing-changes') }
function journalPath(lib: string): string { return path.join(journalDir(lib), 'journal.json') }
function snapshotPath(lib: string, hash: string): string {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('非法快照 hash')
  return path.join(journalDir(lib), 'snapshots', `${hash}.txt`)
}
function loadJournal(lib: string): JournalFile {
  try {
    if (fs.existsSync(journalPath(lib))) {
      const j = JSON.parse(fs.readFileSync(journalPath(lib), 'utf8')) as JournalFile
      if (j.version === 1 && j.items && Array.isArray(j.events) && Array.isArray(j.batches)) return j
    }
  } catch { /* 损坏时从当前文件重建基线 */ }
  return { version: 1, initialized: false, lastSeq: 0, items: {}, events: [], batches: [] }
}

function writeSnapshot(lib: string, text: string): string {
  const hash = hashBriefingContent(text)
  const p = snapshotPath(lib, hash)
  if (!fs.existsSync(p)) {
    fs.mkdirSync(path.dirname(p), { recursive: true })
    const tmp = `${p}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`
    fs.writeFileSync(tmp, text, 'utf8')
    fs.renameSync(tmp, p)
  }
  return hash
}

function readSnapshot(lib: string, hash?: string): string {
  if (!hash) return ''
  try { return fs.readFileSync(snapshotPath(lib, hash), 'utf8') } catch { return '' }
}

export function readBriefingCurrentSnapshot(lib: string, itemId: string): string | null {
  const item = loadJournal(lib).items[itemId]
  return item ? readSnapshot(lib, item.hash) : null
}

export type BriefingBatchResult = {
  batchId: string
  baseline: boolean
  observedCount: number
  changeCount: number
  summaryUpdated: number
  summaryErrors: number
  eventIds: string[]
  events: BriefingChangeEvent[]
  idempotentReplay?: boolean
}

export async function runBriefingChangeBatch(
  lib: string,
  observed: ObservedBriefingItem[],
  opts: {
    batchId?: string
    trigger: BriefingTriggerKind
    completeScopes?: string[]
    summarize?: (item: ObservedBriefingItem, body: string) => Promise<string>
  },
): Promise<BriefingBatchResult> {
  const journal = loadJournal(lib)
  const batchId = opts.batchId || `brief-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`
  const priorBatch = journal.batches.find(b => b.id === batchId)
  if (priorBatch) {
    return {
      batchId, baseline: priorBatch.baseline, observedCount: priorBatch.observedCount,
      changeCount: priorBatch.changeCount, summaryUpdated: priorBatch.summaryUpdated,
      summaryErrors: 0, eventIds: priorBatch.eventIds, events: journal.events.filter(e => priorBatch.eventIds.includes(e.eventId)),
      idempotentReplay: true,
    }
  }

  const baseline = !journal.initialized
  const obsMap = new Map<string, ObservedBriefingItem>()
  for (const item of observed) {
    if (!obsMap.has(item.itemId) || item.origin === 'local') obsMap.set(item.itemId, item)
  }
  const completeScopes = new Set(opts.completeScopes ?? Array.from(new Set(Object.values(journal.items).map(i => i.scope))))
  type PendingChange = { type: BriefingChangeType; item?: ObservedBriefingItem; prev?: StoredItem }
  const pending: PendingChange[] = []
  for (const [id, item] of obsMap) {
    const prev = journal.items[id]
    const hash = item.contentHash || hashBriefingContent(item.body)
    item.contentHash = hash
    if (!prev && !baseline) pending.push({ type: 'added', item })
    else if (prev && prev.hash !== hash) pending.push({ type: 'modified', item, prev })
  }
  for (const [id, prev] of Object.entries(journal.items)) {
    if (!obsMap.has(id) && completeScopes.has(prev.scope)) pending.push({ type: 'removed', prev })
  }
  pending.sort((a, b) => (a.item?.itemId || a.prev!.itemId).localeCompare(b.item?.itemId || b.prev!.itemId, 'zh-CN'))

  const summaries = new Map<string, { summary: string; source: string }>()
  let summaryUpdated = 0
  let summaryErrors = 0
  for (const item of obsMap.values()) writeSnapshot(lib, item.body)
  for (const p of pending) {
    if (p.type === 'removed' || !p.item) continue
    const item = p.item
    let summary = item.summary
    let source: string = item.summarySource
    if (opts.summarize) {
      try {
        const generated = (await opts.summarize(item, item.body)).trim()
        if (generated) { summary = generated; source = 'llm'; summaryUpdated++ }
      } catch { summaryErrors++ }
    }
    summaries.set(item.itemId, { summary, source })
  }

  const catalogWriting: Array<[string, WritingCatalogEntry]> = []
  const catalogBriefing: Array<[string, BriefingSummaryEntry]> = []
  const removeIds: string[] = []
  for (const item of obsMap.values()) {
    const changedSummary = summaries.get(item.itemId)
    const summary = changedSummary?.summary ?? item.summary
    const summarySource = changedSummary?.source ?? item.summarySource
    const entryBase: WritingCatalogEntry = {
      title: item.title, summary, mtimeMs: item.mtimeMs, contentHash: item.contentHash,
      summarySource, summaryUpdatedAt: changedSummary ? new Date().toISOString() : undefined,
      tags: item.tags, sourceUrl: item.sourceUrl,
    } as WritingCatalogEntry
    if (item.relativePath && (item.relativePath.startsWith('writing/') || item.relativePath.startsWith('repository/'))) {
      catalogWriting.push([item.relativePath, entryBase])
    } else {
      catalogBriefing.push([item.itemId, {
        ...entryBase, itemId: item.itemId, domain: item.domain, relativePath: item.relativePath,
        sourceUrl: item.sourceUrl, publishedAt: item.publishedAt ?? undefined,
      }])
    }
  }
  for (const p of pending) if (p.type === 'removed' && !(p.prev?.relativePath?.startsWith('writing/') || p.prev?.relativePath?.startsWith('repository/'))) removeIds.push(p.prev!.itemId)
  applyBriefingSummaryUpdates(lib, { writing: catalogWriting, briefing: catalogBriefing, removeItemIds: removeIds })

  const now = new Date().toISOString()
  const events: BriefingChangeEvent[] = []
  for (const p of pending) {
    const item = p.item
    const prev = p.prev
    const source = item || prev!
    const nextHash = item ? item.contentHash! : undefined
    const ev: BriefingChangeEvent = {
      seq: ++journal.lastSeq,
      eventId: `${batchId}:${crypto.createHash('sha1').update(source.itemId).digest('hex').slice(0, 10)}`,
      batchId,
      itemId: source.itemId,
      domain: source.domain,
      title: item?.title || prev!.title,
      changeType: p.type,
      origin: source.origin,
      scope: source.scope,
      ...(source.relativePath ? { relativePath: source.relativePath } : {}),
      ...(source.sourceUrl ? { sourceUrl: source.sourceUrl } : {}),
      ...(prev ? { beforeHash: prev.hash } : {}),
      ...(nextHash ? { afterHash: nextHash } : {}),
      summaryBefore: prev?.summary || '',
      summaryAfter: item ? summaries.get(item.itemId)?.summary ?? item.summary : '',
      changeNote: p.type === 'added' ? '新增条目' : p.type === 'removed' ? '来源完整扫描确认条目移除' : '正文/内容快照指纹变化',
      changedAt: now,
    }
    events.push(ev)
  }

  const nextItems: Record<string, StoredItem> = {}
  for (const [id, prev] of Object.entries(journal.items)) {
    if (obsMap.has(id) || !completeScopes.has(prev.scope)) nextItems[id] = prev
  }
  for (const item of obsMap.values()) {
    nextItems[item.itemId] = {
      itemId: item.itemId, domain: item.domain, title: item.title, origin: item.origin, scope: item.scope,
      ...(item.relativePath ? { relativePath: item.relativePath } : {}),
      ...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
      hash: item.contentHash!, mtimeMs: item.mtimeMs,
      summary: summaries.get(item.itemId)?.summary ?? item.summary,
    }
  }

  const batch: BriefingChangeBatch = {
    id: batchId, trigger: opts.trigger, startedAt: now, finishedAt: now, status: 'ok',
    baseline, observedCount: obsMap.size, changeCount: events.length, summaryUpdated,
    eventIds: events.map(e => e.eventId),
  }
  const nextJournal: JournalFile = {
    version: 1, initialized: true, lastSeq: journal.lastSeq, items: nextItems,
    events: [...journal.events, ...events].slice(-MAX_EVENTS),
    batches: [...journal.batches, batch].slice(-MAX_BATCHES),
  }
  writeJsonAtomic(journalPath(lib), nextJournal)
  return {
    batchId, baseline, observedCount: obsMap.size, changeCount: events.length,
    summaryUpdated, summaryErrors, eventIds: batch.eventIds, events,
  }
}

export function listBriefingChanges(
  lib: string,
  opts: { sinceSeq?: number; batchId?: string; itemId?: string; domain?: string; changeType?: string; limit?: number; order?: 'asc' | 'desc' } = {},
): { events: BriefingChangeEvent[]; nextCursor: number | null; total: number } {
  const journal = loadJournal(lib)
  const filtered = journal.events.filter(e =>
    (opts.sinceSeq == null || e.seq > opts.sinceSeq) &&
    (!opts.batchId || e.batchId === opts.batchId) &&
    (!opts.itemId || e.itemId === opts.itemId) &&
    (!opts.domain || e.domain === opts.domain) &&
    (!opts.changeType || e.changeType === opts.changeType))
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200)
  const ordered = opts.order === 'desc' ? [...filtered].reverse() : filtered
  const events = ordered.slice(0, limit)
  return { events, nextCursor: filtered.length > limit && events.length ? events[events.length - 1].seq : null, total: filtered.length }
}

export function getBriefingDiff(
  lib: string,
  opts: { eventIds?: string[]; itemId?: string; fromHash?: string; toHash?: string; limit?: number; maxChars?: number },
): { items: Array<{ eventId?: string; itemId: string; title: string; changeType: string; beforeHash?: string; afterHash?: string; diff: string }>; truncated: boolean } {
  const journal = loadJournal(lib)
  let targets: Array<{ eventId?: string; itemId: string; title: string; changeType: string; beforeHash?: string; afterHash?: string }> = []
  if (opts.eventIds?.length) {
    const byId = new Map(journal.events.map(e => [e.eventId, e]))
    targets = opts.eventIds.map(id => byId.get(id)).filter(Boolean).map(e => ({
      eventId: e!.eventId, itemId: e!.itemId, title: e!.title, changeType: e!.changeType,
      beforeHash: e!.beforeHash, afterHash: e!.afterHash,
    }))
  } else if (opts.itemId) {
    const ev = [...journal.events].reverse().find(e => e.itemId === opts.itemId)
    const current = journal.items[opts.itemId]
    targets = [{
      ...(ev ? { eventId: ev.eventId } : {}), itemId: opts.itemId, title: ev?.title || current?.title || opts.itemId,
      changeType: ev?.changeType || 'modified',
      beforeHash: opts.fromHash || ev?.beforeHash, afterHash: opts.toHash || ev?.afterHash || current?.hash,
    }]
  }
  targets = targets.slice(0, Math.min(Math.max(opts.limit ?? 20, 1), 50))
  const budget = Math.min(Math.max(opts.maxChars ?? 30_000, 1000), 60_000)
  let used = 0
  let truncated = false
  const items: Array<{ eventId?: string; itemId: string; title: string; changeType: string; beforeHash?: string; afterHash?: string; diff: string }> = []
  for (const t of targets) {
    const raw = `--- before ${t.beforeHash || '(无)'}\n+++ after ${t.afterHash || '(无)'}\n` + buildLineDiff(readSnapshot(lib, t.beforeHash), readSnapshot(lib, t.afterHash))
    const remaining = budget - used
    if (remaining <= 0) { truncated = true; break }
    const diff = raw.length > remaining ? raw.slice(0, remaining) + '\n[diff 已按字符预算截断]' : raw
    if (raw.length > remaining) truncated = true
    used += diff.length
    items.push({ ...t, diff })
  }
  return { items, truncated }
}

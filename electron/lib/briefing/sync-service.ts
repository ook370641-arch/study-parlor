import crypto from 'node:crypto'
import path from 'node:path'
import type { AnthropicArticleMeta } from '@shared/index'
import type { EchoAgentEventInput } from '@shared/echo'
import type { BriefingTriggerKind } from '../../../src/types/briefing'
import { runBriefingChangeBatch, type BriefingBatchResult } from './change-journal'
import { collectObservedBriefingItems, type ObservedBriefingItem } from './source-scanner'
import { getEchoDir, readJsonSafe, writeJsonAtomic } from '../echo/storage'

export const POLL_INTERVAL_MS = 24 * 60 * 60 * 1000
export const DUE_CHECK_INTERVAL_MS = 60 * 60 * 1000

export type BriefingSyncSettings = {
  enabled: boolean
  triggerOnChange: boolean
  time?: string
  catchUp?: boolean
}

type SyncStateFile = {
  lastStartedAt: string | null
  lastSuccessAt: string | null
  lastFullPollSuccessAt?: string | null
  nextRunAt?: string | null
  lastResult: {
    batchId: string
    changeCount: number
    summaryUpdated: number
    baseline: boolean
    error?: string
    remoteError?: string
  } | null
}

export type BriefingSyncRunOptions = {
  trigger: BriefingTriggerKind
  refreshRemote: boolean
  emitAgent?: boolean
}

type RemoteRefreshResult = {
  ok: boolean
  articles?: AnthropicArticleMeta[]
  sectionStatus?: Record<string, { error?: unknown }>
  error?: string
}

export type BriefingSyncDeps = {
  libraryPath: string
  loadSettings: () => BriefingSyncSettings
  refreshRemote?: () => Promise<RemoteRefreshResult>
  getListingArticles?: () => AnthropicArticleMeta[]
  summarize: (item: ObservedBriefingItem, body: string) => Promise<string>
  emitAgentEvent?: (event: EchoAgentEventInput) => Promise<unknown>
}

type AnthropicBackgroundItem = {
  itemId: string
  title: string
  changeType: string
  summary: string
  sourceUrl?: string
  changedAt: string
}

function statePath(lib: string): string { return path.join(getEchoDir(lib), 'briefing-sync.json') }
function backgroundPath(lib: string): string { return path.join(getEchoDir(lib), 'anthropic-background.json') }

export class BriefingSyncService {
  private inflight: Promise<BriefingBatchResult> | null = null
  private timer: NodeJS.Timeout | null = null

  constructor(private deps: BriefingSyncDeps) {}

  private readState(): SyncStateFile {
    return readJsonSafe<SyncStateFile>(statePath(this.deps.libraryPath), {
      lastStartedAt: null, lastSuccessAt: null, lastFullPollSuccessAt: null, nextRunAt: null, lastResult: null,
    })
  }

  private writeState(patch: Partial<SyncStateFile>): void {
    writeJsonAtomic(statePath(this.deps.libraryPath), { ...this.readState(), ...patch })
  }

  private lastFullPollMs(): number | null {
    const s = this.readState()
    const iso = s.lastFullPollSuccessAt || s.lastSuccessAt || ''
    const ms = Date.parse(iso)
    return Number.isFinite(ms) ? ms : null
  }

  getStatus() {
    const s = this.readState()
    const cfg = this.deps.loadSettings()
    const lastFull = this.lastFullPollMs()
    const nextMs = lastFull ? lastFull + POLL_INTERVAL_MS : Date.now()
    return {
      enabled: cfg.enabled,
      time: '24h',
      running: this.inflight !== null,
      lastStartedAt: s.lastStartedAt,
      lastSuccessAt: s.lastSuccessAt,
      lastFullPollSuccessAt: s.lastFullPollSuccessAt || null,
      nextRunAt: cfg.enabled ? new Date(nextMs).toISOString() : null,
      lastResult: s.lastResult,
    }
  }

  start(): void {
    if (this.timer) return
    const tickSafe = () => { void this.tick().catch(() => {}) }
    tickSafe()
    this.timer = setInterval(tickSafe, DUE_CHECK_INTERVAL_MS)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  async tick(nowMs = Date.now()): Promise<{ ran: boolean; result?: BriefingBatchResult }> {
    const cfg = this.deps.loadSettings()
    if (!cfg.enabled) return { ran: false }
    const last = this.lastFullPollMs()
    if (last !== null && nowMs - last < POLL_INTERVAL_MS) return { ran: false }
    const result = await this.runSync({ trigger: 'schedule', refreshRemote: true, emitAgent: true })
    return { ran: true, result }
  }

  runSync(opts: BriefingSyncRunOptions): Promise<BriefingBatchResult & { error?: string }> {
    if (this.inflight) return this.inflight
    const p = this.executeSync(opts).finally(() => { if (this.inflight === p) this.inflight = null })
    this.inflight = p
    return p
  }

  private recordAnthropicBackground(lib: string, events: Array<{ itemId: string; title: string; changeType: string; summaryAfter: string; sourceUrl?: string }>, nowIso: string): void {
    if (!events.length) return
    const prev = readJsonSafe<{ items?: AnthropicBackgroundItem[] }>(backgroundPath(lib), { items: [] })
    const byId = new Map<string, AnthropicBackgroundItem>()
    for (const item of prev.items || []) byId.set(item.itemId, item)
    for (const e of events) {
      byId.set(e.itemId, {
        itemId: e.itemId, title: e.title, changeType: e.changeType,
        summary: (e.summaryAfter || '').slice(0, 240), ...(e.sourceUrl ? { sourceUrl: e.sourceUrl } : {}), changedAt: nowIso,
      })
    }
    const items = [...byId.values()].sort((a, b) => b.changedAt.localeCompare(a.changedAt)).slice(0, 100)
    writeJsonAtomic(backgroundPath(lib), { updatedAt: nowIso, items })
  }

  private async executeSync(opts: BriefingSyncRunOptions): Promise<BriefingBatchResult & { error?: string }> {
    const lib = this.deps.libraryPath
    const startedAt = new Date().toISOString()
    this.writeState({ lastStartedAt: startedAt })
    let remoteResult: RemoteRefreshResult | undefined
    if (opts.refreshRemote && this.deps.refreshRemote) {
      try {
        remoteResult = await this.deps.refreshRemote()
      } catch (e) {
        remoteResult = { ok: false, error: (e as Error)?.message || String(e) }
      }
    }
    const remoteError = remoteResult && !remoteResult.ok ? (remoteResult.error || 'A 社博客远端抓取失败') : undefined
    const listingArticles = remoteResult?.ok && remoteResult.articles ? remoteResult.articles : this.deps.getListingArticles?.() ?? []
    const scan = collectObservedBriefingItems(lib, { listingArticles })
    const completeScopes = [...scan.completeLocalScopes]
    if (remoteResult?.ok) {
      for (const [section, st] of Object.entries(remoteResult.sectionStatus || {})) {
        if (!st?.error) completeScopes.push(`listing:${section}`)
      }
    }

    const result = await runBriefingChangeBatch(lib, scan.items, {
      batchId: `brief-${opts.trigger}-${crypto.randomUUID()}`,
      trigger: opts.trigger,
      completeScopes: Array.from(new Set(completeScopes)),
      summarize: this.deps.summarize,
    })
    const finishedIso = new Date().toISOString()
    const localChanges = result.events.filter(e => e.domain !== 'anthropic')
    const anthropicChanges = result.events.filter(e => e.domain === 'anthropic')
    this.recordAnthropicBackground(lib, anthropicChanges, finishedIso)

    const counts = { added: 0, modified: 0, removed: 0 }
    for (const e of localChanges) {
      if (e.changeType === 'added') counts.added++
      else if (e.changeType === 'modified') counts.modified++
      else counts.removed++
    }
    this.writeState({
      lastSuccessAt: finishedIso,
      ...(opts.refreshRemote ? { lastFullPollSuccessAt: finishedIso } : {}),
      lastResult: {
        batchId: result.batchId, changeCount: result.changeCount, summaryUpdated: result.summaryUpdated, baseline: result.baseline,
        ...(remoteError ? { remoteError } : {}),
      },
    })

    const shouldEmit = opts.emitAgent ?? (opts.trigger === 'schedule')
    if (shouldEmit && !result.baseline && localChanges.length > 0 && this.deps.loadSettings().triggerOnChange && this.deps.emitAgentEvent) {
      const topTitles = localChanges.slice(0, 5).map(e => `《${e.title}》`).join('、')
      await this.deps.emitAgentEvent({
        eventId: `briefing:${result.batchId}`,
        type: 'briefing.poll.changed',
        title: `学习库轮询发现 ${localChanges.length} 项资料变化`,
        summary: `新增 ${counts.added}、修改 ${counts.modified}、移除 ${counts.removed}。${topTitles}${localChanges.length > 5 ? ' 等' : ''}`,
        occurredAt: finishedIso,
        batchId: result.batchId,
        changeCount: localChanges.length,
        changeSummary: counts,
        changes: localChanges.slice(0, 30).map(e => ({
          eventId: e.eventId, itemId: e.itemId, title: e.title, changeType: e.changeType,
          ...(e.sourceUrl ? { sourceUrl: e.sourceUrl } : {}),
        })),
      })
    }
    return { ...result, ...(remoteError ? { error: remoteError } : {}) }
  }
}

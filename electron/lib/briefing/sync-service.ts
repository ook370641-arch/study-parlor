import crypto from 'node:crypto'
import path from 'node:path'
import type { AnthropicArticleMeta } from '@shared/index'
import type { EchoAgentEventInput } from '@shared/echo'
import type { BriefingTriggerKind } from '../../../src/types/briefing'
import { runBriefingChangeBatch, type BriefingBatchResult } from './change-journal'
import { collectObservedBriefingItems, type ObservedBriefingItem } from './source-scanner'
import { getEchoDir, readJsonSafe, writeJsonAtomic } from '../echo/storage'

export type BriefingSyncSettings = {
  enabled: boolean
  time: string
  catchUp: boolean
  triggerOnChange: boolean
}

type SyncStateFile = {
  lastStartedAt: string | null
  lastSuccessAt: string | null
  lastScheduledSuccessDate: string | null
  nextRunAt: string | null
  lastResult: { batchId: string; changeCount: number; summaryUpdated: number; baseline: boolean; error?: string } | null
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

function localDateKey(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function timeParts(time: string): { h: number; m: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time)
  if (!match) return { h: 8, m: 0 }
  const h = Math.min(23, Math.max(0, Number(match[1])))
  const m = Math.min(59, Math.max(0, Number(match[2])))
  return { h, m }
}

export function nextDailyRunAt(nowMs: number, time: string): number {
  const { h, m } = timeParts(time)
  const d = new Date(nowMs)
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0)
  if (next.getTime() <= nowMs) next.setDate(next.getDate() + 1)
  return next.getTime()
}

function statePath(lib: string): string { return path.join(getEchoDir(lib), 'briefing-sync.json') }

export class BriefingSyncService {
  private inflight: Promise<BriefingBatchResult> | null = null
  private timer: NodeJS.Timeout | null = null
  private startupTimer: NodeJS.Timeout | null = null
  private baselineTimer: NodeJS.Timeout | null = null

  constructor(private deps: BriefingSyncDeps) {}

  private readState(): SyncStateFile {
    return readJsonSafe<SyncStateFile>(statePath(this.deps.libraryPath), {
      lastStartedAt: null, lastSuccessAt: null, lastScheduledSuccessDate: null, nextRunAt: null, lastResult: null,
    })
  }

  private writeState(patch: Partial<SyncStateFile>): void {
    writeJsonAtomic(statePath(this.deps.libraryPath), { ...this.readState(), ...patch })
  }

  getStatus() {
    const s = this.readState()
    const cfg = this.deps.loadSettings()
    return {
      ...s, enabled: cfg.enabled, time: cfg.time,
      running: this.inflight !== null,
      nextRunAt: cfg.enabled ? new Date(nextDailyRunAt(Date.now(), cfg.time)).toISOString() : null,
    }
  }

  start(): void {
    if (this.timer) return
    const tickSafe = () => { void this.tick().catch(() => {}) }
    this.timer = setInterval(tickSafe, 30_000)
    this.timer.unref?.()
    // 先做一次本地扫描建档（不抓远端、不主动唤醒模型），保证后续增量有基线。
    this.baselineTimer = setTimeout(() => {
      void this.runSync({ trigger: 'startup', refreshRemote: false, emitAgent: false }).then(() => tickSafe()).catch(() => {})
    }, 5_000)
    this.baselineTimer.unref?.()
    this.startupTimer = setTimeout(tickSafe, 15_000)
    this.startupTimer.unref?.()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    if (this.startupTimer) clearTimeout(this.startupTimer)
    if (this.baselineTimer) clearTimeout(this.baselineTimer)
    this.timer = null
    this.startupTimer = null
    this.baselineTimer = null
  }

  async tick(nowMs = Date.now()): Promise<{ ran: boolean; result?: BriefingBatchResult }> {
    const cfg = this.deps.loadSettings()
    if (!cfg.enabled) return { ran: false }
    const today = localDateKey(nowMs)
    const st = this.readState()
    if (st.lastScheduledSuccessDate === today) return { ran: false }
    const { h, m } = timeParts(cfg.time)
    const d = new Date(nowMs)
    const dueMs = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0).getTime()
    if (nowMs < dueMs) return { ran: false }
    if (!cfg.catchUp && nowMs - dueMs > 60 * 60_000) return { ran: false }
    const result = await this.runSync({ trigger: 'schedule', refreshRemote: true })
    if (result.error || !result.batchId) return { ran: false, result }
    this.writeState({ lastScheduledSuccessDate: today })
    return { ran: true, result }
  }

  runSync(opts: BriefingSyncRunOptions): Promise<BriefingBatchResult & { error?: string }> {
    if (this.inflight) return this.inflight
    const p = this.executeSync(opts).finally(() => { if (this.inflight === p) this.inflight = null })
    this.inflight = p
    return p
  }

  private async executeSync(opts: BriefingSyncRunOptions): Promise<BriefingBatchResult & { error?: string }> {
    const lib = this.deps.libraryPath
    const startedAt = new Date().toISOString()
    this.writeState({ lastStartedAt: startedAt })
    let remoteResult: RemoteRefreshResult | undefined
    if (opts.refreshRemote && this.deps.refreshRemote) {
      try { remoteResult = await this.deps.refreshRemote() } catch (e) { remoteResult = { ok: false, error: (e as Error)?.message || String(e) } }
      if (remoteResult && !remoteResult.ok) {
        const batchId = `brief-${crypto.randomUUID()}`
        const errMsg = remoteResult.error || '夜航简报远端轮询失败'
        this.writeState({ lastResult: { batchId, changeCount: 0, summaryUpdated: 0, baseline: false, error: errMsg } })
        return { batchId, baseline: false, observedCount: 0, changeCount: 0, summaryUpdated: 0, summaryErrors: 0, eventIds: [], events: [], error: errMsg }
      }
    }

    const listingArticles = remoteResult?.articles ?? this.deps.getListingArticles?.() ?? []
    const scan = collectObservedBriefingItems(lib, { listingArticles })
    const completeScopes = new Set<string>(scan.completeLocalScopes)
    if (remoteResult?.sectionStatus) {
      for (const [section, st] of Object.entries(remoteResult.sectionStatus)) {
        if (!st?.error) completeScopes.add(`listing:${section}`)
      }
    } else {
      for (const item of scan.items) if (item.origin === 'listing') completeScopes.add(item.scope)
    }

    const result = await runBriefingChangeBatch(lib, scan.items, {
      batchId: `brief-${opts.trigger}-${crypto.randomUUID()}`,
      trigger: opts.trigger,
      completeScopes: Array.from(completeScopes),
      summarize: this.deps.summarize,
    })
    this.writeState({
      lastSuccessAt: new Date().toISOString(),
      lastResult: { batchId: result.batchId, changeCount: result.changeCount, summaryUpdated: result.summaryUpdated, baseline: result.baseline },
    })

    const shouldEmit = opts.emitAgent ?? (opts.trigger === 'schedule')
    if (shouldEmit && !result.baseline && result.changeCount > 0 && this.deps.loadSettings().triggerOnChange && this.deps.emitAgentEvent) {
      const counts = { added: 0, modified: 0, removed: 0 }
      for (const e of result.events) {
        if (e.changeType === 'added') counts.added++
        else if (e.changeType === 'modified') counts.modified++
        else counts.removed++
      }
      const topTitles = result.events.slice(0, 5).map(e => `《${e.title}》`).join('、')
      await this.deps.emitAgentEvent({
        eventId: `briefing:${result.batchId}`,
        type: 'briefing.poll.changed',
        title: `夜航简报轮询发现 ${result.changeCount} 项变化`,
        summary: `新增 ${counts.added}、修改 ${counts.modified}、移除 ${counts.removed}。${topTitles}${result.changeCount > 5 ? ' 等' : ''}`,
        occurredAt: new Date().toISOString(),
        batchId: result.batchId,
        changeCount: result.changeCount,
        changeSummary: counts,
        changes: result.events.slice(0, 30).map(e => ({
          eventId: e.eventId, itemId: e.itemId, title: e.title, changeType: e.changeType,
          ...(e.sourceUrl ? { sourceUrl: e.sourceUrl } : {}),
        })),
      })
    }
    return result
  }
}

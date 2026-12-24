import { spawnCodexAppServer, type CodexAppServerClient } from './codex-client'

type PoolEntry = {
  client: CodexAppServerClient
  lastUsedAt: number
  runningCount: number
  skillRoot: string
}

export class CodexSessionPool {
  private entries = new Map<string, PoolEntry>()
  private pending = new Map<string, Promise<PoolEntry>>()
  private sweepTimer: NodeJS.Timeout | null = null
  private maxIdleEntries = 6

  constructor(private opts: {
    idleTtlMs?: number
    createClient: (key: string) => Promise<CodexAppServerClient>
  }) {
    const ms = opts.idleTtlMs ?? 10 * 60_000
    this.sweepTimer = setInterval(() => this.sweep(ms), Math.min(ms / 2, 60_000))
    this.sweepTimer.unref?.()
  }

  private sweep(ttlMs: number): void {
    const now = Date.now()
    const idle = [...this.entries.entries()]
      .filter(([, e]) => e.runningCount === 0 && now - e.lastUsedAt > ttlMs)
      .sort((a, b) => a[1].lastUsedAt - b[1].lastUsedAt)
    for (const [k] of idle) this.evict(k)
    while (this.entries.size > this.maxIdleEntries) {
      const oldestIdle = [...this.entries.entries()]
        .filter(([, e]) => e.runningCount === 0)
        .sort((a, b) => a[1].lastUsedAt - b[1].lastUsedAt)[0]
      if (!oldestIdle) break
      this.evict(oldestIdle[0])
    }
  }

  private evict(key: string): void {
    const e = this.entries.get(key)
    if (!e) return
    this.entries.delete(key)
    e.client.close()
  }

  acquire(key: string, meta?: { skillRoot?: string; createClient?: (key: string) => Promise<CodexAppServerClient> }): Promise<{ client: CodexAppServerClient; release: (keep?: boolean) => void; noteActivity: () => void }> {
    const existing = this.entries.get(key)
    const wantRoot = meta?.skillRoot
    if (existing && !existing.client.isClosed && (!wantRoot || existing.skillRoot === wantRoot)) {
      existing.runningCount += 1
      existing.lastUsedAt = Date.now()
      let released = false
      return Promise.resolve({
        client: existing.client,
        noteActivity: () => { existing.lastUsedAt = Date.now() },
        release: (keep = true) => {
          if (released) return
          released = true
          existing.runningCount = Math.max(0, existing.runningCount - 1)
          existing.lastUsedAt = Date.now()
          if (!keep || existing.client.isClosed) this.evict(key)
        },
      })
    }
    if (existing) this.evict(key)

    let p = this.pending.get(key)
    if (!p) {
      const create = meta?.createClient || this.opts.createClient
      p = create(key).then(async client => {
        const skillRoot = meta?.skillRoot || ''
        if (skillRoot) {
          try { await client.request('skills/extraRoots/set', { extraRoots: [skillRoot] }, 5_000) } catch { /* 旧版不支持时降级提示词索引 */ }
        }
        const entry: PoolEntry = { client, lastUsedAt: Date.now(), runningCount: 0, skillRoot }
        this.entries.set(key, entry)
        return entry
      }).finally(() => { this.pending.delete(key) })
      this.pending.set(key, p)
    }
    return p.then(entry => {
      entry.runningCount += 1
      entry.lastUsedAt = Date.now()
      let released = false
      return {
        client: entry.client,
        noteActivity: () => { entry.lastUsedAt = Date.now() },
        release: (keep = true) => {
          if (released) return
          released = true
          entry.runningCount = Math.max(0, entry.runningCount - 1)
          entry.lastUsedAt = Date.now()
          if (!keep || entry.client.isClosed) this.evict(key)
        },
      }
    })
  }

  getClient(key: string): CodexAppServerClient | null {
    const e = this.entries.get(key)
    return e && !e.client.isClosed ? e.client : null
  }

  evictKey(key: string): void { this.evict(key) }

  closeAll(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer)
    this.sweepTimer = null
    for (const k of [...this.entries.keys()]) this.evict(k)
  }
}

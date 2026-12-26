import type { EchoAgentEventInput } from '@shared/echo'
import { BriefingSyncService } from './sync-service'
import { runAnthropicBlogRefresh } from '../anthropic-refresh'
import { getCurrentState } from '../../ipc/state'
import { readEchoSettings } from '../echo/storage'
import { resolveEchoCreds } from '../echo/creds'
import { chatNonStream } from '../kimi'
import { listBriefingChanges, getBriefingDiff } from './change-journal'

type Hooks = {
  emitAgentEvent?: (ev: EchoAgentEventInput) => Promise<unknown>
  emitBackfill?: (articles: any[]) => void
}

type Entry = { service: BriefingSyncService; hooks: Hooks; activityTimer: NodeJS.Timeout | null }
const entries = new Map<string, Entry>()

function loadSettings(lib: string) {
  const s = readEchoSettings(lib)
  return {
    enabled: s.briefingDailySyncEnabled !== false,
    time: s.briefingDailySyncTime || '08:00',
    catchUp: s.briefingDailySyncCatchUp !== false,
    triggerOnChange: s.briefingDailyTriggerEnabled !== false,
  }
}

export function configureBriefingSyncRuntime(opts: {
  libraryPath: string
  emitAgentEvent?: (ev: EchoAgentEventInput) => Promise<unknown>
  emitBackfill?: (articles: any[]) => void
}): BriefingSyncService {
  const lib = opts.libraryPath
  const existing = entries.get(lib)
  if (existing) {
    if (opts.emitAgentEvent) existing.hooks.emitAgentEvent = opts.emitAgentEvent
    if (opts.emitBackfill) existing.hooks.emitBackfill = opts.emitBackfill
    return existing.service
  }
  const hooks: Hooks = { emitAgentEvent: opts.emitAgentEvent, emitBackfill: opts.emitBackfill }
  const service = new BriefingSyncService({
    libraryPath: lib,
    loadSettings: () => loadSettings(lib),
    refreshRemote: async () => {
      const r = await runAnthropicBlogRefresh({
        libraryPath: lib,
        emitBackfill: articles => hooks.emitBackfill?.(articles),
      })
      return r.ok
        ? { ok: true as const, articles: r.articles, sectionStatus: r.sectionStatus as Record<string, { error?: unknown }> }
        : { ok: false as const, error: r.message }
    },
    getListingArticles: () => getCurrentState().anthropicBlogCache?.articles ?? [],
    summarize: async (item, body) => {
      // 已有可靠来源摘要（progress_summary/frontmatter/guide/listing/仍有效 catalog）直接复用；只对缺摘要的变更正文调模型。
      if (item.summarySource !== 'excerpt' && item.summary.trim()) return item.summary
      try {
        const st = getCurrentState()
        const creds = resolveEchoCreds(st.llmConfigs ?? [], st.activeLlmConfigId, readEchoSettings(lib))
        const text = await chatNonStream({ ...creds, libraryPath: lib }, {
          messages: [
            { role: 'system', content: '为学习资料写一句精炼中文摘要（60–100字，优先保留核心论点、方法与具体对象；只输出摘要本身，不要引号和 markdown）。' },
            { role: 'user', content: `标题：${item.title}\n\n${body.slice(0, 6000)}` },
          ],
          temperature: 0.2,
        })
        return text.trim().replace(/\s+/g, ' ').slice(0, 180)
      } catch { return '' }
    },
    emitAgentEvent: async ev => hooks.emitAgentEvent ? hooks.emitAgentEvent(ev) : { ok: false },
  })
  const entry: Entry = { service, hooks, activityTimer: null }
  entries.set(lib, entry)
  if (process.env.NODE_ENV !== 'test') service.start()
  return service
}

export function getBriefingSyncService(lib: string): BriefingSyncService {
  return entries.get(lib)?.service ?? configureBriefingSyncRuntime({ libraryPath: lib })
}

/** 博客页实时抓取/保存后的共享增量同步：只更新摘要与变更/diff 库，不主动发 Agent 事件。 */
export function scheduleBriefingActivitySync(lib: string, delayMs = 1200): void {
  const service = getBriefingSyncService(lib)
  let entry = entries.get(lib)!
  if (entry.activityTimer) clearTimeout(entry.activityTimer)
  entry.activityTimer = setTimeout(() => {
    entry.activityTimer = null
    void service.runSync({ trigger: 'blog-realtime', refreshRemote: false, emitAgent: false }).catch(() => {})
  }, delayMs)
  entry.activityTimer.unref?.()
}

export async function dispatchBriefingAgentEvent(lib: string, ev: EchoAgentEventInput): Promise<unknown> {
  if (process.env.NODE_ENV === 'test' && !process.env.ECHO_ENABLE_AGENT_EVENTS) return { ok: false, skipped: 'test' }
  const entry = entries.get(lib)
  if (!entry?.hooks.emitAgentEvent) return { ok: false, skipped: 'no-hook' }
  return entry.hooks.emitAgentEvent(ev)
}

export function closeAllBriefingSyncServices(): void {
  for (const [, entry] of entries) {
    if (entry.activityTimer) clearTimeout(entry.activityTimer)
    entry.service.stop()
  }
  entries.clear()
}

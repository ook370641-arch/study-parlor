import type { AnthropicArticleMeta, AnthropicBlogCache } from '@shared/index'
import { discoverArticles, classifyError } from './anthropic-scraper'
import { getCurrentState, patchState } from '../ipc/state'
import type { ArticleMetaCache } from './anthropic-discover'
import { mergeArticlesByUrl } from '../../src/lib/anthropic-articles'

export type AnthropicBlogRefreshResult =
  | { ok: true; lastFetchedAt: string; articles: AnthropicArticleMeta[]; sectionStatus: AnthropicBlogCache['sectionStatus'] }
  | { ok: false; code: string; message: string }

/**
 * A 社博客共享刷新入口：博客页 `anthropic:discover` IPC 与 Echo 每日轮询调用同一个实现，
 * 复用原 discoverArticles、metaCache、回填合并与 state 缓存，不另起抓取通道。
 */
let activeRefresh: Promise<AnthropicBlogRefreshResult> | null = null
const activeEmitters = new Set<(articles: AnthropicArticleMeta[]) => void>()

export function runAnthropicBlogRefresh(opts: {
  libraryPath: string
  emitBackfill?: (articles: AnthropicArticleMeta[]) => void
}): Promise<AnthropicBlogRefreshResult> {
  // E2E 特殊分支各自有确定性状态/定时器语义，不参与跨调用合并。
  const isE2EHook = process.env.NODE_ENV === 'test' && !!process.env.E2E_CONFIG_DIR &&
    (process.env.E2E_ANTHROPIC_OFFLINE === '1' || process.env.E2E_ANTHROPIC_BACKFILL === '1')
  if (isE2EHook) return runRefreshInternal(opts)
  const cb = opts.emitBackfill
  if (cb) activeEmitters.add(cb)
  if (!activeRefresh) {
    activeRefresh = runRefreshInternal({
      libraryPath: opts.libraryPath,
      emitBackfill: articles => {
        for (const fn of Array.from(activeEmitters)) {
          try { fn(articles) } catch { /* 单个窗口已销毁不影响其他订阅者 */ }
        }
      },
    }).finally(() => {
      activeRefresh = null
      activeEmitters.clear()
    })
  }
  return activeRefresh
}

async function runRefreshInternal(opts: {
  libraryPath: string
  emitBackfill?: (articles: AnthropicArticleMeta[]) => void
}): Promise<AnthropicBlogRefreshResult> {
  const prev = getCurrentState().anthropicBlogCache
  const metaCache: ArticleMetaCache = prev?.articleMetaCache ?? {}
  await patchState({
    anthropicBlogCache: {
      lastFetchedAt: prev?.lastFetchedAt ?? null,
      articles: prev?.articles ?? [], loading: true, error: null,
      sectionStatus: prev?.sectionStatus ?? {}, articleMetaCache: metaCache,
    },
  })

  try {
    if (process.env.NODE_ENV === 'test' && process.env.E2E_CONFIG_DIR && process.env.E2E_ANTHROPIC_OFFLINE === '1') {
      throw new Error('NETWORK_ERROR: offline (E2E)')
    }
    if (process.env.NODE_ENV === 'test' && process.env.E2E_CONFIG_DIR && process.env.E2E_ANTHROPIC_BACKFILL === '1') {
      const now = new Date().toISOString()
      const mockArticle: AnthropicArticleMeta = {
        url: 'https://alignment.anthropic.com/2026/e2e-backfill/', title: 'E2E Backfill 回填文章',
        summary: 'E2E 回填摘要', publishedAt: '2026-07-20T00:00:00.000Z', imageUrl: null, section: 'alignment',
      }
      const articles = mergeArticlesByUrl(prev?.articles ?? [], [mockArticle])
      const cache: AnthropicBlogCache = {
        lastFetchedAt: now, articles, loading: false, error: null,
        sectionStatus: prev?.sectionStatus ?? {}, articleMetaCache: metaCache,
      }
      await patchState({ anthropicBlogCache: cache })
      const timer = setTimeout(() => opts.emitBackfill?.([mockArticle]), 1200)
      timer.unref?.()
      return { ok: true, lastFetchedAt: now, articles: prev?.articles ?? [], sectionStatus: cache.sectionStatus }
    }

    const backfilled: AnthropicArticleMeta[] = []
    const result = await discoverArticles(opts.libraryPath, {
      metaCache,
      onBackfill: (articles, updatedMetaCache) => {
        backfilled.push(...articles)
        opts.emitBackfill?.(articles)
        const cur = getCurrentState().anthropicBlogCache ?? ({} as AnthropicBlogCache)
        void patchState({ anthropicBlogCache: { ...cur, articleMetaCache: updatedMetaCache } })
      },
    })
    const articles = backfilled.length > 0 ? mergeArticlesByUrl(result.articles, backfilled) : result.articles
    const cache: AnthropicBlogCache = {
      lastFetchedAt: result.lastFetchedAt, articles, loading: false, error: null,
      sectionStatus: result.sectionStatus, articleMetaCache: metaCache,
    }
    await patchState({ anthropicBlogCache: cache })
    return { ok: true, lastFetchedAt: result.lastFetchedAt, articles, sectionStatus: result.sectionStatus }
  } catch (err) {
    const error = classifyError(err)
    const cache: AnthropicBlogCache = {
      lastFetchedAt: prev?.lastFetchedAt ?? null, articles: prev?.articles ?? [], loading: false,
      error, sectionStatus: prev?.sectionStatus ?? {}, articleMetaCache: prev?.articleMetaCache ?? {},
    }
    await patchState({ anthropicBlogCache: cache })
    return { ok: false, code: error.code, message: error.message }
  }
}

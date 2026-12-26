import { ipcMain } from 'electron'
import fs from 'fs'
import path from 'path'
import { importArticle, classifyError } from '../lib/anthropic-scraper'
import { runAnthropicBlogRefresh } from '../lib/anthropic-refresh'
import { scheduleBriefingActivitySync } from '../lib/briefing/runtime'
import { deleteAnthropicArticleFile } from '../lib/anthropic-delete'
import { cancelCurrentOperation } from '../lib/anthropic-browser'
import { getCurrentState } from './state'
import type { AppConfig } from '../env'
import type { AnthropicArticleMeta } from '@shared/index'
import { loadCollection, saveCollection, addManualEntry, removeEntry, applyRecommend, markRead, removeRead, removeBatch, archiveBlogEntry, restoreBlogEntry } from '../lib/blog-collection'
import { writeArticleBody } from '../lib/article-io'
import { runBlogRecommend, collectLocalArticles } from '../lib/blog-recommend'
import type { BlogRecommendErrorCode, BlogCollectionEntry, BlogRecommendBatch, BlogReorderRequest } from '@shared/index'
import { reorderBlog as reorderBlogOrder } from '../../src/lib/blog-groups'

let recommendAbort: AbortController | null = null

function recommendErrorCode(err: unknown): BlogRecommendErrorCode {
  const c = (err as { code?: string })?.code
  if (c === 'NO_WRITING_CONTEXT' || c === 'NO_LOCAL_ARTICLES' || c === 'LLM_PARSE_ERROR' || c === 'ABORTED') return c
  return 'LLM_ERROR'
}

export function registerAnthropicIpc(cfg: AppConfig) {
  ipcMain.handle('anthropic:discover', async (event) => {
    const send = (channel: string, ...payload: unknown[]) => {
      if (event.sender.isDestroyed()) return
      event.sender.send(channel, ...payload)
    }
    const result = await runAnthropicBlogRefresh({
      libraryPath: cfg.libraryPath,
      emitBackfill: articles => send('anthropic:backfill', { articles }),
    })
    if (result.ok) scheduleBriefingActivitySync(cfg.libraryPath)
    return result
  })

  ipcMain.handle('anthropic:importArticle', async (_, url: string) => {
    try {
      const listingMeta = getCurrentState().anthropicBlogCache?.articles.find((a) => a.url === url) ?? null
      const result = await importArticle(url, cfg.libraryPath, listingMeta)
      const articles = (getCurrentState().anthropicBlogCache?.articles ?? []).map(article =>
        article.url === url ? { ...article, isSaved: true, filePath: result.filePath } : article
      )
      const collection = saveCollection(
        cfg.libraryPath,
        loadCollection(cfg.libraryPath),
        { sourceUrl: url, to: 'saved', position: 'prepend' },
        articles
      )
      scheduleBriefingActivitySync(cfg.libraryPath)
      return { ok: true as const, filePath: result.filePath, wasAlreadySaved: result.wasAlreadySaved, collection }
    } catch (err) {
      const error = classifyError(err)
      return { ok: false as const, code: error.code, message: error.message }
    }
  })

  ipcMain.handle('anthropic:cancelImport', async (_, url?: string) => {
    cancelCurrentOperation(url)
  })

  ipcMain.handle('anthropic:deleteArticle', async (_, args: { filePath: string }) => {
    const result = deleteAnthropicArticleFile(cfg.libraryPath, args.filePath)
    if (!result.ok) return result
    const articles = (getCurrentState().anthropicBlogCache?.articles ?? []).map(article =>
      article.filePath === args.filePath ? { ...article, isSaved: false, filePath: undefined } : article
    )
    const collection = saveCollection(cfg.libraryPath, loadCollection(cfg.libraryPath), undefined, articles)
    return { ...result, collection }
  })

  ipcMain.handle('anthropic:writeArticleBody', async (_, args: { filePath: string; body: string }) => {
    try {
      writeArticleBody(cfg.libraryPath, args.filePath, args.body)
      return { ok: true as const }
    } catch (err) {
      const c = (err as { code?: string })?.code
      return { ok: false as const, code: c === 'ARTICLE_PATH_FORBIDDEN' ? 'ARTICLE_PATH_FORBIDDEN' as const : 'ARTICLE_WRITE_ERROR' as const }
    }
  })

  ipcMain.handle('anthropic:collectionRead', async () => {
    return { ok: true as const, collection: loadCollection(cfg.libraryPath) }
  })

  ipcMain.handle('anthropic:collectionAdd', async (_, args: { sourceUrl: string; filePath: string; title: string }) => {
    const next = addManualEntry(loadCollection(cfg.libraryPath), args)
    const collection = saveCollection(cfg.libraryPath, next, { sourceUrl: args.sourceUrl, to: 'favorite', position: 'prepend' })
    return { ok: true as const, collection }
  })

  ipcMain.handle('anthropic:collectionRemove', async (_, args: { sourceUrl: string }) => {
    const next = removeEntry(loadCollection(cfg.libraryPath), args.sourceUrl)
    const collection = saveCollection(cfg.libraryPath, next, { sourceUrl: args.sourceUrl, to: 'saved', position: 'prepend' })
    return { ok: true as const, collection }
  })

  ipcMain.handle('anthropic:collectionMarkRead', async (_, args: { sourceUrl: string; filePath: string; title: string }) => {
    const next = markRead(loadCollection(cfg.libraryPath), args)
    const collection = saveCollection(cfg.libraryPath, next, { sourceUrl: args.sourceUrl, to: 'read', position: 'prepend' })
    return { ok: true as const, collection }
  })

  ipcMain.handle('anthropic:collectionRemoveRead', async (_, args: { sourceUrl: string }) => {
    const next = removeRead(loadCollection(cfg.libraryPath), args.sourceUrl)
    const collection = saveCollection(cfg.libraryPath, next, { sourceUrl: args.sourceUrl, to: 'saved', position: 'prepend' })
    return { ok: true as const, collection }
  })

  ipcMain.handle('anthropic:collectionArchive', async (_, args: { article: AnthropicArticleMeta }) => {
    const next = archiveBlogEntry(loadCollection(cfg.libraryPath), args.article)
    const collection = saveCollection(cfg.libraryPath, next)
    return { ok: true as const, collection }
  })

  ipcMain.handle('anthropic:collectionRestore', async (_, args: { sourceUrl: string }) => {
    const next = restoreBlogEntry(loadCollection(cfg.libraryPath), args.sourceUrl)
    const collection = saveCollection(cfg.libraryPath, next)
    return { ok: true as const, collection }
  })

  ipcMain.handle('anthropic:collectionRemoveBatch', async (_, args: { batch: number }) => {
    const next = removeBatch(loadCollection(cfg.libraryPath), args.batch)
    const collection = saveCollection(cfg.libraryPath, next)
    return { ok: true as const, collection }
  })

  ipcMain.handle('anthropic:collectionReorder', async (_, request: BlogReorderRequest) => {
    try {
      const current = loadCollection(cfg.libraryPath)
      const order = current.order
      const groups = ['saved', 'read', 'favorite']
      const valid = order && request && (request.placement === 'before' || request.placement === 'after') && (
        request.kind === 'group'
          ? groups.includes(request.source) && groups.includes(request.target)
          : request.kind === 'article' && groups.includes(request.group) &&
            order[request.group].includes(request.sourceUrl) && order[request.group].includes(request.targetUrl)
      )
      if (!order || !valid) return { ok: false as const, message: '无效排序请求' }
      const nextOrder = reorderBlogOrder(order, request)
      if (nextOrder === order) return { ok: false as const, message: '排序未变化' }
      const next = { ...current, order: nextOrder }
      const collection = saveCollection(cfg.libraryPath, next)
      return { ok: true as const, collection }
    } catch (error) {
      return { ok: false as const, message: error instanceof Error ? error.message : '排序保存失败' }
    }
  })

  ipcMain.handle('anthropic:recommendStart', async (event, note?: string) => {
    if (recommendAbort) return { ok: false as const, code: 'ALREADY_RUNNING' as const }
    const ac = new AbortController()
    recommendAbort = ac
    const send = (channel: string, ...payload: unknown[]) => {
      if (!event.sender.isDestroyed()) event.sender.send(channel, ...payload)
    }
    void (async () => {
      try {
        // E2E mock：确定性推荐，不触网、不依赖真实本地文件。gate 同 E2E_ANTHROPIC_OFFLINE。
        if (process.env.NODE_ENV === 'test' && process.env.E2E_CONFIG_DIR && process.env.E2E_ANTHROPIC_RECOMMEND === '1') {
          const col = loadCollection(cfg.libraryPath)
          const mockFilePath = path.join(cfg.libraryPath, 'Anthropic博客', '2026-08', 'e2e-recommend.md')
          fs.mkdirSync(path.dirname(mockFilePath), { recursive: true })
          fs.writeFileSync(mockFilePath, '---\ntype: anthropic-article\nsource_url: https://alignment.anthropic.com/e2e-recommend/\ntitle: E2E 推荐文章\n---\nE2E 正文', 'utf8')
          const batch: BlogRecommendBatch = {
            batch: (col.history[0]?.batch ?? 0) + 1,
            generatedAt: new Date().toISOString(),
            ...(note?.trim() ? { note: note.trim() } : {}),
            focus: 'E2E 核心方向',
            profile: 'E2E 画像：正在研究 AI 对齐',
            gaps: ['E2E 缺口'],
            queries: ['alignment'],
            searchUsed: false,
            picks: [{ sourceUrl: 'https://alignment.anthropic.com/e2e-recommend/', title: 'E2E 推荐文章', filePath: mockFilePath, reason: 'E2E 推荐理由', gap: 'E2E 缺口', guide: 'E2E 导读摘要' }],
          }
          const pickEntries: BlogCollectionEntry[] = [{
            sourceUrl: 'https://alignment.anthropic.com/e2e-recommend/',
            filePath: mockFilePath,
            title: 'E2E 推荐文章',
            addedAt: new Date().toISOString(),
            origin: 'recommend' as const,
            reason: 'E2E 推荐理由',
            gap: 'E2E 缺口',
            guide: 'E2E 导读摘要',
            batch: batch.batch,
          }]
          const next = applyRecommend(col, batch, pickEntries)
          const collection = saveCollection(cfg.libraryPath, next)
          send('anthropic:recommendStage', { stage: 'context' })
          setTimeout(() => {
            send('anthropic:recommendStage', { stage: 'pick' })
            send('anthropic:recommendDone', { ok: true, collection })
          }, 100)
          return
        }
        const { batch, picks } = await runBlogRecommend(cfg, { signal: ac.signal, note, onStage: (s) => send('anthropic:recommendStage', { stage: s }) })
        const pool = collectLocalArticles(cfg.libraryPath)
        const now = new Date().toISOString()
        const pickEntries: BlogCollectionEntry[] = picks.map(p => {
          const a = pool.find(x => x.sourceUrl === p.sourceUrl)
          return { sourceUrl: p.sourceUrl, filePath: a?.absPath ?? '', title: a?.title ?? p.sourceUrl, addedAt: now, origin: 'recommend' as const, reason: p.reason, gap: p.gap, guide: p.guide, batch: batch.batch }
        })
        const next = applyRecommend(loadCollection(cfg.libraryPath), batch, pickEntries)
        const collection = saveCollection(cfg.libraryPath, next)
        send('anthropic:recommendDone', { ok: true, collection })
      } catch (err) {
        if (ac.signal.aborted) send('anthropic:recommendDone', { ok: false, code: 'ABORTED' })
        else send('anthropic:recommendDone', { ok: false, code: recommendErrorCode(err) })
      } finally {
        recommendAbort = null
      }
    })()
    return { ok: true as const }
  })

  ipcMain.handle('anthropic:recommendCancel', async () => {
    recommendAbort?.abort()
  })
}

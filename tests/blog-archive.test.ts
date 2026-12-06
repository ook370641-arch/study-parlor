import { describe, expect, it } from 'vitest'
import { applyRecommend, archiveBlogEntry, restoreBlogEntry } from '@electron/lib/blog-collection'
import { deriveArchivedBlogArticles } from '@/lib/blog-groups'
import type { AnthropicArticleMeta, BlogCollectionFile } from '@shared/index'

const article: AnthropicArticleMeta = {
  url: 'https://www.anthropic.com/engineering/agents',
  title: 'Agents',
  summary: 'Summary',
  publishedAt: '2026-01-01',
  imageUrl: 'cover.jpg',
  section: 'engineering',
}

const collection: BlogCollectionFile = {
  version: 1,
  entries: [{ sourceUrl: article.url, filePath: 'agents.md', title: 'Agents', addedAt: 'a', origin: 'manual' }],
  dismissed: [],
  history: [],
  read: [{ sourceUrl: 'read', filePath: 'read.md', title: 'Read', readAt: 'r' }],
}

describe('博客归档', () => {
  it('保存未导入文章快照且保留已有收藏和已读，重复归档幂等', () => {
    const next = archiveBlogEntry(collection, article, '2026-12-07T00:00:00.000Z')

    expect(next.archived).toEqual([{
      sourceUrl: article.url,
      title: 'Agents',
      publishedAt: '2026-01-01',
      imageUrl: 'cover.jpg',
      section: 'engineering',
      archivedAt: '2026-12-07T00:00:00.000Z',
    }])
    expect(next.entries).toBe(collection.entries)
    expect(next.read).toBe(collection.read)
    expect(archiveBlogEntry(next, article, '2026-12-07T01:00:00.000Z')).toBe(next)
  })

  it('恢复只移除归档记录，缓存缺失时仍能从快照显示', () => {
    const archived = archiveBlogEntry(collection, { ...article, isSaved: true, filePath: 'agents.md' }, 'now')

    expect(restoreBlogEntry(archived, article.url).archived).toEqual([])
    expect(restoreBlogEntry(archived, 'missing')).toBe(archived)
    expect(deriveArchivedBlogArticles([], archived)).toEqual([expect.objectContaining({
      url: article.url,
      title: 'Agents',
      filePath: 'agents.md',
      isSaved: true,
      imageUrl: 'cover.jpg',
    })])
  })

  it('生成新推荐不会清掉归档记录', () => {
    const archived = archiveBlogEntry(collection, article, 'now')
    const next = applyRecommend(archived, {
      batch: 2, generatedAt: 'now', profile: 'p', gaps: [], queries: [], searchUsed: false,
    }, [])

    expect(next.archived).toBe(archived.archived)
  })
})

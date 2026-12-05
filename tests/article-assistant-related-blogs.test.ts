import { describe, expect, it, vi } from 'vitest'
import type { AnthropicArticleMeta } from '@shared/index'
import {
  findRelatedBlogs,
  prepareRelatedBlogCandidates,
  RELATED_BLOG_SUMMARY_LIMIT,
  RELATED_BLOG_TITLE_BATCH_LIMIT,
} from '../electron/lib/article-assistant/related-blogs'

function article(index: number, overrides: Partial<AnthropicArticleMeta> = {}): AnthropicArticleMeta {
  return {
    url: `https://example.com/${index}`,
    title: `Agent session primitive ${index}`,
    summary: `Persistent runtime and session memory ${index}`,
    publishedAt: `2026-01-${String(index % 28 + 1).padStart(2, '0')}T00:00:00.000Z`,
    imageUrl: `https://img.example/${index}.png`,
    section: 'engineering',
    isSaved: false,
    ...overrides,
  }
}

const input = {
  articleTitle: 'Building always-on agents',
  articleContent: 'Always-on agents use persistent runtime state and session memory.',
  articleUrl: 'https://example.com/current',
  query: '长期运行与会话记忆',
}

function coarsePick(index: number) {
  return JSON.stringify({ picks: [{ url: `https://example.com/${index}` }] })
}

describe('相关博客全量标题粗筛', () => {
  it('不做关键词淘汰，保留所有有效候选并排除当前文章', () => {
    const candidates = [
      article(0, { url: input.articleUrl, title: input.articleTitle }),
      article(1, { title: 'Durability and recovery', summary: null }),
      article(2, { title: '完全无语义重叠的标题', summary: 'x'.repeat(1000) }),
    ]

    const result = prepareRelatedBlogCandidates(input, candidates)

    expect(result.map(c => c.url)).toEqual(['https://example.com/1', 'https://example.com/2'])
    expect(result[1].summary).toHaveLength(RELATED_BLOG_SUMMARY_LIMIT)
  })

  it('401 篇分两批并行，所有标题都有机会被模型看到', async () => {
    const candidates = Array.from({ length: 401 }, (_, i) => article(i + 1))
    const resolvers: ((text: string) => void)[] = []
    const rerank = vi.fn(() => new Promise<string>(resolve => { resolvers.push(resolve) }))

    const pending = findRelatedBlogs({ ...input, candidates }, rerank)
    await vi.waitFor(() => expect(rerank).toHaveBeenCalledTimes(2))

    const prompts = rerank.mock.calls.map(call => call[0])
    expect(prompts[0]).toContain(candidates[0].title)
    expect(prompts[1]).toContain(candidates[400].title)
    expect(prompts.join('\n')).not.toContain('"summary"')
    expect(RELATED_BLOG_TITLE_BATCH_LIMIT).toBe(400)

    resolvers.forEach(resolve => resolve('{"picks":[]}'))
    const result = await pending
    expect(result.cards).toEqual([])
    expect(result.batchCount).toBe(2)
  })

  it('单批失败不拖垮其他批次，最终结果带部分失败标记', async () => {
    const candidates = Array.from({ length: 401 }, (_, i) => article(i + 1))
    const rerank = vi.fn(async (prompt: string) => {
      if (prompt.includes('标题粗筛') && prompt.includes('"https://example.com/1"')) {
        throw new Error('batch failed')
      }
      if (prompt.includes('标题粗筛')) return coarsePick(401)
      return JSON.stringify({ picks: [{ url: 'https://example.com/401', reason: '持久运行后的恢复机制相同' }] })
    })

    const result = await findRelatedBlogs({ ...input, candidates }, rerank)

    expect(result.cards[0]).toMatchObject({ url: 'https://example.com/401' })
    expect(result.failedBatches).toBe(1)
    expect(rerank).toHaveBeenCalledTimes(3)
  })
})

describe('相关博客摘要精选', () => {
  it('先读全量标题，再对入选候选补摘要；过滤未知 URL、去重且最多五篇', async () => {
    const candidates = Array.from({ length: 8 }, (_, i) => article(i + 1))
    const rerank = vi.fn(async (prompt: string) => {
      if (prompt.includes('标题粗筛')) {
        expect(prompt).not.toContain('"summary"')
        expect(prompt).not.toContain('imageUrl')
        return JSON.stringify({ picks: candidates.map(c => ({ url: c.url })) })
      }
      expect(prompt).toContain('"summary"')
      return JSON.stringify({
        picks: [
          { url: candidates[0].url, reason: '同样的持久会话机制' },
          { url: candidates[0].url, reason: '重复项' },
          { url: 'https://unknown.example/post', reason: '目录外结果' },
          ...candidates.slice(1, 7).map(c => ({ url: c.url, reason: `与 ${c.title} 的机制联系` })),
        ],
      })
    })

    const result = await findRelatedBlogs({ ...input, candidates }, rerank)

    expect(result.cards).toHaveLength(5)
    expect(result.cards[0]).toMatchObject({
      url: candidates[0].url,
      imageUrl: candidates[0].imageUrl,
      reason: '同样的持久会话机制',
    })
    expect(result.modelText).not.toContain('imageUrl')
    expect(result.modelText).not.toContain('isSaved')
    expect(result.modelText).not.toContain('unknown.example')
    expect(rerank).toHaveBeenCalledTimes(2)
  })

  it('粗筛明确无候选时不浪费最终精选调用', async () => {
    const rerank = vi.fn(async () => '{"picks":[]}')
    const result = await findRelatedBlogs({ ...input, candidates: [article(1)] }, rerank)
    expect(result.cards).toEqual([])
    expect(result.modelText).toContain('未找到')
    expect(rerank).toHaveBeenCalledTimes(1)
  })

  it('粗筛输出不是合法 JSON 且没有其他成功批次时明确报错', async () => {
    await expect(findRelatedBlogs(
      { ...input, candidates: [article(1)] },
      async () => 'not json',
    )).rejects.toMatchObject({ code: 'LLM_PARSE_ERROR' })
  })

  it('单篇关联理由也有硬上限，避免长工具结果进入下一轮', async () => {
    const rerank = vi.fn(async (prompt: string) => prompt.includes('标题粗筛')
      ? coarsePick(1)
      : JSON.stringify({ picks: [{ url: 'https://example.com/1', reason: '联'.repeat(1000) }] }))
    const result = await findRelatedBlogs({ ...input, candidates: [article(1)] }, rerank)

    expect(result.cards[0].reason).toHaveLength(240)
    expect(result.modelText.length).toBeLessThan(1000)
  })
})

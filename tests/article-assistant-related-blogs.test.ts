import { describe, expect, it, vi } from 'vitest'
import type { AnthropicArticleMeta } from '@shared/index'
import {
  findRelatedBlogs,
  RELATED_BLOG_CANDIDATE_LIMIT,
  RELATED_BLOG_SUMMARY_LIMIT,
  shortlistRelatedBlogCandidates,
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

describe('相关博客本地初筛', () => {
  it('大目录最多保留 24 篇，截断摘要并排除当前文章', () => {
    const candidates = [
      article(0, { url: input.articleUrl, title: input.articleTitle }),
      ...Array.from({ length: 200 }, (_, i) => article(i + 1, { summary: 'x'.repeat(1000) })),
    ]

    const result = shortlistRelatedBlogCandidates(input, candidates)

    expect(result).toHaveLength(RELATED_BLOG_CANDIDATE_LIMIT)
    expect(result.every(c => c.url !== input.articleUrl)).toBe(true)
    expect(result.every(c => c.summary.length <= RELATED_BLOG_SUMMARY_LIMIT)).toBe(true)
    expect(result[0].summary).toHaveLength(RELATED_BLOG_SUMMARY_LIMIT)
  })

  it('没有任何词汇关联时不拿最新文章凑数', () => {
    const candidates = [article(1, { title: 'Cooking pasta', summary: 'Water and salt' })]
    expect(shortlistRelatedBlogCandidates(input, candidates)).toEqual([])
  })
})

describe('相关博客语义精选', () => {
  it('只接受初筛 URL，去重、最多五篇，并生成不含 UI 字段的模型回显', async () => {
    const candidates = Array.from({ length: 8 }, (_, i) => article(i + 1))
    const rerank = vi.fn(async () => JSON.stringify({
      picks: [
        { url: candidates[0].url, reason: '同样的持久会话机制' },
        { url: candidates[0].url, reason: '重复项' },
        { url: 'https://unknown.example/post', reason: '目录外结果' },
        ...candidates.slice(1, 7).map(c => ({ url: c.url, reason: `与 ${c.title} 的机制联系` })),
      ],
    }))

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
    const prompt = rerank.mock.calls[0][0]
    expect(prompt).not.toContain(candidates[0].imageUrl)
    expect(prompt.length).toBeLessThan(12000)
  })

  it('模型明确无精选时返回空卡片且不再次调用', async () => {
    const rerank = vi.fn(async () => '{"picks":[]}')
    const result = await findRelatedBlogs({ ...input, candidates: [article(1)] }, rerank)
    expect(result.cards).toEqual([])
    expect(result.modelText).toContain('未找到')
    expect(rerank).toHaveBeenCalledTimes(1)
  })

  it('本地无候选时不浪费一次模型调用', async () => {
    const rerank = vi.fn()
    const result = await findRelatedBlogs({
      ...input,
      candidates: [article(1, { title: 'Cooking', summary: 'Pasta' })],
    }, rerank)
    expect(result.cards).toEqual([])
    expect(rerank).not.toHaveBeenCalled()
  })

  it('精选输出不是合法 JSON 时明确报错', async () => {
    await expect(findRelatedBlogs(
      { ...input, candidates: [article(1)] },
      async () => 'not json',
    )).rejects.toMatchObject({ code: 'LLM_PARSE_ERROR' })
  })

  it('单篇关联理由也有硬上限，避免长工具结果进入下一轮', async () => {
    const result = await findRelatedBlogs(
      { ...input, candidates: [article(1)] },
      async () => JSON.stringify({ picks: [{ url: 'https://example.com/1', reason: '联'.repeat(1000) }] }),
    )

    expect(result.cards[0].reason).toHaveLength(240)
    expect(result.modelText.length).toBeLessThan(1000)
  })
})

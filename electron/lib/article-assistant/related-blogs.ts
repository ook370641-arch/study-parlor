import type { AnthropicArticleMeta, ArticleAssistantBlogCard } from '@shared/index'
import { extractJsonObject } from '../extract-json'

export const RELATED_BLOG_CANDIDATE_LIMIT = 24
export const RELATED_BLOG_SUMMARY_LIMIT = 240
export const RELATED_BLOG_ANCHOR_LIMIT = 1200
export const RELATED_BLOG_RESULT_LIMIT = 5
export const RELATED_BLOG_REASON_LIMIT = 240

export type RelatedBlogCandidate = {
  url: string
  title: string
  summary: string
  section?: AnthropicArticleMeta['section']
}

type FindRelatedBlogsInput = {
  articleTitle: string
  articleContent: string
  articleUrl?: string
  query: string
  candidates: AnthropicArticleMeta[]
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'into', 'your', 'you',
  'how', 'what', 'why', 'when', 'they', 'them', 'their', 'can', 'will', 'would', 'should',
  '这些', '这个', '一个', '我们', '你们', '以及', '因为', '所以', '文章', '博客', '相关',
])

function tokenize(text: string): Set<string> {
  const tokens = new Set<string>()
  for (const match of text.toLowerCase().match(/[a-z][a-z0-9-]{1,}|[\u3400-\u9fff]+/g) ?? []) {
    if (/^[\u3400-\u9fff]+$/.test(match)) {
      if (match.length <= 4 && !STOP_WORDS.has(match)) tokens.add(match)
      for (let i = 0; i < match.length - 1; i++) {
        const bigram = match.slice(i, i + 2)
        if (!STOP_WORDS.has(bigram)) tokens.add(bigram)
      }
    } else if (!STOP_WORDS.has(match)) {
      tokens.add(match)
    }
  }
  return tokens
}

export function shortlistRelatedBlogCandidates(
  input: Omit<FindRelatedBlogsInput, 'candidates'>,
  candidates: AnthropicArticleMeta[],
): RelatedBlogCandidate[] {
  const anchor = tokenize([
    input.query,
    input.articleTitle,
    input.articleContent.slice(0, RELATED_BLOG_ANCHOR_LIMIT),
  ].join('\n'))
  const seen = new Set<string>()
  return candidates
    .filter((article): article is AnthropicArticleMeta & { title: string } => {
      if (!article.url || !article.title?.trim() || article.url === input.articleUrl || seen.has(article.url)) return false
      seen.add(article.url)
      return true
    })
    .map(article => {
      const titleTokens = tokenize(article.title)
      const summaryTokens = tokenize(article.summary ?? '')
      let score = 0
      for (const token of anchor) {
        if (titleTokens.has(token)) score += 5
        else if (summaryTokens.has(token)) score += 1
      }
      return { article, score }
    })
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || (b.article.publishedAt ?? '').localeCompare(a.article.publishedAt ?? ''))
    .slice(0, RELATED_BLOG_CANDIDATE_LIMIT)
    .map(({ article }) => ({
      url: article.url,
      title: article.title,
      summary: (article.summary ?? '').slice(0, RELATED_BLOG_SUMMARY_LIMIT),
      section: article.section,
    }))
}

function parsePicks(text: string): { url: string; reason: string }[] {
  const raw = extractJsonObject(text)
  if (!raw) {
    const error = new Error('相关博客精选结果不是合法 JSON') as Error & { code: string }
    error.code = 'LLM_PARSE_ERROR'
    throw error
  }
  let value: unknown
  try { value = JSON.parse(raw) } catch {
    const error = new Error('相关博客精选结果不是合法 JSON') as Error & { code: string }
    error.code = 'LLM_PARSE_ERROR'
    throw error
  }
  const picks = (value as { picks?: unknown })?.picks
  if (!Array.isArray(picks)) return []
  return picks.flatMap(pick => {
    const item = pick as { url?: unknown; reason?: unknown }
    return typeof item?.url === 'string' && typeof item.reason === 'string' && item.reason.trim()
      ? [{ url: item.url, reason: item.reason.trim() }]
      : []
  })
}

export async function findRelatedBlogs(
  input: FindRelatedBlogsInput,
  rerank: (prompt: string) => Promise<string>,
): Promise<{ cards: ArticleAssistantBlogCard[]; modelText: string; candidateCount: number }> {
  const shortlist = shortlistRelatedBlogCandidates(input, input.candidates)
  if (shortlist.length === 0) {
    return { cards: [], modelText: '未找到与当前文章有足够关联的博客。', candidateCount: 0 }
  }

  const prompt = `你在为读者寻找与当前文章真正相关的其他 Anthropic 博客。只从候选目录选择，最多 ${RELATED_BLOG_RESULT_LIMIT} 篇，宁缺毋滥。排除仅因同属 Anthropic 而产生的弱相关。每篇用一句不超过 80 字的中文说明具体的概念、机制或实践联系。只输出 JSON：{"picks":[{"url":"...","reason":"..."}]}\n\n当前文章：${input.articleTitle}\n${input.articleContent.slice(0, RELATED_BLOG_ANCHOR_LIMIT)}\n\n用户想找：${input.query}\n\n候选目录：\n${JSON.stringify(shortlist)}`
  const picks = parsePicks(await rerank(prompt))
  const byUrl = new Map(shortlist.map(candidate => [candidate.url, candidate]))
  const originalByUrl = new Map(input.candidates.map(candidate => [candidate.url, candidate]))
  const used = new Set<string>()
  const cards: ArticleAssistantBlogCard[] = []
  for (const pick of picks) {
    if (!byUrl.has(pick.url) || used.has(pick.url)) continue
    const candidate = byUrl.get(pick.url)!
    const original = originalByUrl.get(pick.url)!
    used.add(pick.url)
    cards.push({
      url: candidate.url,
      title: candidate.title,
      section: candidate.section,
      imageUrl: original.imageUrl ?? null,
      isSaved: original.isSaved,
      filePath: original.filePath,
      reason: pick.reason.slice(0, RELATED_BLOG_REASON_LIMIT),
    })
    if (cards.length === RELATED_BLOG_RESULT_LIMIT) break
  }

  return {
    cards,
    candidateCount: shortlist.length,
    modelText: cards.length
      ? JSON.stringify({ picks: cards.map(card => ({ url: card.url, title: card.title, reason: card.reason })) })
      : '未找到与当前文章有足够关联的博客。',
  }
}

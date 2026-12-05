import type { AnthropicArticleMeta, ArticleAssistantBlogCard } from '@shared/index'
import { extractJsonObject } from '../extract-json'

export const RELATED_BLOG_CANDIDATE_LIMIT = 24
export const RELATED_BLOG_TITLE_BATCH_LIMIT = 400
export const RELATED_BLOG_TITLE_BATCH_RESULT_LIMIT = 12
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

type RelatedBlogSearchResult = {
  cards: ArticleAssistantBlogCard[]
  modelText: string
  candidateCount: number
  batchCount: number
  failedBatches: number
}

export function prepareRelatedBlogCandidates(
  input: Omit<FindRelatedBlogsInput, 'candidates'>,
  candidates: AnthropicArticleMeta[],
): RelatedBlogCandidate[] {
  const seen = new Set<string>()
  return candidates
    .filter((article): article is AnthropicArticleMeta & { title: string } => {
      if (!article.url || !article.title?.trim() || article.url === input.articleUrl || seen.has(article.url)) return false
      seen.add(article.url)
      return true
    })
    .map(article => ({
      url: article.url,
      title: article.title.trim(),
      summary: (article.summary ?? '').slice(0, RELATED_BLOG_SUMMARY_LIMIT),
      section: article.section,
    }))
}

function parsePicks(text: string, requireReason: boolean): { url: string; reason: string }[] {
  const raw = extractJsonObject(text)
  let value: unknown
  try { value = raw ? JSON.parse(raw) : null } catch { value = null }
  if (!value) {
    const error = new Error('相关博客精选结果不是合法 JSON') as Error & { code: string }
    error.code = 'LLM_PARSE_ERROR'
    throw error
  }
  const picks = (value as { picks?: unknown })?.picks
  if (!Array.isArray(picks)) return []
  return picks.flatMap(pick => {
    const item = pick as { url?: unknown; reason?: unknown }
    if (typeof item?.url !== 'string' || !item.url.trim()) return []
    if (requireReason && (typeof item.reason !== 'string' || !item.reason.trim())) return []
    return [{ url: item.url.trim(), reason: typeof item.reason === 'string' ? item.reason.trim() : '' }]
  })
}

function batchesOf<T>(items: T[], size: number): T[][] {
  const batches: T[][] = []
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size))
  return batches
}

function emptyResult(batchCount: number, failedBatches: number): RelatedBlogSearchResult {
  return {
    cards: [],
    modelText: `未找到与当前文章有足够关联的博客。${failedBatches ? `另有 ${failedBatches} 个标题批次未完成。` : ''}`,
    candidateCount: 0,
    batchCount,
    failedBatches,
  }
}

export async function findRelatedBlogs(
  input: FindRelatedBlogsInput,
  rerank: (prompt: string) => Promise<string>,
): Promise<RelatedBlogSearchResult> {
  const candidates = prepareRelatedBlogCandidates(input, input.candidates)
  if (candidates.length === 0) return emptyResult(0, 0)

  const batches = batchesOf(candidates, RELATED_BLOG_TITLE_BATCH_LIMIT)
  const perBatchLimit = Math.min(
    RELATED_BLOG_TITLE_BATCH_RESULT_LIMIT,
    Math.max(1, Math.ceil(RELATED_BLOG_CANDIDATE_LIMIT / batches.length)),
  )
  const titleResults = await Promise.allSettled(batches.map(batch => {
    const catalog = batch.map(({ url, title, section }) => ({ url, title, section }))
    const prompt = `你在做相关博客的全量标题粗筛。只从本批候选中选择与当前文章可能相关的文章，允许跨语言、同义概念、机制、风险或实践关联；不要为了凑数选择弱相关。最多 ${perBatchLimit} 篇。只输出 JSON：{"picks":[{"url":"..."}]}，不要摘要或解释。\n\n当前文章：${input.articleTitle}\n${input.articleContent.slice(0, RELATED_BLOG_ANCHOR_LIMIT)}\n\n用户想找：${input.query}\n\n本批候选目录：\n${JSON.stringify(catalog)}`
    return rerank(prompt)
  }))

  const used = new Set<string>()
  const shortlist: RelatedBlogCandidate[] = []
  let successfulBatches = 0
  let firstError: unknown = null
  titleResults.forEach((result, batchIndex) => {
    if (result.status === 'rejected') {
      firstError ??= result.reason
      return
    }
    try {
      const picks = parsePicks(result.value, false)
      const batch = batches[batchIndex]
      const byUrl = new Map(batch.map(candidate => [candidate.url, candidate]))
      let count = 0
      for (const pick of picks) {
        const candidate = byUrl.get(pick.url)
        if (!candidate || used.has(pick.url)) continue
        used.add(pick.url)
        shortlist.push(candidate)
        count++
        if (count === perBatchLimit) break
      }
      successfulBatches++
    } catch (error) {
      firstError ??= error
    }
  })

  const failedBatches = batches.length - successfulBatches
  if (successfulBatches === 0) throw firstError ?? new Error('相关博客标题粗筛失败')
  const finalists = shortlist.slice(0, RELATED_BLOG_CANDIDATE_LIMIT)
  if (finalists.length === 0) return emptyResult(batches.length, failedBatches)

  const finalPrompt = `你在为读者寻找与当前文章真正相关的其他 Anthropic 博客。只从候选目录选择，最多 ${RELATED_BLOG_RESULT_LIMIT} 篇，宁缺毋滥。排除仅因同属 Anthropic 而产生的弱相关。每篇用一句不超过 80 字的中文说明具体的概念、机制或实践联系。只输出 JSON：{"picks":[{"url":"...","reason":"..."}]}\n\n当前文章：${input.articleTitle}\n${input.articleContent.slice(0, RELATED_BLOG_ANCHOR_LIMIT)}\n\n用户想找：${input.query}\n\n候选目录：\n${JSON.stringify(finalists)}`
  const picks = parsePicks(await rerank(finalPrompt), true)
  const byUrl = new Map(finalists.map(candidate => [candidate.url, candidate]))
  const originalByUrl = new Map(input.candidates.map(candidate => [candidate.url, candidate]))
  const cardUrls = new Set<string>()
  const cards: ArticleAssistantBlogCard[] = []
  for (const pick of picks) {
    if (!byUrl.has(pick.url) || cardUrls.has(pick.url)) continue
    const candidate = byUrl.get(pick.url)!
    const original = originalByUrl.get(pick.url)!
    cardUrls.add(pick.url)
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

  const partialNote = failedBatches ? `\n注意：${failedBatches} 个标题批次未完成，结果可能不完整。` : ''
  return {
    cards,
    candidateCount: finalists.length,
    batchCount: batches.length,
    failedBatches,
    modelText: (cards.length
      ? JSON.stringify({ picks: cards.map(card => ({ url: card.url, title: card.title, reason: card.reason })) })
      : '未找到与当前文章有足够关联的博客。') + partialNote,
  }
}

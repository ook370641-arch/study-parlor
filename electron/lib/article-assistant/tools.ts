import type { AppConfig } from '../../env'
import { chatNonStream } from '../kimi'
import { searchWeb } from '../search'
import { getSearchApiKey } from '../credentials'
import type { AnthropicArticleMeta, ArticleAssistantBlogCard } from '@shared/index'
import type { ArticleAssistantNativeToolCall } from './tool-protocol'
import { findRelatedBlogs } from './related-blogs'

export type ArticleAssistantToolExecution = {
  text: string
  detail?: string
  result?: string
  searchSources?: { title: string; url: string; snippet: string }[]
  blogCards?: ArticleAssistantBlogCard[]
}

type ToolContext = {
  sessionId: string
  send: (channel: string, ...payload: unknown[]) => void
  signal: AbortSignal
  articleTitle: string
  articleContent: string
  articleUrl?: string
  blogCandidates: AnthropicArticleMeta[]
}

type ToolDeps = {
  getSearchApiKey?: () => Promise<string | null>
  searchWeb?: typeof searchWeb
  findRelatedBlogs?: typeof findRelatedBlogs
}

export async function executeArticleAssistantTool(
  cfg: AppConfig,
  call: ArticleAssistantNativeToolCall,
  context: ToolContext,
  deps: ToolDeps = {},
): Promise<ArticleAssistantToolExecution> {
  const detail = call.name === 'socratic_guide' ? call.args.goal : call.args.query
  const emit = (phase: 'start' | 'done' | 'error', payload: Record<string, unknown> = {}) => {
    context.send('articleAssistant:tool', {
      sessionId: context.sessionId,
      callId: call.id,
      tool: call.name,
      phase,
      ...(phase === 'start' ? { detail } : {}),
      ...payload,
    })
  }
  emit('start')
  try {
    if (call.name === 'socratic_guide') {
      const text = `用户当前是在学习，不是只索取答案。学习目标：${call.args.goal}\n围绕当前文章、选段和用户已有回答进行苏格拉底引导：先诊断理解，一次只问 1–2 个关键问题，不替用户自答；用户明确要求直接回答时优先直接说明。`
      emit('done', { result: '已启用学习引导' })
      return { text, detail, result: '已启用学习引导' }
    }
    if (call.name === 'web_search') {
      const apiKey = await (deps.getSearchApiKey ?? getSearchApiKey)()
      if (!apiKey) throw new Error('SEARCH_ERROR')
      const results = await (deps.searchWeb ?? searchWeb)({
        query: call.args.query,
        apiKey,
        maxResults: 8,
        signal: context.signal,
      })
      const searchSources = results.map(source => ({
        title: source.title,
        url: source.url,
        snippet: source.content.slice(0, 300),
      }))
      const text = searchSources.map((source, index) =>
        `来源 ${index + 1}：${source.title}\n${source.snippet}\n链接：${source.url}`
      ).join('\n\n')
      emit('done', { result: `${searchSources.length} 个来源`, searchSources })
      return { text, detail, result: `${searchSources.length} 个来源`, searchSources }
    }

    const search = await (deps.findRelatedBlogs ?? findRelatedBlogs)({
      articleTitle: context.articleTitle,
      articleContent: context.articleContent,
      articleUrl: context.articleUrl,
      query: call.args.query,
      candidates: context.blogCandidates,
    }, prompt => chatNonStream(cfg, {
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.1,
      thinking: { type: 'disabled' },
      signal: context.signal,
    }))
    const partial = search.failedBatches ? ` · ${search.failedBatches} 批失败` : ''
    const result = search.cards.length
      ? `${search.batchCount} 批粗筛 · ${search.candidateCount} 篇候选 · ${search.cards.length} 篇结果${partial}`
      : `无相关结果${partial}`
    emit('done', { result, blogCards: search.cards })
    return { text: search.modelText, detail, result, blogCards: search.cards }
  } catch (error) {
    if (context.signal.aborted || (error as Error)?.name === 'AbortError') throw error
    const message = call.name === 'web_search'
      ? '联网搜索失败'
      : call.name === 'find_related_blogs' ? '相关博客检索失败' : '学习引导组织失败'
    emit('error', { error: message })
    return { text: `⚠️ ${message}。请明确告知用户，并可基于当前文章继续回答。`, detail }
  }
}

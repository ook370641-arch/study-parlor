import type { AppConfig } from '../../env'
import { chatStream, type ChatStreamResult, type ThinkingConfig } from '../kimi'
import type { AssistantThinkingEffort, Message } from '@shared/index'
import {
  ARTICLE_ASSISTANT_MAX_TOOL_CALLS,
  buildArticleAssistantTools,
  parseArticleAssistantToolCall,
} from './tool-protocol'
import { executeArticleAssistantTool } from './tools'

function thinkingConfig(effort: AssistantThinkingEffort): ThinkingConfig {
  return effort === 'off' ? { type: 'disabled' } : { type: 'enabled', reasoning_effort: effort }
}

export type ArticleAssistantLoopDeps = {
  chat?: typeof chatStream
  executeTool?: typeof executeArticleAssistantTool
}

export async function runArticleAssistantTurn(
  cfg: AppConfig,
  args: {
    sessionId: string
    history: Message[]
    articleType: 'anthropic-article' | 'book-chapter'
    articleTitle?: string
    articleContent?: string
    articleUrl?: string
    blogCandidates?: import('@shared/index').AnthropicArticleMeta[]
    thinkingEffort: AssistantThinkingEffort
    signal: AbortSignal
    send: (channel: string, ...payload: unknown[]) => void
    onChunk: (text: string) => void
    onReasoning: (text: string) => void
  },
  deps: ArticleAssistantLoopDeps = {},
): Promise<void> {
  const chat = deps.chat ?? chatStream
  const executeTool = deps.executeTool ?? executeArticleAssistantTool
  const history = [...args.history]
  const tools = buildArticleAssistantTools(args.articleType === 'anthropic-article')

  for (let round = 0; round <= ARTICLE_ASSISTANT_MAX_TOOL_CALLS; round++) {
    const result: ChatStreamResult = await chat(
      cfg,
      {
        messages: history,
        temperature: 0.7,
        signal: args.signal,
        thinking: thinkingConfig(args.thinkingEffort),
        tools,
      },
      args.onChunk,
      args.onReasoning,
    )
    if (result.toolCalls.length === 0) {
      if (!result.content.trim()) {
        args.send('llm:error', args.sessionId, { code: 'CHAT_EMPTY_REPLY', message: '助手未产生回答' })
      }
      return
    }
    if (round === ARTICLE_ASSISTANT_MAX_TOOL_CALLS) {
      history.push({ role: 'user', content: '工具调用已达上限，请直接基于已有信息回答用户。' })
      const forced = await chat(
        cfg,
        { messages: history, temperature: 0.7, signal: args.signal, thinking: { type: 'disabled' } },
        args.onChunk,
        args.onReasoning,
      )
      if (!forced.content.trim()) {
        args.send('llm:error', args.sessionId, { code: 'CHAT_EMPTY_REPLY', message: '助手未产生回答' })
      }
      return
    }

    for (const raw of result.toolCalls) {
      const call = parseArticleAssistantToolCall(raw)
      if (!call) {
        history.push({ role: 'user', content: '工具参数无效，请修正参数或直接回答。' })
        continue
      }
      const toolResult = await executeTool(cfg, call, {
        sessionId: args.sessionId,
        send: args.send,
        signal: args.signal,
        articleTitle: args.articleTitle ?? '',
        articleContent: args.articleContent ?? '',
        articleUrl: args.articleUrl,
        blogCandidates: args.blogCandidates ?? [],
      })
      history.push(
        { role: 'assistant', content: result.content || `（调用工具：${call.name}）` },
        { role: 'user', content: `工具结果：\n${toolResult.text}` },
      )
    }
  }
}

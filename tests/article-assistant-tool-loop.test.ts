import { describe, expect, it, vi } from 'vitest'
import type { ChatStreamResult } from '../electron/lib/kimi'
import type { Message } from '@shared/index'
import {
  buildArticleAssistantTools,
  parseArticleAssistantToolCall,
} from '../electron/lib/article-assistant/tool-protocol'
import { runArticleAssistantTurn } from '../electron/lib/article-assistant/loop'
import { executeArticleAssistantTool } from '../electron/lib/article-assistant/tools'

const cfg = { apiKey: 'sk-test', baseUrl: 'https://x', model: 'm', libraryPath: '/lib' }

function result(content: string, toolCalls: ChatStreamResult['toolCalls'] = []): ChatStreamResult {
  return { content, toolCalls, finishReason: toolCalls.length ? 'tool_calls' : 'stop' }
}

function baseArgs(chat: (cfg: unknown, args: { messages: Message[]; tools?: unknown[] }) => Promise<ChatStreamResult>, executeTool?: ReturnType<typeof vi.fn>) {
  const sent: unknown[] = []
  return {
    sent,
    run: () => runArticleAssistantTurn(cfg, {
      sessionId: 's1',
      history: [{ role: 'system', content: 'system' }, { role: 'user', content: 'question' }],
      articleType: 'anthropic-article',
      thinkingEffort: 'off',
      signal: new AbortController().signal,
      send: (...args: unknown[]) => { sent.push(args) },
      onChunk: () => {},
      onReasoning: () => {},
    }, {
      chat: chat as any,
      executeTool: executeTool as any,
    }),
  }
}

describe('旁读工具协议', () => {
  it('博客提供三种工具，书籍不提供博客检索', () => {
    expect(buildArticleAssistantTools(true).map(t => t.function.name)).toEqual([
      'socratic_guide', 'web_search', 'find_related_blogs',
    ])
    expect(buildArticleAssistantTools(false).map(t => t.function.name)).toEqual([
      'socratic_guide', 'web_search',
    ])
  })

  it('严格解析参数并拒绝未知工具', () => {
    expect(parseArticleAssistantToolCall({ id: '1', name: 'socratic_guide', arguments: '{"goal":"掌握事件循环"}' })).toMatchObject({
      name: 'socratic_guide', args: { goal: '掌握事件循环' },
    })
    expect(parseArticleAssistantToolCall({ id: '2', name: 'web_search', arguments: '{"query":""}' })).toBeNull()
    expect(parseArticleAssistantToolCall({ id: '3', name: 'delete_all', arguments: '{}' })).toBeNull()
  })
})

describe('旁读工具循环', () => {
  it('无需工具时直接完成，不执行工具', async () => {
    const executeTool = vi.fn()
    const { run } = baseArgs(async () => result('直接回答'), executeTool)
    await run()
    expect(executeTool).not.toHaveBeenCalled()
  })

  it('苏格拉底工具结果进入下一轮，最终回答完成', async () => {
    const histories: Message[][] = []
    const executeTool = vi.fn(async () => ({ text: '一次只问 1–2 个问题', detail: '掌握事件循环' }))
    const { run } = baseArgs(async (_cfg, args) => {
      histories.push(args.messages)
      return histories.length === 1
        ? result('', [{ id: 'c1', name: 'socratic_guide', arguments: '{"goal":"掌握事件循环"}' }])
        : result('你先说说任务队列里可能有什么？')
    }, executeTool)

    await run()

    expect(executeTool).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: 'socratic_guide' }), expect.anything())
    expect(histories[1].at(-1)?.content).toContain('一次只问 1–2 个问题')
  })

  it('达到三轮工具上限后，最终逼答不再携带工具', async () => {
    const toolsSeen: unknown[] = []
    let round = 0
    const executeTool = vi.fn(async () => ({ text: 'ok' }))
    const { run } = baseArgs(async (_cfg, args) => {
      toolsSeen.push(args.tools)
      round++
      return round <= 4
        ? result('', [{ id: `c${round}`, name: 'web_search', arguments: '{"query":"latest"}' }])
        : result('基于已有信息回答')
    }, executeTool)

    await run()

    expect(executeTool).toHaveBeenCalledTimes(3)
    expect(toolsSeen.at(-1)).toBeUndefined()
  })
})

describe('旁读工具执行事件', () => {
  it('联网搜索开始与完成都发送事件，完成事件带来源', async () => {
    const sent: unknown[] = []
    const result = await executeArticleAssistantTool(cfg, {
      id: 'call-1', name: 'web_search', args: { query: 'agent runtime' },
    }, {
      sessionId: 's1',
      send: (...args: unknown[]) => { sent.push(args) },
      signal: new AbortController().signal,
      articleTitle: 'A',
      articleContent: 'body',
      blogCandidates: [],
    }, {
      getSearchApiKey: async () => 'tavily-key',
      searchWeb: vi.fn(async () => [{ title: 'Source', url: 'https://a.com', content: 'snippet' }]),
    })

    expect(result.searchSources).toEqual([{ title: 'Source', url: 'https://a.com', snippet: 'snippet' }])
    expect(sent[0]).toEqual(['articleAssistant:tool', expect.objectContaining({
      sessionId: 's1', callId: 'call-1', tool: 'web_search', phase: 'start', detail: 'agent runtime',
    })])
    expect(sent[1]).toEqual(['articleAssistant:tool', expect.objectContaining({
      phase: 'done', result: '1 个来源', searchSources: result.searchSources,
    })])
  })

  it('搜索失败发送低调错误痕迹，并给模型可降级的文本', async () => {
    const sent: any[] = []
    const result = await executeArticleAssistantTool(cfg, {
      id: 'call-2', name: 'web_search', args: { query: 'latest' },
    }, {
      sessionId: 's1', send: (...args: unknown[]) => { sent.push(args) }, signal: new AbortController().signal,
      articleTitle: 'A', articleContent: 'body', blogCandidates: [],
    }, { getSearchApiKey: async () => null })

    expect(result.text).toContain('搜索失败')
    expect(sent.at(-1)?.[1]).toMatchObject({ phase: 'error', error: '联网搜索失败' })
  })

  it('相关博客部分标题批次失败时，工具痕迹明确标记结果不完整', async () => {
    const sent: any[] = []
    await executeArticleAssistantTool(cfg, {
      id: 'call-3', name: 'find_related_blogs', args: { query: '延伸阅读' },
    }, {
      sessionId: 's1', send: (...args: unknown[]) => { sent.push(args) }, signal: new AbortController().signal,
      articleTitle: 'A', articleContent: 'body', blogCandidates: [],
    }, {
      findRelatedBlogs: async () => ({
        cards: [], modelText: '未找到', candidateCount: 0, batchCount: 2, failedBatches: 1,
      }),
    })

    expect(sent.at(-1)?.[1]).toMatchObject({ phase: 'done', result: expect.stringContaining('1 批失败') })
  })
})

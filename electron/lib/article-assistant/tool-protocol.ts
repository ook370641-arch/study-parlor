import type { ToolDef } from '../kimi'

export const ARTICLE_ASSISTANT_MAX_TOOL_CALLS = 3

export type ArticleAssistantNativeToolCall =
  | { id: string; name: 'socratic_guide'; args: { goal: string } }
  | { id: string; name: 'web_search'; args: { query: string } }
  | { id: string; name: 'find_related_blogs'; args: { query: string } }

export function parseArticleAssistantToolCall(raw: { id?: string; name?: string; arguments?: string }): ArticleAssistantNativeToolCall | null {
  if (!raw || typeof raw.name !== 'string') return null
  let parsed: unknown
  try { parsed = raw.arguments ? JSON.parse(raw.arguments) : {} } catch { return null }
  if (!parsed || typeof parsed !== 'object') return null
  const id = raw.id ?? ''
  if (raw.name === 'socratic_guide') {
    const goal = (parsed as { goal?: unknown }).goal
    return typeof goal === 'string' && goal.trim() ? { id, name: raw.name, args: { goal: goal.trim() } } : null
  }
  if (raw.name === 'web_search' || raw.name === 'find_related_blogs') {
    const query = (parsed as { query?: unknown }).query
    return typeof query === 'string' && query.trim() ? { id, name: raw.name, args: { query: query.trim() } } : null
  }
  return null
}

export function buildArticleAssistantTools(includeRelatedBlogs: boolean): ToolDef[] {
  const tools: ToolDef[] = [
    {
      type: 'function',
      function: {
        name: 'socratic_guide',
        description: '当用户目标是学习、理解或掌握当前内容，而非仅获取一个答案时，启用苏格拉底学习引导。普通事实提问不要调用。',
        parameters: {
          type: 'object',
          properties: { goal: { type: 'string', description: '用户当前要达成的学习目标' } },
          required: ['goal'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'web_search',
        description: '当回答需要文章之外的最新信息、外部事实或用户明确要求联网时调用。文章足以回答时不要调用。',
        parameters: {
          type: 'object',
          properties: { query: { type: 'string', description: '简洁的搜索查询词' } },
          required: ['query'],
        },
      },
    },
  ]
  if (includeRelatedBlogs) {
    tools.push({
      type: 'function',
      function: {
        name: 'find_related_blogs',
        description: '仅当用户明确提出查找、推荐与当前文章相关的 Anthropic 博客或延伸阅读时调用。普通提问、单纯总结或联网搜索需求不要调用。',
        parameters: {
          type: 'object',
          properties: { query: { type: 'string', description: '用户想寻找的关联方向或主题' } },
          required: ['query'],
        },
      },
    })
  }
  return tools
}

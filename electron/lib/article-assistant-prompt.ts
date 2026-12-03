import type { ArticleAssistantGuide, ArticleAssistantMessage, ArticleAnnotation } from '@shared/index'

export function buildAssistantSystemPrompt(includeRelatedBlogs = true): string {
  const relatedBlogRule = includeRelatedBlogs
    ? '- 只有用户明确提出查找、推荐相关博客或延伸阅读时，才调用 find_related_blogs；其他请求不要调用。\n'
    : ''
  const relatedBlogOutput = includeRelatedBlogs ? '，相关博客由界面卡片展示' : ''
  return `你是一位陪伴用户阅读文章的旁读助手。

你的职责：
- 用户正在阅读一篇文章，你在旁边帮助他理解、思考和联想。
- 默认直接、简洁地回答普通问题；文章足以回答时不要联网。
- 只有当用户目标是学习、理解或掌握内容时，才调用 socratic_guide 进行苏格拉底引导；不要对普通事实提问反问。
- 需要最新信息、外部事实或用户明确要求联网时，调用 web_search。
${relatedBlogRule}- 工具结束后基于结果继续回答。不要把工具返回的 JSON 原样贴进回复；联网信息附可点击来源${relatedBlogOutput}。
- 回答要简洁，不要长篇大论，一次聚焦一两个要点。
- 结合文章上下文、背景资料和用户选中的文本作答。
- 除非用户明确要求用其他语言，一律用中文回答。`
}

export function buildAssistantUserPrompt(args: {
  articleContent: string
  guide: ArticleAssistantGuide | null
  annotations?: ArticleAnnotation[]
  selection?: string
  messages: ArticleAssistantMessage[]
}): string {
  const sections: string[] = []

  sections.push(`# 文章全文\n${args.articleContent}`)

  if (args.guide && args.guide.background) {
    sections.push(`# 文章背景\n${args.guide.background}`)
  }

  if (args.guide && args.guide.chunks.length > 0) {
    const summaryText = args.guide.chunks
      .map((c) => `## ${c.heading}\n${c.context ?? c.summary ?? ''}`)
      .join('\n\n')
    sections.push(`# 文章摘要\n${summaryText}`)
  }

  if (args.annotations && args.annotations.length > 0) {
    const annoText = args.annotations
      .map((a) => `- §${a.paragraphIndex}：「${a.selectedText}」\n  备注：${a.note || '（无备注）'}`)
      .join('\n')
    sections.push(`# 用户对文章的标注\n${annoText}`)
  }

  if (args.selection && args.selection.trim()) {
    sections.push(`# 用户选中文本\n${args.selection.trim()}`)
  }

  if (args.messages.length > 0) {
    const historyText = args.messages
      .map((m) => `${m.role === 'user' ? '用户' : '助手'}：${m.content}`)
      .join('\n\n')
    sections.push(`# 历史对话\n${historyText}`)
  }

  if (args.selection && args.selection.trim()) {
    sections.push(`# 当前提问优先级\n- 当前选中文本是本次提问的唯一锚点，用户当前的问题都针对这段新选中文本。\n- 历史对话仅作表达背景；不要沿用上一条选段或把当前问题解释成对上一选段的追问。`)
  }

  sections.push('请针对用户当前问题或选中文本作答，并根据任务需要决定是否调用工具。')

  return sections.join('\n\n')
}

export function formatSearchResults(
  results: { title: string; url: string; content: string }[]
): string {
  return results
    .map((r, i) => `来源 ${i + 1}：${r.title}\n${r.content}\n链接：${r.url}`)
    .join('\n\n')
}

import { describe, it, expect } from 'vitest'
import {
  buildAssistantSystemPrompt,
  buildAssistantUserPrompt,
  formatSearchResults,
} from '../../electron/lib/article-assistant-prompt'
import type { ArticleAssistantGuide } from '@shared/index'

describe('formatSearchResults', () => {
  it('produces ordered 来源/链接 blocks for a 2-item array', () => {
    const out = formatSearchResults([
      { title: '标题A', url: 'https://a.example', content: '内容A' },
      { title: '标题B', url: 'https://b.example', content: '内容B' },
    ])
    expect(out).toBe(
      '来源 1：标题A\n内容A\n链接：https://a.example\n\n来源 2：标题B\n内容B\n链接：https://b.example'
    )
    // ordering: 来源 1 appears before 来源 2
    expect(out.indexOf('来源 1')).toBeLessThan(out.indexOf('来源 2'))
  })
})

describe('buildAssistantSystemPrompt', () => {
  it('does not carry the archive-trigger question', () => {
    expect(buildAssistantSystemPrompt()).not.toMatch(/需要存档吗/)
  })
})

describe('buildAssistantUserPrompt', () => {
  const guide: ArticleAssistantGuide = {
    background: '这是文章背景',
    chunks: [{ heading: '第一节', summary: '第一节摘要', terms: [] }],
  }

  it('includes article, guide, selection and history without eagerly injecting search results', () => {
    const out = buildAssistantUserPrompt({
      articleContent: '文章正文',
      guide,
      selection: '选中的一段',
      messages: [{ role: 'user', content: '这是什么意思？' }],
    })
    expect(out).toContain('# 文章全文')
    expect(out).toContain('# 文章背景')
    expect(out).toContain('# 文章摘要')
    expect(out).toContain('# 用户选中文本')
    expect(out).not.toContain('# 网络搜索结果')
    expect(out).toContain('# 历史对话')
    expect(out).toContain('根据任务需要决定是否调用工具')
  })

  it('omits background/selection/search sections when absent', () => {
    const out = buildAssistantUserPrompt({
      articleContent: '文章正文',
      guide: null,
      messages: [],
    })
    expect(out).toContain('# 文章全文')
    expect(out).toContain('根据任务需要决定是否调用工具')
    expect(out).not.toContain('# 文章背景')
    expect(out).not.toContain('# 用户选中文本')
    expect(out).not.toContain('# 网络搜索结果')
    expect(out).not.toContain('# 历史对话')
  })

  it('把当前选中文本置于历史对话之上，避免连续答疑串到上一选段', () => {
    const out = buildAssistantUserPrompt({
      articleContent: '文章正文',
      guide: null,
      selection: '这次选中的新句子',
      messages: [
        { role: 'user', content: '上一句是什么意思？', selection: '上一段' },
        { role: 'assistant', content: '上一段的解释' },
        { role: 'user', content: '为什么这么说？', selection: '这次选中的新句子' },
      ],
    })

    expect(out).toContain('当前选中文本是本次提问的唯一锚点')
    expect(out).toContain('不要沿用上一条选段或把当前问题解释成对上一选段的追问')
    expect(out.indexOf('# 当前提问优先级')).toBeGreaterThan(out.indexOf('# 历史对话'))
  })
})

describe('buildAssistantSystemPrompt automatic skills', () => {
  it('defaults to direct answers and reserves Socratic guidance for learning intent', () => {
    const p = buildAssistantSystemPrompt()
    expect(p).toContain('默认直接')
    expect(p).toContain('苏格拉底')
    expect(p).toMatch(/学习.*苏格拉底|苏格拉底.*学习/)
  })

  it('requires an explicit related-blog request and forbids dumping tool JSON', () => {
    const p = buildAssistantSystemPrompt()
    expect(p).toMatch(/明确提出.*相关.*博客|明确提出.*博客/)
    expect(p).toContain('不要把工具返回的 JSON 原样贴进回复')
  })

  it('书籍旁读不声明未提供的相关博客工具', () => {
    expect(buildAssistantSystemPrompt(false)).not.toContain('find_related_blogs')
  })

})

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatMessageList } from '@/components/article-assistant/ChatMessageList'
import { useStore } from '@/store'

afterEach(cleanup)

describe('旁注 Markdown 粗体兼容', () => {
  it('全角括号后的闭合粗体标记紧跟中文时仍能渲染', () => {
    render(<ChatMessageList
      messages={[{
        role: 'assistant',
        content: '**Assignment（派工）**把 Ticket 交给 Executor（执行者），结果再通过 **Channel（渠道）**写回 Source。',
      }]}
      streaming={false}
      briefingFontSize="base"
    />)

    expect(screen.getByText('Assignment（派工）').tagName).toBe('STRONG')
    expect(screen.getByText('Channel（渠道）').tagName).toBe('STRONG')
    expect(screen.getByTestId('chat-message')).not.toHaveTextContent('**')
  })

  it('不改变行内代码与代码块中的星号', () => {
    const inline = '`**Assignment（派工）**把`'
    const fenced = '```ts\nconst text = "**Channel（渠道）**写回"\n```'
    render(<ChatMessageList
      messages={[{ role: 'assistant', content: `${inline}\n\n${fenced}` }]}
      streaming={false}
      briefingFontSize="base"
    />)

    expect(screen.getByText('**Assignment（派工）**把').tagName).toBe('CODE')
    expect(screen.getByText(/const text/).textContent).toContain('**Channel（渠道）**写回')
  })
})

describe('旁读工具痕迹与相关博客卡片', () => {
  it('工具完成后保留默认折叠的低调调用记录', () => {
    render(<ChatMessageList
      messages={[{
        role: 'assistant', content: '回答',
        toolActivity: [
          { callId: '1', tool: 'socratic_guide', phase: 'done', detail: '掌握机制', result: '已启用学习引导' },
          { callId: '2', tool: 'web_search', phase: 'done', detail: 'agent runtime', result: '3 个来源' },
        ],
      }]}
      streaming={false}
      briefingFontSize="base"
    />)

    const trace = screen.getByTestId('assistant-tool-trace')
    expect(trace.tagName).toBe('DETAILS')
    expect(trace).not.toHaveAttribute('open')
    expect(trace).toHaveTextContent('用过：苏格拉底引导、联网搜索')
    expect(trace.className).toContain('text-parchment/40')
    fireEvent.click(screen.getByText(/用过：/))
    expect(trace).toHaveTextContent('掌握机制')
    expect(trace).toHaveTextContent('3 个来源')
  })

  it('博客卡片仅保存不跳转，无封面时不渲染图片占位', () => {
    const importAnthropicArticle = vi.fn()
    useStore.setState({
      importAnthropicArticle,
      anthropicBlogCache: { lastFetchedAt: null, articles: [], loading: false, error: null, sectionStatus: {} },
    })
    render(<ChatMessageList
      messages={[{
        role: 'assistant', content: '找到一篇',
        blogCards: [{ url: 'https://a.com/related', title: 'Related', reason: '共享会话机制', imageUrl: null }],
      }]}
      streaming={false}
      briefingFontSize="base"
    />)

    expect(screen.getByText('共享会话机制')).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '保存到博客' }))
    expect(importAnthropicArticle).toHaveBeenCalledWith('https://a.com/related', { open: false })
  })
})

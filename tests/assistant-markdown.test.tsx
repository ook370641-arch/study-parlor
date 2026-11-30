import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ChatMessageList } from '@/components/article-assistant/ChatMessageList'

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

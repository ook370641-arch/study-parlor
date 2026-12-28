import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    readMd: vi.fn().mockResolvedValue({
      frontmatter: { title: '测试博客标题', type: 'anthropic-article', source_url: 'https://www.anthropic.com/research/test' },
      body: '正文内容',
    }),
    openExternal: vi.fn(),
    readAssetAsDataUrl: vi.fn().mockRejectedValue(new Error('no asset')),
    patchState: vi.fn().mockResolvedValue(undefined),
    articleAssistantReadSession: vi.fn().mockResolvedValue({ messages: [] }),
    articleAssistantWriteSession: vi.fn().mockResolvedValue(undefined),
    articleAssistantReadGuide: vi.fn().mockResolvedValue({ guide: null }),
    articleAssistantWriteGuide: vi.fn().mockResolvedValue(undefined),
    annotationsRead: vi.fn().mockResolvedValue([]),
    annotationsWrite: vi.fn().mockResolvedValue(undefined),
  },
}))

import { ChatWindow } from '@/components/article-assistant/ChatWindow'
import { ArticleAssistantPanel } from '@/components/article-assistant/ArticleAssistantPanel'
import { GuideSidebar } from '@/components/article-assistant/GuideSidebar'
import { ArticleBodyChunks } from '@/components/article-assistant/ArticleBodyChunks'
import { BlogFilterTabs } from '@/components/anthropic/BlogFilterTabs'
import { AnthropicArticleReader } from '@/components/anthropic/AnthropicArticleReader'
import { AnthropicArticleRow } from '@/components/anthropic/AnthropicArticleRow'
import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'
import { DEFAULT_BLOG_FILTER } from '@/lib/section-filter'

const originalAssistantActions = {
  openAssistantSession: useStore.getState().openAssistantSession,
  persistAssistantState: useStore.getState().persistAssistantState,
}

function luminance(hex: string) {
  const channels = hex.slice(1).match(/../g)!.map(part => parseInt(part, 16) / 255)
    .map(value => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

function contrast(fg: string, bg: string) {
  const a = luminance(fg)
  const b = luminance(bg)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

const baseSession = {
  contextId: '/lib/a.md',
  contextType: 'anthropic-article',
  articleTitle: '测试博客标题',
  articleContent: '正文',
  guide: null,
  guideLoading: false,
  guideProgress: null,
  guideError: null,
  messages: [],
  streaming: false,
  abortId: 'abort-1',
  searchLoading: false,
  searchError: null,
  chatError: null,
  retryContext: null,
  isOpen: true,
  activeChunkIndex: null,
}

describe('briefing UI critique fixes (blog)', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    useStore.setState({
      briefingTheme: 'academic',
      briefingFontSize: '7xl',
      assistantPlacement: 'sidebar',
      assistantSession: { ...baseSession } as never,
      assistantFloatingFrame: { width: 340, height: 260 },
      assistantThinkingEffort: 'off',
      articlePanelMode: { anthropic: 'guide', book: 'guide' },
      articleAssistantGuideCollapsed: false,
      articleAssistantGuideWidth: 320,
      blogCollection: { version: 1, entries: [], dismissed: [], history: [], read: [], archived: [] },
      ...originalAssistantActions,
    } as never)
    vi.mocked(ipc.readMd).mockResolvedValue({
      frontmatter: { title: '测试博客标题', type: 'anthropic-article', source_url: 'https://www.anthropic.com/research/test' },
      body: '正文内容',
    })
  })

  afterEach(() => {
    cleanup()
  })

  it('chat composer reserves NotepadFab bottom clearance without narrowing input and keeps 15px', () => {
    render(<ChatWindow />)
    const composer = screen.getByTestId('article-assistant-composer')
    expect(composer).toHaveClass('pb-16')
    expect(composer.className).not.toContain('pr-[68px]')
    const input = screen.getByTestId('article-assistant-input')
    expect(input.style.fontSize).toBe('15px')
    expect(input.style.fontSize).not.toContain('--briefing-body-size')
    expect(input).toHaveClass('h-10', 'flex-1', 'min-w-0')
    expect(screen.getByTestId('assistant-placement-toggle')).toHaveClass('h-7', 'w-7')
    expect(screen.getByRole('button', { name: '关闭' })).toHaveClass('h-7', 'w-7')
  })

  it('floating chat composer also reserves bottom-right clearance', () => {
    useStore.setState({ assistantPlacement: 'floating' } as never)
    render(<ChatWindow />)
    expect(screen.getByTestId('article-assistant-composer')).toHaveClass('pr-14')
  })

  it('hides redundant vertical assistant strip while docked chat is visible and styles restore handle for newspaper', () => {
    useStore.setState({
      briefingTheme: 'newspaper',
      assistantPlacement: 'sidebar',
      assistantSession: { ...baseSession, contextId: '/lib/parent.md' } as never,
      openAssistantSession: vi.fn(),
      persistAssistantState: vi.fn(),
    } as never)
    render(
      <ArticleAssistantPanel
        articleType="anthropic-article"
        parentPath="/lib/parent.md"
        articleContent="正文"
        theme="newspaper"
        source="anthropic"
      />,
    )
    expect(screen.queryByTestId('article-assistant-tab')).not.toBeInTheDocument()
    act(() => { useStore.setState({ articleAssistantGuideCollapsed: true } as never) })
    expect(screen.getByTestId('article-assistant-tab')).toHaveClass('bg-white', 'text-[#2a2420]')
    expect(screen.getByTestId('article-assistant-tab')).toHaveAttribute('aria-label')
  })

  it('chat newspaper theme uses a light surface without dark island classes', () => {
    useStore.setState({ briefingTheme: 'newspaper' } as never)
    render(<ChatWindow />)
    const chat = screen.getByTestId('article-assistant-chat-window')
    expect(chat.className).toContain('bg-[#faf8f5]')
    expect(chat.className).not.toContain('bg-[#1a1512]')
    expect(screen.getByTestId('article-assistant-input').className).toContain('bg-white')
  })

  it('BlogFilterTabs exposes clean tablist semantics and keeps select outside tablist', () => {
    const onChange = vi.fn()
    render(<BlogFilterTabs area="list" value={DEFAULT_BLOG_FILTER} onChange={onChange} />)
    const tablist = screen.getByRole('tablist')
    const tabs = within(tablist).getAllByRole('tab')
    expect(tabs).toHaveLength(2)
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true')
    expect(tabs[0]).not.toHaveAttribute('aria-pressed')
    expect(screen.getByTestId('list-source-select')).not.toBeNull()
    expect(tablist.contains(screen.getByTestId('list-source-select'))).toBe(false)
    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' })
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ view: 'all' }))
    expect(contrast('#f2a487', '#2b2018')).toBeGreaterThanOrEqual(4.5)
  })

  it('blog reader h1 scales above body and reader container has no 520px minimum width', async () => {
    render(<AnthropicArticleReader filePath="/lib/test-article.md" theme="newspaper" />)
    const title = await screen.findByTestId('anthropic-reader-title')
    expect(title.style.fontSize).toContain('--briefing-heading-size')
    expect(title.style.fontSize).toContain('--briefing-body-size')
    expect(title.className).not.toContain('text-3xl')
    const container = title.closest('.briefing-article-body')!
    expect(container.className).not.toContain('min-w-[520px]')
    expect(container.className).toContain('min-w-0')
  })

  it('guide empty wording distinguishes blog article from book chapter', () => {
    const { rerender } = render(<GuideSidebar contextType="anthropic" />)
    expect(screen.getByTestId('guide-empty')).toHaveTextContent('这篇文章还没有导读')
    rerender(<GuideSidebar contextType="book" />)
    expect(screen.getByTestId('guide-empty')).toHaveTextContent('这一章还没有导读')
  })

  it('chunk plaques are keyboard-operable buttons and support Enter/Space', () => {
    const onChunkClick = vi.fn()
    render(
      <ArticleBodyChunks
        content={'## 第一节\n\n内容'}
        chunks={[{ heading: '第一节', summary: '', terms: [] }]}
        fileName="test.md"
        onChunkClick={onChunkClick}
      />,
    )
    const plaque = screen.getByTestId('article-chunk-plaque')
    expect(plaque).toHaveAttribute('role', 'button')
    expect(plaque).toHaveAttribute('tabindex', '0')
    fireEvent.keyDown(plaque, { key: 'Enter' })
    fireEvent.keyDown(plaque, { key: ' ' })
    expect(onChunkClick).toHaveBeenCalledTimes(2)
    expect(onChunkClick).toHaveBeenLastCalledWith(0)
  })

  it('reader error retry reloads article via IPC in place instead of window.location.reload', async () => {
    const reloadMock = vi.fn()
    const originalLocation = window.location
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, href: originalLocation.href, reload: reloadMock },
    })
    try {
      vi.mocked(ipc.readMd).mockRejectedValueOnce(new Error('磁盘权限不足'))
      render(<AnthropicArticleReader filePath="/lib/Anthropic博客/failing-post.md" theme="newspaper" />)
      const errorBox = await screen.findByTestId('anthropic-error-message')
      expect(errorBox).toHaveTextContent('failing-post.md')
      expect(errorBox).toHaveTextContent('磁盘权限不足')
      fireEvent.click(within(errorBox).getByRole('button', { name: '重试' }))
      await waitFor(() => expect(ipc.readMd).toHaveBeenCalledTimes(2))
      expect(await screen.findByTestId('anthropic-reader-title')).toHaveTextContent('测试博客标题')
      expect(reloadMock).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: originalLocation })
    }
  })

  it('AnthropicArticleRow NEW badge is >=11px with high-contrast dark ember fill', () => {
    render(
      <AnthropicArticleRow
        article={{
          url: 'https://www.anthropic.com/research/new',
          title: 'New post',
          summary: null,
          publishedAt: new Date().toISOString(),
          imageUrl: null,
          section: 'engineering',
        }}
        theme="newspaper"
      />,
    )
    const badge = screen.getByTestId('blog-recent-tag')
    expect(badge).toHaveClass('text-[11px]', 'bg-[#a63f22]')
    expect(contrast('#ffffff', '#a63f22')).toBeGreaterThanOrEqual(4.5)
  })
})

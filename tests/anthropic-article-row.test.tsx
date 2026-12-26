import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    readMd: vi.fn(),
  },
}))

import { useStore } from '@/store'
import { AnthropicArticleRow } from '@/components/anthropic/AnthropicArticleRow'
import { createEmptyContentPins } from '@/lib/content-pins'

function article(overrides = {}) {
  return {
    url: 'https://www.anthropic.com/engineering/test',
    title: 'A Very Long Anthropic Engineering Article Title That Should Be Truncated By Default',
    summary: 'Summary text.',
    publishedAt: '2026-07-01T00:00:00.000Z',
    imageUrl: null,
    isSaved: false,
    ...overrides,
  }
}

describe('AnthropicArticleRow', () => {
  beforeEach(() => {
    cleanup()
    useStore.setState({
      importAnthropicArticle: vi.fn(),
      cancelAnthropicImport: vi.fn(),
      openAnthropicReader: vi.fn(),
      contentPins: createEmptyContentPins(),
    } as any)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('does not render the old click-import/read hint', () => {
    render(<AnthropicArticleRow article={article()} theme="academic" />)
    expect(screen.queryByText('点击导入')).not.toBeInTheDocument()
    expect(screen.queryByText('阅读')).not.toBeInTheDocument()
  })

  it('uses the panel opening callback when supplied', () => {
    const onOpenArticle = vi.fn()
    const current = article({ isSaved: true, filePath: '/x.md' })
    render(<AnthropicArticleRow article={current} onOpenArticle={onOpenArticle} />)

    fireEvent.click(screen.getByTestId('anthropic-article-row'))

    expect(onOpenArticle).toHaveBeenCalledWith(current)
    expect(useStore.getState().importAnthropicArticle).not.toHaveBeenCalled()
  })

  it('独立使用时也不会在对照模式下把博客放进对照槽', async () => {
    const selectArticleCompanion = vi.fn()
    const showToast = vi.fn()
    const openAnthropicReader = vi.fn()
    useStore.setState({
      articlePanelMode: { anthropic: 'companion', book: 'guide' },
      anthropicReaderFilePath: '/current.md',
      articleAssistantGuideCollapsed: false,
      assistantPlacement: 'floating',
      assistantSession: null,
      selectArticleCompanion,
      showToast,
      openAnthropicReader,
    } as any)
    render(<AnthropicArticleRow article={article({ isSaved: true, filePath: '/x.md' })} theme="academic" />)

    fireEvent.click(screen.getByTestId('anthropic-article-row'))

    expect(showToast).toHaveBeenCalledWith('博客不能加入对照，请从写作或笔记中选择')
    expect(selectArticleCompanion).not.toHaveBeenCalled()
    expect(openAnthropicReader).not.toHaveBeenCalled()
  })

  it('右栏折叠时残留对照模式也不会拦截博客主文切换', async () => {
    const showToast = vi.fn()
    const openAnthropicReader = vi.fn()
    useStore.setState({
      articlePanelMode: { anthropic: 'companion', book: 'guide' },
      anthropicReaderFilePath: '/current.md',
      articleAssistantGuideCollapsed: true,
      assistantPlacement: 'floating',
      assistantSession: null,
      showToast,
      openAnthropicReader,
    } as any)
    render(<AnthropicArticleRow article={article({ isSaved: true, filePath: '/x.md' })} theme="academic" />)

    fireEvent.click(screen.getByTestId('anthropic-article-row'))

    await vi.waitFor(() => expect(openAnthropicReader).toHaveBeenCalledWith('/x.md'))
    expect(showToast).not.toHaveBeenCalled()
  })

  it('uses the same 512px CDN cover as the album wall', () => {
    const { container } = render(<AnthropicArticleRow article={article({ imageUrl: 'https://www-cdn.anthropic.com/images/a.jpg' })} theme="academic" />)
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://www-cdn.anthropic.com/images/a.jpg?w=512&q=75&auto=format')
  })

  it('does not render saved/unsaved text badges', () => {
    render(<AnthropicArticleRow article={article({ isSaved: true, filePath: '/tmp/x.md' })} theme="academic" />)
    expect(screen.queryByText('已保存')).not.toBeInTheDocument()
    expect(screen.queryByText('导入阅读')).not.toBeInTheDocument()
  })

  it('applies ember left border and brown top/right/bottom borders when article is saved (academic)', () => {
    render(<AnthropicArticleRow article={article({ isSaved: true, filePath: '/tmp/x.md' })} theme="academic" />)
    const row = screen.getByTestId('anthropic-article-row')
    // 左边框保持橙色
    expect(row).toHaveClass('border-l-ember')
    // 上/右/下边框为未导入文章左边框同色
    expect(row.className).toContain('border-t-[rgba(232,213,183,0.12)]')
    expect(row.className).toContain('border-r-[rgba(232,213,183,0.12)]')
    expect(row.className).toContain('border-b-[rgba(232,213,183,0.12)]')
  })

  it('applies dark left border and brown other borders when article is saved (newspaper)', () => {
    render(<AnthropicArticleRow article={article({ isSaved: true, filePath: '/tmp/x.md' })} theme="newspaper" />)
    const row = screen.getByTestId('anthropic-article-row')
    expect(row.className).toContain('border-l-[#1a1a1a]')
    expect(row.className).toContain('border-t-[#c9c3b8]/30')
  })

  it('applies brown top/right/bottom borders when article is unsaved (academic)', () => {
    render(<AnthropicArticleRow article={article({ isSaved: false })} theme="academic" />)
    const row = screen.getByTestId('anthropic-article-row')
    expect(row.className).toContain('border-l-[rgba(232,213,183,0.12)]')
    expect(row.className).toContain('border-t-[rgba(232,213,183,0.12)]')
    expect(row.className).toContain('border-r-[rgba(232,213,183,0.12)]')
    expect(row.className).toContain('border-b-[rgba(232,213,183,0.12)]')
  })

  it('applies brown top/right/bottom borders when article is unsaved (newspaper)', () => {
    render(<AnthropicArticleRow article={article({ isSaved: false })} theme="newspaper" />)
    const row = screen.getByTestId('anthropic-article-row')
    expect(row.className).toContain('border-l-[#c9c3b8]/30')
    expect(row.className).toContain('border-t-[#c9c3b8]/30')
    expect(row.className).toContain('border-r-[#c9c3b8]/30')
    expect(row.className).toContain('border-b-[#c9c3b8]/30')
  })

  it('does not render article summary', () => {
    render(<AnthropicArticleRow article={article({ summary: 'A great article about AI' })} theme="academic" />)
    expect(screen.queryByText('A great article about AI')).not.toBeInTheDocument()
  })

  it('keeps line-clamp-2 on mouseEnter (unclamp is CSS group-hover, not React state)', () => {
    render(<AnthropicArticleRow article={article()} theme="academic" />)
    const title = screen.getByTestId('anthropic-article-title')
    expect(title).toHaveClass('line-clamp-2')
    fireEvent.mouseEnter(screen.getByTestId('anthropic-article-row'))
    expect(title).toHaveClass('line-clamp-2')
    expect(title).toHaveClass('group-hover:line-clamp-none')
  })

  it('clamps title to two lines and unclamps via CSS group-hover (no React hover state)', () => {
    render(<AnthropicArticleRow article={article()} theme="academic" />)
    const title = screen.getByTestId('anthropic-article-title')
    expect(title).toHaveClass('line-clamp-2')
    expect(title).toHaveClass('group-hover:line-clamp-none')
  })

  it('opens delete menu on right-click for saved articles and requests delete', () => {
    const onRequestDelete = vi.fn()
    render(
      <AnthropicArticleRow
        article={article({ isSaved: true, filePath: '/lib/Anthropic博客/x.md' })}
        theme="academic"
        onRequestDelete={onRequestDelete}
      />
    )
    fireEvent.contextMenu(screen.getByTestId('anthropic-article-row'))
    fireEvent.click(screen.getByTestId(`blog-card-delete-${article().url}`))
    expect(onRequestDelete).toHaveBeenCalledWith(
      expect.objectContaining({ filePath: '/lib/Anthropic博客/x.md' })
    )
  })

  it('does not open delete menu for unsaved articles', () => {
    render(<AnthropicArticleRow article={article()} theme="academic" onRequestDelete={vi.fn()} />)
    fireEvent.contextMenu(screen.getByTestId('anthropic-article-row'))
    expect(screen.queryByTestId('anthropic-row-menu')).not.toBeInTheDocument()
  })

  it('renders section tag for non-local article', () => {
    render(<AnthropicArticleRow article={{ ...article(), section: 'institute' }} theme="academic" />)
    const tag = screen.getByTestId('anthropic-section-tag')
    expect(tag.textContent).toBe('Institute')
  })

  it('keeps the section tag on a single metadata row without a publication date', () => {
    render(<AnthropicArticleRow article={article({ section: 'engineering' })} theme="academic" />)
    const tag = screen.getByTestId('anthropic-section-tag')
    expect(tag.parentElement).toHaveClass('flex', 'items-center', 'whitespace-nowrap')
    expect(screen.queryByText(/7月1日|2026年/)).not.toBeInTheDocument()
  })

  it('lets the section label truncate so recommendation and menu actions stay in one row', () => {
    useStore.setState({
      blogCollection: {
        version: 1, entries: [], dismissed: [], read: [],
        history: [{
          batch: 3, generatedAt: 'now', profile: 'p', gaps: [], queries: [], searchUsed: false,
          picks: [{ sourceUrl: article().url, title: 'A', filePath: 'a.md', reason: 'r', gap: 'g' }],
        }],
      },
    } as any)
    render(<AnthropicArticleRow article={article({ isSaved: true, filePath: 'a.md' })} theme="academic"
      onToggleRead={vi.fn()} onRequestDelete={vi.fn()} />)

    const tag = screen.getByTestId('anthropic-section-tag')
    expect(tag.parentElement).toHaveClass('min-w-0')
    expect(tag).toHaveClass('min-w-0', 'truncate')
    expect(tag).not.toHaveClass('shrink-0')
    expect(screen.getByTestId('blog-rec-badge')).toHaveClass('shrink-0')
    expect(screen.getByTestId(`blog-card-actions-${article().url}`)).toHaveClass('shrink-0')
  })

  it('also truncates the importing label in the most crowded metadata row', () => {
    useStore.setState({
      blogCollection: {
        version: 1, entries: [], dismissed: [], read: [],
        history: [{
          batch: 3, generatedAt: 'now', profile: 'p', gaps: [], queries: [], searchUsed: false,
          picks: [{ sourceUrl: article().url, title: 'A', filePath: 'a.md', reason: 'r', gap: 'g' }],
        }],
      },
    } as any)
    render(<AnthropicArticleRow article={article({ isSaved: true, filePath: 'a.md', importing: true })} theme="academic"
      onToggleRead={vi.fn()} onRequestDelete={vi.fn()} />)

    expect(screen.getByText('导入中…')).toHaveClass('min-w-0', 'truncate')
    expect(screen.getByText('导入中…')).not.toHaveClass('shrink-0')
  })

  it('marks a recent article as new without displaying its publication date', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-17T00:00:00.000Z'))
    render(<AnthropicArticleRow article={article({ section: 'engineering' })} theme="academic" />)
    expect(screen.queryByText(/7月1日|2026年/)).not.toBeInTheDocument()
    expect(screen.getByTestId('blog-recent-tag')).toHaveTextContent('NEW')
  })

  it('does not display dates for older articles and compacts the section tag', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-17T00:00:00.000Z'))
    render(<AnthropicArticleRow article={article({ publishedAt: '2025-07-01T00:00:00.000Z', section: 'engineering' })} theme="academic" />)
    expect(screen.queryByText(/7月1日|2025年/)).not.toBeInTheDocument()
    expect(screen.queryByTestId('blog-recent-tag')).not.toBeInTheDocument()
    expect(screen.getByTestId('anthropic-section-tag')).toHaveClass('px-1', 'text-[11px]')
  })

  it('only marks articles published within the last six months as new', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-17T00:00:00.000Z'))
    const { rerender } = render(<AnthropicArticleRow article={article({ publishedAt: '2026-05-17T00:00:00.000Z' })} theme="academic" />)
    expect(screen.getByTestId('blog-recent-tag')).toBeInTheDocument()
    rerender(<AnthropicArticleRow article={article({ publishedAt: '2026-05-16T00:00:00.000Z' })} theme="academic" />)
    expect(screen.queryByTestId('blog-recent-tag')).not.toBeInTheDocument()
  })

  it('no section tag for constitution entry', () => {
    const local = { ...article(), local: 'constitution' as const }
    render(<AnthropicArticleRow article={local} theme="academic" />)
    expect(screen.queryByTestId('anthropic-section-tag')).not.toBeInTheDocument()
    expect(screen.queryByTestId(`blog-card-actions-${local.url}`)).not.toBeInTheDocument()
  })

  it('falls back to URL-inferred section tag when section is missing', () => {
    render(<AnthropicArticleRow article={article()} theme="academic" />)
    const tag = screen.getByTestId('anthropic-section-tag')
    expect(tag.textContent).toBe('Engineering')
  })

  it('shows the details trigger only on hover and keeps its menu open after mouse leave', () => {
    render(<AnthropicArticleRow article={article({ isSaved: true, filePath: '/lib/Anthropic博客/x.md' })} theme="academic" onRequestDelete={vi.fn()} />)
    expect(screen.getByTestId(`blog-card-actions-${article().url}`)).toHaveClass('opacity-0', 'group-hover:opacity-100', 'group-focus-within:opacity-100')
    fireEvent.click(screen.getByTestId(`blog-card-more-${article().url}`))
    expect(screen.getByTestId('anthropic-row-menu')).toBeVisible()
    fireEvent.mouseLeave(screen.getByTestId('anthropic-article-row'))
    expect(screen.getByTestId('anthropic-row-menu')).toBeVisible()
  })

  it('right-aligns the fixed-width dropdown with its details trigger', () => {
    render(<AnthropicArticleRow article={article({ isSaved: true, filePath: '/lib/Anthropic博客/x.md' })} theme="academic" onRequestDelete={vi.fn()} />)
    const trigger = screen.getByTestId(`blog-card-more-${article().url}`)
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({
      right: 200, bottom: 100, left: 172, top: 72, width: 28, height: 28, x: 172, y: 72,
      toJSON: () => ({}),
    })

    fireEvent.click(trigger)

    const menu = screen.getByTestId('anthropic-row-menu')
    expect(menu).toHaveStyle({ left: '88px', top: '104px', width: '112px' })
  })
})

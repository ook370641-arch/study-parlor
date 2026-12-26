import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const mockIpc = vi.hoisted(() => ({ readMd: vi.fn() }))
vi.mock('@/lib/ipc', () => ({ ipc: mockIpc }))

import { useStore } from '@/store'
import { BlogCollectionSection } from '@/components/anthropic/BlogCollectionSection'
import type { AnthropicArticleMeta, BlogCollectionFile } from '@shared/index'
import { createEmptyContentPins, toggleContentPin } from '@/lib/content-pins'

const savedArticle: AnthropicArticleMeta = { url: 'saved', title: 'Saved', summary: null, publishedAt: '2026-01-01', imageUrl: null, isSaved: true, filePath: 'saved.md' }
const readArticle: AnthropicArticleMeta = { ...savedArticle, url: 'read', title: 'Read', filePath: 'read.md' }
const favoriteArticle: AnthropicArticleMeta = { ...savedArticle, url: 'favorite', title: 'Favorite', filePath: 'favorite.md' }

const collection: BlogCollectionFile = {
  version: 1,
  entries: [{ sourceUrl: 'favorite', filePath: 'favorite.md', title: 'Favorite', addedAt: '2026-01-01', origin: 'recommend', reason: '推荐理由', gap: '缺口', guide: '导读' }],
  dismissed: [],
  history: [{ batch: 1, generatedAt: 'x', profile: 'p', gaps: [], queries: [], searchUsed: false }],
  read: [{ sourceUrl: 'read', filePath: 'read.md', title: 'Read', readAt: '2026-01-02' }],
  order: { groups: ['saved', 'read', 'favorite'], saved: ['saved'], read: ['read'], favorite: ['favorite'] },
}

const props = () => ({
  theme: 'academic' as const,
  groups: { saved: [] as AnthropicArticleMeta[], read: [] as AnthropicArticleMeta[], favorite: [] as AnthropicArticleMeta[] },
  order: collection.order!,
  collapsedGroups: { saved: false, read: false, favorite: false },
  onToggleGroup: vi.fn(),
  onReorder: vi.fn(),
  onOpenArticle: vi.fn(),
  onRequestDelete: vi.fn(),
})

describe('BlogCollectionSection', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    mockIpc.readMd.mockResolvedValue({ frontmatter: {}, body: '正文' })
    useStore.setState({
      blogCollection: collection,
      recommendRunning: false,
      recommendStage: null,
      briefingFontSize: 'base',
      toggleBlogCollection: vi.fn(),
      toggleBlogRead: vi.fn(),
      removeBlogCollection: vi.fn(),
      removeBlogRead: vi.fn(),
      archiveBlogArticle: vi.fn(),
      restoreBlogArticle: vi.fn(),
      openAnthropicReader: vi.fn(),
      openRecommendView: vi.fn(),
      showToast: vi.fn(),
      contentPins: createEmptyContentPins(),
    } as never)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('已保存、已读与收藏的菜单和栏目标识同行，核心操作完整且不截断', () => {
    const current = props()
    current.groups = { saved: [savedArticle], read: [readArticle], favorite: [favoriteArticle] }
    render(<BlogCollectionSection {...current} />)

    for (const article of [savedArticle, readArticle, favoriteArticle]) {
      const actions = screen.getByTestId(`blog-card-actions-${article.url}`)
      expect(actions).toHaveClass('ml-auto', 'h-7', 'flex-nowrap', 'opacity-0', 'group-hover:opacity-100')
      expect(actions.parentElement).toHaveTextContent('Engineering')
      for (const action of [
        screen.getByTestId(`pin-blog-${article.url}`),
        screen.getByTestId(`blog-read-toggle-${article.url}`),
        screen.getByTestId(`blog-card-more-${article.url}`),
      ]) {
        expect(action).toHaveClass('h-7', 'w-7', 'shrink-0')
      }
    }
  })

  it('已保存卡片保留收藏、已读和取消导入按钮', () => {
    const current = props()
    current.groups.saved = [savedArticle]
    render(<BlogCollectionSection {...current} />)

    expect(screen.getByTestId('blog-saved-card-saved')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('blog-card-more-saved'))
    fireEvent.click(within(screen.getByTestId('anthropic-row-menu')).getByTestId('blog-favorite-toggle-saved'))
    expect(useStore.getState().toggleBlogCollection).toHaveBeenCalledWith({ sourceUrl: 'saved', filePath: 'saved.md', title: 'Saved' })
    fireEvent.click(screen.getByTitle('标为已读'))
    expect(useStore.getState().toggleBlogRead).toHaveBeenCalledWith({ sourceUrl: 'saved', filePath: 'saved.md', title: 'Saved' })
    fireEvent.click(screen.getByTestId('blog-card-more-saved'))
    const deleteButton = screen.getByTestId('blog-card-delete-saved')
    fireEvent.click(deleteButton)
    expect(current.onRequestDelete).toHaveBeenCalledWith({ kind: 'mine', article: savedArticle })
    expect(current.onOpenArticle).not.toHaveBeenCalled()
  })

  it('归档收进统一更多菜单，已归档卡显示紧凑恢复按钮', async () => {
    const current = props()
    current.groups.saved = [savedArticle]
    render(<BlogCollectionSection {...current} />)

    fireEvent.click(screen.getByTestId('blog-card-more-saved'))
    fireEvent.click(screen.getByTestId('blog-card-archive-saved'))
    expect(useStore.getState().archiveBlogArticle).toHaveBeenCalledWith(savedArticle)

    cleanup()
    useStore.setState({
      blogCollection: {
        ...collection,
        archived: [{ sourceUrl: 'saved', title: 'Saved', filePath: 'saved.md', publishedAt: null, imageUrl: null, archivedAt: 'now' }],
      },
    } as any)
    render(<BlogCollectionSection {...current} />)
    fireEvent.click(screen.getByTestId('blog-card-restore-saved'))
    expect(useStore.getState().restoreBlogArticle).toHaveBeenCalledWith('saved')
  })

  it('已保存卡片三个操作按钮同尺寸并仅在悬停时显示', () => {
    const current = props()
    current.groups.saved = [savedArticle]
    render(<BlogCollectionSection {...current} />)

    const actions = screen.getByTestId('blog-card-actions-saved')
    expect(actions).toHaveClass('flex', 'items-center', 'ml-auto', 'gap-1', 'opacity-0', 'group-hover:opacity-100')
    expect(actions.parentElement).toBe(screen.getByTestId('anthropic-section-tag').parentElement)
    for (const button of [
      screen.getByTestId('blog-read-toggle-saved'),
      screen.getByTestId('blog-card-more-saved'),
    ]) {
      expect(button).toHaveClass('h-7', 'w-7')
      expect(button.parentElement).toBe(actions)
      expect(button).not.toHaveClass('-top-3')
    }
    expect(screen.getByTestId('anthropic-article-title').parentElement).not.toHaveClass('pr-20')
  })

  it('已保存、已读与收藏卡片都不展示日期', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-17T00:00:00.000Z'))
    const current = props()
    current.groups.saved = [{ ...savedArticle, publishedAt: '2025-01-01' }]
    current.groups.read = [{ ...readArticle, publishedAt: '2025-01-01' }]
    current.groups.favorite = [{ ...favoriteArticle, publishedAt: '2025-01-01' }]
    render(<BlogCollectionSection {...current} />)

    expect(screen.queryByText(/1月1日|2025年/)).not.toBeInTheDocument()
  })

  it('已读与收藏卡片也给近半年文章添加 NEW 标签', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-17T00:00:00.000Z'))
    const current = props()
    current.groups.read = [{ ...readArticle, publishedAt: '2026-11-01' }]
    current.groups.favorite = [{ ...favoriteArticle, publishedAt: '2026-11-01' }]
    render(<BlogCollectionSection {...current} />)

    expect(screen.getAllByTestId('blog-recent-tag')).toHaveLength(2)
    expect(screen.queryByText(/11月1日/)).not.toBeInTheDocument()
  })

  it('已读与收藏继续使用不同删除请求', () => {
    const current = props()
    current.groups.read = [readArticle]
    current.groups.favorite = [favoriteArticle]
    render(<BlogCollectionSection {...current} />)

    fireEvent.click(screen.getByTestId('blog-card-more-read'))
    fireEvent.click(screen.getByTestId('blog-card-delete-read'))
    expect(current.onRequestDelete).toHaveBeenCalledWith({ kind: 'read', sourceUrl: 'read', filePath: 'read.md', title: 'Read' })
    fireEvent.click(screen.getByTestId('blog-card-more-favorite'))
    fireEvent.click(screen.getByTestId('blog-card-delete-favorite'))
    expect(current.onRequestDelete).toHaveBeenCalledWith({ kind: 'collection', sourceUrl: 'favorite', filePath: 'favorite.md', title: 'Favorite' })
  })

  it('我的分组与卡片去掉额外左右内边距', () => {
    const current = props()
    current.groups.saved = [savedArticle]
    render(<BlogCollectionSection {...current} />)

    expect(screen.getByTestId('blog-collection-section')).toHaveClass('px-0')
    expect(screen.getByTestId('blog-collection-section')).not.toHaveClass('px-4')
  })

  it('只有手柄可拖拽，卡片正文仍通过面板打开', () => {
    const current = props()
    current.groups.saved = [savedArticle]
    render(<BlogCollectionSection {...current} />)

    expect(screen.getByTestId('blog-saved-card-saved')).not.toHaveAttribute('draggable')
    expect(screen.getByTestId('blog-list-article-handle-saved')).toHaveAttribute('draggable', 'true')
    fireEvent.click(screen.getByTestId('anthropic-article-row'))
    expect(current.onOpenArticle).toHaveBeenCalledWith(savedArticle)
  })

  it('拖拽时显示源卡片与放置目标，落地后清理反馈并排序', () => {
    const current = props()
    const secondArticle = { ...savedArticle, url: 'saved-2', title: 'Second', filePath: 'second.md' }
    current.groups.saved = [savedArticle, secondArticle]
    render(<BlogCollectionSection {...current} />)

    const dataTransfer = {
      types: ['application/x-blog-article'],
      effectAllowed: 'move',
      setData: vi.fn(),
      getData: vi.fn(() => JSON.stringify({ group: 'saved', sourceUrl: 'saved' })),
    }
    const source = screen.getByTestId('blog-saved-card-saved')
    const target = screen.getByTestId('blog-saved-card-saved-2')
    fireEvent.dragStart(screen.getByTestId('blog-list-article-handle-saved'), { dataTransfer })
    expect(source).toHaveClass('opacity-40')
    fireEvent.dragOver(target, { dataTransfer })
    expect(target).toHaveClass('ring-1', 'ring-ember')
    fireEvent.drop(target, { dataTransfer })
    expect(current.onReorder).toHaveBeenCalledWith({ kind: 'article', group: 'saved', sourceUrl: 'saved', targetUrl: 'saved-2', placement: 'before' })
    expect(source).not.toHaveClass('opacity-40')
    expect(target).not.toHaveClass('ring-1', 'ring-ember')
  })

  it('按共享顺序渲染分组，收藏折叠不影响推荐记录', () => {
    const current = props()
    current.order = { ...current.order, groups: ['favorite', 'saved', 'read'] }
    current.collapsedGroups = { ...current.collapsedGroups, favorite: true }
    render(<BlogCollectionSection {...current} />)

    expect(screen.getAllByTestId(/^list-group-header-/).map(node => node.getAttribute('data-testid'))).toEqual([
      'list-group-header-recommendation', 'list-group-header-favorite', 'list-group-header-saved', 'list-group-header-read',
    ])
    expect(screen.getByTestId('blog-recommendation-tools')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '展开收藏' }))
    expect(current.onToggleGroup).toHaveBeenCalledWith('favorite')
  })

  it('已读收藏卡片与全部列表同尺寸，分组标题清晰突出', () => {
    const current = props()
    current.groups.read = [readArticle]
    current.groups.favorite = [favoriteArticle]
    render(<BlogCollectionSection {...current} />)

    expect(screen.getByTestId('blog-read-card-read').lastElementChild).toHaveClass('p-4')
    expect(screen.getByTestId('blog-favorite-card-favorite').lastElementChild).toHaveClass('p-4')
    for (const placeholder of screen.getAllByText('无配图')) {
      expect(placeholder).toHaveClass('h-14', 'w-14')
    }
    expect(screen.getByTestId('list-group-header-read')).toHaveClass('text-lg')
    expect(screen.getByTestId('list-group-header-favorite')).toHaveClass('text-lg')
    expect(screen.getByTestId('blog-read-source-read')).toHaveTextContent('Engineering')
    expect(screen.getByTestId('blog-collection-source-favorite')).toHaveTextContent('Engineering')
    expect(screen.getByTestId('blog-card-actions-read').parentElement).toBe(screen.getByTestId('blog-read-source-read').parentElement)
    expect(screen.getByTestId('blog-card-actions-favorite').parentElement).toBe(screen.getByTestId('blog-collection-source-favorite').parentElement)
    expect(screen.getByTestId('blog-card-actions-read')).toHaveClass('ml-auto')
    expect(screen.getByTestId('blog-card-actions-favorite')).toHaveClass('ml-auto')
    for (const source of [screen.getByTestId('blog-read-source-read'), screen.getByTestId('blog-collection-source-favorite')]) {
      expect(source.parentElement).toHaveClass('min-w-0')
      expect(source).toHaveClass('shrink-0', 'max-w-full', 'truncate')
    }
    for (const title of [screen.getByTestId('blog-read-open-read'), screen.getByTestId('blog-collection-open-favorite')]) {
      expect(title).toHaveClass('block', 'w-full')
      expect(title.firstElementChild).toHaveClass('line-clamp-2')
      expect(title.firstElementChild).not.toHaveClass('group-hover:line-clamp-none')
    }
  })

  it('推荐理由、导读和缺口继续展开', () => {
    const current = props()
    current.groups.favorite = [favoriteArticle]
    render(<BlogCollectionSection {...current} />)

    expect(screen.queryByText('推荐日期：', { exact: false })).not.toBeInTheDocument()
    const reason = screen.getByTestId('blog-collection-reason-favorite')
    const source = screen.getByTestId('blog-collection-source-favorite')
    expect(reason.parentElement).toBe(source.parentElement)
    expect(reason.nextElementSibling).toBe(source)
    expect(screen.getByTestId('blog-card-actions-favorite').parentElement).toBe(source.parentElement)
    fireEvent.click(screen.getByTestId('blog-collection-reason-favorite'))
    expect(screen.getByText('推荐日期：').parentElement).toHaveTextContent('推荐日期：2026年1月1日')
    expect(screen.getByText('为什么推荐：', { exact: false })).toBeInTheDocument()
    expect(screen.getByText('推荐理由')).toBeInTheDocument()
    expect(screen.getByText('导读')).toBeInTheDocument()
    expect(screen.getByText('缺口')).toBeInTheDocument()
  })

  it('推荐记录在三组之前，推荐工具与记录标题同行', () => {
    render(<BlogCollectionSection {...props()} />)

    const header = screen.getByTestId('list-group-header-recommendation')
    const tools = screen.getByTestId('blog-recommendation-tools')
    expect(header.contains(tools)).toBe(true)
    expect(tools.parentElement).toHaveClass('ml-auto')
    fireEvent.click(screen.getByTestId('blog-rec-history'))
    expect(useStore.getState().openRecommendView).toHaveBeenCalledWith(1)
  })

  it('已读文件缺失时沿用原清理逻辑', async () => {
    const current = props()
    current.groups.read = [readArticle]
    mockIpc.readMd.mockRejectedValue(Object.assign(new Error('ENOENT: no such file or directory'), { code: 'ENOENT' }))
    render(<BlogCollectionSection {...current} />)

    fireEvent.click(screen.getByTestId('blog-read-open-read'))
    await waitFor(() => expect(useStore.getState().removeBlogRead).toHaveBeenCalledWith('read'))
    expect(useStore.getState().showToast).toHaveBeenCalledWith('该文件已被删除，已从已读移除')
    expect(current.onOpenArticle).not.toHaveBeenCalled()
  })

  it('收藏文件存在时读取后通过面板打开', async () => {
    const current = props()
    current.groups.favorite = [favoriteArticle]
    render(<BlogCollectionSection {...current} />)

    fireEvent.click(screen.getByTestId('blog-collection-open-favorite'))
    await waitFor(() => expect(current.onOpenArticle).toHaveBeenCalledWith(favoriteArticle))
  })

  it('收藏空态仍保留推荐入口', () => {
    const current = props()
    current.groups.saved = [savedArticle]
    render(<BlogCollectionSection {...current} />)

    expect(screen.getByTestId('blog-recommendation-tools')).toBeInTheDocument()
    expect(screen.getByTestId('blog-collection-empty')).toBeInTheDocument()
    const list = screen.getByTestId('blog-list-saved-order')
    expect(list).toHaveAttribute('data-order', 'saved')
  })

  it('置顶卡保留原分组身份但不重复显示来源组标签', () => {
    const current = props()
    current.groups = { saved: [savedArticle], read: [readArticle], favorite: [favoriteArticle] }
    let contentPins = toggleContentPin(createEmptyContentPins(), 'blogArticles', 'favorite')
    contentPins = toggleContentPin(contentPins, 'blogArticles', 'saved')
    useStore.setState({ contentPins })
    render(<BlogCollectionSection {...current} />)
    const section = screen.getByTestId('pinned-section-blogArticles')
    expect(within(section).queryByText('收藏')).not.toBeInTheDocument()
    expect(within(section).queryByText('已保存')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('blog-favorite-card-favorite')).toHaveLength(1)
    expect(screen.getByTestId('pin-blog-read')).toBeInTheDocument()
  })
})

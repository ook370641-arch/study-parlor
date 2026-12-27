import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn(),
    getState: vi.fn(),
    scanLibrary: vi.fn(),
    loadGroups: vi.fn(),
    loadSessions: vi.fn(),
    anthropicDiscover: vi.fn(() => Promise.resolve({ ok: true, lastFetchedAt: null, articles: [] })),
    anthropicImportArticle: vi.fn(),
    readMd: vi.fn().mockResolvedValue({ frontmatter: { title: 'x' }, body: '正文' }),
    readAssetAsDataUrl: vi.fn().mockRejectedValue(new Error('not found')),
    openExternal: vi.fn(),
    annotationsRead: vi.fn().mockResolvedValue([]),
    annotationsWrite: vi.fn().mockResolvedValue(undefined),
    articleAssistantReadGuide: vi.fn().mockResolvedValue({ guide: null }),
    articleAssistantReadSession: vi.fn().mockResolvedValue({ messages: [] }),
    articleAssistantWriteGuide: vi.fn().mockResolvedValue(undefined),
    articleAssistantWriteSession: vi.fn().mockResolvedValue(undefined),
    anthropicCollectionRead: vi.fn().mockResolvedValue({ ok: true, collection: { version: 1, entries: [], dismissed: [], history: [], read: [] } }),
    anthropicCollectionAdd: vi.fn().mockResolvedValue({ ok: true, collection: { version: 1, entries: [], dismissed: [], history: [], read: [] } }),
    anthropicCollectionRemove: vi.fn().mockResolvedValue({ ok: true, collection: { version: 1, entries: [], dismissed: [], history: [], read: [] } }),
    anthropicCollectionMarkRead: vi.fn().mockResolvedValue({ ok: true, collection: { version: 1, entries: [], dismissed: [], history: [], read: [{ sourceUrl: 'old-1', title: 'Old Article', filePath: 'lib/old-1.md', readAt: 'x' }] } }),
    anthropicCollectionRemoveRead: vi.fn().mockResolvedValue({ ok: true, collection: { version: 1, entries: [], dismissed: [], history: [], read: [] } }),
  },
}))

vi.mock('@/lib/paintings', () => ({
  manifest: [],
  pickRandom: vi.fn(() => null),
  formatAttribution: vi.fn(() => ''),
}))

import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'
import { AnthropicBlogPanel } from '@/components/anthropic/AnthropicBlogPanel'

const storeActions = {
  openRecommendView: useStore.getState().openRecommendView,
  selectRecommendBatch: useStore.getState().selectRecommendBatch,
}

function article(url: string, title: string) {
  return { url, title, summary: null, publishedAt: null, imageUrl: null }
}

/** 网络文章标题列表（排除本地置顶的宪法报告条目） */
function webTitles(): (string | null | undefined)[] {
  return screen
    .getAllByTestId('anthropic-article-row')
    .filter((row) => !row.querySelector('[data-testid="anthropic-constitution-pill"]'))
    .map((row) => row.querySelector('[data-testid="anthropic-article-title"]')?.textContent)
}

/** 按来源操作第二列下拉框 */
function chip(key: string): HTMLElement {
  return screen.getByTestId('list-source-select')
}

describe('AnthropicBlogPanel', () => {
  beforeEach(() => {
    cleanup()
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [article('old-1', 'Old Article')],
        loading: false,
        error: null,
      },
      anthropicReaderFilePath: null,
      recommendViewBatch: null,
      recommendViewVersion: 0,
      recommendRunning: false,
      recommendStage: null,
      cancelBlogRecommend: vi.fn(),
      ...storeActions,
      discoverAnthropicArticles: vi.fn().mockResolvedValue({
        ok: true,
        lastFetchedAt: new Date().toISOString(),
        articles: [article('old-1', 'Old Article')],
      }),
      mergeAnthropicArticles: vi.fn(),
      closeAnthropicReader: vi.fn(),
    } as any)
  })

  it('renders BriefingListColumn shell', () => {
    render(<AnthropicBlogPanel theme="academic" />)
    expect(screen.getByTestId('briefing-list-column')).toBeInTheDocument()
  })

  it('第二列统一筛选列表与专辑墙，专辑墙不重复渲染筛选栏', () => {
    render(<AnthropicBlogPanel theme="academic" />)

    expect(screen.queryByTestId('wall-view-all')).not.toBeInTheDocument()
    expect(screen.queryByTestId('wall-source-select')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('list-view-all'))
    expect(screen.getByTestId('blog-wall-card-old-1')).toBeInTheDocument()
    expect(screen.getAllByTestId('anthropic-article-row').length).toBeGreaterThan(0)
    expect(screen.getByTestId('list-view-all')).toHaveAttribute('aria-selected', 'true')

    fireEvent.change(screen.getByTestId('list-source-select'), { target: { value: 'research' } })
    expect(screen.queryByTestId('blog-wall-card-old-1')).not.toBeInTheDocument()
    expect(screen.getByTestId('list-source-select')).toHaveValue('research')
  })

  it('列表文章导入等待期间显示原有橙色脉冲和导入中文案', async () => {
    let finishImport!: (result: { ok: false; code: 'network-error'; message: string }) => void
    vi.mocked(ipc.anthropicImportArticle).mockImplementation(() => new Promise(resolve => {
      finishImport = resolve
    }))
    render(<AnthropicBlogPanel theme="academic" />)

    fireEvent.click(screen.getByTestId('list-view-all'))
    const row = screen.getAllByTestId('anthropic-article-row')
      .find(candidate => !candidate.querySelector('[data-testid="anthropic-constitution-pill"]'))!
    fireEvent.click(row)

    const showedImporting = screen.queryAllByText('导入中…').length > 0
    const animation = row.style.animation
    fireEvent.click(screen.getByTestId('list-view-mine'))
    const savedSection = screen.getByTestId('blog-collection-section')
    const pendingSavedVisible = within(savedSection).queryAllByTestId('anthropic-article-row')
      .some(candidate => candidate.textContent?.includes('Old Article'))
    const pendingWallCard = screen.queryByTestId('blog-wall-card-old-1')
    const wallAnimation = pendingWallCard?.style.animation
    finishImport({ ok: false, code: 'network-error', message: '测试结束' })
    await waitFor(() => expect(screen.queryAllByText('导入中…')).toHaveLength(0))

    expect(showedImporting).toBe(true)
    expect(animation).toBe('borderPulse 1s ease-in-out infinite')
    expect(pendingSavedVisible).toBe(true)
    expect(wallAnimation).toBe('borderPulse 1s ease-in-out infinite')
  })

  it('我的三组同屏，来源筛选同时过滤已保存、已读和收藏', () => {
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [
          { ...article('saved', 'Saved'), section: 'engineering', isSaved: true, filePath: 'saved.md' },
          { ...article('read', 'Read'), section: 'engineering', isSaved: true, filePath: 'read.md' },
          { ...article('favorite', 'Favorite'), section: 'research', isSaved: true, filePath: 'favorite.md' },
        ],
        loading: false,
        error: null,
      },
      blogCollection: {
        version: 1,
        entries: [{ sourceUrl: 'favorite', filePath: 'favorite.md', title: 'Favorite', addedAt: 'x', origin: 'manual' }],
        dismissed: [],
        history: [],
        read: [{ sourceUrl: 'read', filePath: 'read.md', title: 'Read', readAt: 'x' }],
        order: { groups: ['saved', 'read', 'favorite'], saved: ['saved'], read: ['read'], favorite: ['favorite'] },
      },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)

    expect(screen.getByTestId('blog-saved-card-saved')).toBeInTheDocument()
    expect(screen.getByTestId('blog-read-card-read')).toBeInTheDocument()
    expect(screen.getByTestId('blog-favorite-card-favorite')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('list-source-select'), { target: { value: 'research' } })
    expect(screen.queryByTestId('blog-saved-card-saved')).not.toBeInTheDocument()
    expect(screen.queryByTestId('blog-read-card-read')).not.toBeInTheDocument()
    expect(screen.getByTestId('blog-favorite-card-favorite')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('list-view-all'))
    expect(screen.getByTestId('blog-collection-section')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('list-source-select'), { target: { value: 'all' } })
    expect(screen.queryByTestId('blog-collection-section')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('anthropic-article-row').length).toBeGreaterThan(0)
  })

  it('专辑墙分组折叠独立，筛选与第二列同步并复用共享排序 action', () => {
    const reorderBlog = vi.fn()
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [
          { ...article('saved', 'Saved'), section: 'engineering', isSaved: true, filePath: 'saved.md' },
          { ...article('read', 'Read'), section: 'engineering', isSaved: true, filePath: 'read.md' },
          { ...article('favorite', 'Favorite'), section: 'research', isSaved: true, filePath: 'favorite.md' },
        ],
        loading: false,
        error: null,
      },
      blogCollection: {
        version: 1,
        entries: [{ sourceUrl: 'favorite', filePath: 'favorite.md', title: 'Favorite', addedAt: 'x', origin: 'manual' }],
        dismissed: [], history: [],
        read: [{ sourceUrl: 'read', filePath: 'read.md', title: 'Read', readAt: 'x' }],
        order: { groups: ['saved', 'read', 'favorite'], saved: ['saved'], read: ['read'], favorite: ['favorite'] },
      },
      reorderBlog,
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)

    const wall = screen.getByTestId('blog-wall')
    expect(screen.getByTestId('blog-wall-card-saved')).toBeInTheDocument()
    expect(screen.getByTestId('blog-wall-card-read')).toBeInTheDocument()
    expect(screen.getByTestId('blog-wall-card-favorite')).toBeInTheDocument()
    fireEvent.click(within(wall).getByRole('button', { name: '收起已读' }))
    expect(screen.queryByTestId('blog-wall-card-read')).not.toBeInTheDocument()
    expect(screen.getByTestId('blog-read-card-read')).toBeInTheDocument()

    fireEvent.change(screen.getByTestId('list-source-select'), { target: { value: 'research' } })
    expect(screen.queryByTestId('blog-wall-card-saved')).not.toBeInTheDocument()
    expect(screen.getByTestId('blog-wall-card-favorite')).toBeInTheDocument()
    expect(screen.queryByTestId('blog-saved-card-saved')).not.toBeInTheDocument()

    fireEvent.drop(screen.getByTestId('wall-group-header-read'), {
      dataTransfer: { types: ['application/x-blog-group'], getData: () => 'saved' },
    })
    expect(reorderBlog).toHaveBeenCalledWith({ kind: 'group', source: 'saved', target: 'read', placement: 'before' })
  })

  it('renders swap painting button in empty state (anthropic source has no page-level chrome)', () => {
    render(<AnthropicBlogPanel theme="academic" />)
    expect(screen.getByTestId('anthropic-swap-painting-button')).toBeInTheDocument()
  })

  it('toggles collapsed rail and shows thumbnails', () => {
    render(<AnthropicBlogPanel theme="academic" />)
    fireEvent.click(screen.getByTestId('list-view-all'))
    const toggle = screen.getByTestId('briefing-list-column-toggle')
    fireEvent.click(toggle)
    expect(screen.getByTestId('briefing-list-column')).toHaveClass('w-14')
    expect(screen.getAllByTestId('anthropic-list-rail-thumb').length).toBeGreaterThan(0)
  })

  it('文章列表只使用栏容器滚动，不再嵌套第二个滚动区', () => {
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [{ ...article('old-1', 'Old Article') }],
        loading: false, error: null, sectionStatus: {},
      },
      blogCollection: { version: 1, entries: [], dismissed: [], history: [], read: [] },
    } as any)
    const { container } = render(<AnthropicBlogPanel theme="academic" />)
    const list = container.querySelector('[data-testid="anthropic-article-list"]')
    expect(list).not.toBeNull()
    expect(list!.className).toContain('shrink-0')
    expect(list!.className).not.toContain('max-h-')
    expect(list!.className).not.toContain('overflow-y-auto')
  })

  it('我的分组不限制高度，也不显示底部拖曳线', () => {
    render(<AnthropicBlogPanel theme="academic" />)

    expect(screen.getByTestId('blog-list-saved-order')).not.toHaveClass('overflow-y-auto', 'max-h-64')
    expect(screen.queryByTestId('blog-saved-resize')).not.toBeInTheDocument()
  })

  it('博客第二列恢复最初的 320px', () => {
    render(<AnthropicBlogPanel theme="academic" />)

    expect(screen.getByTestId('briefing-list-column')).toHaveClass('w-80')
    expect(screen.getByTestId('briefing-list-column')).not.toHaveClass('w-64')
  })

  it('我的/全部与来源下拉框同排，不显示固定来源标签', () => {
    render(<AnthropicBlogPanel theme="academic" />)

    expect(screen.getByTestId('list-blog-filter-tabs')).toHaveClass('flex', 'items-center')
    expect(screen.getByTestId('list-view-mine').closest('[data-testid="list-view-filter-row"]')).not.toBeNull()
    expect(screen.getByTestId('list-view-filter-row')).toHaveAttribute('role', 'tablist')
    expect(screen.getByTestId('list-source-select')).toHaveValue('all')
    expect(screen.queryByText('来源', { exact: true })).not.toBeInTheDocument()
  })

  it('shows new articles prompt after auto-detect finds new articles', async () => {
    const discover = vi.fn().mockResolvedValue({
      ok: true,
      lastFetchedAt: new Date().toISOString(),
      articles: [article('new-1', 'New Article'), article('old-1', 'Old Article')],
    })
    const merge = vi.fn()
    useStore.setState({ discoverAnthropicArticles: discover, mergeAnthropicArticles: merge } as any)

    render(<AnthropicBlogPanel theme="academic" />)

    await waitFor(() => {
      expect(screen.getByTestId('anthropic-new-articles-prompt')).toBeInTheDocument()
    })
    expect(screen.getByText(/发现 1 篇新文章/)).toBeInTheDocument()
  })

  it('clicking refresh prompt merges new articles', async () => {
    const lastFetchedAt = new Date().toISOString()
    const discover = vi.fn().mockResolvedValue({
      ok: true,
      lastFetchedAt,
      articles: [article('new-1', 'New Article'), article('old-1', 'Old Article')],
    })
    const merge = vi.fn()
    useStore.setState({ discoverAnthropicArticles: discover, mergeAnthropicArticles: merge } as any)

    render(<AnthropicBlogPanel theme="academic" />)
    await waitFor(() => screen.getByTestId('anthropic-new-articles-prompt'))
    fireEvent.click(screen.getByTestId('anthropic-new-articles-prompt'))

    expect(merge).toHaveBeenCalledWith([article('new-1', 'New Article')], lastFetchedAt)
  })

  it('mounts ArticleAssistantPanel at panel root when reader is open', async () => {
    useStore.setState({
      anthropicReaderFilePath: '/lib/Anthropic博客/x.md',
      anthropicReaderBody: '正文',
      anthropicReaderTitle: '标题',
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    // ArticleAssistantPanel effect calls openAssistantSession synchronously via set(),
    // then loadAssistantGuide/loadAssistantSession async; the panel div appears once
    // contextId matches parentPath (set synchronously).
    await waitFor(() => {
      expect(screen.getByTestId('article-assistant-panel')).toBeInTheDocument()
    })
  })

  it('阅读器内嵌图片用于显示，但交给旁注的正文不含 Base64', async () => {
    const rawBody = '正文\n\n![架构图](./assets/architecture.png)'
    const dataUrl = 'data:image/png;base64,VERY_LARGE_IMAGE_PAYLOAD'
    vi.mocked(ipc.readMd).mockResolvedValue({ frontmatter: { title: '图文文章' }, body: rawBody })
    vi.mocked(ipc.readAssetAsDataUrl).mockResolvedValue(dataUrl)
    useStore.setState({
      anthropicReaderFilePath: '/lib/Anthropic博客/image.md',
      anthropicReaderBody: null,
      anthropicReaderTitle: null,
    } as any)

    render(<AnthropicBlogPanel theme="academic" />)

    await waitFor(() => expect(screen.getByRole('img', { name: '架构图' })).toHaveAttribute('src', dataUrl))
    expect(useStore.getState().anthropicReaderBody).toBe(rawBody)
  })

  it('collapsed rail renders ALL filtered articles (no 10-item cap)', () => {
    const articles = Array.from({ length: 15 }, (_, i) => ({
      url: `https://a/${i}`, title: `T${i}`, publishedAt: null, summary: '',
      imageUrl: null, isSaved: false, filePath: null,
    }))
    useStore.setState({
      anthropicBlogCache: { articles, loading: false, error: null, lastFetchedAt: null },
      anthropicReaderFilePath: null, anthropicReaderBody: null, anthropicReaderTitle: null,
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    fireEvent.click(screen.getByTestId('list-view-all'))
    fireEvent.click(screen.getByTestId('briefing-list-column-toggle'))
    // 15 篇网络文章 + 1 个本地置顶的宪法报告条目
    expect(screen.getAllByTestId('anthropic-list-rail-thumb')).toHaveLength(16)
  })

  it('collapsed rail marks saved articles with ember border', () => {
    useStore.setState({
      anthropicBlogCache: {
        articles: [
          { url: 'https://a/1', title: 'saved', publishedAt: null, summary: '', imageUrl: null, isSaved: true, filePath: '/x.md' },
          { url: 'https://a/2', title: 'plain', publishedAt: null, summary: '', imageUrl: null, isSaved: false, filePath: null },
        ],
        loading: false, error: null, lastFetchedAt: null,
      },
      anthropicReaderFilePath: null, anthropicReaderBody: null, anthropicReaderTitle: null,
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    fireEvent.click(screen.getByTestId('list-view-all'))
    fireEvent.click(screen.getByTestId('briefing-list-column-toggle'))
    // 首位永远是宪法报告条目（isSaved 视觉），其后才是文章列表
    const [constitution, saved, plain] = screen.getAllByTestId('anthropic-list-rail-thumb')
    expect(constitution.className).toContain('border-ember')
    expect(saved.className).toContain('border-ember')
    expect(plain.className).not.toContain('border-ember')
  })

  it('does not mount ArticleAssistantPanel when no reader is open', () => {
    useStore.setState({ anthropicReaderFilePath: null, anthropicReaderBody: null, anthropicReaderTitle: null } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    expect(screen.queryByTestId('article-assistant-panel')).not.toBeInTheDocument()
  })

  it('合并时间线按日期倒序渲染，全部视图使用单来源筛选', () => {
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [
          { ...article('e1', 'Eng Old'), section: 'engineering', publishedAt: '2026-07-01T00:00:00.000Z' },
          { ...article('i1', 'Inst New'), section: 'institute', publishedAt: '2026-08-05T00:00:00.000Z' },
          { ...article('r1', 'Res Mid'), section: 'research', publishedAt: '2026-08-01T00:00:00.000Z' },
          { ...article('a1', 'Align Low'), section: 'alignment', publishedAt: '2026-06-01T00:00:00.000Z' },
        ],
        loading: false,
        error: null,
        sectionStatus: {},
      },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    fireEvent.click(screen.getByTestId('list-view-all'))

    expect(webTitles()).toEqual(['Inst New', 'Res Mid', 'Eng Old', 'Align Low'])

    fireEvent.change(chip('research'), { target: { value: 'research' } })
    expect(chip('research')).toHaveValue('research')
    expect(webTitles()).toEqual(['Inst New', 'Res Mid'])

    fireEvent.change(chip('engineering'), { target: { value: 'engineering' } })
    expect(chip('engineering')).toHaveValue('engineering')
    expect(webTitles()).toEqual(['Eng Old'])

    fireEvent.change(screen.getByTestId('list-source-select'), { target: { value: 'all' } })
    expect(webTitles()).toEqual(['Inst New', 'Res Mid', 'Eng Old', 'Align Low'])
  })

  it('栏目失败时显示重试提示', () => {
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [article('e1', 'Eng')],
        loading: false,
        error: null,
        sectionStatus: { research: { fetchedAt: null, error: { code: 'parse-error', message: '解析页面失败' } } },
      },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    const banner = screen.getByTestId('anthropic-section-error')
    expect(banner).toHaveAttribute('data-section', 'research')
    expect(banner.textContent).toContain('Research')
    fireEvent.click(banner)
    expect(useStore.getState().discoverAnthropicArticles).toHaveBeenCalled()
  })

  it('constitution 内置报告只在全部视图的全部来源下显示', () => {
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [
          { ...article('r1', 'Res'), section: 'research' },
          { ...article('e1', 'Eng'), section: 'engineering' },
        ],
        loading: false,
        error: null,
        sectionStatus: {},
      },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    fireEvent.click(screen.getByTestId('list-view-all'))

    expect(screen.getAllByText("Claude's Constitution · 可视化双语读本")).not.toHaveLength(0)

    fireEvent.change(chip('research'), { target: { value: 'research' } })
    expect(screen.queryByText("Claude's Constitution · 可视化双语读本")).not.toBeInTheDocument()

    fireEvent.change(chip('engineering'), { target: { value: 'engineering' } })
    expect(screen.queryByText("Claude's Constitution · 可视化双语读本")).not.toBeInTheDocument()

    fireEvent.change(screen.getByTestId('list-source-select'), { target: { value: 'all' } })
    expect(screen.getAllByText("Claude's Constitution · 可视化双语读本")).not.toHaveLength(0)
  })

  it('我的视图筛选已导入文章，来源选择在切换视图后保留', () => {
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [
          { ...article('s1', 'Saved Eng'), section: 'engineering', isSaved: true, filePath: 'lib/Anthropic博客/2026-08/s1.md' },
          { ...article('u1', 'Unsaved Eng'), section: 'engineering' },
          { ...article('s2', 'Saved Res'), section: 'research', isSaved: true, filePath: 'lib/Anthropic博客/2026-08/s2.md' },
        ],
        loading: false,
        error: null,
        sectionStatus: {},
      },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)

    const mine = screen.getByTestId('list-view-mine')
    const all = screen.getByTestId('list-view-all')
    expect(mine).toHaveAttribute('aria-selected', 'true')
    expect(all).toHaveAttribute('aria-selected', 'false')
    expect(webTitles()).toEqual(['Saved Eng', 'Saved Res'])
    expect(screen.queryByText("Claude's Constitution · 可视化双语读本")).not.toBeInTheDocument()

    fireEvent.change(chip('engineering'), { target: { value: 'engineering' } })
    expect(mine).toHaveAttribute('aria-selected', 'true')
    expect(chip('engineering')).toHaveValue('engineering')
    expect(webTitles()).toEqual(['Saved Eng'])

    fireEvent.click(all)
    expect(all).toHaveAttribute('aria-selected', 'true')
    expect(chip('engineering')).toHaveValue('engineering')
    expect(webTitles()).toEqual(['Saved Eng', 'Unsaved Eng'])

    fireEvent.change(screen.getByTestId('list-source-select'), { target: { value: 'all' } })
    expect(webTitles()).toEqual(['Saved Eng', 'Unsaved Eng', 'Saved Res'])
  })

  it('institute 遗留文章归 research：只选 research 时仍显示', () => {
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [
          { ...article('i1', 'Inst'), section: 'institute' },
          { ...article('e1', 'Eng'), section: 'engineering' },
        ],
        loading: false,
        error: null,
        sectionStatus: {},
      },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    fireEvent.click(screen.getByTestId('list-view-all'))

    expect(screen.getAllByText('Inst')).not.toHaveLength(0)
    fireEvent.change(chip('research'), { target: { value: 'research' } })
    expect(screen.getAllByText('Inst')).not.toHaveLength(0)
    expect(screen.queryByText('Eng')).not.toBeInTheDocument()
  })

  it('imageUrl 为 null 的行渲染占位块不崩（alignment/circuits 无封面）', () => {
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [
          { ...article('c1', 'Circuits'), section: 'alignment' },
          { ...article('p1', 'Product'), section: 'product' },
        ],
        loading: false,
        error: null,
        sectionStatus: {},
      },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    fireEvent.click(screen.getByTestId('list-view-all'))
    // 2 篇网络文章 + 1 个本地置顶宪法条目
    expect(screen.getAllByTestId('anthropic-article-row')).toHaveLength(3)
    expect(screen.getAllByText('无配图')).toHaveLength(2)
  })

  it('publishedAt 存在时也不在第二列展示日期', () => {
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [
          { ...article('e1', 'Eng'), section: 'engineering', publishedAt: '2026-07-01' },
        ],
        loading: false,
        error: null,
        sectionStatus: {},
      },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    fireEvent.click(screen.getByTestId('list-view-all'))
    expect(screen.queryByText('未知日期')).not.toBeInTheDocument()
    expect(screen.queryByText(/7月1日|2026年/)).not.toBeInTheDocument()
  })

  it('AnthropicArticleRow 色签对五源 + institute 遗留值都取到 label/color', () => {
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [
          { ...article('e1', 'Eng'), section: 'engineering' },
          { ...article('i1', 'Inst'), section: 'institute' },
          { ...article('r1', 'Res'), section: 'research' },
          { ...article('a1', 'Align'), section: 'alignment' },
        ],
        loading: false,
        error: null,
        sectionStatus: {},
      },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    fireEvent.click(screen.getByTestId('list-view-all'))
    const tags = screen.getAllByTestId('anthropic-section-tag')
    const labels = tags.map((t) => t.textContent)
    expect(labels).toEqual(expect.arrayContaining(['Engineering', 'Institute', 'Research', 'Alignment']))
    // institute 色签走 LEGACY_SECTION_META
    const instTag = tags.find((t) => t.textContent === 'Institute')!
    expect(instTag).toHaveStyle({ color: '#f0bfa8' })
  })

  it('已保存文章行显示已读按钮，点击调用 markRead', async () => {
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [{ ...article('old-1', 'Old Article'), isSaved: true, filePath: 'lib/old-1.md' }],
        loading: false,
        error: null,
      },
      blogCollection: { version: 1, entries: [], dismissed: [], history: [], read: [] },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    const btn = screen.getByTestId('blog-read-toggle-old-1')
    expect(btn).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(btn)
    const { ipc } = await import('@/lib/ipc')
    await waitFor(() => expect(ipc.anthropicCollectionMarkRead).toHaveBeenCalledWith({ sourceUrl: 'old-1', filePath: 'lib/old-1.md', title: 'Old Article' }))
  })

  it('归档文章从普通视图消失，只在全部来源的已归档类型显示', () => {
    const saved = { ...article('old-1', 'Old Article'), isSaved: true, filePath: 'lib/old-1.md' }
    useStore.setState({
      anthropicBlogCache: { lastFetchedAt: null, articles: [saved], loading: false, error: null, sectionStatus: {} },
      blogCollection: {
        version: 1, entries: [], dismissed: [], history: [], read: [],
        archived: [{ sourceUrl: 'old-1', title: 'Old Article', filePath: 'lib/old-1.md', publishedAt: null, imageUrl: null, archivedAt: 'now' }],
      },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)

    expect(screen.queryByText('Old Article')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('list-view-all'))
    expect(screen.queryByText('Old Article')).not.toBeInTheDocument()
    fireEvent.change(screen.getByTestId('list-source-select'), { target: { value: 'archived' } })
    expect(screen.getByTestId('anthropic-article-title')).toHaveTextContent('Old Article')
    expect(screen.getByTestId('blog-card-restore-old-1')).toBeInTheDocument()
  })

  it('第二列仅在全部的具体来源下显示非空分组，其他文章继续平铺', () => {
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [
          { ...article('saved-1', 'Saved One'), isSaved: true, filePath: 'lib/saved-1.md', section: 'engineering' as const },
          { ...article('other-1', 'Other One'), section: 'engineering' as const },
        ],
        loading: false, error: null, sectionStatus: {},
      },
      blogCollection: { version: 1, entries: [], dismissed: [], history: [], read: [] },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    fireEvent.click(screen.getByTestId('list-view-all'))
    const list = screen.getByTestId('anthropic-article-list')
    expect(within(list).queryByTestId('list-group-header-saved')).not.toBeInTheDocument()

    fireEvent.change(screen.getByTestId('list-source-select'), { target: { value: 'engineering' } })
    expect(within(list).getByTestId('list-group-header-saved')).toBeInTheDocument()
    expect(within(list).queryByTestId('list-group-header-read')).not.toBeInTheDocument()
    expect(within(list).queryByTestId('list-group-header-favorite')).not.toBeInTheDocument()
    expect(within(list).getByText('Other One')).toBeInTheDocument()
  })

  it.each(['mine', 'all'] as const)('%s 模式下已导入行显示删除按钮；点击弹确认框，确认后删除', async (view) => {
    const deleteAnthropicArticle = vi.fn()
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [{ ...article('old-1', 'Old Article'), isSaved: true, filePath: 'lib/old-1.md' }],
        loading: false, error: null, sectionStatus: {},
      },
      blogCollection: { version: 1, entries: [], dismissed: [], history: [], read: [] },
      deleteAnthropicArticle,
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    if (view === 'all') fireEvent.click(screen.getByTestId('list-view-all'))
    fireEvent.click(screen.getByTestId('blog-card-more-old-1'))
    const btn = screen.getByTestId('blog-card-delete-old-1')
    fireEvent.click(btn)
    // 确认弹窗
    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'))
    await waitFor(() => expect(deleteAnthropicArticle).toHaveBeenCalledWith('lib/old-1.md'))
  })

  it('博客列表固定滚动条占位，避免切换视图改变卡片宽度', () => {
    render(<AnthropicBlogPanel theme="academic" />)

    expect(screen.getByTestId('anthropic-article-list').parentElement?.parentElement).toHaveStyle({ scrollbarGutter: 'stable' })
  })

  it('未保存文章行不显示已读按钮', () => {
    render(<AnthropicBlogPanel theme="academic" />)
    expect(screen.queryByTestId('blog-read-toggle-e1')).not.toBeInTheDocument()
  })

  it('recommend 条目点 ★ 走移除（全局真 toggle，promote 已废弃）', async () => {
    const { ipc } = await import('@/lib/ipc')
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [{ ...article('old-1', 'Old Article'), isSaved: true, filePath: 'lib/old-1.md' }],
        loading: false, error: null,
      },
      blogCollection: {
        version: 1, dismissed: [], history: [], read: [],
        entries: [{ sourceUrl: 'old-1', filePath: 'lib/old-1.md', title: 'Old Article', addedAt: 'x', origin: 'recommend' as const, batch: 1 }],
      },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    fireEvent.click(screen.getByTestId('list-view-all'))
    fireEvent.click(screen.getByTestId('blog-card-more-old-1'))
    fireEvent.click(screen.getByTestId('blog-favorite-toggle-old-1'))
    await waitFor(() => expect(ipc.anthropicCollectionRemove).toHaveBeenCalledWith({ sourceUrl: 'old-1' }))
    expect(ipc.anthropicCollectionAdd).not.toHaveBeenCalled()
  })

  it('来自推荐批次的文章行显示批号徽标，点击打开推荐页对应批次', async () => {
    const openRecommendView = vi.fn()
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [{ ...article('old-1', 'Old Article'), isSaved: true, filePath: 'lib/old-1.md' }],
        loading: false, error: null,
      },
      openRecommendView,
      blogCollection: {
        version: 1, entries: [], dismissed: [], read: [],
        history: [{
          batch: 3, generatedAt: 'g', profile: 'p', gaps: [], queries: [], searchUsed: false,
          picks: [{ sourceUrl: 'old-1', title: 'Old Article', filePath: 'lib/old-1.md', reason: 'r', gap: 'g' }],
        }],
      },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    const badge = screen.getByTestId('blog-rec-badge')
    expect(badge).toHaveTextContent('◆3')
    fireEvent.click(badge)
    expect(openRecommendView).toHaveBeenCalledWith(3)
  })

  it('推荐记录嵌入专辑墙而不是替换整面内容', () => {
    useStore.setState({
      recommendViewBatch: 3,
      blogCollection: {
        version: 1, entries: [], dismissed: [], read: [],
        history: [{ batch: 3, generatedAt: 'g', profile: 'p', gaps: [], queries: [], searchUsed: false }],
      },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)

    expect(screen.getByTestId('blog-wall')).toBeInTheDocument()
    expect(screen.getByTestId('wall-group-header-recommendation')).toBeInTheDocument()
    expect(screen.queryByTestId('blog-rec-view')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '展开推荐记录' }))
    expect(screen.getByTestId('blog-rec-view')).toBeInTheDocument()
  })

  it('同一批次收起后仍能经第二列重新展开', () => {
    useStore.setState({
      recommendViewBatch: 3,
      blogCollection: {
        version: 1, entries: [], dismissed: [], read: [],
        history: [{ batch: 3, generatedAt: 'g', profile: 'p', gaps: [], queries: [], searchUsed: false }],
      },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)

    expect(screen.queryByTestId('blog-rec-view')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('wall-group-header-recommendation').querySelector('button')!)
    expect(screen.getByTestId('blog-rec-view')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('wall-group-header-recommendation').querySelector('button')!)
    expect(screen.queryByTestId('blog-rec-view')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('blog-rec-history'))
    expect(screen.getByTestId('blog-rec-view')).toBeInTheDocument()
  })

  it('推荐批次内部切换保留我的来源筛选', () => {
    useStore.setState({
      recommendViewBatch: 3,
      blogCollection: {
        version: 1, entries: [], dismissed: [], read: [],
        history: [
          { batch: 3, generatedAt: 'g3', profile: 'p3', gaps: [], queries: [], searchUsed: false },
          { batch: 2, generatedAt: 'g2', profile: 'p2', gaps: [], queries: [], searchUsed: false },
        ],
      },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    fireEvent.click(screen.getByRole('button', { name: '展开推荐记录' }))

    fireEvent.change(screen.getByTestId('list-source-select'), { target: { value: 'engineering' } })
    fireEvent.click(screen.getByTestId('blog-rec-batch-2'))
    expect(screen.getByTestId('list-source-select')).toHaveValue('engineering')
  })

  it('第二列切到全部后仍固定展示推荐运行阶段并允许取消', () => {
    useStore.setState({ recommendRunning: true, recommendStage: 'search' } as any)
    render(<AnthropicBlogPanel theme="academic" />)

    expect(screen.getByTestId('blog-run-status-list')).toHaveTextContent('搜索前沿博客')
    expect(screen.getByTestId('blog-run-status-list')).toHaveClass('sticky', 'top-0')
    fireEvent.click(screen.getByTestId('list-view-all'))
    expect(screen.getByTestId('blog-run-status-list')).toBeVisible()
    fireEvent.click(screen.getByTestId('blog-run-status-list-cancel'))
    expect(useStore.getState().cancelBlogRecommend).toHaveBeenCalledTimes(1)
  })

  it('不在任何批次 picks 里的文章行不显示批号徽标', () => {
    useStore.setState({
      blogCollection: { version: 1, entries: [], dismissed: [], read: [], history: [] },
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    expect(screen.queryByTestId('blog-rec-badge')).not.toBeInTheDocument()
  })

  it('收藏夹移出 → 确认后：移出收藏 + 删除文章文件', async () => {
    const removeBlogCollection = vi.fn()
    const deleteAnthropicArticle = vi.fn()
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [{ ...article('u-m1', 'Manual'), isSaved: true, filePath: 'lib/m1.md' }],
        loading: false, error: null, sectionStatus: {},
      },
      blogCollection: {
        version: 1, dismissed: [], history: [], read: [],
        entries: [{ sourceUrl: 'u-m1', filePath: 'lib/m1.md', title: '手动一', addedAt: 'b', origin: 'manual' as const }],
      },
      removeBlogCollection, deleteAnthropicArticle,
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    fireEvent.click(screen.getByTestId('blog-card-more-u-m1'))
    fireEvent.click(screen.getByTestId('blog-card-delete-u-m1'))
    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'))
    await waitFor(() => {
      expect(removeBlogCollection).toHaveBeenCalledWith('u-m1')
      expect(deleteAnthropicArticle).toHaveBeenCalledWith('lib/m1.md')
    })
  })

  it('对照模式下点已保存博客：不切换主文或对照文，只提示博客不能加入对照', async () => {
    const selectArticleCompanion = vi.fn()
    const openReader = vi.fn()
    const showToast = vi.fn()
    const setArticleAssistantGuideCollapsed = vi.fn()
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [{ ...article('old-1', 'Old Article'), isSaved: true, filePath: 'lib/old-1.md' }],
        loading: false, error: null, sectionStatus: {},
      },
      anthropicReaderFilePath: 'lib/current.md',
      articlePanelMode: { anthropic: 'companion', scout: 'guide', job: 'guide' },
      articleAssistantGuideCollapsed: false,
      assistantPlacement: 'floating',
      assistantSession: null,
      openAnthropicReader: openReader,
      selectArticleCompanion, showToast, setArticleAssistantGuideCollapsed,
    } as any)
    Object.defineProperty(window, 'innerWidth', { value: 1920, writable: true, configurable: true })
    render(<AnthropicBlogPanel theme="academic" />)
    // 排除本地置顶的宪法报告条目，点网络文章行
    const row = screen.getAllByTestId('anthropic-article-row')
      .find((r) => !r.querySelector('[data-testid="anthropic-constitution-pill"]'))!
    fireEvent.click(row)
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('博客不能加入对照，请从写作或笔记中选择'))
    expect(selectArticleCompanion).not.toHaveBeenCalled()
    expect(openReader).not.toHaveBeenCalled()
    expect(setArticleAssistantGuideCollapsed).not.toHaveBeenCalled()
  })

  it('右栏折叠时残留对照模式不拦截已保存博客切换主文', async () => {
    const openReader = vi.fn()
    const showToast = vi.fn()
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [{ ...article('old-1', 'Old Article'), isSaved: true, filePath: 'lib/old-1.md' }],
        loading: false, error: null, sectionStatus: {},
      },
      anthropicReaderFilePath: 'lib/current.md',
      articlePanelMode: { anthropic: 'companion', book: 'guide' },
      articleAssistantGuideCollapsed: true,
      assistantPlacement: 'floating',
      assistantSession: null,
      openAnthropicReader: openReader,
      showToast,
    } as any)
    Object.defineProperty(window, 'innerWidth', { value: 1920, writable: true, configurable: true })
    render(<AnthropicBlogPanel theme="academic" />)

    const row = screen.getAllByTestId('anthropic-article-row')
      .find((r) => !r.querySelector('[data-testid="anthropic-constitution-pill"]'))!
    fireEvent.click(row)

    await waitFor(() => expect(openReader).toHaveBeenCalledWith('lib/old-1.md'))
    expect(showToast).not.toHaveBeenCalled()
  })

  it('右栏展开但旁读可见时残留对照模式不拦截已保存博客切换主文', async () => {
    const openReader = vi.fn()
    const showToast = vi.fn()
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [{ ...article('old-1', 'Old Article'), isSaved: true, filePath: 'lib/old-1.md' }],
        loading: false, error: null, sectionStatus: {},
      },
      anthropicReaderFilePath: 'lib/current.md',
      anthropicReaderBody: null,
      articlePanelMode: { anthropic: 'companion', book: 'guide' },
      articleAssistantGuideCollapsed: false,
      assistantPlacement: 'sidebar',
      assistantSession: { isOpen: true },
      openAnthropicReader: openReader,
      showToast,
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)

    const row = screen.getAllByTestId('anthropic-article-row')
      .find((r) => !r.querySelector('[data-testid="anthropic-constitution-pill"]'))!
    fireEvent.click(row)

    await waitFor(() => expect(openReader).toHaveBeenCalledWith('lib/old-1.md'))
    expect(showToast).not.toHaveBeenCalled()
  })

  it('对照模式下从专辑墙打开首篇文章：仍进入主阅读器', async () => {
    const openReader = vi.fn()
    const selectArticleCompanion = vi.fn()
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [{ ...article('old-1', 'Old Article'), isSaved: true, filePath: 'lib/old-1.md' }],
        loading: false, error: null, sectionStatus: {},
      },
      anthropicReaderFilePath: null,
      lastAnthropicReaderFile: null,
      articlePanelMode: { anthropic: 'companion', book: 'guide' },
      openAnthropicReader: openReader,
      selectArticleCompanion,
    } as any)
    render(<AnthropicBlogPanel theme="academic" />)
    fireEvent.click(screen.getByTestId('blog-wall-card-old-1'))
    await waitFor(() => expect(openReader).toHaveBeenCalledWith('lib/old-1.md'))
    expect(selectArticleCompanion).not.toHaveBeenCalled()
  })
})

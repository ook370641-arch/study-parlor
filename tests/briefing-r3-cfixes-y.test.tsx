import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AnthropicArticleMeta, BlogMineGroup, BlogOrder } from '@shared/index'
import { createEmptyContentPins } from '@/lib/content-pins'

const mockIpc = vi.hoisted(() => ({
  patchState: vi.fn().mockResolvedValue(undefined),
  readSessionFile: vi.fn(),
  anthropicDiscover: vi.fn().mockResolvedValue({ ok: true, lastFetchedAt: null, articles: [] }),
  readMd: vi.fn().mockResolvedValue({ frontmatter: { title: 'x' }, body: '正文' }),
  readAssetAsDataUrl: vi.fn().mockRejectedValue(new Error('not found')),
  annotationsRead: vi.fn().mockResolvedValue([]),
  annotationsWrite: vi.fn().mockResolvedValue(undefined),
  anthropicCollectionRead: vi.fn().mockResolvedValue({ ok: true, collection: { version: 1, entries: [], dismissed: [], history: [], read: [] } }),
}))
vi.mock('@/lib/ipc', () => ({ ipc: mockIpc }))
vi.mock('@/lib/paintings', () => ({
  manifest: [],
  pickRandom: vi.fn(() => null),
  formatAttribution: vi.fn(() => ''),
}))

import { useStore } from '@/store'
import { BlogWall } from '@/components/anthropic/BlogWall'
import { AnthropicBlogPanel } from '@/components/anthropic/AnthropicBlogPanel'
import { StudySourcePanel } from '@/components/study/StudySourcePanel'
import { SessionFileContent, stripLeadingReportMetaHeading } from '@/components/study/SessionFileContent'
import { StrategyToggle } from '@/components/StrategyToggle'
import { ChatWindow } from '@/components/article-assistant/ChatWindow'

const reportMarkdown = [
  '---',
  'title: Harness 分析框架',
  'type: progress',
  '---',
  '',
  '# Harness 分析框架',
  '',
  '## 第 3 次学习',
  '',
  '这是报告正文第一段，不能丢。',
  '',
  '## 要点',
  '',
  '要点细节保留。',
].join('\n')

const article: AnthropicArticleMeta = {
  url: 'a1', title: 'A1', summary: null, publishedAt: '2026-11-05', imageUrl: null, section: 'engineering',
}

function wallProps(overrides: Record<string, unknown> = {}) {
  const readArticle = { ...article, url: 'r1', publishedAt: '2026-11-06' }
  const favArticle = { ...article, url: 'f1', publishedAt: '2026-11-07' }
  const groups = { saved: [article], read: [readArticle], favorite: [favArticle] }
  return {
    articles: [article, readArticle, favArticle],
    loading: false,
    filter: { view: 'mine', source: 'all' } as const,
    sortBy: 'newest' as const,
    groups,
    order: {
      groups: ['saved', 'read', 'favorite'],
      saved: ['a1'], read: ['r1'], favorite: ['f1'],
    } as BlogOrder,
    collapsedGroups: { saved: false, read: false, favorite: false } as Record<BlogMineGroup, boolean>,
    onToggleGroup: vi.fn(),
    onReorder: vi.fn(),
    onFilterChange: vi.fn(),
    onSortByChange: vi.fn(),
    onOpenArticle: vi.fn(),
    onClearFilters: vi.fn(),
    ...overrides,
  }
}

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  mockIpc.readSessionFile.mockResolvedValue({ content: reportMarkdown, mimeType: 'text/markdown' })
  useStore.setState({
    briefingTheme: 'academic',
    inspirationStrategy: 'v2',
    contentPins: createEmptyContentPins(),
    blogCollection: { version: 1, entries: [], dismissed: [], history: [], read: [] },
    recommendRunning: false,
    recommendStage: null,
    recommendViewBatch: null,
    recommendViewVersion: 0,
    groups: [],
    library: [],
    pendingArchives: [],
    unsavedSessions: [],
    studyListCollapsed: false,
    studySearchQuery: '',
    demoNotesHidden: [],
    assistantPlacement: 'sidebar',
    assistantThinkingEffort: 'off',
    briefingFontSize: 'base',
    assistantFloatingFrame: { width: 340, height: 260 },
    assistantSession: {
      contextId: 'ctx', contextType: 'anthropic-article', articleTitle: 't', articleContent: 'c',
      guide: null, guideLoading: false, guideProgress: null, guideError: null,
      messages: [], streaming: false, abortId: 'a1', searchLoading: false, searchError: null, chatError: null,
      retryContext: null, pendingSelection: undefined, isOpen: true, activeChunkIndex: null,
    } as never,
  })
})

afterEach(() => cleanup())

describe('C10 report leading meta heading strip', () => {
  it('removes leading H1 and adjacent session H2 but preserves body and later headings', () => {
    const stripped = stripLeadingReportMetaHeading('  \n# Harness 分析框架\n\n## 第 3 次学习\n\n正文A\n\n## 要点\n\nB')
    expect(stripped).toBe('正文A\n\n## 要点\n\nB')
    expect(stripLeadingReportMetaHeading('## 第 3 次学习\n\n正文B')).toBe('## 第 3 次学习\n\n正文B')
    expect(stripLeadingReportMetaHeading('# 标题\n\n## 要点\n\n正文C')).toBe('## 要点\n\n正文C')
    const withFm = stripLeadingReportMetaHeading(reportMarkdown)
    expect(withFm).toContain('type: progress')
    expect(withFm).not.toContain('# Harness 分析框架')
    expect(withFm).not.toContain('第 3 次学习')
    expect(withFm.startsWith('---')).toBe(true)
  })

  it('SessionFileContent strips leading meta headings only when hideHeader is true', async () => {
    const { unmount } = render(<SessionFileContent dirName="memory" sessionNumber={3} fileName="学习报告.md" title="Harness 分析框架" hideHeader />)
    await screen.findByText('这是报告正文第一段，不能丢。')
    expect(screen.queryByText('Harness 分析框架')).toBeNull()
    expect(screen.queryByText('第 3 次学习')).toBeNull()
    expect(screen.getByText('要点')).toBeInTheDocument()
    unmount()

    render(<SessionFileContent dirName="memory" sessionNumber={3} fileName="学习报告.md" title="Harness 分析框架" />)
    await waitFor(() => expect(document.querySelector('.md-body h1')?.textContent).toBe('Harness 分析框架'))
    expect(document.querySelector('.md-body h2')?.textContent).toBe('第 3 次学习')
  })
})

describe('C4/C5 blog wall scrim, grid width and empty group compaction', () => {
  it('uses dark bottom-weighted scrim, minWidth 210 grid and nowrap date span', () => {
    render(<BlogWall {...wallProps()} />)
    const card = within(screen.getByTestId('blog-wall-saved-order')).getByTestId('blog-wall-card-a1')
    const scrim = Array.from(card.querySelectorAll('div')).find(el => el.style.background.includes('linear-gradient(180deg'))
    expect(scrim).toBeTruthy()
    expect(scrim!.style.background).toContain('66%')
    expect(scrim!.style.background).toContain('100%)')
    expect(screen.getByTestId('blog-wall-saved-order').style.gridTemplateColumns).toContain('minmax(210px, 1fr)')
    const dateSpan = card.querySelector('.whitespace-nowrap')
    expect(dateSpan?.textContent).toBe('2026-11-05')
  })

  it('empty group renders header without redundant 暂无文章 body', () => {
    render(<BlogWall {...wallProps({ groups: { saved: [], read: [article], favorite: [article] } })} />)
    expect(screen.getByTestId('wall-group-header-saved')).toBeInTheDocument()
    expect(screen.getByTestId('wall-group-content-saved').childElementCount).toBe(0)
    expect(screen.queryByText('暂无文章')).toBeNull()
    expect(screen.getByTestId('blog-wall-read-order')).toBeInTheDocument()
  })
})

describe('C8 keyboard focus outline preserved', () => {
  it('blog search input and source select do not have outline-none', () => {
    useStore.setState({
      anthropicBlogCache: { lastFetchedAt: null, articles: [], loading: false, error: null },
      anthropicReaderFilePath: null,
      discoverAnthropicArticles: vi.fn().mockResolvedValue({ ok: true, articles: [] }),
    } as never)
    render(<AnthropicBlogPanel theme="academic" />)
    expect(screen.getByLabelText('搜索博客文章')).not.toHaveClass('outline-none')
    expect(screen.getByTestId('list-source-select')).not.toHaveClass('outline-none')
  })
})

describe('C11 study search placeholder uses Tailwind classes without style block', () => {
  it('uses placeholder:text-parchment/65 and no custom placeholder style tag', () => {
    const { container } = render(<StudySourcePanel />)
    const input = screen.getByTestId('study-topic-search')
    expect(input.className).toContain('placeholder:text-parchment/65')
    expect(input.className).toContain('placeholder:opacity-100')
    expect(input.className).toContain('text-parchment')
    expect(input.className).not.toContain('outline-none')
    expect(container.querySelector('style')).toBeNull()
  })
})

describe('C13 StrategyToggle warm Chinese label', () => {
  it('hides version code in visible text and uses warm token color', () => {
    render(<StrategyToggle />)
    const button = screen.getByRole('button', { name: /知识树分支/ })
    expect(button.textContent).toBe('知识树分支')
    expect(button.textContent).not.toMatch(/v[123]/)
    expect(button).toHaveClass('text-parchment/90')
    expect(button.style.color).not.toContain('124, 156, 181')
    expect(button.getAttribute('title')).toContain('v2')
  })
})

describe('C14 ChatWindow composer two rows and bounded quote bubble', () => {
  it('places tool toggles above input row and clamps pending selection height', () => {
    useStore.setState({
      assistantSession: { ...useStore.getState().assistantSession!, pendingSelection: '引用的长文本'.repeat(50) } as never,
    })
    render(<ChatWindow />)
    const input = screen.getByTestId('article-assistant-input')
    const thinking = screen.getByTestId('article-assistant-thinking-btn')
    const composer = screen.getByTestId('article-assistant-composer')
    expect(input.parentElement).not.toContainElement(thinking)
    expect(thinking.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(input.parentElement).toContainElement(screen.getByTestId('article-assistant-send-btn'))
    expect(composer).toHaveClass('pb-16')
    expect(input).toHaveClass('h-10', 'flex-1', 'min-w-0')
    expect(input.style.fontSize).toBe('15px')
    const quote = screen.getByTestId('pending-selection')
    expect(quote).toHaveClass('max-h-24', 'overflow-y-auto')
    expect(quote).toHaveAttribute('title', '引用的长文本'.repeat(50))
  })
})

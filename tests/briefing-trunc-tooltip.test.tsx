import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import type { AnthropicArticleMeta, NoteEntry, TopicMeta, WritingTreeNode } from '@shared/index'
import { createEmptyContentPins } from '@/lib/content-pins'
import { useStore } from '@/store'

const mockIpc = vi.hoisted(() => ({
  patchState: vi.fn().mockResolvedValue(undefined),
  booksChapters: vi.fn().mockResolvedValue([]),
  llmGroupInspiration: vi.fn().mockResolvedValue({ topic: 'fallback', hook: 'fallback' }),
  readMd: vi.fn().mockResolvedValue({ frontmatter: {}, body: '正文' }),
}))

vi.mock('@/lib/ipc', () => ({ ipc: mockIpc }))
vi.mock('@/components/writing/WritingEditor', () => ({
  WritingEditor: () => <div data-testid="mock-writing-editor" />,
}))
vi.mock('@/components/briefing/PaintingPlate', () => ({ PaintingPlate: () => null }))
vi.mock('@/components/study/SessionFileContent', () => ({
  SessionFileContent: () => <div data-testid="mock-session-file" />,
}))

import { AlbumCard } from '@/components/album-wall/AlbumCard'
import { BlogWall } from '@/components/anthropic/BlogWall'
import { AnthropicArticleRow } from '@/components/anthropic/AnthropicArticleRow'
import { BlogCollectionSection } from '@/components/anthropic/BlogCollectionSection'
import { BookListColumn } from '@/components/books/BookListColumn'
import { StudySourcePanel } from '@/components/study/StudySourcePanel'
import { StudyTopicBoard } from '@/components/study/StudyTopicBoard'
import { StudyTopicRow } from '@/components/study/StudyTopicRow'
import { NoteRow } from '@/components/notes/NoteRow'
import { NotesWall } from '@/components/notes/NotesWall'
import { NoteBoard } from '@/components/notes/NoteBoard'
import { WritingWall } from '@/components/writing/WritingWall'
import { ReadonlyPreview } from '@/components/writing/ReadonlyPreview'
import { HtmlPreview } from '@/components/writing/HtmlPreview'
import { CompanionBoard } from '@/components/writing/CompanionBoard'
import { ArticleRow } from '@/components/article/ArticleRow'
import { GroupRecCard } from '@/components/GroupRecCard'
import { ArticleCompanionBoard } from '@/components/article-assistant/ArticleCompanionBoard'

const LONG_BLOG_TITLE = 'Scaling Managed Agents: Decoupling the Control Plane from the Execution Plane in Production Multi-Agent Systems'
const LONG_CN_TITLE = '关于大规模语言模型在复杂多智能体协作系统中的控制面与执行面解耦架构研究：一次很长的中文标题'

beforeEach(() => {
  cleanup()
  useStore.setState({
    briefingTheme: 'academic',
    briefingFontSize: 'base',
    writingUIFontSize: 'base',
    contentPins: createEmptyContentPins(),
    notesList: [],
    notesCategory: 'all',
    notesSortBy: 'time',
    unsavedSessions: [],
    pendingArchives: [],
    groupInspirations: {},
    aiNoteGenerations: {},
  } as any)
})

describe('夜航简报截断文本 hover tooltip', () => {
  it('截图场景：博客封面卡片标题（AlbumCard 截断标题与整卡悬停目标）带完整原文 title', () => {
    const article: AnthropicArticleMeta = {
      url: 'scaling-agents',
      title: LONG_BLOG_TITLE,
      summary: null,
      publishedAt: '2026-12-01',
      imageUrl: null,
      isSaved: false,
    }
    useStore.setState({
      blogCollection: { version: 1, entries: [], dismissed: [], history: [], read: [] },
      recommendRunning: false,
      recommendStage: null,
      recommendViewBatch: null,
      recommendViewVersion: 0,
    } as any)
    render(
      <BlogWall
        articles={[article]}
        loading={false}
        filter={{ view: 'all', source: 'all' }}
        sortBy="newest"
        groups={{ saved: [], read: [], favorite: [] }}
        order={{ groups: ['saved', 'read', 'favorite'], saved: [], read: [], favorite: [] } as any}
        collapsedGroups={{ saved: false, read: false, favorite: false }}
        onToggleGroup={vi.fn()}
        onReorder={vi.fn()}
        onFilterChange={vi.fn()}
        onSortByChange={vi.fn()}
        onOpenArticle={vi.fn()}
        onClearFilters={vi.fn()}
      />,
    )
    const card = screen.getByTestId('blog-wall-card-scaling-agents')
    const hitButton = within(card).getByRole('button', { name: LONG_BLOG_TITLE })
    expect(hitButton.getAttribute('title')).toBe(LONG_BLOG_TITLE)
    const titleText = within(card).getByText(LONG_BLOG_TITLE)
    expect(titleText.textContent).toBe(LONG_BLOG_TITLE)
    expect(titleText.getAttribute('title')).toBe(LONG_BLOG_TITLE)
  })

  it('AlbumCard 与笔记墙封面卡片：多行截断标题完整值保留且挂 title', () => {
    const { rerender } = render(
      <AlbumCard testId="album-x" title={LONG_CN_TITLE} titleClassName="line-clamp-2" onOpen={vi.fn()} />,
    )
    expect(screen.getByTestId('album-x').querySelector('.line-clamp-2')?.getAttribute('title')).toBe(LONG_CN_TITLE)

    const note: NoteEntry = {
      path: 'notes/long.md',
      meta: { title: LONG_CN_TITLE, url: 'https://x.com/long', source: 'web', rating: 0, summary: '', highlight: '', collected_at: '2026-12-01' },
    }
    useStore.setState({ notesList: [note], writingFile: null, selectWritingFile: vi.fn() } as any)
    rerender(<NotesWall showFilters={false} />)
    const wallCard = screen.getByTestId('wall-album-long')
    expect(within(wallCard).getByRole('button', { name: LONG_CN_TITLE }).getAttribute('title')).toBe(LONG_CN_TITLE)
    expect(within(wallCard).getByText(LONG_CN_TITLE).getAttribute('title')).toBe(LONG_CN_TITLE)
  })

  it('博客列表行标题与收藏/已读卡片标题：line-clamp-2 元素带完整 title', () => {
    render(<AnthropicArticleRow article={{ url: 'u1', title: LONG_BLOG_TITLE, summary: null, publishedAt: '2026-12-01', imageUrl: null, isSaved: false }} theme="academic" />)
    const h3 = screen.getByTestId('anthropic-article-title')
    expect(h3.className).toContain('line-clamp-2')
    expect(h3.getAttribute('title')).toBe(LONG_BLOG_TITLE)
    expect(h3.textContent).toContain(LONG_BLOG_TITLE)
    cleanup()

    useStore.setState({
      blogCollection: {
        version: 1,
        entries: [{ sourceUrl: 'fav-1', filePath: 'fav.md', title: LONG_BLOG_TITLE, addedAt: '2026-12-01', origin: 'recommend' }],
        dismissed: [],
        history: [{ batch: 3, generatedAt: '2026-12-01', focus: LONG_CN_TITLE, profile: '', gaps: [], queries: [], picks: [], searchUsed: false }],
        read: [{ sourceUrl: 'read-1', filePath: 'read.md', title: LONG_BLOG_TITLE, readAt: '2026-12-02' }],
        order: { groups: ['saved', 'read', 'favorite'], saved: [], read: [], favorite: ['fav-1'] },
      },
      toggleBlogCollection: vi.fn(),
      toggleBlogRead: vi.fn(),
      removeBlogCollection: vi.fn(),
      removeBlogRead: vi.fn(),
      openAnthropicReader: vi.fn(),
      openRecommendView: vi.fn(),
      showToast: vi.fn(),
    } as any)
    const readArticle: AnthropicArticleMeta = { url: 'read-1', title: LONG_BLOG_TITLE, summary: null, publishedAt: '2026-12-01', imageUrl: null, isSaved: true, filePath: 'read.md' }
    const favArticle: AnthropicArticleMeta = { ...readArticle, url: 'fav-1', title: LONG_BLOG_TITLE, filePath: 'fav.md' }
    const groups = { saved: [], read: [readArticle], favorite: [favArticle] }
    const order = { groups: ['saved', 'read', 'favorite'], saved: [], read: ['read-1'], favorite: ['fav-1'] }
    const { container } = render(
      <BlogCollectionSection
        theme="academic"
        groups={groups}
        order={order}
        collapsedGroups={{ saved: false, read: false, favorite: false }}
        onToggleGroup={vi.fn()}
        onReorder={vi.fn()}
        onOpenArticle={vi.fn()}
        onRequestDelete={vi.fn()}
      />,
    )
    const titleSpans = Array.from(container.querySelectorAll('span.line-clamp-2[title]'))
    const blogTitleSpans = titleSpans.filter(el => el.getAttribute('title') === LONG_BLOG_TITLE)
    expect(blogTitleSpans.length).toBeGreaterThanOrEqual(2)
    const recSpan = screen.getByTestId('blog-rec-history').querySelector('span.truncate')
    expect(recSpan?.getAttribute('title')).toContain(LONG_CN_TITLE)
  })

  it('书籍列表：书名截断节点自身挂完整 title（不被外层长按拖拽 title 抢占），章节 title 保留', async () => {
    mockIpc.booksChapters.mockResolvedValue([{ title: '第一章 很长的章节标题', chapterFile: 'ch1.md', chapterIndex: 1, pageRange: [1, 5] }])
    useStore.setState({
      booksList: [{ dir: 'book-long', title: LONG_CN_TITLE, importedAt: '2026-12-01', hasToc: true, chapterCount: 1, parserVersion: 3 }],
      booksLoading: false,
      booksImporting: false,
      booksReparsing: false,
      activeBookDir: 'book-long',
      activeBookToc: [{ title: '第一章 很长的章节标题', chapterFile: 'ch1.md', chapterIndex: 1, pageRange: [1, 5] }],
      activeChapter: null,
      booksLastChapter: null,
      booksOrder: [],
      selectBook: vi.fn(),
      selectChapter: vi.fn(),
      reorderBook: vi.fn(),
      generateBookGuide: vi.fn(),
    } as any)
    render(<BookListColumn theme="academic" />)
    const titleEl = screen.getByTestId('book-card-title-0')
    expect(titleEl.className).toContain('line-clamp-2')
    expect(titleEl.getAttribute('title')).toBe(LONG_CN_TITLE)
    expect(titleEl.textContent).toContain(LONG_CN_TITLE)
    const chapterRow = await screen.findByTestId('chapter-row-0')
    expect(chapterRow.getAttribute('title')).toBe('第一章 很长的章节标题')
  })

  it('学习来源列表、主题行、主题阅读标题与推荐卡：截断文本带完整 title', () => {
    const topic: TopicMeta = {
      dirName: 'long-topic',
      title: LONG_CN_TITLE,
      sessionCount: 1,
      sessions: [{ sessionNumber: 1, date: '2026-12-01', hasReport: true, hasTranscript: false, hasReview: false, hasFable: false, fableCount: 0, hasDiagram: false }],
      last_studied: '2026-12-01',
      last_studied_days: 0,
      groupId: 'default',
    } as TopicMeta
    useStore.setState({
      groups: [{ id: 'default', name: '默认', color: '#d97757' }],
      library: [topic],
      activeGroupId: 'default',
      studySelectedDirName: null,
      studySearchQuery: '',
      treeExpandedGroups: { default: true },
      unsavedSessions: [{ id: 'u-1', topic: LONG_CN_TITLE }],
      currentPage: 'briefing',
      demoNotesHidden: [],
    } as any)
    render(<StudySourcePanel />)
    expect(screen.getByTestId('study-topic-row-long-topic').getAttribute('title')).toBe(LONG_CN_TITLE)
    expect(screen.getByTestId('unsaved-session-title').getAttribute('title')).toBe(LONG_CN_TITLE)
    cleanup()

    useStore.setState({ studySelectedDirName: 'long-topic', studySelectedSessionNumber: null, studyTopicTab: 'report', studyDiagramTasks: {}, studyFableTasks: {}, studyArtifactVersions: {} } as any)
    render(<StudyTopicBoard />)
    expect(screen.getByTestId('session-viewer-title').getAttribute('title')).toBe(LONG_CN_TITLE)
    cleanup()

    render(<StudyTopicRow topic={topic} group={{ id: 'default', name: '默认', color: '#d97757' } as any} />)
    expect(screen.getByTestId('topic-toggle-button').querySelector('span.truncate')?.getAttribute('title')).toBe(LONG_CN_TITLE)
    cleanup()

    useStore.setState({ groupInspirations: { default: { topic: LONG_CN_TITLE, hook: LONG_BLOG_TITLE } } } as any)
    render(<GroupRecCard group={{ id: 'default', name: '默认', color: '#d97757' } as any} topics={[]} onClickTopic={vi.fn()} />)
    expect(screen.getByTestId('group-rec-title').getAttribute('title')).toBe(LONG_CN_TITLE)
    expect(screen.getByTestId('group-rec-hook').getAttribute('title')).toBe(LONG_BLOG_TITLE)
  })

  it('笔记行、笔记面包屑、文章摘要行：截断文本带完整 title', () => {
    const entry: NoteEntry = {
      path: 'notes/a.md',
      meta: { title: LONG_CN_TITLE, url: 'https://x.com/a', source: 'web', rating: 4, summary: '', highlight: '', collected_at: '2026-12-01' },
    }
    useStore.setState({ writingFile: { path: entry.path, body: '正文', kind: 'md', dirty: false, saving: 'idle' }, notesList: [entry] } as any)
    render(<NoteRow entry={entry} onOpen={vi.fn()} />)
    expect(screen.getByText(LONG_CN_TITLE).getAttribute('title')).toBe(LONG_CN_TITLE)
    cleanup()

    render(<NoteBoard />)
    expect(screen.getByText(`笔记 / ${LONG_CN_TITLE}`).getAttribute('title')).toContain(LONG_CN_TITLE)
    cleanup()

    render(<ArticleRow title="普通未截断标题" summary={LONG_BLOG_TITLE} dateText="2026-12-01" onOpen={vi.fn()} />)
    const summaryEl = screen.getByText(LONG_BLOG_TITLE)
    expect(summaryEl.className).toContain('line-clamp-2')
    expect(summaryEl.getAttribute('title')).toBe(LONG_BLOG_TITLE)
  })

  it('写作墙、预览顶栏与对照栏：截断文件名/标题带完整 title', () => {
    const tree: WritingTreeNode[] = [{ kind: 'file', name: '很长的写作标题.md', path: 'writing/很长的写作标题.md', wordCount: 10, mtimeMs: 1 }]
    useStore.setState({
      writingTree: { writing: tree, repository: [] },
      writingOrder: {},
      selectWritingFile: vi.fn(),
      loadWritingTree: vi.fn(),
      showToast: vi.fn(),
    } as any)
    render(<WritingWall root="writing" />)
    expect(screen.getByTestId('writing-wall-open-writing/很长的写作标题.md').querySelector('span.truncate')?.getAttribute('title')).toBe('很长的写作标题')
    cleanup()

    render(<ReadonlyPreview file={{ path: `repository/${LONG_CN_TITLE}.pdf`, body: '', kind: 'pdf' }} />)
    expect(screen.getByTestId('writing-preview-filename').getAttribute('title')).toBe(`${LONG_CN_TITLE}.pdf`)
    cleanup()

    render(<HtmlPreview file={{ path: `writing/${LONG_CN_TITLE}.html`, body: '' }} />)
    expect(screen.getByTestId('writing-preview-filename').getAttribute('title')).toBe(`${LONG_CN_TITLE}.html`)
    cleanup()

    useStore.setState({ companionFile: { path: `writing/${LONG_CN_TITLE}.md`, body: '', kind: 'md', dirty: false, saving: 'idle' } } as any)
    render(<CompanionBoard />)
    const companionSpan = screen.getByTestId('companion-filename')
    expect(companionSpan.getAttribute('title')).toBe(companionSpan.textContent)
    expect(companionSpan.textContent).toBe(LONG_CN_TITLE)
    cleanup()

    useStore.setState({
      articleCompanion: { filePath: `notes/${LONG_CN_TITLE}.md`, key: 'k1', kind: 'md', body: '', dirty: false, saving: 'idle' },
      notesList: [],
      anthropicBlogCache: { articles: [], articleMetaCache: {} },
      booksList: [],
      activeBookDir: null,
    } as any)
    render(<ArticleCompanionBoard />)
    expect(screen.getByText(`${LONG_CN_TITLE}.md`).getAttribute('title')).toBe(`${LONG_CN_TITLE}.md`)
  })
})

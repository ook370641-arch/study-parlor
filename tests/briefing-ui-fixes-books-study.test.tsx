import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TopicMeta } from '@shared/index'

const ipcMock = vi.hoisted(() => ({
  booksChapters: vi.fn().mockResolvedValue([]),
  patchState: vi.fn().mockResolvedValue(undefined),
  readSessionFile: vi.fn().mockResolvedValue({ content: '正文', mimeType: 'text/markdown' }),
}))

const navigationMock = vi.hoisted(() => ({
  openStudyTopicFromTree: vi.fn(),
  withSessionReplaced: (fn: () => Promise<unknown> | unknown) => fn(),
  withStudySaved: (fn: () => Promise<unknown> | unknown) => fn(),
}))

const sessionFileProps = vi.hoisted(() => vi.fn())

vi.mock('@/lib/ipc', () => ({ ipc: ipcMock }))
vi.mock('@/lib/study-navigation', () => navigationMock)
vi.mock('@/components/Tooltip', () => ({ Tooltip: ({ children }: { children: React.ReactNode }) => children }))
vi.mock('@/components/Quote', () => ({ Quote: () => null }))
vi.mock('@/components/StudyControlsGroup', () => ({ StudyControlsGroup: () => <div /> }))
vi.mock('@/components/WildCardRecCard', () => ({ WildCardRecCard: () => <div data-testid="wild-card" /> }))
vi.mock('@/components/GroupRecCard', () => ({ GroupRecCard: () => null }))
vi.mock('@/components/ReviewFlash', () => ({ ReviewFlash: () => null }))
vi.mock('@/components/briefing/BriefingReaderControls', () => ({ BriefingReaderControls: () => <div data-testid="briefing-reader-controls" /> }))
vi.mock('@/components/briefing/PaintingPlate', () => ({ PaintingPlate: () => null }))
vi.mock('@/components/article-assistant/ArticleAssistantPanel', () => ({ ArticleAssistantPanel: () => null }))
vi.mock('@/components/article-assistant/ArticleAnnotations', () => ({ ArticleAnnotations: () => null }))
vi.mock('@/components/article-assistant/AnnotationListButton', () => ({ AnnotationListButton: () => null }))
vi.mock('@/components/article-assistant/CompanionWritingPicker', () => ({ CompanionWritingPicker: () => null }))
vi.mock('@/components/md/MarkdownRenderer', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <div className="md-body">{content}</div>,
}))
vi.mock('@/components/demo/DemoNotePopover', () => ({
  DemoInfoButton: ({ label, onClick, testId }: { label: string; onClick: () => void; testId: string }) => (
    <button type="button" aria-label={label} data-testid={testId} onClick={onClick}>i</button>
  ),
  DemoNotePopover: ({ noteId }: { noteId: string | null }) => noteId ? <div data-testid="demo-note-popover" data-note-id={noteId} /> : null,
}))
vi.mock('@/components/study/SessionFileContent', () => ({
  SessionFileContent: (props: { fileName: string; hideHeader?: boolean }) => {
    sessionFileProps(props)
    return <div data-testid="session-file-mock">{props.fileName}</div>
  },
}))

import { BookListColumn, formatChapterLabel } from '@/components/books/BookListColumn'
import { BookPanel } from '@/components/books/BookPanel'
import { BookReader } from '@/components/books/BookReader'
import { StudySourcePanel } from '@/components/study/StudySourcePanel'
import { StudyTopicRow } from '@/components/study/StudyTopicRow'
import { StudyWall } from '@/components/study/StudyWall'
import { StudyTopicBoard } from '@/components/study/StudyTopicBoard'
import { useStore } from '@/store'
import { createEmptyContentPins } from '@/lib/content-pins'

const bookA = {
  dir: 'book-a', title: 'Book A', importedAt: '2026-12-01T00:00:00.000Z', hasToc: true, chapterCount: 2, parserVersion: 6,
}

const sessionBase = {
  date: '2026-12-20', hasReport: true, hasTranscript: true, hasReview: false, hasFable: false, fableCount: 0,
  hasDiagram: false, reportFile: '学习报告.md', transcriptFile: '对话记录.md',
}

const topicFixture: TopicMeta = {
  dirName: 'topic-a',
  title: 'Harness 分析框架',
  sessionCount: 2,
  last_studied: '2026-12-20',
  last_studied_days: 2,
  groupId: 'default',
  sessions: [
    { ...sessionBase, sessionNumber: 1, hasReview: true, reviewFile: '复习记录.md', hasFable: true, fableFile: '寓言.md' },
    { ...sessionBase, sessionNumber: 2 },
  ],
}

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  Element.prototype.scrollIntoView = vi.fn()
  ipcMock.booksChapters.mockResolvedValue([])
  useStore.setState({
    briefingTheme: 'academic',
    briefingFontSize: 'base',
    studyFontSize: 'lg',
    booksList: [bookA],
    booksOrder: [],
    booksLoading: false,
    booksImporting: false,
    booksReparsing: false,
    activeBookDir: 'book-a',
    activeBookToc: [
      { title: '1. The Pmarca Guide to Personal Productivity', chapterFile: 'chapters/01.md', chapterIndex: 1, pageRange: [1, 5] },
      { title: '2. Another Distinctive Ending Section', chapterFile: 'chapters/02.md', chapterIndex: 2, pageRange: [6, 10] },
    ],
    activeChapter: null,
    booksLastChapter: null,
    contentPins: createEmptyContentPins(),
    notesList: [],
    groups: [{ id: 'default', name: '默认', color: '#d97757' }],
    library: [topicFixture],
    pendingArchives: [],
    pendingReports: {},
    unsavedSessions: [],
    activeGroupId: null,
    studyListCollapsed: false,
    studySearchQuery: '',
    studyExpandedGroups: {},
    studyExpandedTopics: { 'topic-a': true },
    studySelectedDirName: 'topic-a',
    studySelectedSessionNumber: null,
    studyTopicTab: 'report',
    studyDiagramTasks: {},
    studyFableTasks: {},
    studyArtifactVersions: {},
    demoNotesHidden: [],
    openPreStudy: vi.fn(),
    selectBook: vi.fn().mockResolvedValue(undefined),
    selectChapter: vi.fn().mockResolvedValue(undefined),
    generateBookGuide: vi.fn().mockResolvedValue(undefined),
    reorderBook: vi.fn(),
    importBook: vi.fn(),
    reparseBook: vi.fn(),
    loadBooks: vi.fn().mockResolvedValue(undefined),
    loadNotes: vi.fn(),
    moveTopicToGroup: vi.fn().mockResolvedValue(undefined),
    deleteArchivedSession: vi.fn().mockResolvedValue(undefined),
  } as any)
})

describe('Books UI critique fixes', () => {
  it('formatChapterLabel keeps the original chapter title without prepending a second number', () => {
    expect(formatChapterLabel('1. Chapter 1')).toBe('1. Chapter 1')
    expect(formatChapterLabel('The Pmarca Guide to Personal Productivity')).toBe('The Pmarca Guide to Personal Productivity')
  })

  it('bounds expanded chapters in a scroll area, keeps all mounted and uses list font vars', () => {
    const chapters = Array.from({ length: 31 }, (_, i) => ({
      title: i === 9 ? 'The Pmarca Guide to Personal Productivity — Long Ending' : `第 ${i + 1} 章 独特结尾 ${i + 1}`,
      chapterFile: `chapters/${i + 1}.md`, chapterIndex: i + 1, pageRange: [i + 1, i + 1],
    }))
    useStore.setState({ activeBookToc: chapters })
    render(<BookListColumn theme="academic" />)

    const list = screen.getByTestId('book-chapter-list')
    expect(list.className).toContain('max-h-[min(38vh,340px)]')
    expect(list).toHaveClass('overflow-y-auto')
    const rows = chapters.map((_, index) => screen.getByTestId(`chapter-row-${index}`))
    expect(rows).toHaveLength(31)
    expect(rows[10].querySelector('span.line-clamp-2')).toHaveTextContent('第 11 章 独特结尾 11')
    expect(rows[9].querySelector('span.line-clamp-2')?.textContent).toBe(chapters[9].title)
    expect(rows[0]).toHaveAttribute('title', chapters[0].title)
    expect(rows[0].style.fontSize).toContain('var(--briefing-list-meta-size')
    expect(screen.getByTestId('book-card-title-0').style.fontSize).toContain('var(--briefing-list-title-size')
  })

  it('shows persistent view-guide action, inline fallback, and 28px secondary generate button', () => {
    useStore.setState({ booksList: [{ ...bookA, bookGuide: '这是完整的全书导读正文' }] })
    const { unmount } = render(<BookListColumn theme="academic" />)
    const viewButton = screen.getByRole('button', { name: '查看全书导读' })
    expect(viewButton).toHaveClass('min-h-7', 'text-xs')
    fireEvent.click(viewButton)
    expect(screen.getByTestId('book-inline-guide-0')).toHaveTextContent('这是完整的全书导读正文')
    unmount()

    useStore.setState({ booksList: [bookA] })
    render(<BookListColumn theme="newspaper" />)
    const generateButton = screen.getByRole('button', { name: '生成全书导读' })
    expect(generateButton).toHaveClass('min-h-7', 'text-xs')
    fireEvent.click(generateButton)
    expect(useStore.getState().generateBookGuide).toHaveBeenCalledWith('book-a')
  })

  it('BookPanel opens the full guide surface, returns, and closes on chapter selection', async () => {
    const guideText = '全书导读完整内容：先读第三章，再回看第一章。'
    useStore.setState({
      booksList: [{ ...bookA, bookGuide: guideText }],
      activeChapter: { path: 'book-a/chapters/01.md', content: '章节正文', meta: { title: '第一章', chapterIndex: 1, pageRange: [1, 5] } },
    })
    render(<BookPanel theme="academic" />)

    fireEvent.click(screen.getByRole('button', { name: '查看全书导读' }))
    expect(screen.getByTestId('book-overview-guide')).toBeInTheDocument()
    expect(screen.getByTestId('book-overview-guide-content')).toHaveTextContent(guideText)
    expect(screen.getByTestId('book-overview-guide-content').style.fontSize).toContain('var(--briefing-body-size')

    fireEvent.click(screen.getByTestId('chapter-row-0'))
    expect(screen.queryByTestId('book-overview-guide')).toBeNull()
    expect(useStore.getState().selectChapter).toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '查看全书导读' }))
    fireEvent.click(screen.getByRole('button', { name: '返回阅读' }))
    expect(screen.queryByTestId('book-overview-guide')).toBeNull()
    expect(screen.getByTestId('book-reader')).toBeInTheDocument()
  })

  it('book reorder menu moves books without removing long-press drag', () => {
    useStore.setState({
      booksList: [bookA, { ...bookA, dir: 'book-b', title: 'Book B' }],
      activeBookDir: null,
    })
    render(<BookListColumn theme="academic" />)
    fireEvent.click(screen.getByTestId('book-sort-trigger-1'))
    fireEvent.click(screen.getByRole('button', { name: '上移' }))
    expect(useStore.getState().reorderBook).toHaveBeenCalledWith({
      src: 'book-b', target: 'book-a', position: 'before', siblings: ['book-a', 'book-b'],
    })
  })

  it('BookReader uses reading heading/body vars and a high-contrast helpful empty state', () => {
    useStore.setState({
      activeChapter: { path: 'book-a/chapters/01.md', content: '正文', meta: { title: 'C1 标题', chapterIndex: 1, pageRange: [1, 2] } },
    })
    const { unmount } = render(<BookReader theme="academic" />)
    const heading = screen.getByRole('heading', { name: 'C1 标题' })
    expect(heading.style.fontSize).toContain('var(--briefing-heading-size')
    expect(heading).not.toHaveClass('text-xl')
    const meta = heading.parentElement?.nextElementSibling
    expect(meta).toHaveClass('text-[13px]', 'text-parchment/75')
    unmount()

    useStore.setState({ activeChapter: null })
    render(<BookReader theme="newspaper" />)
    const empty = screen.getByText('选择一个章节开始阅读')
    expect(empty).toHaveClass('text-base', 'text-[#5c5046]')
    expect(empty.className).not.toContain('text-parchment/40')
    expect(screen.getByText(/或查看全书导读/)).toBeInTheDocument()
  })
})

describe('Study UI critique fixes', () => {
  it('keeps five pinned action labels, dashed ungenerated style and confirmed delete', () => {
    render(<StudyTopicRow topic={topicFixture} group={{ id: 'default', name: '默认', color: '#d97757' }} />)
    const grid = screen.getAllByTestId('session-action-grid')[0]
    expect(Array.from(grid.children).map(child => child.textContent)).toEqual(['报告', '图表', '寓言', '复习', '注销'])

    const diagram = screen.getByTestId('session-diagram-button-2')
    expect(diagram).toHaveClass('border-dashed')
    expect(diagram).toHaveAttribute('title', expect.stringContaining('生成'))
    expect(screen.getByTestId('session-fable-button-1')).not.toHaveClass('border-dashed')

    const deleteButton = screen.getByTestId('study-wall-delete-session-2')
    expect(deleteButton).toHaveTextContent('注销')
    fireEvent.click(deleteButton)
    expect(screen.getByText('注销谈话记录')).toBeInTheDocument()
    expect(useStore.getState().deleteArchivedSession).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'))
    expect(useStore.getState().deleteArchivedSession).toHaveBeenCalledWith('topic-a', 2)
  })

  it('topic menu moves a topic to a chosen group via moveTopicToGroup', () => {
    useStore.setState({ groups: [{ id: 'default', name: '默认', color: '#d97757' }, { id: 'ai-group', name: 'AI', color: '#7c9cb5' }] })
    render(<StudyTopicRow topic={topicFixture} group={{ id: 'default', name: '默认', color: '#d97757' }} />)
    fireEvent.click(screen.getByRole('button', { name: '主题更多操作' }))
    fireEvent.click(screen.getByRole('button', { name: '移动到分组…' }))
    fireEvent.click(screen.getByRole('button', { name: '移动到：AI' }))
    expect(useStore.getState().moveTopicToGroup).toHaveBeenCalledWith('topic-a', 'ai-group')
  })

  it('StudyWall uses h1 -> h2 hierarchy, contrast text without opacity-45 and one grouped help trigger', () => {
    const { container } = render(<StudyWall />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveAttribute('data-testid', 'home-greeting')
    expect(screen.getByRole('heading', { level: 2, name: '默认' })).toBeInTheDocument()
    expect(container.querySelectorAll('h3')).toHaveLength(0)
    expect(container.querySelector('[class*="opacity-45"]')).toBeNull()
    expect(screen.getByText('沿分组整理主题，从任何一行继续夜谈。')).not.toHaveClass('opacity-50')

    expect(screen.queryByTestId('study-help-menu')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '帮助与说明' }))
    const menu = screen.getByTestId('study-help-menu')
    expect(within(menu).getByRole('button', { name: '复习是怎么来的' })).toBeInTheDocument()
    fireEvent.click(within(menu).getByRole('button', { name: '学习图表是怎么来的' }))
    expect(screen.getByTestId('demo-note-popover')).toHaveAttribute('data-note-id', 'learning-chart')
  })

  it('StudySourcePanel groups start collapsed and expand independently of wall group collapse state', () => {
    render(<StudySourcePanel />)
    expect(screen.queryByTestId('study-topic-row-topic-a')).toBeNull()
    fireEvent.click(screen.getByTestId('study-group-toggle-default'))
    expect(screen.getByTestId('study-topic-row-topic-a')).toBeInTheDocument()
    expect(useStore.getState().studyExpandedGroups.default).toBeUndefined()
  })

  it('StudyTopicBoard inherits reading var, renders high-contrast report body once and has accessible tabs', () => {
    render(<StudyTopicBoard />)
    const board = screen.getByTestId('study-topic-board')
    expect(board.style.getPropertyValue('--briefing-body-size')).toBe('')
    expect(board.style.fontSize).toBe('18px')

    const reportBody = screen.getByTestId('study-report-body')
    expect(reportBody.style.fontSize).toBe('var(--briefing-body-size, 19px)')
    expect(reportBody.className).toContain('text-parchment/90')
    expect(sessionFileProps).toHaveBeenCalledWith(expect.objectContaining({ hideHeader: true }))

    const reportTab = screen.getByTestId('study-topic-tab-report')
    expect(reportTab).toHaveAttribute('role', 'tab')
    expect(reportTab).toHaveAttribute('aria-selected', 'true')
    expect(reportTab).toHaveAttribute('tabindex', '0')
    expect(screen.getByTestId('study-topic-tab-transcript')).toHaveAttribute('tabindex', '-1')
    fireEvent.keyDown(reportTab, { key: 'ArrowRight' })
    expect(useStore.getState().studyTopicTab).toBe('transcript')
  })
})

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyContentPins } from '@/lib/content-pins'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    booksChapters: vi.fn().mockResolvedValue([]),
    notesGenerateCovers: vi.fn(),
    notesSaveCover: vi.fn(),
  },
}))
vi.mock('@/components/Tooltip', () => ({ Tooltip: ({ children }: { children: React.ReactNode }) => children }))
vi.mock('@/components/Quote', () => ({ Quote: () => null }))
vi.mock('@/components/briefing/BriefingReaderControls', () => ({ BriefingReaderControls: () => null }))
vi.mock('@/components/briefing/PaintingPlate', () => ({ PaintingPlate: () => null }))
vi.mock('@/components/article-assistant/ArticleAssistantPanel', () => ({ ArticleAssistantPanel: () => null }))
vi.mock('@/components/article-assistant/ArticleAnnotations', () => ({ ArticleAnnotations: () => null }))
vi.mock('@/components/article-assistant/AnnotationListButton', () => ({ AnnotationListButton: () => null }))
vi.mock('@/components/article-assistant/CompanionWritingPicker', () => ({ CompanionWritingPicker: () => null }))
vi.mock('@/components/md/MarkdownRenderer', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <div className="md-body"><h2>Inner H2</h2><p>{content}</p></div>,
}))
vi.mock('@/components/demo/DemoNotePopover', () => ({
  DemoInfoButton: ({ label, onClick, testId }: { label: string; onClick: () => void; testId: string }) => (
    <button type="button" aria-label={label} data-testid={testId} onClick={onClick}>i</button>
  ),
  DemoNotePopover: () => null,
}))
vi.mock('@/lib/use-scroll-memory', () => ({ useScrollMemory: () => ({ onScroll: vi.fn() }) }))

import { NotesShelf, NOTE_CATEGORY_LABELS, NOTE_SORT_LABELS } from '@/components/notes/NotesShelf'
import { NotesWall } from '@/components/notes/NotesWall'
import { NoteCoverGenerator } from '@/components/notes/NoteCoverGenerator'
import { BookListColumn } from '@/components/books/BookListColumn'
import { BookPanel } from '@/components/books/BookPanel'
import { BookReader } from '@/components/books/BookReader'
import { ArticleDivider } from '@/components/article-assistant/ArticleDivider'
import { useStore } from '@/store'
import type { NoteEntry } from '@shared/index'

const bookA = {
  dir: 'book-a', title: 'Book A', importedAt: '2026-12-01T00:00:00.000Z', hasToc: true, chapterCount: 2, parserVersion: 6, bookGuide: '全书导读正文',
}
const noteA: NoteEntry = {
  path: 'notes/a.md',
  meta: { title: 'A', url: 'https://x.com/a', source: 'web', rating: 3, summary: '', highlight: '', collected_at: '2026-09-01' },
}
const chapter = {
  path: 'book-a/chapters/01.md', content: '章节正文',
  meta: { title: '第一章', chapterIndex: 1, pageRange: [1, 5] },
}

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  Element.prototype.scrollIntoView = vi.fn()
  useStore.setState({
    briefingTheme: 'academic',
    briefingFontSize: 'base',
    writingUIFontSize: 'base',
    booksList: [bookA],
    booksOrder: [],
    booksLoading: false,
    booksImporting: false,
    booksReparsing: false,
    activeBookDir: 'book-a',
    activeBookToc: [{ title: '第一章', chapterFile: 'chapters/01.md', chapterIndex: 1, pageRange: [1, 5] }],
    activeChapter: chapter,
    bookContext: null,
    bookScrollMemory: {},
    booksLastChapter: null,
    contentPins: createEmptyContentPins(),
    notesList: [noteA],
    notesCategory: 'all',
    notesSortBy: 'time',
    immersiveMode: false,
    demoNotesHidden: [],
    loadBooks: vi.fn(),
    loadNotes: vi.fn(),
    selectChapter: vi.fn().mockResolvedValue(undefined),
    selectBook: vi.fn().mockResolvedValue(undefined),
    increaseBriefingFontSize: vi.fn().mockResolvedValue(undefined),
    decreaseBriefingFontSize: vi.fn().mockResolvedValue(undefined),
  })
})

describe('Worker C mop-up (B2/N18/N4)', () => {
  it('NotesShelf selects have accessible labels, visible focus (no outline-none), and shared option labels', () => {
    const { getByTestId } = render(<NotesShelf />)
    const category = getByTestId('notes-category-select')
    const sort = getByTestId('notes-sort-select')
    expect(category).toHaveAttribute('aria-label', '筛选笔记来源')
    expect(sort).toHaveAttribute('aria-label', '排序笔记')
    expect(category.className).not.toContain('outline-none')
    expect(sort.className).not.toContain('outline-none')
    const catTexts = Array.from(category.querySelectorAll('option'), o => o.textContent)
    expect(catTexts).toEqual(Object.values(NOTE_CATEGORY_LABELS))
    const sortTexts = Array.from(sort.querySelectorAll('option'), o => o.textContent)
    expect(sortTexts).toEqual(Object.values(NOTE_SORT_LABELS))
  })

  it('NotesWall showFilters=false hides duplicate selects while default shares NotesShelf labels', () => {
    const { rerender, queryByTestId, getByTestId } = render(<NotesWall showFilters={false} />)
    expect(queryByTestId('notes-wall-category-select')).toBeNull()
    expect(queryByTestId('notes-wall-sort-select')).toBeNull()
    expect(getByTestId('notes-wall')).toBeInTheDocument()

    rerender(<NotesWall />)
    const cat = getByTestId('notes-wall-category-select')
    const sort = getByTestId('notes-wall-sort-select')
    expect(cat).toHaveAttribute('aria-label', '筛选笔记来源')
    expect(sort).toHaveAttribute('aria-label', '排序笔记')
    expect(Array.from(cat.querySelectorAll('option'), o => o.textContent)).toEqual(Object.values(NOTE_CATEGORY_LABELS))
    expect(Array.from(sort.querySelectorAll('option'), o => o.textContent)).toEqual(Object.values(NOTE_SORT_LABELS))
  })
})

describe('Worker C book guide, font scale, and contrast (N27/N12/N11/B8)', () => {
  it('BookListColumn reflects viewingGuideDir with 收起全书导读 and toggles via callback; standalone inline toggle works', () => {
    const onViewBookGuide = vi.fn()
    const { rerender, getByTestId, getByRole } = render(<BookListColumn theme="academic" viewingGuideDir="book-a" onViewBookGuide={onViewBookGuide} />)
    const btn = getByTestId('book-view-guide-0')
    expect(btn).toHaveAttribute('aria-pressed', 'true')
    expect(btn).toHaveTextContent('收起全书导读')
    fireEvent.click(btn)
    expect(onViewBookGuide).toHaveBeenCalledWith('book-a')
    expect(onViewBookGuide).toHaveBeenCalledTimes(1)
    expect(getByRole('button', { name: '收起全书导读' })).toBe(btn)

    rerender(<BookListColumn theme="academic" />)
    const inlineBtn = getByTestId('book-view-guide-0')
    expect(inlineBtn).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(inlineBtn)
    expect(getByTestId('book-view-guide-0')).toHaveAttribute('aria-pressed', 'true')
    expect(getByTestId('book-inline-guide-0')).toBeInTheDocument()
  })

  it('BookListColumn active chapter row uses high-contrast warm text tint', () => {
    render(<BookListColumn theme="academic" />)
    const activeRow = screen.getByTestId('chapter-row-0')
    expect(activeRow).toHaveClass('text-[#f3c7b3]')
    expect(activeRow).not.toHaveClass('text-ember')
  })

  it('BookPanel guide toggle, unclamped body font, proportional h1, and font steppers work', () => {
    render(<BookPanel theme="academic" />)
    fireEvent.click(screen.getByTestId('book-view-guide-0'))
    expect(screen.getByTestId('book-overview-guide')).toBeInTheDocument()
    expect(screen.getByTestId('book-view-guide-0')).toHaveTextContent('收起全书导读')

    const content = screen.getByTestId('book-overview-guide-content')
    expect(content.style.fontSize).toBe('var(--briefing-body-size, 19px)')
    const heading = screen.getByText(bookA.title, { selector: 'h1' })
    expect(heading.style.fontSize).toContain('var(--briefing-heading-size')
    expect(heading.style.fontSize).toContain('var(--briefing-body-size')

    fireEvent.click(screen.getByTestId('book-overview-font-increase'))
    expect(useStore.getState().increaseBriefingFontSize).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByTestId('book-overview-font-decrease'))
    expect(useStore.getState().decreaseBriefingFontSize).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByTestId('book-view-guide-0'))
    expect(screen.queryByTestId('book-overview-guide')).toBeNull()
  })

  it('BookReader outer h1 exceeds inner headings and scoped inner heading overrides are emitted', () => {
    const { container } = render(<BookReader theme="academic" />)
    const outerH1 = screen.getByText('第一章', { selector: 'h1' })
    expect(outerH1.style.fontSize).toContain('calc(var(--briefing-body-size, 19px) * 1.35)')
    const styleEl = Array.from(container.querySelectorAll('style')).find(s => s.textContent?.includes('[data-testid="book-chapter-body"] .md-body h2'))
    expect(styleEl).toBeTruthy()
    expect(styleEl!.textContent).toContain('* 1.2')
    expect(styleEl!.textContent).toContain('* 1.1')
  })
})

describe('Worker C small controls (N19/B6/B8)', () => {
  it('ArticleDivider toggle has non-glyph aria-label and >=28px min hit box', () => {
    const onToggleCollapse = vi.fn()
    render(<ArticleDivider collapsed={false} onToggleCollapse={onToggleCollapse} onResize={vi.fn()} />)
    const btn = screen.getByTestId('article-assistant-divider-toggle')
    expect(btn).toHaveAttribute('aria-label', '收起右栏面板')
    expect(btn.className).toMatch(/min-w-\[(2[89]|[3-9]\d)px\]/)
    fireEvent.click(btn)
    expect(onToggleCollapse).toHaveBeenCalledTimes(1)
  })

  it('NoteCoverGenerator raises label above 10px and keeps >=28px min-height', () => {
    render(<NoteCoverGenerator entry={noteA} />)
    const btn = screen.getByTestId('note-cover-generate')
    expect(btn).toHaveClass('!text-[11px]', '!min-h-[28px]')
  })
})

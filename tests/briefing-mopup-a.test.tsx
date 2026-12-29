import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { BookEntry, NoteEntry, WritingRoot } from '@shared/index'

const mockIpc = vi.hoisted(() => ({
  patchState: vi.fn(async () => {}),
  getState: vi.fn(),
  booksChapters: vi.fn(),
  writingRead: vi.fn(),
  articleAssistantReadGuide: vi.fn(),
  readSessionFile: vi.fn(async () => ({ content: '正文', mimeType: 'text/markdown' })),
  writingRefreshCatalog: vi.fn(async () => {}),
  writingScanTree: vi.fn(async () => ({ ok: true, value: [] })),
  writingCreateFile: vi.fn(),
  writingCreateFolder: vi.fn(),
  writingImportFiles: vi.fn(),
  writingImportPaths: vi.fn(),
  writingRename: vi.fn(),
  writingDelete: vi.fn(),
  writingMove: vi.fn(),
  getPathForFile: vi.fn(() => ''),
  openExternal: vi.fn(),
}))

vi.mock('@/lib/ipc', () => ({ ipc: mockIpc }))
vi.mock('@/lib/paintings', () => ({
  manifest: [],
  paintingPool: [],
  pickRandom: vi.fn(() => null),
  preloadPaintings: vi.fn(),
  formatAttribution: (p: { painter?: string; title?: string }) => [p.painter, p.title].filter(Boolean).join(' · '),
}))
vi.mock('@/components/writing/WritingEditor', () => ({
  WritingEditor: ({ initial }: { initial: string }) => <div data-testid="mock-writing-editor">{initial}</div>,
}))
vi.mock('@/components/writing/WritingToolbar', () => ({ WritingToolbar: () => <div data-testid="mock-writing-toolbar" /> }))
vi.mock('@/components/briefing/PaintingPlate', () => ({ PaintingPlate: () => null }))
vi.mock('@/lib/use-scroll-memory', () => ({ useScrollMemory: () => ({ onScroll: vi.fn() }) }))
vi.mock('@/lib/study-navigation', () => ({
  openStudyTopicFromTree: vi.fn(),
  withSessionReplaced: (fn: () => Promise<unknown> | unknown) => fn(),
  withStudySaved: (fn: () => Promise<unknown> | unknown) => fn(),
}))

import { useStore } from '@/store'
import { createEmptyContentPins } from '@/lib/content-pins'
import { BriefingReaderControls } from '@/components/briefing/BriefingReaderControls'
import { NoteBoard } from '@/components/notes/NoteBoard'
import { WritingBoard } from '@/components/writing/WritingBoard'
import { WritingTree } from '@/components/writing/WritingTree'
import { WritingListColumn } from '@/components/writing/WritingListColumn'
import { StrategyToggle } from '@/components/StrategyToggle'
import { Quote } from '@/components/Quote'
import { BookNoteWorkspace } from '@/components/notes/BookNoteWorkspace'
import { StudyTopicBoard } from '@/components/study/StudyTopicBoard'
import { StudyTopicRow } from '@/components/study/StudyTopicRow'
import { StudySourcePanel } from '@/components/study/StudySourcePanel'

const noteEntry: NoteEntry = {
  path: 'notes/a.md',
  meta: { title: '测试笔记', url: '', source: 'anthropic', rating: 0, summary: '', highlight: '', collected_at: '2026-12-01' },
}

const wholeNote: NoteEntry = {
  path: 'notes/whole.md',
  meta: { title: '书 · 整书笔记', url: '', source: 'book', book: '书', bookScope: 'whole', rating: 0, summary: '', highlight: '', collected_at: '2026-12-01' },
}
const chapterNote: NoteEntry = {
  path: 'notes/ch1.md',
  meta: { title: '书 · 第一章', url: '', source: 'book', book: '书', chapter: '第一章', rating: 0, summary: '', highlight: '', collected_at: '2026-12-01' },
}
const book: BookEntry = { dir: '/books/book', title: '书', importedAt: '2026-12-01', hasToc: true, chapterCount: 1, bookGuide: '' }
const toc = [{ title: '第一章', chapterFile: 'chapters/01.md', pageStart: 1, pageEnd: 2 }]

const studySession = {
  sessionNumber: 1, date: '2026-12-20', hasReport: true, hasTranscript: true, hasReview: false, hasFable: false, fableCount: 0, hasDiagram: false,
  reportFile: '学习报告.md', transcriptFile: '对话记录.md',
}
const studyTopic = {
  dirName: 'memory', title: 'Harness 分析框架', sessionCount: 1, last_studied: '2026-12-20', last_studied_days: 0, groupId: 'default', sessions: [studySession],
}

const treeCallbacks = {
  inlineNew: null,
  onStartInlineNew: vi.fn(),
  onInlineNewChange: vi.fn(),
  onInlineNewSubmit: vi.fn(),
  onInlineNewCancel: vi.fn(),
}

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  mockIpc.booksChapters.mockResolvedValue(toc)
  mockIpc.writingRead.mockImplementation(async ({ path }: { path: string }) => ({ ok: true, value: { frontmatter: {}, body: `# 章节标题\n\n${path} 正文` } }))
  mockIpc.articleAssistantReadGuide.mockResolvedValue(null)
  useStore.setState({
    briefingTheme: 'academic',
    briefingFontSize: 'base',
    studyFontSize: 'base',
    writingUIFontSize: 'base',
    immersiveMode: false,
    currentPaintings: { briefing: { id: 'p1', url: 'p1.jpg', painter: '莫奈', title: '日出' } as never, cover: null, home: null, study: null },
    notesList: [noteEntry],
    writingFile: { path: 'notes/a.md', body: '# 正文', kind: 'md', dirty: false, saving: 'idle' },
    aiNoteGenerations: {},
    writingTree: { writing: [], repository: [] },
    writingOrder: {},
    writingExpandedGroups: {},
    writingAssistantOpen: false,
    writingPanelMode: 'assistant',
    contentPins: createEmptyContentPins(),
    inspirationStrategy: 'v2',
    library: [studyTopic],
    groups: [{ id: 'default', name: '默认', color: '#d97757' }],
    pendingArchives: [],
    pendingReports: {},
    unsavedSessions: [],
    activeGroupId: null,
    studySearchQuery: '',
    studyExpandedTopics: {},
    studyExpandedGroups: { default: true },
    studySelectedDirName: 'memory',
    studySelectedSessionNumber: 1,
    studyTopicTab: 'report',
    studyDiagramTasks: {},
    studyFableTasks: {},
    studyArtifactVersions: {},
    articleAssistantGuideWidth: 320,
    articleAssistantGuideCollapsed: false,
    showToast: vi.fn(),
    loadBooks: vi.fn(),
  } as any)
})

afterEach(() => cleanup())

describe('Mop-up Worker A fixes', () => {
  it('B1/N2: BriefingReaderControls wrapper lets events pass outside while controls receive them, painting label stays out of flex flow', () => {
    render(<BriefingReaderControls theme="academic" fontSize="base" onDecrease={vi.fn()} onIncrease={vi.fn()} swapTestId="swap" fontTestIdPrefix="reader" copyContent="正文" disabled disabledTitle="暂不可用" />)
    const controls = screen.getByTestId('reader-controls')
    expect(controls.parentElement).toHaveClass('pointer-events-none')
    expect(controls).toHaveClass('pointer-events-auto', 'max-w-max')
    const label = screen.getByTestId('painting-label')
    expect(label.parentElement?.className).toContain('relative')
    expect(label.parentElement?.className).toContain("[&_[data-testid='painting-label']]:absolute")
    const copy = screen.getByTestId('copy-full-text')
    expect(copy).toHaveClass('pointer-events-auto')
    expect(copy.parentElement).toBe(controls)
    expect(screen.getByTestId('reader-ui-font-decrease')).toBeDisabled()
    expect(screen.getByTestId('reader-ui-font-increase')).toBeDisabled()
  })

  it('B1: NoteBoard header row no longer needs floating clearance now that controls live in the top toolbar', () => {
    useStore.setState({ updateWritingBody: vi.fn(), saveWritingFile: vi.fn() } as any)
    render(<NoteBoard />)
    expect(screen.getByTestId('note-header-row')).not.toHaveClass('pr-[310px]')
    expect(screen.getByTestId('note-copy-full-text')).toBeInTheDocument()
  })

  it('N10: WritingBoard renders an H1 document title without legacy overlay clearance', () => {
    useStore.setState({ writingFile: { path: 'writing/我的文章.md', body: '正文', kind: 'md', dirty: false, saving: 'idle' } } as any)
    render(<WritingBoard />)
    const title = screen.getByTestId('writing-document-title')
    expect(title.tagName).toBe('H1')
    expect(title).toHaveClass('truncate')
    expect(title.style.fontSize).toContain('var(--briefing-heading-size')
    expect(title.parentElement).not.toHaveClass('pr-[300px]')
  })

  it('N14: WritingTree uses one roving row tab stop, ArrowUp/Down moves rows, Enter opens', () => {
    const selectWritingFile = vi.fn()
    useStore.setState({
      writingFile: null,
      selectWritingFile,
      writingTree: {
        writing: [
          { kind: 'dir', name: '组一', path: 'writing/组一', children: [] },
          { kind: 'dir', name: '组二', path: 'writing/组二', children: [] },
          { kind: 'file', name: '文章.md', path: 'writing/文章.md' },
        ],
        repository: [],
      },
      writingExpandedGroups: { 'writing/组一': false, 'writing/组二': false },
    } as any)
    render(<WritingTree root={'writing' as WritingRoot} {...treeCallbacks} />)
    const rows = screen.getAllByTestId('writing-tree-node')
    expect(rows.filter(row => row.getAttribute('tabindex') === '0')).toHaveLength(1)
    expect(rows[0]).toHaveAttribute('tabindex', '0')
    rows.forEach(row => {
      row.querySelectorAll('button').forEach(btn => expect(btn.tabIndex).toBe(-1))
    })

    fireEvent.keyDown(rows[0], { key: 'ArrowDown' })
    expect(document.activeElement).toBe(rows[1])
    expect(rows[1]).toHaveAttribute('tabindex', '0')
    expect(rows[0]).toHaveAttribute('tabindex', '-1')

    fireEvent.keyDown(rows[1], { key: 'ArrowUp' })
    expect(document.activeElement).toBe(rows[0])
    fireEvent.keyDown(rows[0], { key: 'F10', shiftKey: true })
    expect(screen.getByTestId('item-action-menu')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.keyDown(rows[2], { key: 'Enter' })
    expect(selectWritingFile).toHaveBeenCalledWith('writing/文章.md')
  })

  it('N17: StrategyToggle exposes full name, focus tooltip, live region and cycling', () => {
    render(<StrategyToggle />)
    const button = screen.getByRole('button', { name: /知识树分支/ })
    expect(button.getAttribute('title')).toContain('知识树分支')
    expect(screen.getByRole('status')).toHaveTextContent('知识树分支')
    fireEvent.focus(button)
    expect(screen.getByRole('tooltip')).toHaveTextContent('知识树分支')
    fireEvent.blur(button)
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.click(button)
    expect(useStore.getState().inspirationStrategy).toBe('v3')
    expect(screen.getByRole('status')).toHaveTextContent('知识闭环')
  })

  it('B5: Quote briefing attribution uses 12px and high-contrast theme colors', () => {
    render(<Quote surface="briefing" />)
    const attribution = screen.getByTestId('quote-meta').parentElement!
    expect(attribution).toHaveClass('text-xs', 'text-parchment/80')
    expect(attribution.className).not.toContain('text-[10px]')
    cleanup()
    useStore.setState({ briefingTheme: 'newspaper' })
    render(<Quote surface="briefing" />)
    expect(screen.getByTestId('quote-meta').parentElement).toHaveClass('text-[#5c5046]')
  })

  it('N3: BookNoteWorkspace note preview uses clamped body size and bounded heading scale', async () => {
    useStore.setState({
      booksList: [book], notesList: [wholeNote, chapterNote],
      writingFile: { path: chapterNote.path, body: '# 标题\n\n正文', kind: 'md', dirty: false, saving: 'idle' },
      selectWritingFile: vi.fn(),
    } as any)
    render(<BookNoteWorkspace entry={chapterNote}><div /></BookNoteWorkspace>)
    const content = await screen.findByTestId('book-material-note-content')
    expect(content.style.fontSize).toContain('clamp(')
    expect(content.style.fontSize).not.toContain('--writing-body-size')
    expect(content.style.lineHeight).toBe('1.65')
    expect(document.body.innerHTML).toContain('[data-testid="book-material-note-content"] h2 { font-size: 17px !important')
  })

  it('N1: StudyTopicBoard report scales headings/labels via body var and topic H1 uses heading scale', () => {
    render(<StudyTopicBoard />)
    const board = screen.getByTestId('study-topic-board')
    expect(screen.getByTestId('session-viewer-title').style.fontSize).toContain('var(--briefing-heading-size')
    expect(board.querySelector('style')?.textContent).toContain('[data-testid="study-report-body"] .md-body h1')
    expect(board.querySelector('style')?.textContent).toContain('.md-section-label { font-size: 12px !important')
  })

  it('B6/N15/N16: study chevrons and repository toolbar actions have 28px targets and high-contrast colors', () => {
    useStore.setState({ writingListTab: 'repository' })
    const { container } = render(<><StudyTopicRow topic={studyTopic} group={{ id: 'default', name: '默认', color: '#d97757' }} /><StudySourcePanel /><WritingListColumn theme="academic" /></>)
    void container
    expect(screen.getByTestId('study-wall-topic-toggle-memory')).toHaveClass('min-h-7', 'min-w-7', 'text-sm')
    fireEvent.click(screen.getByTestId('study-group-toggle-default'))
    expect(screen.getByTestId('study-topic-toggle-memory')).toHaveClass('min-h-7', 'min-w-7', 'text-sm')
    expect(screen.getByTestId('writing-repo-new-file')).toHaveClass('min-h-7', 'min-w-7')
    expect(screen.getByTestId('writing-repo-new-folder')).not.toHaveClass('text-parchment/50')
    expect(screen.getByTestId('writing-repo-refresh')).toHaveClass('min-w-7')
  })
})

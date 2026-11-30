import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

const mockIpc = vi.hoisted(() => ({ booksChapters: vi.fn() }))

vi.mock('@/lib/ipc', () => ({ ipc: mockIpc }))

vi.mock('@/components/Tooltip', () => ({ Tooltip: ({ children }: { children: React.ReactNode }) => children }))

import { BookListColumn } from '@/components/books/BookListColumn'
import { useStore } from '@/store'
import { createEmptyContentPins, toggleContentPin } from '@/lib/content-pins'

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  mockIpc.booksChapters.mockReset()
  mockIpc.booksChapters.mockResolvedValue([])
  useStore.setState({
    booksList: [{
      dir: 'book-a',
      title: 'Book A',
      importedAt: '2026-10-27T00:00:00.000Z',
      hasToc: true,
      chapterCount: 1,
      parserVersion: 3,
    }],
    booksLoading: false,
    booksImporting: false,
    booksReparsing: false,
    activeBookDir: 'book-a',
    activeBookToc: [{ title: 'Chapter 1', chapterFile: 'chapters/01.md', chapterIndex: 1, pageRange: [1, 2] }],
    activeChapter: null,
    booksLastChapter: null,
    booksOrder: [],
    contentPins: createEmptyContentPins(),
    notesList: [],
    selectBook: vi.fn(),
    selectChapter: vi.fn(),
    reorderBook: vi.fn(),
    generateBookGuide: vi.fn(),
    importBook: vi.fn(),
    reparseBook: vi.fn(),
  } as any)
})

describe('BookListColumn 书籍条目', () => {
  it('书卡不重复展示全书导读，章节列表不使用分区染色', () => {
    useStore.setState({
      booksList: [{ ...useStore.getState().booksList[0], bookGuide: '这段全书导读只应出现在阅读区' }],
    })
    render(<BookListColumn theme="academic" />)
    expect(screen.queryByText('这段全书导读只应出现在阅读区')).not.toBeInTheDocument()
    const chapters = screen.getByTestId('book-chapter-list')
    expect(chapters.className).not.toMatch(/rounded-md|bg-black/)
    expect(chapters).toHaveClass('border-l')
    expect(chapters).not.toHaveClass('border')
  })

  it('有原封面时显示缩略图，无封面时不保留图片占位', () => {
    act(() => useStore.setState({
      booksList: [
        { ...useStore.getState().booksList[0], coverUrl: 'data:image/png;base64,cover' },
        {
          dir: 'book-b', title: 'Book B', importedAt: '2026-10-28T00:00:00.000Z',
          hasToc: true, chapterCount: 2, parserVersion: 5,
        },
      ],
    }))

    render(<BookListColumn theme="academic" />)

    expect(screen.getByTestId('book-cover-0')).toHaveAttribute('src', 'data:image/png;base64,cover')
    expect(screen.queryByTestId('book-cover-1')).not.toBeInTheDocument()
  })

  it('有无封面的书卡同高，标题最多显示两行', () => {
    useStore.setState({
      booksList: [
        { ...useStore.getState().booksList[0], coverUrl: 'data:image/png;base64,cover' },
        {
          dir: 'book-b', title: 'A long book title that needs two lines', importedAt: '2026-10-28T00:00:00.000Z',
          hasToc: true, chapterCount: 2, parserVersion: 5,
        },
      ],
    })
    render(<BookListColumn theme="academic" />)

    expect(screen.getByTestId('book-card-content-0')).toHaveClass('min-h-14')
    expect(screen.getByTestId('book-card-content-1')).toHaveClass('min-h-14')
    expect(screen.getByTestId('book-card-title-1')).toHaveClass('line-clamp-2')
    expect(screen.getByTestId('book-card-title-1')).not.toHaveClass('truncate')
  })

  it('当前书通过右键菜单保留原删除行为', () => {
    const onRequestDelete = vi.fn()
    render(<BookListColumn theme="academic" onRequestDelete={onRequestDelete} />)

    fireEvent.contextMenu(screen.getByTestId('book-card-0'))
    fireEvent.click(screen.getByTestId('book-context-delete'))
    expect(onRequestDelete).toHaveBeenCalledWith('book-a', 'Book A')
    expect(useStore.getState().selectBook).not.toHaveBeenCalled()
  })

  it('lifts pinned books into a global section and reveals pin only on hover/focus', () => {
    useStore.setState({ contentPins: toggleContentPin(createEmptyContentPins(), 'books', 'book-a') })
    render(<BookListColumn theme="academic" />)
    expect(screen.getByTestId('pinned-section-books')).toBeVisible()
    expect(screen.getAllByTestId('book-card-0')).toHaveLength(1)
    expect(screen.getByTestId('pin-book-book-a')).toHaveClass('opacity-0', 'group-hover:opacity-100', 'group-focus-within:opacity-100')
    fireEvent.click(screen.getByTestId('pin-book-book-a'))
    expect(useStore.getState().selectBook).not.toHaveBeenCalled()
  })


  it('无全书导读时提供按钮，点击只生成导读且不触发选书', () => {
    render(<BookListColumn theme="academic" />)

    const generateBookGuide = useStore.getState().generateBookGuide
    expect(generateBookGuide).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '生成全书导读' }))

    expect(generateBookGuide).toHaveBeenCalledWith('book-a')
    expect(useStore.getState().selectBook).not.toHaveBeenCalled()
  })

  it('当前书在书卡下展开章节，并可折叠和选择章节', () => {
    render(<BookListColumn theme="academic" />)

    fireEvent.click(screen.getByTestId('chapter-row-0'))
    expect(useStore.getState().selectChapter).toHaveBeenCalledWith('book-a/chapters/01.md')

    fireEvent.click(screen.getByTestId('book-card-0'))
    expect(screen.queryByTestId('chapter-row-0')).toBeNull()
    fireEvent.click(screen.getByTestId('book-card-0'))
    expect(screen.getByTestId('chapter-row-0')).toBeTruthy()
  })

  it('点击其他书卡会选中并自动展开，不再提供独立箭头列', async () => {
    const otherToc = [{ title: 'Other Chapter', chapterFile: 'chapters/02.md', chapterIndex: 1, pageRange: [3, 4] }]
    mockIpc.booksChapters.mockResolvedValue(otherToc)
    useStore.setState({
      booksList: [
        ...useStore.getState().booksList,
        { dir: 'book-b', title: 'Book B', importedAt: '2026-10-28T00:00:00.000Z', hasToc: true, chapterCount: 1, parserVersion: 3 },
      ],
    })
    render(<BookListColumn theme="academic" />)

    expect(screen.queryByTestId('book-chapters-toggle-1')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('book-card-1'))

    expect(useStore.getState().selectBook).toHaveBeenCalledWith('book-b')
    expect(screen.getByTestId('book-card-1')).toHaveAttribute('aria-expanded', 'true')
  })

  it('展开非当前书在重解析版本更新后重新读取并显示新目录', async () => {
    const bookAToc = useStore.getState().activeBookToc
    mockIpc.booksChapters
      .mockResolvedValueOnce([{ title: 'Old Chapter', chapterFile: 'chapters/old.md', chapterIndex: 1, pageRange: [1, 2] }])
      .mockResolvedValueOnce([{ title: 'New Chapter', chapterFile: 'chapters/new.md', chapterIndex: 1, pageRange: [1, 2] }])
    useStore.setState({
      booksList: [
        ...useStore.getState().booksList,
        { dir: 'book-b', title: 'Book B', importedAt: '2026-10-28T00:00:00.000Z', hasToc: true, chapterCount: 1, parserVersion: 3 },
      ],
      selectBook: vi.fn(async (dir: string) => {
        const activeBookToc = dir === 'book-b' ? await mockIpc.booksChapters({ bookDir: dir }) : bookAToc
        useStore.setState({ activeBookDir: dir, activeBookToc })
      }),
    })
    render(<BookListColumn theme="academic" />)
    fireEvent.click(screen.getByTestId('book-card-1'))
    expect(await screen.findByText('1. Old Chapter')).toBeTruthy()
    fireEvent.click(screen.getByTestId('book-card-0'))

    act(() => useStore.setState({
      booksList: useStore.getState().booksList.map(book => book.dir === 'book-b' ? { ...book, parserVersion: 4 } : book),
    }))

    expect(await screen.findByText('1. New Chapter')).toBeTruthy()
    expect(screen.queryByText('1. Old Chapter')).toBeNull()
    expect(mockIpc.booksChapters).toHaveBeenCalledTimes(2)
  })

  it('删除书籍后清理目录缓存，同路径重导入可读取新目录', async () => {
    const bookAToc = useStore.getState().activeBookToc
    mockIpc.booksChapters
      .mockResolvedValueOnce([{ title: 'Old Chapter', chapterFile: 'chapters/old.md', chapterIndex: 1, pageRange: [1, 2] }])
      .mockResolvedValueOnce([{ title: 'New Chapter', chapterFile: 'chapters/new.md', chapterIndex: 1, pageRange: [1, 2] }])
    useStore.setState({
      booksList: [
        ...useStore.getState().booksList,
        { dir: 'book-b', title: 'Book B', importedAt: '2026-10-28T00:00:00.000Z', hasToc: true, chapterCount: 1, parserVersion: 3 },
      ],
      selectBook: vi.fn(async (dir: string) => {
        const activeBookToc = dir === 'book-b' ? await mockIpc.booksChapters({ bookDir: dir }) : bookAToc
        useStore.setState({ activeBookDir: dir, activeBookToc })
      }),
    })
    render(<BookListColumn theme="academic" />)
    fireEvent.click(screen.getByTestId('book-card-1'))
    expect(await screen.findByText('1. Old Chapter')).toBeTruthy()
    fireEvent.click(screen.getByTestId('book-card-0'))
    const removedBook = useStore.getState().booksList[1]

    act(() => useStore.setState({ booksList: [useStore.getState().booksList[0]] }))
    act(() => useStore.setState({ booksList: [...useStore.getState().booksList, removedBook] }))

    expect(screen.queryByText('1. Old Chapter')).toBeNull()
    fireEvent.click(screen.getByTestId('book-card-1'))
    expect(await screen.findByText('1. New Chapter')).toBeTruthy()
  })

  it('切换选中书籍后保留各书目录的展开与手动折叠状态', () => {
    useStore.setState({
      booksList: [
        ...useStore.getState().booksList,
        { dir: 'book-b', title: 'Book B', importedAt: '2026-10-28T00:00:00.000Z', hasToc: true, chapterCount: 1, parserVersion: 3 },
        { dir: 'book-c', title: 'Book C', importedAt: '2026-10-29T00:00:00.000Z', hasToc: true, chapterCount: 1, parserVersion: 3 },
      ],
      selectBook: vi.fn(async (dir: string) => {
        useStore.setState({ activeBookDir: dir })
      }),
    })
    render(<BookListColumn theme="academic" />)

    expect(screen.getByTestId('chapter-row-0')).toBeTruthy()
    expect(screen.getByTestId('book-card-1')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByTestId('book-card-2')).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(screen.getByTestId('book-card-1'))

    expect(screen.getByTestId('book-a-chapter-row-0')).toBeTruthy()
    expect(screen.getByTestId('chapter-row-0')).toBeTruthy()
    expect(screen.getByTestId('book-card-2')).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(screen.getByTestId('book-card-0'))
    expect(useStore.getState().selectBook).toHaveBeenLastCalledWith('book-a')
    expect(screen.getByTestId('book-card-0')).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(screen.getByTestId('book-card-0'))
    expect(screen.queryByTestId('book-a-chapter-row-0')).toBeNull()

    fireEvent.click(screen.getByTestId('book-card-2'))

    expect(screen.queryByTestId('book-a-chapter-row-0')).toBeNull()
    expect(screen.getByTestId('book-b-chapter-row-0')).toBeTruthy()
    expect(screen.getByTestId('chapter-row-0')).toBeTruthy()
  })

  it('章节恢复后滚动到当前行', async () => {
    const scrollIntoView = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView })
    mockIpc.booksChapters.mockResolvedValue([{ title: 'Other Chapter', chapterFile: 'chapters/02.md', chapterIndex: 1, pageRange: [3, 4] }])
    useStore.setState({
      booksList: [
        ...useStore.getState().booksList,
        { dir: 'book-b', title: 'Book B', importedAt: '2026-10-28T00:00:00.000Z', hasToc: true, chapterCount: 1, parserVersion: 3 },
      ],
      activeChapter: {
        path: 'book-a/chapters/01.md',
        content: 'x',
        meta: { title: 'Chapter 1', chapterIndex: 1, pageRange: [1, 2] },
      },
    })
    render(<BookListColumn theme="academic" />)

    await vi.waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' }))
  })

  it('最近阅读章节使用无文字圆点标记', () => {
    useStore.setState({ booksLastChapter: 'book-a/chapters/01.md' })
    render(<BookListColumn theme="academic" />)

    const marker = screen.getByTestId('book-recent-chapter-marker')
    expect(marker).toHaveAttribute('title', '最近阅读')
    expect(marker).toHaveClass('rounded-full')
    expect(marker).toHaveTextContent('')
  })

  it('非空章节笔记显示普通笔记标识，空笔记不显示', () => {
    const note = {
      path: 'notes/chapter.md',
      meta: { source: 'book', book: 'Book A', chapter: 'Chapter 1', title: 'Book A · Chapter 1' },
      wordCount: 0,
    }
    useStore.setState({ notesList: [note] } as any)
    const { rerender } = render(<BookListColumn theme="academic" />)

    expect(screen.queryByTestId('book-note-marker')).toBeNull()

    useStore.setState({ notesList: [{ ...note, wordCount: 12 }] } as any)
    rerender(<BookListColumn theme="academic" />)

    expect(screen.getByTestId('book-note-marker')).toHaveAttribute('title', '本章已有笔记')
  })

  it('AI 笔记标识覆盖同一章节的普通笔记标识', () => {
    useStore.setState({
      notesList: [{
        path: 'notes/chapter.md',
        meta: {
          source: 'book', book: 'Book A', chapter: 'Chapter 1', title: 'Book A · Chapter 1',
          ai_generated_at: '2026-11-22T00:00:00.000Z',
        },
        wordCount: 12,
      }],
    } as any)
    render(<BookListColumn theme="academic" />)

    expect(screen.getByTestId('book-ai-note-marker')).toBeTruthy()
    expect(screen.queryByTestId('book-note-marker')).toBeNull()
  })

  it('章节列表直接附属书卡，不显示章节目录标题行', () => {
    render(<BookListColumn theme="academic" />)

    expect(screen.getByTestId('chapter-row-0')).toBeTruthy()
    expect(screen.queryByText('章节目录')).toBeNull()
  })

  it('章节行 hover 提示包含完整章节名', () => {
    const title = 'A very long chapter title that should remain available in full'
    useStore.setState({
      activeBookToc: [{ title, chapterFile: 'chapters/01.md', chapterIndex: 1, pageRange: [1, 2] }],
    })
    render(<BookListColumn theme="academic" />)

    expect(screen.getByTestId('chapter-row-0')).toHaveAttribute('title', title)
  })

  it('按持久化顺序展示书籍，新书排在已有排序之后', () => {
    useStore.setState({
      booksList: [
        ...useStore.getState().booksList,
        { dir: 'book-b', title: 'Book B', importedAt: '2026-10-28T00:00:00.000Z', hasToc: true, chapterCount: 1, parserVersion: 3 },
        { dir: 'book-c', title: 'Book C', importedAt: '2026-10-29T00:00:00.000Z', hasToc: true, chapterCount: 1, parserVersion: 3 },
      ],
      booksOrder: ['book-c', 'book-a'],
    } as any)
    render(<BookListColumn theme="academic" />)

    expect(screen.getByTestId('book-card-0')).toHaveTextContent('Book C')
    expect(screen.getByTestId('book-card-1')).toHaveTextContent('Book A')
    expect(screen.getByTestId('book-card-2')).toHaveTextContent('Book B')
  })

  it('书卡长按后拖拽到目标位置并请求重排', () => {
    vi.useFakeTimers()
    try {
      useStore.setState({
        booksList: [
          ...useStore.getState().booksList,
          { dir: 'book-b', title: 'Book B', importedAt: '2026-10-28T00:00:00.000Z', hasToc: true, chapterCount: 1, parserVersion: 3 },
          { dir: 'book-c', title: 'Book C', importedAt: '2026-10-29T00:00:00.000Z', hasToc: true, chapterCount: 1, parserVersion: 3 },
        ],
      })
      render(<BookListColumn theme="academic" />)
      const source = screen.getByTestId('book-drop-0')
      const dataTransfer = { setData: vi.fn(), getData: vi.fn(() => 'book-a') }

      expect(source).toHaveAttribute('draggable', 'false')
      fireEvent.mouseDown(screen.getByTestId('book-card-0'), { button: 0 })
      fireEvent.mouseMove(screen.getByTestId('book-card-0'), { clientX: 12, clientY: 8 })
      act(() => { vi.advanceTimersByTime(200) })
      expect(source).toHaveAttribute('draggable', 'true')

      fireEvent.dragStart(source, { dataTransfer })
      fireEvent.dragOver(screen.getByTestId('book-drop-2'), { clientY: 10 })
      fireEvent.drop(screen.getByTestId('book-drop-2'), { dataTransfer, clientY: 10 })

      expect(useStore.getState().reorderBook).toHaveBeenCalledWith({
        src: 'book-a', target: 'book-c', position: 'after',
        siblings: ['book-a', 'book-b', 'book-c'],
      })
    } finally {
      vi.useRealTimers()
    }
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

const { useScrollMemoryMock, onScrollMock, readerControlsMock } = vi.hoisted(() => ({
  useScrollMemoryMock: vi.fn(() => ({ onScroll: vi.fn() })),
  onScrollMock: vi.fn(),
  readerControlsMock: vi.fn(() => null),
}))

vi.mock('@/lib/use-scroll-memory', () => ({ useScrollMemory: useScrollMemoryMock }))
vi.mock('@/lib/ipc', () => ({ ipc: { notesCreate: vi.fn() } }))
vi.mock('@/components/md/MarkdownRenderer', () => ({
  MarkdownRenderer: () => <div className="md-body"><div><p>第一段</p><p>第二段</p></div></div>,
}))
vi.mock('@/components/article-assistant/ArticleAnnotations', () => ({ ArticleAnnotations: () => null }))
vi.mock('@/components/article-assistant/AnnotationListButton', () => ({ AnnotationListButton: () => null }))
vi.mock('@/components/article-assistant/ArticleAssistantPanel', () => ({ ArticleAssistantPanel: () => null }))
vi.mock('@/components/briefing/PaintingPlate', () => ({ PaintingPlate: () => null }))
vi.mock('@/components/briefing/BriefingReaderControls', () => ({ BriefingReaderControls: readerControlsMock }))
vi.mock('@/components/Quote', () => ({ Quote: () => null }))

import { BookReader } from '@/components/books/BookReader'
import { useStore } from '@/store'

const chapterPath = 'book-a/chapters/01.md'

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  useScrollMemoryMock.mockReturnValue({ onScroll: onScrollMock })
  useStore.setState({
    activeChapter: {
      path: chapterPath,
      content: '第一段\n\n第二段',
      meta: { title: 'C1', chapterIndex: 1, pageRange: [1, 2] },
    },
    bookContext: null,
    booksList: [],
    activeBookDir: 'book-a',
    briefingFontSize: 'base',
    bookScrollMemory: {},
  } as any)
})

describe('BookReader 阅读记忆与排版', () => {
  it('接线滚动容器、共同定位层与正文排版类', () => {
    render(<BookReader theme="academic" />)

    const scroll = screen.getByTestId('book-reader-scroll')
    expect(scroll).toBeInTheDocument()
    expect(screen.getByTestId('book-chapter-body').parentElement).toHaveClass('relative')
    expect(screen.getByTestId('book-chapter-body')).toHaveClass('book-chapter-reader')

    fireEvent.scroll(scroll)
    expect(onScrollMock).toHaveBeenCalled()
  })

  it('按章节路径和 Markdown 块配置滚动记忆', () => {
    const flushBookScrollPosition = vi.fn()
    useStore.setState({
      flushBookScrollPosition,
      bookScrollMemory: {
        'book-a': { filePath: 'book-a\\chapters\\01.md', blockIndex: 7 },
        'book-b': { filePath: 'book-b/chapters/01.md', blockIndex: 12 },
      },
    } as any)

    render(<BookReader theme="academic" />)

    const options = useScrollMemoryMock.mock.calls[0][0]
    expect(options.memKey).toBe(chapterPath)
    expect(options.getBlocks()).toHaveLength(2)
    expect(options.readSaved(chapterPath)).toBe(7)
    expect(options.readSaved('book-a/chapters/02.md')).toBeUndefined()
    options.flush(chapterPath, 7)
    expect(flushBookScrollPosition).toHaveBeenCalledWith(chapterPath, 7)
  })

  it('Markdown 章节只显示章号，不显示占位页码', () => {
    const chapter = useStore.getState().activeChapter!
    useStore.setState({ activeChapter: { ...chapter, meta: { ...chapter.meta, pageRange: [0, 0] } } })

    render(<BookReader theme="academic" />)

    const meta = screen.getByRole('heading', { name: 'C1' }).parentElement?.nextElementSibling
    expect(meta).not.toBeNull()
    expect(meta).toHaveTextContent('第 1 章')
    expect(meta).not.toHaveTextContent('页')
  })

  it('把章节全文交给常驻工具栏的复制入口，标题旁不再重复显示', () => {
    render(<BookReader theme="academic" />)

    expect(readerControlsMock).toHaveBeenCalledWith(expect.objectContaining({
      copyContent: '第一段\n\n第二段',
      copyTestId: 'book-copy-full-text',
    }), expect.anything())
    expect(screen.queryByTestId('book-copy-full-text')).not.toBeInTheDocument()
  })

  it('沉浸模式滚动条仅在滚动时短暂显示', () => {
    vi.useFakeTimers()
    try {
      useStore.setState({ immersiveMode: true })
      render(<BookReader theme="newspaper" />)
      const scroll = screen.getByTestId('book-reader-scroll')

      expect(scroll).toHaveClass('immersive-reader-scroll')
      expect(scroll).not.toHaveClass('is-scrolling')
      fireEvent.scroll(scroll)
      expect(scroll).toHaveClass('is-scrolling')
      act(() => { vi.advanceTimersByTime(700) })
      expect(scroll).not.toHaveClass('is-scrolling')
    } finally {
      vi.useRealTimers()
    }
  })
})

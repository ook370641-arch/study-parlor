import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const mockIpc = vi.hoisted(() => ({
  notesCreate: vi.fn(),
  notesList: vi.fn(),
  patchState: vi.fn(),
  writingRead: vi.fn(),
}))

vi.mock('@/lib/ipc', () => ({ ipc: mockIpc }))
vi.mock('@/components/article-assistant/GuideSidebar', () => ({ GuideSidebar: () => null }))
vi.mock('@/components/article-assistant/ArticleCompanionBoard', () => ({ ArticleCompanionBoard: () => null }))
vi.mock('@/components/article-assistant/ChatWindow', () => ({ ChatWindow: () => <div data-testid="sidebar-chat-window" /> }))

import { ArticleGuideTabs } from '@/components/article-assistant/ArticleGuideTabs'
import { useStore } from '@/store'
import type { NoteEntry } from '@shared/index'

const article = {
  url: 'https://a.com/post',
  title: '当前博客',
  summary: null,
  publishedAt: null,
  imageUrl: null,
  filePath: '/lib/blog/post.md',
}

const existingNote: NoteEntry = {
  path: 'notes/existing.md',
  meta: {
    title: '已有笔记',
    url: article.url,
    source: 'anthropic',
    rating: 0,
    summary: '',
    highlight: '',
    collected_at: '2026-11-02',
  },
}

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  mockIpc.patchState.mockResolvedValue(undefined)
  mockIpc.writingRead.mockResolvedValue({ ok: true, value: { body: '' } })
  useStore.setState({
    articlePanelMode: { anthropic: 'companion', book: 'companion' },
    anthropicReaderFilePath: article.filePath,
    anthropicBlogCache: { lastFetchedAt: null, articles: [article], loading: false, error: null, sectionStatus: {} },
    activeBookDir: 'book-a',
    booksList: [{ dir: 'book-a', title: 'Book A', importedAt: '2026-11-02', hasToc: true, chapterCount: 1 }],
    activeChapter: { path: '/lib/books/book-a/chapters/01.md', content: '', meta: { title: 'Chapter 1', chapterIndex: 1, pageRange: [1, 2] } },
    notesList: [existingNote],
    articleCompanion: null,
    articleCompanionMap: {},
    assistantPlacement: 'floating',
    assistantSession: { isOpen: false },
  })
})

describe('对照页笔记快捷入口', () => {
  it('四个右栏页签之间显示三条竖向分隔线', () => {
    render(<ArticleGuideTabs source="anthropic" />)

    expect(screen.getAllByTestId('article-panel-tab-divider')).toHaveLength(3)
  })

  it('根据新建或打开已有笔记显示不同的 hover 文案', () => {
    const existing = render(<ArticleGuideTabs source="anthropic" />)
    const openShortcut = screen.getByTestId('article-note-shortcut-anthropic')
    expect(openShortcut).toHaveAttribute('aria-label', '打开已有文章笔记')
    expect(openShortcut.parentElement).toHaveAttribute('title', '打开已有文章笔记')
    existing.unmount()

    useStore.setState({ notesList: [] })
    render(<ArticleGuideTabs source="book" />)
    const createShortcut = screen.getByTestId('article-note-shortcut-book')
    expect(createShortcut).toHaveAttribute('aria-label', '新建当前章节笔记')
    expect(createShortcut.parentElement).toHaveAttribute('title', '新建当前章节笔记')
  })

  it('报纸版式页签与笔记按钮使用深色样式', () => {
    render(<ArticleGuideTabs source="anthropic" theme="newspaper" />)

    const tab = screen.getByTestId('article-panel-tab-companion-anthropic')
    const shortcut = screen.getByTestId('article-note-shortcut-anthropic')
    expect(tab.className).not.toContain('text-parchment')
    expect(tab).toHaveClass('text-[#8a3a3a]')
    expect(shortcut.className).not.toContain('text-parchment')
    expect(shortcut).toHaveClass('border-[#1a1a1a]/15')
  })

  it('博客已有对应笔记时直接在对照槽打开，不重复创建', async () => {
    render(<ArticleGuideTabs source="anthropic" />)

    const shortcut = screen.getByTestId('article-note-shortcut-anthropic')
    expect(shortcut.querySelector('svg')).not.toBeNull()
    expect(shortcut).toHaveClass('h-9', 'w-9')
    expect(shortcut.querySelector('svg')).toHaveAttribute('width', '20')
    expect(shortcut.parentElement?.parentElement).toHaveClass('relative')
    expect(screen.getByTestId('article-panel-tab-companion-anthropic')).toHaveClass('text-xs')
    expect(shortcut).not.toHaveTextContent('笔记')
    fireEvent.click(shortcut)

    await waitFor(() => expect(useStore.getState().articleCompanion?.filePath).toBe(existingNote.path))
    expect(mockIpc.notesCreate).not.toHaveBeenCalled()
  })

  it('书籍章节没有对应笔记时自动新建并放进对照槽', async () => {
    useStore.setState({ notesList: [] })
    mockIpc.notesCreate.mockResolvedValue({ path: 'notes/chapter-1.md' })
    mockIpc.notesList.mockResolvedValue([])
    render(<ArticleGuideTabs source="book" />)

    fireEvent.click(screen.getByTestId('article-note-shortcut-book'))

    await waitFor(() => expect(useStore.getState().articleCompanion?.filePath).toBe('notes/chapter-1.md'))
    expect(mockIpc.notesCreate).toHaveBeenCalledWith({
      title: 'Book A · Chapter 1',
      url: '',
      source: 'book',
      book: 'Book A',
    })
  })

  it('当前对照已是对应笔记时禁用快捷入口', () => {
    useStore.setState({
      articleCompanion: {
        key: article.filePath,
        filePath: existingNote.path,
        kind: 'md',
        body: '',
        readonly: false,
        dirty: false,
        saving: 'idle',
      },
    })
    render(<ArticleGuideTabs source="anthropic" />)

    const shortcut = screen.getByTestId('article-note-shortcut-anthropic')
    expect(shortcut).toBeDisabled()
    expect(shortcut.parentElement).toHaveAttribute('title', '打开已有文章笔记')
  })

  it('博客文章不在远程发现缓存时仍能生成对应笔记（本地库打开的老文章）', async () => {
    useStore.setState({
      anthropicBlogCache: { lastFetchedAt: null, articles: [], loading: false, error: null, sectionStatus: {} },
      anthropicReaderTitle: '本地老文章',
      anthropicReaderSourceUrl: article.url,
      notesList: [],
    })
    mockIpc.notesCreate.mockResolvedValue({ path: 'notes/new-note.md' })
    mockIpc.notesList.mockResolvedValue([])
    render(<ArticleGuideTabs source="anthropic" />)

    const shortcut = screen.getByTestId('article-note-shortcut-anthropic')
    expect(shortcut).toBeEnabled()
    fireEvent.click(shortcut)

    await waitFor(() => expect(useStore.getState().articleCompanion?.filePath).toBe('notes/new-note.md'))
    expect(mockIpc.notesCreate).toHaveBeenCalledWith({ title: '本地老文章', url: article.url, source: 'anthropic' })
  })

  it('远程缓存未命中时按本地 sourceUrl 匹配已有笔记，不重复创建', async () => {
    useStore.setState({
      anthropicBlogCache: { lastFetchedAt: null, articles: [], loading: false, error: null, sectionStatus: {} },
      anthropicReaderTitle: '本地老文章',
      anthropicReaderSourceUrl: article.url,
    })
    render(<ArticleGuideTabs source="anthropic" />)

    fireEvent.click(screen.getByTestId('article-note-shortcut-anthropic'))

    await waitFor(() => expect(useStore.getState().articleCompanion?.filePath).toBe(existingNote.path))
    expect(mockIpc.notesCreate).not.toHaveBeenCalled()
  })

  it('旁读进入四等分右栏页签，切回导读只改变可见形态不清会话', () => {
    render(<ArticleGuideTabs source="anthropic" />)

    const tabs = screen.getByTestId('article-panel-tabs')
    expect(tabs).toHaveClass('grid', 'grid-cols-4')
    fireEvent.click(screen.getByTestId('article-panel-tab-assistant-anthropic'))

    expect(useStore.getState().assistantPlacement).toBe('sidebar')
    expect(useStore.getState().assistantSession?.isOpen).toBe(true)
    expect(screen.getByTestId('sidebar-chat-window')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('article-panel-tab-guide-anthropic'))
    expect(useStore.getState().assistantSession?.isOpen).toBe(false)
    expect(useStore.getState().assistantSession).not.toBeNull()
    expect(screen.queryByTestId('sidebar-chat-window')).not.toBeInTheDocument()
  })
})

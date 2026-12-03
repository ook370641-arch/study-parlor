import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockIpc = vi.hoisted(() => ({
  patchState: vi.fn(async () => undefined),
  writingRead: vi.fn(),
  writingWrite: vi.fn(),
  notesList: vi.fn(),
  booksReadChapter: vi.fn(),
}))
vi.mock('@/lib/ipc', () => ({ ipc: mockIpc }))

import { useStore } from '@/store'
import type { AnthropicArticleMeta, BookEntry, NoteEntry } from '@shared/index'

const A = '/lib/blog/a.md'
const B = '/lib/blog/b.md'
const CHAPTER_A = '/lib/books/demo/chapters/a.md'
const CHAPTER_B = '/lib/books/demo/chapters/b.md'

const article = (filePath: string, url: string): AnthropicArticleMeta => ({
  url, title: filePath, summary: null, publishedAt: null, imageUrl: null, isSaved: true, filePath,
})
const note = (path: string, meta: Partial<NoteEntry['meta']>): NoteEntry => ({
  path,
  meta: { title: path, url: '', source: 'anthropic', rating: 0, summary: '', highlight: '', collected_at: '2026-12-01', ...meta },
})
const book: BookEntry = { dir: '/lib/books/demo', title: 'Demo', importedAt: '2026-12-01', hasToc: true, chapterCount: 2 }
const companion = (key: string, filePath: string) => ({
  key, filePath, kind: 'md' as const, body: filePath, readonly: false, dirty: false, saving: 'idle' as const,
})

beforeEach(() => {
  vi.clearAllMocks()
  mockIpc.writingRead.mockImplementation(async ({ path }: { path: string }) => ({ ok: true, value: { frontmatter: {}, body: path } }))
  mockIpc.writingWrite.mockResolvedValue({ ok: true, value: null })
  mockIpc.notesList.mockResolvedValue([])
  mockIpc.booksReadChapter.mockImplementation(async ({ chapterPath }: { chapterPath: string }) => ({
    content: chapterPath,
    meta: { title: chapterPath.endsWith('/a.md') ? 'A' : 'B', chapterIndex: 1, pageRange: [1, 2] },
  }))
  useStore.setState({
    articlePanelMode: { anthropic: 'guide', book: 'guide' },
    articleCompanion: null,
    articleCompanionMap: {},
    lastArticleCompanion: null,
    notesList: [],
    anthropicReaderFilePath: null,
    anthropicReaderBody: null,
    anthropicReaderTitle: null,
    anthropicReaderSourceUrl: null,
    anthropicBlogCache: { lastFetchedAt: null, articles: [article(A, 'https://a.test/post'), article(B, 'https://b.test/post')], loading: false, error: null, sectionStatus: {} },
    booksList: [book],
    activeBookDir: book.dir,
    activeBookToc: [],
    activeChapter: null,
    booksLastChapters: {},
    bookScrollMemory: {},
    briefingSource: 'book',
  } as any)
})

describe('博客对照映射', () => {
  it('进入对照页签时打开当前文章对应笔记，但不自动创建', async () => {
    useStore.setState({ anthropicReaderFilePath: A, notesList: [note('notes/a.md', { url: 'https://a.test/post' })] })

    useStore.getState().setArticlePanelMode('anthropic', 'companion')

    await vi.waitFor(() => expect(useStore.getState().articleCompanion?.filePath).toBe('notes/a.md'))
    expect(useStore.getState().articleCompanion?.key).toBe(A)
  })

  it('切到无笔记且无显式映射的文章时清空旧对照', async () => {
    useStore.setState({
      articlePanelMode: { anthropic: 'companion', book: 'guide' },
      articleCompanion: companion(A, 'notes/a.md'),
    })

    await useStore.getState().openAnthropicReader(B)

    expect(useStore.getState().articleCompanion).toBeNull()
  })

  it('显式映射优先于对应笔记', async () => {
    useStore.setState({
      articlePanelMode: { anthropic: 'companion', book: 'guide' },
      articleCompanionMap: { [A]: 'notes/custom.md' },
      notesList: [note('notes/a.md', { url: 'https://a.test/post' })],
    })

    await useStore.getState().openAnthropicReader(A)

    expect(useStore.getState().articleCompanion?.filePath).toBe('notes/custom.md')
  })

  it('从书籍来源返回博客时同步到博客自己的对照', async () => {
    useStore.setState({
      articlePanelMode: { anthropic: 'companion', book: 'companion' },
      anthropicReaderFilePath: A,
      articleCompanion: companion(CHAPTER_A, 'notes/chapter-a.md'),
      notesList: [note('notes/a.md', { url: 'https://a.test/post' })],
    })

    await useStore.getState().setBriefingSource('anthropic')

    await vi.waitFor(() => expect(useStore.getState().articleCompanion).toMatchObject({ key: A, filePath: 'notes/a.md' }))
  })

  it('快速切到无映射文章后，迟到的旧读取不能回填', async () => {
    let resolveOld!: (value: unknown) => void
    mockIpc.writingRead.mockImplementation(({ path }: { path: string }) => path === 'notes/a.md'
      ? new Promise(resolve => { resolveOld = resolve })
      : Promise.resolve({ ok: true, value: { frontmatter: {}, body: path } }))
    useStore.setState({
      articlePanelMode: { anthropic: 'companion', book: 'guide' },
      notesList: [note('notes/a.md', { url: 'https://a.test/post' })],
    })

    const oldOpen = useStore.getState().openAnthropicReader(A)
    await vi.waitFor(() => expect(mockIpc.writingRead).toHaveBeenCalledWith({ path: 'notes/a.md' }))
    await useStore.getState().openAnthropicReader(B)
    resolveOld({ ok: true, value: { frontmatter: {}, body: 'late A' } })
    await oldOpen

    expect(useStore.getState().anthropicReaderFilePath).toBe(B)
    expect(useStore.getState().articleCompanion).toBeNull()
  })

  it('启动恢复主文时不绕过 lastArticleCompanion 的显式关闭语义', async () => {
    useStore.setState({
      articlePanelMode: { anthropic: 'companion', book: 'guide' },
      notesList: [note('notes/a.md', { url: 'https://a.test/post' })],
    })

    await useStore.getState().openAnthropicReader(A, { restoreCompanion: false })

    expect(useStore.getState().articleCompanion).toBeNull()
    expect(mockIpc.writingRead).not.toHaveBeenCalled()
  })
})

describe('书籍章节对照映射', () => {
  it('有章节笔记则打开，切到无笔记章节则清空', async () => {
    useStore.setState({
      articlePanelMode: { anthropic: 'guide', book: 'companion' },
      notesList: [
        note('notes/whole.md', { source: 'book', book: 'Demo', bookScope: 'whole', title: 'Demo · 整书笔记' }),
        note('notes/annotation.md', { source: 'book', book: 'Demo', chapter: 'A', title: 'Demo · A · 标注' }),
        note('notes/chapter-a.md', { source: 'book', book: 'Demo', chapter: 'A', title: 'Demo · A' }),
      ],
    })

    await useStore.getState().selectChapter(CHAPTER_A)
    expect(useStore.getState().articleCompanion).toMatchObject({ key: CHAPTER_A, filePath: 'notes/chapter-a.md' })

    await useStore.getState().selectChapter(CHAPTER_B)
    expect(useStore.getState().articleCompanion).toBeNull()
  })
})

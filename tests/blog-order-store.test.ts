import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn(),
    getState: vi.fn(),
    anthropicCollectionReorder: vi.fn(),
    anthropicImportArticle: vi.fn(),
    anthropicCancelImport: vi.fn(),
  },
}))
vi.mock('@/lib/paintings', () => ({ manifest: [], pickRandom: vi.fn(() => null) }))

import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { deriveBlogMineGroups } from '@/lib/blog-groups'
import type { BlogCollectionFile, BlogReorderRequest } from '@shared/index'

const previous: BlogCollectionFile = {
  version: 1,
  entries: [],
  dismissed: [],
  history: [],
  read: [],
  order: { groups: ['saved', 'read', 'favorite'], saved: ['a', 'b'], read: [], favorite: [] },
}
const request: BlogReorderRequest = {
  kind: 'article',
  group: 'saved',
  sourceUrl: 'a',
  targetUrl: 'b',
  placement: 'after',
}

describe('blog reorder store action', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useStore.setState({ blogCollection: previous, toast: null })
  })

  it('成功时使用主进程返回的完整 collection', async () => {
    const serverCollection: BlogCollectionFile = {
      ...previous,
      order: { ...previous.order!, saved: ['from-server'] },
    }
    vi.mocked(ipc.anthropicCollectionReorder).mockResolvedValue({ ok: true, collection: serverCollection })

    await useStore.getState().reorderBlog(request)

    expect(ipc.anthropicCollectionReorder).toHaveBeenCalledWith(request)
    expect(useStore.getState().blogCollection).toEqual(serverCollection)
  })

  it('失败时恢复拖拽前顺序并提示保存失败', async () => {
    vi.mocked(ipc.anthropicCollectionReorder).mockResolvedValue({ ok: false, message: 'disk full' })

    await useStore.getState().reorderBlog(request)

    expect(useStore.getState().blogCollection).toEqual(previous)
    expect(useStore.getState().toast?.message).toBe('排序保存失败，请重试')
  })

  it('导入成功时同步主进程返回的共享顺序', async () => {
    const serverCollection: BlogCollectionFile = {
      ...previous,
      order: { ...previous.order!, saved: ['a'] },
    }
    useStore.setState({
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [{ url: 'a', title: 'A', summary: null, publishedAt: null, imageUrl: null, isSaved: false }],
        loading: false,
        error: null,
      },
    })
    vi.mocked(ipc.anthropicImportArticle).mockResolvedValue({
      ok: true,
      filePath: 'a.md',
      wasAlreadySaved: false,
      collection: serverCollection,
    })

    await useStore.getState().importAnthropicArticle('a')

    expect(useStore.getState().blogCollection).toEqual(serverCollection)
    expect(useStore.getState().anthropicBlogCache.articles[0].importing).toBe(false)
  })

  it('相关博客卡片仅保存时不切换当前主文', async () => {
    useStore.setState({
      anthropicReaderFilePath: 'current.md',
      anthropicReaderBody: '当前正文',
      lastAnthropicReaderFile: 'current.md',
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [{ url: 'a', title: 'A', summary: null, publishedAt: null, imageUrl: null, isSaved: false }],
        loading: false, error: null, sectionStatus: {},
      },
    })
    vi.mocked(ipc.anthropicImportArticle).mockResolvedValue({
      ok: true, filePath: 'a.md', wasAlreadySaved: false, collection: previous,
    })

    await useStore.getState().importAnthropicArticle('a', { open: false })

    expect(useStore.getState().anthropicReaderFilePath).toBe('current.md')
    expect(useStore.getState().anthropicReaderBody).toBe('当前正文')
    expect(useStore.getState().lastAnthropicReaderFile).toBe('current.md')
  })

  it('导入开始立即进入已保存，失败后移除临时占位', async () => {
    const emptyCollection: BlogCollectionFile = {
      ...previous,
      order: { groups: ['saved', 'read', 'favorite'], saved: [], read: [], favorite: [] },
    }
    useStore.setState({
      blogCollection: emptyCollection,
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [{ url: 'a', title: 'A', summary: null, publishedAt: null, imageUrl: null, isSaved: false }],
        loading: false,
        error: null,
      },
    })
    let finishImport!: (result: { ok: false; message: string }) => void
    vi.mocked(ipc.anthropicImportArticle).mockImplementation(() => new Promise(resolve => {
      finishImport = resolve
    }))

    const pending = useStore.getState().importAnthropicArticle('a')
    const during = useStore.getState().anthropicBlogCache.articles[0]
    const savedDuring = deriveBlogMineGroups(
      useStore.getState().anthropicBlogCache.articles,
      useStore.getState().blogCollection
    ).saved.map(article => article.url)
    finishImport({ ok: false, message: '请求超时' })
    await pending

    expect(during.importing).toBe(true)
    expect(savedDuring).toEqual(['a'])
    expect(useStore.getState().anthropicBlogCache.articles[0].importing).toBe(false)
    expect(deriveBlogMineGroups(
      useStore.getState().anthropicBlogCache.articles,
      useStore.getState().blogCollection
    ).saved).toEqual([])
  })

  it('取消导入立即清除已保存中的临时占位', async () => {
    const emptyCollection: BlogCollectionFile = {
      ...previous,
      order: { groups: ['saved', 'read', 'favorite'], saved: [], read: [], favorite: [] },
    }
    useStore.setState({
      blogCollection: emptyCollection,
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [{ url: 'a', title: 'A', summary: null, publishedAt: null, imageUrl: null, isSaved: false, importing: true }],
        loading: false,
        error: null,
      },
    })

    await useStore.getState().cancelAnthropicImport('a')

    expect(useStore.getState().anthropicBlogCache.articles[0].importing).toBe(false)
    expect(deriveBlogMineGroups(
      useStore.getState().anthropicBlogCache.articles,
      useStore.getState().blogCollection
    ).saved).toEqual([])
  })

  it('集合尚未载入 order 时按当前文章派生后再排序', async () => {
    useStore.setState({
      blogCollection: { ...previous, order: undefined },
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: ['a', 'b'].map(url => ({ url, title: url, summary: null, publishedAt: null, imageUrl: null, isSaved: true, filePath: `${url}.md` })),
        loading: false,
        error: null,
      },
    })
    const serverCollection: BlogCollectionFile = {
      ...previous,
      order: { ...previous.order!, saved: ['b', 'a'] },
    }
    vi.mocked(ipc.anthropicCollectionReorder).mockResolvedValue({ ok: true, collection: serverCollection })

    await useStore.getState().reorderBlog(request)

    expect(ipc.anthropicCollectionReorder).toHaveBeenCalledWith(request)
    expect(useStore.getState().blogCollection).toEqual(serverCollection)
  })
})

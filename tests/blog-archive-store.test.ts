import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    anthropicCollectionArchive: vi.fn(),
    anthropicCollectionRestore: vi.fn(),
  },
}))

import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import type { AnthropicArticleMeta, BlogCollectionFile } from '@shared/index'

const article: AnthropicArticleMeta = {
  url: 'a', title: 'A', summary: null, publishedAt: null, imageUrl: null, isSaved: true, filePath: 'a.md',
}
const archivedCollection: BlogCollectionFile = {
  version: 1, entries: [], dismissed: [], history: [], read: [],
  archived: [{ sourceUrl: 'a', title: 'A', filePath: 'a.md', publishedAt: null, imageUrl: null, archivedAt: 'now' }],
}

describe('博客归档 store', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useStore.setState({ blogCollection: { version: 1, entries: [], dismissed: [], history: [], read: [] } } as any)
  })

  it('归档使用主进程返回的快照，不关闭当前正文', async () => {
    vi.mocked(ipc.anthropicCollectionArchive).mockResolvedValue({ ok: true, collection: archivedCollection })
    useStore.setState({ anthropicReaderFilePath: 'a.md' } as any)

    await useStore.getState().archiveBlogArticle(article)

    expect(ipc.anthropicCollectionArchive).toHaveBeenCalledWith({ article })
    expect(useStore.getState().blogCollection).toBe(archivedCollection)
    expect(useStore.getState().anthropicReaderFilePath).toBe('a.md')
  })

  it('恢复后使用主进程返回的收藏状态', async () => {
    const restored = { ...archivedCollection, archived: [] }
    vi.mocked(ipc.anthropicCollectionRestore).mockResolvedValue({ ok: true, collection: restored })
    useStore.setState({ blogCollection: archivedCollection } as any)

    await useStore.getState().restoreBlogArticle('a')

    expect(ipc.anthropicCollectionRestore).toHaveBeenCalledWith({ sourceUrl: 'a' })
    expect(useStore.getState().blogCollection).toBe(restored)
  })
})

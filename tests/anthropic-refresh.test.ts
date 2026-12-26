import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  state: {
    anthropicBlogCache: {
      lastFetchedAt: 'old', articles: [{ url: 'https://a/1', title: '旧', summary: 's', publishedAt: null, imageUrl: null }],
      loading: false, error: null, sectionStatus: {}, articleMetaCache: { u: { title: 't' } },
    } as any,
  },
  patchState: vi.fn(),
  discoverArticles: vi.fn(),
}))

vi.mock('../electron/ipc/state', () => ({
  getCurrentState: () => mocks.state,
  patchState: mocks.patchState.mockImplementation(async (p: any) => { mocks.state = { ...mocks.state, ...p } }),
}))
vi.mock('../electron/lib/anthropic-scraper', async () => {
  const actual = await vi.importActual<any>('../electron/lib/anthropic-scraper')
  return { ...actual, discoverArticles: mocks.discoverArticles }
})

import { runAnthropicBlogRefresh } from '@electron/lib/anthropic-refresh'

describe('A 社博客共享刷新服务（博客页与每日轮询共用）', () => {
  beforeEach(() => {
    mocks.patchState.mockClear()
    mocks.discoverArticles.mockReset()
    mocks.state.anthropicBlogCache = {
      lastFetchedAt: 'old', articles: [{ url: 'https://a/1', title: '旧', summary: 's', publishedAt: null, imageUrl: null }],
      loading: false, error: null, sectionStatus: {}, articleMetaCache: { u: { title: 't' } },
    } as any
  })

  it('复用 discoverArticles、合并回填批次并落 state 缓存，同时发出回填事件', async () => {
    const backfill = [{ url: 'https://a/2', title: '回填文', summary: 'b', publishedAt: null, imageUrl: null }]
    mocks.discoverArticles.mockImplementation(async (_lib: string, opts: any) => {
      opts.onBackfill?.(backfill, { u: { title: 't' }, bf: { title: 'b' } })
      return { lastFetchedAt: 'now', articles: [{ url: 'https://a/1', title: '旧', summary: 's', publishedAt: null, imageUrl: null }], sectionStatus: { engineering: { fetchedAt: 'now', error: null } } }
    })
    const emitted: any[] = []
    const res = await runAnthropicBlogRefresh({ libraryPath: '/tmp/lib', emitBackfill: a => emitted.push(a) })
    expect(res.ok).toBe(true)
    expect(res.articles?.map(a => a.url).sort()).toEqual(['https://a/1', 'https://a/2'])
    expect(emitted).toHaveLength(1)
    expect(mocks.state.anthropicBlogCache.articles).toHaveLength(2)
    expect(mocks.state.anthropicBlogCache.loading).toBe(false)
    expect(mocks.discoverArticles.mock.calls[0][1].metaCache).toBeTruthy()
  })

  it('抓取失败时保留旧列表、写 error 状态并返回结构化错误', async () => {
    mocks.discoverArticles.mockRejectedValue(new Error('NETWORK_ERROR: offline'))
    const res = await runAnthropicBlogRefresh({ libraryPath: '/tmp/lib' })
    expect(res.ok).toBe(false)
    expect(mocks.state.anthropicBlogCache.loading).toBe(false)
    expect(mocks.state.anthropicBlogCache.articles).toHaveLength(1)
    expect(mocks.state.anthropicBlogCache.error?.code).toBe('network-error')
  })

  it('并发刷新共享同一次真实 discover，两边的 backfill 回调都收到批次', async () => {
    let release!: () => void
    const gate = new Promise<void>(r => { release = r })
    const batch = [{ url: 'https://a/9', title: '并发回填', summary: 'b', publishedAt: null, imageUrl: null }]
    mocks.discoverArticles.mockImplementation(async (_lib: string, opts: any) => {
      await gate
      opts.onBackfill?.(batch, {})
      return { lastFetchedAt: 'now', articles: batch, sectionStatus: {} }
    })
    const e1: any[] = [], e2: any[] = []
    const p1 = runAnthropicBlogRefresh({ libraryPath: '/tmp/lib', emitBackfill: a => e1.push(a) })
    const p2 = runAnthropicBlogRefresh({ libraryPath: '/tmp/lib', emitBackfill: a => e2.push(a) })
    await new Promise(r => setTimeout(r, 10))
    release()
    const [r1, r2] = await Promise.all([p1, p2])
    expect(r1.ok && r2.ok).toBe(true)
    expect(mocks.discoverArticles).toHaveBeenCalledTimes(1)
    expect(e1).toHaveLength(1)
    expect(e2).toHaveLength(1)
  })
})

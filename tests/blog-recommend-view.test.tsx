import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const mockIpc = vi.hoisted(() => ({
  readMd: vi.fn().mockResolvedValue({ frontmatter: { title: 'x' }, body: '正文' }),
  anthropicCollectionRemoveBatch: vi.fn(),
  anthropicCollectionMarkRead: vi.fn().mockResolvedValue({ ok: true }),
}))
vi.mock('@/lib/ipc', () => ({ ipc: mockIpc }))

import { useStore } from '@/store'
import { BlogRecommendView } from '@/components/anthropic/BlogRecommendView'
import type { BlogCollectionFile } from '@/types'

const pick = (n: number) => ({
  sourceUrl: `https://anthropic.com/p${n}`, title: `文章${n}`, filePath: `lib/p${n}.md`,
  reason: `理由${n}`, gap: '缺口一', guide: `导读${n}`,
})
const collectionWith = (history: BlogCollectionFile['history']): BlogCollectionFile => ({
  version: 1, entries: [], dismissed: [], history, read: [],
})
const newBatch = {
  batch: 2, generatedAt: '2026-08-30T00:15:50.000Z', focus: '评测集构建',
  note: '避开纯理论文章',
  profile: '画像全文', gaps: ['缺口一'], queries: ['evaluation'], searchUsed: true,
  picks: [pick(1), pick(2)],
}
const oldBatch = { batch: 1, generatedAt: '2026-08-01T00:00:00.000Z', profile: '旧画像', gaps: ['旧缺口'], queries: ['q'], searchUsed: false }

describe('BlogRecommendView', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    useStore.setState({
      blogCollection: collectionWith([newBatch, oldBatch]),
      anthropicBlogCache: {
        lastFetchedAt: null,
        articles: [],
        loading: false,
        error: null,
        sectionStatus: {},
        articleMetaCache: {},
      },
      recommendViewBatch: 2,
      recommendRunning: false,
      recommendStage: null,
      briefingFontSize: 'base',
      openRecommendView: vi.fn((b: number) => useStore.setState({ recommendViewBatch: b })),
      selectRecommendBatch: vi.fn((b: number) => useStore.setState({ recommendViewBatch: b })),
      closeRecommendView: vi.fn(() => useStore.setState({ recommendViewBatch: null })),
      cancelBlogRecommend: vi.fn(),
      removeBlogBatch: vi.fn(),
      toggleBlogCollection: vi.fn(),
      toggleBlogRead: vi.fn(),
      openAnthropicReader: vi.fn(),
      showToast: vi.fn(),
    } as any)
  })

  it('渲染核心方向/画像/知识缺口/逐篇导读与理由', () => {
    render(<BlogRecommendView theme="academic" />)
    expect(screen.getByTestId('blog-rec-view')).toBeInTheDocument()
    expect(screen.getAllByText(/评测集构建/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/缺口一/).length).toBeGreaterThan(0)
    expect(screen.getByText('导读1')).toBeInTheDocument()
    expect(screen.getByText(/理由1/)).toBeInTheDocument()
    expect(screen.getByTestId('blog-rec-note')).toHaveTextContent('避开纯理论文章')
    fireEvent.click(screen.getByTestId('blog-rec-reason-toggle'))
    expect(screen.getByText('画像全文')).toBeInTheDocument()
  })

  it('批次列表可直接切换，并展示各批核心方向', () => {
    render(<BlogRecommendView theme="academic" />)
    expect(screen.getByTestId('blog-rec-batch-2')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('blog-rec-batch-1')).toHaveTextContent('第 1 批')

    fireEvent.click(screen.getByTestId('blog-rec-batch-1'))

    expect(useStore.getState().selectRecommendBatch).toHaveBeenCalledWith(1)
    expect(screen.getByText('旧画像')).toBeInTheDocument()
  })

  it('删除本批调用 removeBlogBatch', () => {
    render(<BlogRecommendView theme="academic" />)
    fireEvent.click(screen.getByTestId('blog-rec-delete-batch'))
    expect(useStore.getState().removeBlogBatch).toHaveBeenCalledWith(2)
  })

  it('无历史时渲染空态引导', () => {
    useStore.setState({ blogCollection: collectionWith([]), recommendViewBatch: 1 } as any)
    render(<BlogRecommendView theme="academic" />)
    expect(screen.getByTestId('blog-rec-empty')).toBeInTheDocument()
  })

  it('逐篇卡片点标题打开阅读器', async () => {
    render(<BlogRecommendView theme="academic" />)
    fireEvent.click(screen.getByTestId('blog-rec-pick-https://anthropic.com/p1'))
    await waitFor(() => expect(mockIpc.readMd).toHaveBeenCalledWith('lib/p1.md'))
    expect(useStore.getState().openAnthropicReader).toHaveBeenCalledWith('lib/p1.md')
  })

  it('逐篇封面与标题一样打开阅读器', async () => {
    render(<BlogRecommendView theme="academic" />)
    fireEvent.click(screen.getByTestId('blog-rec-cover-button-https://anthropic.com/p1'))
    await waitFor(() => expect(mockIpc.readMd).toHaveBeenCalledWith('lib/p1.md'))
    expect(useStore.getState().openAnthropicReader).toHaveBeenCalledWith('lib/p1.md')
  })

  it('单篇横卡默认展示封面、导读、独立推荐理由和对应缺口', () => {
    const imageUrl = 'https://cdn.example.com/p1.png'
    useStore.setState({
      anthropicBlogCache: {
        ...useStore.getState().anthropicBlogCache,
        articles: [{
          url: 'https://anthropic.com/p1', title: '文章1', summary: null, publishedAt: null,
          imageUrl, isSaved: true, filePath: 'lib/p1.md',
        }],
      },
    } as any)
    render(<BlogRecommendView theme="academic" />)

    expect(screen.getByTestId('blog-rec-cover-https://anthropic.com/p1').tagName).toBe('IMG')
    expect(screen.getByTestId('blog-rec-cover-https://anthropic.com/p1')).toHaveAttribute('src', imageUrl)
    expect(screen.getByTestId('blog-rec-guide-https://anthropic.com/p1')).toHaveTextContent('导读1')
    expect(screen.getByTestId('blog-rec-reason-https://anthropic.com/p1')).toHaveTextContent('理由1')
    expect(screen.getByTestId('blog-rec-gap-https://anthropic.com/p1')).toHaveTextContent('缺口一')
  })

  it('文章列表未命中时使用已持久化的文章元数据封面', () => {
    const imageUrl = 'https://cdn.example.com/p1-meta.png'
    useStore.setState({
      anthropicBlogCache: {
        ...useStore.getState().anthropicBlogCache,
        articleMetaCache: {
          'https://anthropic.com/p1': { title: '文章1', publishedAt: null, summary: null, imageUrl },
        },
      },
    } as any)

    render(<BlogRecommendView theme="academic" />)

    expect(screen.getByTestId('blog-rec-cover-https://anthropic.com/p1').tagName).toBe('IMG')
    expect(screen.getByTestId('blog-rec-cover-https://anthropic.com/p1')).toHaveAttribute('src', imageUrl)
  })

  it('文章没有封面时保留 Anthropic 占位', () => {
    render(<BlogRecommendView theme="academic" />)

    expect(screen.getByTestId('blog-rec-cover-https://anthropic.com/p1').tagName).toBe('DIV')
    expect(screen.getByTestId('blog-rec-cover-https://anthropic.com/p1')).toHaveTextContent('Anthropic')
  })

  it('本批备注独立展示，推荐依据按需展开', () => {
    render(<BlogRecommendView theme="academic" />)

    expect(screen.getByTestId('blog-rec-batch-note')).toHaveTextContent('避开纯理论文章')
    expect(screen.queryByTestId('blog-rec-reason-panel')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('blog-rec-reason-toggle'))
    expect(screen.getByTestId('blog-rec-reason-panel')).toBeInTheDocument()
  })

  it('运行中展示真实阶段步进和取消入口', () => {
    useStore.setState({ recommendRunning: true, recommendStage: 'search' } as any)
    render(<BlogRecommendView theme="academic" />)

    expect(screen.getByTestId('blog-rec-progress')).toBeInTheDocument()
    expect(screen.getByTestId('blog-rec-stage-context')).toHaveAttribute('data-state', 'done')
    expect(screen.getByTestId('blog-rec-stage-profile')).toHaveAttribute('data-state', 'done')
    expect(screen.getByTestId('blog-rec-stage-search')).toHaveAttribute('data-state', 'current')
    expect(screen.getByTestId('blog-rec-stage-pick')).toHaveAttribute('data-state', 'pending')
    fireEvent.click(screen.getByTestId('blog-rec-progress-cancel'))
    expect(useStore.getState().cancelBlogRecommend).toHaveBeenCalledTimes(1)
  })

  it('旧批次没有单篇快照时明确降级而非留白', () => {
    useStore.setState({ recommendViewBatch: 1 } as any)
    render(<BlogRecommendView theme="academic" />)

    expect(screen.getByTestId('blog-rec-legacy')).toHaveTextContent('旧批次未保存单篇推荐详情')
    expect(screen.getByTestId('blog-rec-reason-panel')).toBeInTheDocument()
  })
})

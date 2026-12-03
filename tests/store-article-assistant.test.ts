import { describe, expect, it, vi, beforeEach } from 'vitest'

// Mock ipc before importing store
vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn(),
    articleAssistantReadGuide: vi.fn(),
    articleAssistantWriteGuide: vi.fn(),
    articleAssistantGenerateGuide: vi.fn(),
    articleAssistantReadSession: vi.fn(),
    articleAssistantWriteSession: vi.fn(),
    articleAssistantSendMessage: vi.fn(),
    articleAssistantAbort: vi.fn()
  }
}))

vi.mock('@/lib/paintings', () => ({
  manifest: [{ id: 'test', painter: 'Test', title: 'Test', url: '/test.jpg' }],
  pickRandom: vi.fn((manifest: unknown[]) => manifest[0] ?? null)
}))

import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'

const guideFixture = {
  chunks: [{ heading: '开头', summary: '介绍', body: '正文', startIndex: 0 }]
}

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('store article assistant', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useStore.setState({ assistantSession: null, articlePanelMode: { anthropic: 'guide', book: 'guide' }, articleAssistantGuideWidth: 320, articleAssistantGuideCollapsed: false, assistantSearchEnabled: false, assistantSocraticMode: true, assistantThinkingEffort: 'off' })
    vi.mocked(ipc.articleAssistantReadGuide).mockResolvedValue(null)
    vi.mocked(ipc.articleAssistantReadSession).mockResolvedValue(null)
    vi.mocked(ipc.articleAssistantGenerateGuide).mockResolvedValue(guideFixture as any)
    vi.mocked(ipc.articleAssistantWriteGuide).mockResolvedValue({ filePath: '/guide.json' })
    vi.mocked(ipc.articleAssistantSendMessage).mockResolvedValue(undefined)
  })

  describe('openAssistantSession', () => {
    it('reads the cached guide from disk', async () => {
      useStore.getState().openAssistantSession({
        contextId: '/lib/a.md',
        contextType: 'anthropic-article',
        articleContent: 'hello world',
        articleTitle: 'A'
      })
      await flush()

      expect(ipc.articleAssistantReadGuide).toHaveBeenCalledWith({
        parentPath: '/lib/a.md',
        parentType: 'anthropic-article'
      })
    })

    it('手动生成并持久化无缓存文章的导读', async () => {
      vi.mocked(ipc.articleAssistantReadGuide).mockResolvedValue(null)

      useStore.getState().openAssistantSession({
        contextId: '/lib/b.md',
        contextType: 'anthropic-article',
        articleContent: 'article body',
        articleTitle: 'B',
      })
      await flush()
      await useStore.getState().generateAssistantGuide()

      expect(ipc.articleAssistantGenerateGuide).toHaveBeenCalledWith({
        sessionId: expect.any(String),
        articleContent: 'article body',
        articleType: 'anthropic-article',
        articleTitle: 'B',
        entriesTotal: 0,
      })
      expect(ipc.articleAssistantWriteGuide).toHaveBeenCalledWith({
        parentPath: '/lib/b.md',
        parentType: 'anthropic-article',
        guide: guideFixture
      })
      expect(useStore.getState().assistantSession?.guide).toEqual(guideFixture)
    })

    it('does not auto-generate when a cached guide already exists', async () => {
      vi.mocked(ipc.articleAssistantReadGuide).mockResolvedValue({
        filePath: '/guide.json',
        guide: guideFixture as any,
        generatedAt: '2026-07-11',
        guideVersion: 2,
      })

      useStore.getState().openAssistantSession({
        contextId: '/lib/c.md',
        contextType: 'anthropic-article',
        articleContent: 'body',
      })
      await flush()
      await flush()

      expect(ipc.articleAssistantGenerateGuide).not.toHaveBeenCalled()
      expect(useStore.getState().assistantSession?.guide).toEqual(guideFixture)
    })
  })

  describe('guide v2 cache versioning and progress', () => {
    const openArticle = (articleContent = 'article body') =>
      useStore.getState().openAssistantSession({
        contextId: '/lib/d.md',
        contextType: 'anthropic-article',
        articleContent,
        articleTitle: 'D',
      })

    it('regenerates when cache has no guideVersion (v1)', async () => {
      vi.mocked(ipc.articleAssistantReadGuide).mockResolvedValue({
        filePath: '/g.md',
        guide: guideFixture as any,
        generatedAt: '2026-08-01',
      })
      openArticle()
      await flush()
      await useStore.getState().generateAssistantGuide()
      expect(ipc.articleAssistantGenerateGuide).toHaveBeenCalled()
    })

    it('uses cache when guideVersion is 2', async () => {
      vi.mocked(ipc.articleAssistantReadGuide).mockResolvedValue({
        filePath: '/g.md',
        guide: guideFixture as any,
        generatedAt: '2026-08-04',
        guideVersion: 2,
      })
      openArticle()
      await flush(); await flush()
      expect(ipc.articleAssistantGenerateGuide).not.toHaveBeenCalled()
      expect(useStore.getState().assistantSession?.guide).toEqual(guideFixture)
    })

    it('counts H2/H3 headings as entriesTotal', async () => {
      openArticle('## 一\nx\n### 二\ny\n## 三\nz')
      await flush()
      await useStore.getState().generateAssistantGuide()
      expect(ipc.articleAssistantGenerateGuide).toHaveBeenCalledWith(
        expect.objectContaining({ entriesTotal: 3 })
      )
    })

    it('tracks guideProgress and clears it on success', async () => {
      // 挂起生成，避免 microtask 一把跑完导致断言不到中间态
      let resolveGuide!: (g: unknown) => void
      vi.mocked(ipc.articleAssistantGenerateGuide).mockReturnValue(
        new Promise((r) => { resolveGuide = r }) as Promise<any>
      )
      openArticle()
      await flush()
      void useStore.getState().generateAssistantGuide()
      expect(useStore.getState().assistantSession?.guideProgress).toEqual({ stage: 'planning' })

      useStore.getState().setAssistantGuideProgress({ stage: 'searching', done: 1, total: 2 })
      expect(useStore.getState().assistantSession?.guideProgress).toEqual({ stage: 'searching', done: 1, total: 2 })

      resolveGuide(guideFixture)
      await flush(); await flush()
      expect(useStore.getState().assistantSession?.guide).toEqual(guideFixture)
      expect(useStore.getState().assistantSession?.guideProgress).toBeNull()
    })

    it('clears guideProgress on failure', async () => {
      vi.mocked(ipc.articleAssistantGenerateGuide).mockRejectedValue(Object.assign(new Error('x'), { code: 'GUIDE_LLM_ERROR' }))
      openArticle()
      await flush()
      await useStore.getState().generateAssistantGuide()
      expect(useStore.getState().assistantSession?.guideError).toBe('GUIDE_LLM_ERROR')
      expect(useStore.getState().assistantSession?.guideProgress).toBeNull()
    })

    it('anthropic-article GUIDE_JSON_ERROR 达终态：guideLoading false + guideError + guideProgress null', async () => {
      vi.mocked(ipc.articleAssistantGenerateGuide).mockRejectedValue(
        Object.assign(new Error('bad shape'), { code: 'GUIDE_JSON_ERROR' })
      )
      useStore.getState().openAssistantSession({
        contextId: '/lib/blog.md',
        contextType: 'anthropic-article',
        articleContent: '## 一\nx\n## 二\ny',
      })
      await flush()
      await useStore.getState().generateAssistantGuide()
      const s = useStore.getState().assistantSession
      expect(s?.guideLoading).toBe(false)
      expect(s?.guideError).toBe('GUIDE_JSON_ERROR')
      expect(s?.guideProgress).toBeNull()
    })

    it('失败后可重试：GUIDE_JSON_ERROR 后再次 generateAssistantGuide 成功', async () => {
      vi.mocked(ipc.articleAssistantGenerateGuide)
        .mockRejectedValueOnce(Object.assign(new Error('bad'), { code: 'GUIDE_JSON_ERROR' }))
        .mockResolvedValueOnce(guideFixture as any)
      useStore.getState().openAssistantSession({
        contextId: '/lib/retry.md',
        contextType: 'anthropic-article',
        articleContent: '## 一\nx',
      })
      await flush()
      await useStore.getState().generateAssistantGuide()
      expect(useStore.getState().assistantSession?.guideError).toBe('GUIDE_JSON_ERROR')

      // 用户点击重试 → 再次触发 generateAssistantGuide → 成功落地导读
      await useStore.getState().generateAssistantGuide()
      await flush(); await flush()
      const s = useStore.getState().assistantSession
      expect(s?.guideError).toBeNull()
      expect(s?.guideLoading).toBe(false)
      expect(s?.guide).toEqual(guideFixture)
    })

    it('生成中置 guideProgress（博客 v2 进度）', async () => {
      vi.mocked(ipc.articleAssistantGenerateGuide).mockReturnValue(new Promise(() => {}) as Promise<any>)
      useStore.getState().openAssistantSession({
        contextId: '/lib/f.md',
        contextType: 'anthropic-article',
        articleContent: 'body',
      })
      await flush()
      void useStore.getState().generateAssistantGuide()
      expect(useStore.getState().assistantSession?.guideLoading).toBe(true)
      expect(useStore.getState().assistantSession?.guideProgress).toEqual({ stage: 'planning' })
    })

  })

  describe('后台导读生成（切走不中断）', () => {
    it('生成中切换到其他文章，完成后仍落盘且不污染当前会话', async () => {
      let resolveGuide!: (g: unknown) => void
      vi.mocked(ipc.articleAssistantGenerateGuide).mockReturnValue(
        new Promise((r) => { resolveGuide = r }) as Promise<any>
      )
      useStore.getState().openAssistantSession({
        contextId: '/lib/bg-a.md',
        contextType: 'anthropic-article',
        articleContent: 'body a',
        articleTitle: 'A',
      })
      await flush()
      void useStore.getState().generateAssistantGuide()
      expect(ipc.articleAssistantGenerateGuide).toHaveBeenCalledTimes(1)

      // 生成未完成时切到另一篇文章
      useStore.getState().openAssistantSession({
        contextId: '/lib/bg-b.md',
        contextType: 'anthropic-article',
        articleContent: 'body b',
        articleTitle: 'B',
      })
      await flush()

      resolveGuide(guideFixture)
      await flush(); await flush(); await flush()

      // 后台生成完成 → 落盘到原文章，当前会话（B）不被污染
      expect(ipc.articleAssistantWriteGuide).toHaveBeenCalledWith({
        parentPath: '/lib/bg-a.md',
        parentType: 'anthropic-article',
        guide: guideFixture,
      })
      const cur = useStore.getState().assistantSession
      expect(cur?.contextId).toBe('/lib/bg-b.md')
      expect(cur?.guide).toBeNull()
    })

    it('切回生成中的文章：恢复 loading 不重复发起，完成后回填', async () => {
      let resolveGuide!: (g: unknown) => void
      vi.mocked(ipc.articleAssistantGenerateGuide).mockReturnValue(
        new Promise((r) => { resolveGuide = r }) as Promise<any>
      )
      const openA = () => useStore.getState().openAssistantSession({
        contextId: '/lib/bg2-a.md',
        contextType: 'anthropic-article',
        articleContent: 'body a',
        articleTitle: 'A',
      })
      openA()
      await flush()
      void useStore.getState().generateAssistantGuide()

      // 切走再切回，不重复发起生成
      useStore.getState().openAssistantSession({
        contextId: '/lib/bg2-b.md',
        contextType: 'anthropic-article',
        articleContent: 'body b',
        articleTitle: 'B',
      })
      await flush()
      openA()
      await flush(); await flush()

      // 不重复发起生成，但 loading 恢复（进度条继续显示）
      expect(ipc.articleAssistantGenerateGuide).toHaveBeenCalledTimes(1)
      expect(useStore.getState().assistantSession?.guideLoading).toBe(true)

      resolveGuide(guideFixture)
      await flush(); await flush(); await flush()
      const cur = useStore.getState().assistantSession
      expect(cur?.contextId).toBe('/lib/bg2-a.md')
      expect(cur?.guide).toEqual(guideFixture)
      expect(cur?.guideLoading).toBe(false)
    })
  })

  describe('导读页签触发与取消', () => {
    it('打开无导读章节及切换页签都不自动生成', async () => {
      useStore.setState({ articlePanelMode: { anthropic: 'guide', book: 'guide' } })
      useStore.getState().openAssistantSession({
        contextId: '/lib/book/chapter.md', contextType: 'book-chapter', articleContent: 'body',
      })
      await flush(); await flush()
      expect(ipc.articleAssistantGenerateGuide).not.toHaveBeenCalled()

      useStore.getState().setArticlePanelMode('book', 'companion')
      useStore.getState().setArticlePanelMode('book', 'guide')
      await flush(); await flush(); await flush()

      expect(ipc.articleAssistantGenerateGuide).not.toHaveBeenCalled()
    })

    it('取消使用本次导读的 abortId，且不写入半成品', async () => {
      let rejectGuide!: (error: Error) => void
      vi.mocked(ipc.articleAssistantGenerateGuide).mockReturnValue(new Promise((_, reject) => { rejectGuide = reject }) as Promise<any>)
      useStore.getState().openAssistantSession({
        contextId: '/lib/book/cancel.md', contextType: 'book-chapter', articleContent: 'body',
      })
      await flush()
      void useStore.getState().generateAssistantGuide()
      const args = vi.mocked(ipc.articleAssistantGenerateGuide).mock.calls[0][0] as { sessionId: string }

      useStore.getState().cancelAssistantGuide()

      expect(ipc.articleAssistantAbort).toHaveBeenCalledWith({ sessionId: args.sessionId })
      expect(useStore.getState().assistantSession?.guideLoading).toBe(false)
      expect(useStore.getState().assistantSession?.guideProgress).toBeNull()
      rejectGuide(Object.assign(new Error('cancelled'), { code: 'GUIDE_ABORT' }))
      await flush(); await flush()
      expect(ipc.articleAssistantWriteGuide).not.toHaveBeenCalled()
    })
  })

  describe('toggleAssistantSearch', () => {
    it('initializes assistantSearchEnabled to false and toggles it on/off', async () => {
      expect(useStore.getState().assistantSearchEnabled).toBe(false)

      useStore.getState().toggleAssistantSearch()
      expect(useStore.getState().assistantSearchEnabled).toBe(true)
      expect(ipc.patchState).toHaveBeenCalledWith({ assistantSearchEnabled: true })

      useStore.getState().toggleAssistantSearch()
      expect(useStore.getState().assistantSearchEnabled).toBe(false)
      expect(ipc.patchState).toHaveBeenCalledWith({ assistantSearchEnabled: false })
    })

    it('toggles globally without requiring a session', () => {
      useStore.getState().toggleAssistantSearch()
      expect(useStore.getState().assistantSearchEnabled).toBe(true)
    })

    it('keeps assistantSearchEnabled true after a full send cycle', async () => {
      useStore.getState().openAssistantSession({
        contextId: '/lib/e.md',
        contextType: 'anthropic-article',
        articleContent: 'body'
      })
      await flush()

      useStore.getState().toggleAssistantSearch()
      expect(useStore.getState().assistantSearchEnabled).toBe(true)

      await useStore.getState().sendAssistantMessage('q')
      useStore.getState().finishAssistantStreaming()

      expect(useStore.getState().assistantSession?.streaming).toBe(false)
      expect(useStore.getState().assistantSearchEnabled).toBe(true)
    })
  })

  describe('sendAssistantMessage', () => {
    it('passes automatic tool context and thinkingEffort without legacy mode switches', async () => {
      useStore.setState({ assistantSocraticMode: false, assistantThinkingEffort: 'max' })
      const blogCandidates = [{ url: 'https://a.com/post', title: 'Post', summary: null, publishedAt: null, imageUrl: null }]
      useStore.setState({
        anthropicBlogCache: { lastFetchedAt: null, articles: blogCandidates, loading: false, error: null, sectionStatus: {} },
        anthropicReaderSourceUrl: 'https://a.com/current',
      })
      useStore.getState().openAssistantSession({
        contextId: '/lib/c.md',
        contextType: 'anthropic-article',
        articleContent: 'body',
        articleTitle: 'C',
      })
      await flush()
      await useStore.getState().sendAssistantMessage('问题')

      expect(ipc.articleAssistantSendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          thinkingEffort: 'max',
          articleUrl: 'https://a.com/current',
          blogCandidates,
        })
      )
      const args = vi.mocked(ipc.articleAssistantSendMessage).mock.calls.at(-1)?.[0]
      expect(args).not.toHaveProperty('socraticMode')
      expect(args).not.toHaveProperty('useSearch')
    })

    it('records the pending selection on the user message when sending', async () => {
      useStore.getState().openAssistantSession({
        contextId: '/lib/d.md',
        contextType: 'anthropic-article',
        articleContent: 'body',
        articleTitle: 'D',
      })
      await flush()
      useStore.getState().setAssistantSelection('选中的一段原文')
      await useStore.getState().sendAssistantMessage('这段什么意思')

      const msgs = useStore.getState().assistantSession!.messages
      const userMsg = msgs.find((m) => m.role === 'user')
      expect(userMsg?.selection).toBe('选中的一段原文')
    })

    it('persists selection-only user messages (empty content with selection)', async () => {
      useStore.getState().openAssistantSession({
        contextId: '/lib/e.md',
        contextType: 'anthropic-article',
        articleContent: 'body',
        articleTitle: 'E',
      })
      await flush()
      useStore.getState().setAssistantSelection('只有选段')
      await useStore.getState().sendAssistantMessage('')
      // 等 mock 流完成（articleAssistantSendMessage 已 mock resolved）
      await useStore.getState().saveAssistantSession()

      const written = vi.mocked(ipc.articleAssistantWriteSession).mock.calls.at(-1)?.[0]
      expect(written?.messages.some((m) => m.role === 'user' && m.selection === '只有选段')).toBe(true)
    })

    it('正文尚未生成时也持久化已经完成的工具痕迹', async () => {
      useStore.getState().openAssistantSession({
        contextId: '/lib/tools.md',
        contextType: 'anthropic-article',
        articleContent: 'body',
      })
      await flush()
      await useStore.getState().sendAssistantMessage('带我学懂')
      const sessionId = useStore.getState().assistantSession!.abortId
      useStore.getState().applyAssistantToolEvent({
        sessionId, callId: 'c1', tool: 'socratic_guide', phase: 'start', detail: '理解正文',
      })
      useStore.getState().applyAssistantToolEvent({
        sessionId, callId: 'c1', tool: 'socratic_guide', phase: 'done', result: '已启用学习引导',
      })

      await useStore.getState().saveAssistantSession()

      const written = vi.mocked(ipc.articleAssistantWriteSession).mock.calls.at(-1)?.[0]
      const assistant = written?.messages.find(m => m.role === 'assistant')
      expect(assistant?.toolActivity?.[0]).toMatchObject({ phase: 'done', detail: '理解正文' })
    })
  })

  describe('setArticleAssistantGuideWidth', () => {
    it('clamps below 200 up to 200', () => {
      useStore.getState().setArticleAssistantGuideWidth(50)
      expect(useStore.getState().articleAssistantGuideWidth).toBe(200)
    })

    it('clamps above 1200 down to 1200', () => {
      useStore.getState().setArticleAssistantGuideWidth(5000)
      expect(useStore.getState().articleAssistantGuideWidth).toBe(1200)
    })

    it('keeps values within range', () => {
      useStore.getState().setArticleAssistantGuideWidth(400)
      expect(useStore.getState().articleAssistantGuideWidth).toBe(400)
    })
  })

  describe('assistant placement and immersive mode', () => {
    it('侧栏旁读进入沉浸时正确关闭，退出后恢复原侧栏会话', () => {
      useStore.getState().openAssistantSession({
        contextId: '/lib/immersive.md', contextType: 'book-chapter', articleContent: 'body',
      })
      useStore.getState().setAssistantPlacement('sidebar')
      useStore.getState().toggleImmersiveMode()

      expect(useStore.getState().immersiveMode).toBe(true)
      expect(useStore.getState().assistantSession?.isOpen).toBe(false)
      expect(useStore.getState().articleAssistantGuideCollapsed).toBe(true)

      useStore.getState().exitImmersiveMode()

      expect(useStore.getState().immersiveMode).toBe(false)
      expect(useStore.getState().assistantSession?.isOpen).toBe(true)
      expect(useStore.getState().assistantPlacement).toBe('sidebar')
      expect(useStore.getState().articleAssistantGuideCollapsed).toBe(false)
    })
  })
})

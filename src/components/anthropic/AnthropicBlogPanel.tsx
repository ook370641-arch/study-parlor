import { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'
import { BriefingListColumn } from '@/components/BriefingListColumn'
import { AnthropicArticleRow } from './AnthropicArticleRow'
import { AnthropicArticleReader } from './AnthropicArticleReader'
import { BlogCollectionSection, type BlogDeleteRequest } from './BlogCollectionSection'
import { AnthropicErrorMessage } from './AnthropicErrorMessage'
import { ConstitutionReportView } from './ConstitutionReportView'
import { BlogWall } from './BlogWall'
import { BlogRecommendationStatus } from './BlogRecommendationStatus'
import { BlogFilterTabs } from './BlogFilterTabs'
import { SwapPaintingButton } from '@/components/SwapPaintingButton'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { ArticleAssistantPanel } from '@/components/article-assistant'
import { CompanionWritingPicker } from '@/components/article-assistant/CompanionWritingPicker'
import { findNewArticleUrls, sortArticlesByDateDesc, sortBlogArticles, type BlogWallSort } from '@/lib/anthropic-articles'
import { withConstitutionEntry } from '@/lib/constitution-report'
import { ANTHROPIC_SOURCES, filterGroupOf, isBlogArticle } from '@/lib/anthropic-sections'
import { DEFAULT_BLOG_FILTER, type BlogViewFilter } from '@/lib/section-filter'
import { PinnedSection } from '@/components/PinnedSection'
import { PinnedBlogArticleDnd } from './PinnedBlogArticleDnd'
import { globalPinnedItems, normalItems } from '@/lib/content-pins'
import { blogPinKey } from '@/lib/blog-groups'
import { deriveArchivedBlogArticles, deriveBlogMineGroups, reconcileBlogOrder } from '@/lib/blog-groups'
import { isNarrowBriefingViewport, resolveEffectiveListCollapsed } from '@/lib/briefing-ui-contract'
import type { AnthropicArticleMeta, AnthropicError, BlogMineGroup, BriefingTheme } from '@shared/index'

type PendingDelete = BlogDeleteRequest

interface Props {
  theme?: BriefingTheme
  /** 方案一外置目录列容器；undefined 时保留组件内建列表外壳（供独立复用） */
  dirListContainer?: HTMLElement | null
  onItemOpened?: () => void
}

function articlesForFilter(articles: AnthropicArticleMeta[], filter: BlogViewFilter): AnthropicArticleMeta[] {
  return articles.filter(article => {
    if (filter.source === 'archived') return false
    if (article.local) return filter.view === 'all' && filter.source === 'all'
    if (filter.view === 'mine' && !article.isSaved && !article.importing) return false
    return filter.source === 'all' || filterGroupOf(article) === filter.source
  })
}

// Keyframe styles extracted to module level to avoid re-injecting on every render
const KEYFRAME_STYLES = `
  @keyframes shimmer { 0% { left: -60%; } 100% { left: 100%; } }
  @keyframes borderPulse { 0%, 100% { border-left-color: #d97757; } 50% { border-left-color: rgba(217, 119, 87, 0.25); } }
  @keyframes borderPulseNewspaper { 0%, 100% { border-left-color: #1a1a1a; } 50% { border-left-color: rgba(26, 26, 26, 0.25); } }
  @keyframes blogRecProgress { from { transform: translateX(-100%); } to { transform: translateX(400%); } }
  .blog-panel-shell > aside[data-testid="briefing-list-column"] { flex-shrink: 0; }
  @media (max-width: 1599px) {
    .blog-panel-shell > aside[data-testid="briefing-list-column"]:not(.w-14) { width: 240px; }
  }
`

export function AnthropicBlogPanel({ theme = 'academic', dirListContainer, onItemOpened }: Props) {
  const isAcademic = theme !== 'newspaper'
  // 与换画按钮同款（.swap-btn 实底 + backdrop blur），避免背景透出
  const fontSizeBtnCls = `pointer-events-auto ${isAcademic ? 'swap-btn' : 'swap-btn-newspaper w-9 h-9 flex items-center justify-center'}`
  const themeClasses = useMemo(() => isAcademic
    ? {
        panelBg: 'bg-transparent',
        border: 'border-parchment/15',
        text: 'text-parchment',
        muted: 'text-parchment/80',
        inputBg: 'bg-[#2b2018]',
        inputText: 'text-parchment',
        inputPlaceholder: 'placeholder:text-parchment/65',
        inputBorder: 'border-parchment/15 focus:border-ember/50',
        button: 'bg-ember/20 text-[#f2a487] hover:bg-ember/30',
        skeleton: 'bg-parchment/10',
      }
    : {
        panelBg: 'bg-white',
        border: 'border-[#c9c3b8]',
        text: 'text-[#1a1a1a]',
        muted: 'text-[#6b5d52]',
        inputBg: 'bg-white',
        inputText: 'text-[#1a1a1a]',
        inputPlaceholder: 'placeholder:text-[#5c5046]',
        inputBorder: 'border-[#c9c3b8] focus:border-[#1a1a1a]/50',
        button: 'bg-[#1a1a1a] text-white hover:bg-[#333]',
        skeleton: 'bg-[#e8e4de]',
      }, [isAcademic])

  const { articles, loading, error, sectionStatus } = useStore((s) => s.anthropicBlogCache)
  const readerFilePath = useStore((s) => s.anthropicReaderFilePath)
  const readerBody = useStore((s) => s.anthropicReaderBody)
  const readerTitle = useStore((s) => s.anthropicReaderTitle)
  const discover = useStore((s) => s.discoverAnthropicArticles)
  const mergeArticles = useStore((s) => s.mergeAnthropicArticles)
  const importArticle = useStore((s) => s.importAnthropicArticle)
  const openReader = useStore((s) => s.openAnthropicReader)
  const constitutionReportOpen = useStore((s) => s.constitutionReportOpen)
  const recommendViewVersion = useStore((s) => s.recommendViewVersion)
  const openConstitutionReport = useStore((s) => s.openConstitutionReport)
  const deleteAnthropicArticle = useStore((s) => s.deleteAnthropicArticle)
  const fontSize = useStore((s) => s.briefingFontSize)
  const increaseFontSize = useStore((s) => s.increaseBriefingFontSize)
  const decreaseFontSize = useStore((s) => s.decreaseBriefingFontSize)
  const blogCollection = useStore((s) => s.blogCollection)
  const loadBlogCollection = useStore((s) => s.loadBlogCollection)
  const toggleBlogCollection = useStore((s) => s.toggleBlogCollection)
  const toggleBlogRead = useStore((s) => s.toggleBlogRead)
  const removeBlogCollection = useStore((s) => s.removeBlogCollection)
  const removeBlogRead = useStore((s) => s.removeBlogRead)
  const reorderBlog = useStore((s) => s.reorderBlog)
  const contentPins = useStore((s) => s.contentPins)
  // 写作树对照挑选器：对照 tab 下点来源栏「写作」后替换本栏文章列表
  const pickerOpen = useStore((s) => s.writingCompanionPicker === 'anthropic')

  // 当前在读博客 → 对照挑选器自动引导对应笔记（无对应笔记时给新建入口）
  const pickerCurrentArticle = readerFilePath
    ? articles.find((a) => a.filePath && a.filePath === readerFilePath) ?? null
    : null

  const [query, setQuery] = useState('')
  const [listCollapsed, setListCollapsed] = useState(false) // 手动/持久偏好态（本组件会话内）
  const guideRailCollapsed = useStore(s => s.articleAssistantGuideCollapsed)
  const [viewportWidth, setViewportWidth] = useState(() => typeof window !== 'undefined' ? window.innerWidth : 2560)
  const [autoCollapsedByRail, setAutoCollapsedByRail] = useState(false)
  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const rightRailVisible = Boolean(readerFilePath) && !constitutionReportOpen && !guideRailCollapsed
  const shouldAutoCollapseList = rightRailVisible && isNarrowBriefingViewport(viewportWidth)
  useEffect(() => {
    setAutoCollapsedByRail(shouldAutoCollapseList)
  }, [shouldAutoCollapseList])
  // 有效收起 = 手动收起 || 窄屏右栏临时收起；临时收起不写 localStorage，右栏关闭/窗口拉宽自动恢复。
  const effectiveListCollapsed = resolveEffectiveListCollapsed(listCollapsed, autoCollapsedByRail)
  const immersive = useStore((s) => s.immersiveMode)
  const [newArticleCount, setNewArticleCount] = useState(0)
  const [pendingArticles, setPendingArticles] = useState<AnthropicArticleMeta[]>([])
  const [pendingLastFetchedAt, setPendingLastFetchedAt] = useState<string | null>(null)
  const [checkError, setCheckError] = useState<AnthropicError | null>(null)
  const [checkKey, setCheckKey] = useState(0)
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null)
  const [listFilter, setListFilter] = useState<BlogViewFilter>(DEFAULT_BLOG_FILTER)
  const [wallSort, setWallSort] = useState<BlogWallSort>('newest')
  const [listCollapsedGroups, setListCollapsedGroups] = useState<Record<BlogMineGroup, boolean>>({
    saved: false,
    read: false,
    favorite: false,
  })
  const [wallCollapsedGroups, setWallCollapsedGroups] = useState<Record<BlogMineGroup, boolean>>({
    saved: false,
    read: false,
    favorite: false,
  })
  useEffect(() => {
    if (recommendViewVersion > 0) setListFilter({ view: 'mine', source: 'all' })
  }, [recommendViewVersion])

  const archivedArticles = useMemo(() => deriveArchivedBlogArticles(articles, blogCollection).filter(isBlogArticle), [articles, blogCollection])
  // 归档只改变展示位置，不删除缓存、文件或原收藏状态。
  const activeArticles = useMemo(() => {
    const archived = new Set((blogCollection.archived ?? []).map(entry => entry.sourceUrl))
    return articles.filter(article => isBlogArticle(article) && !archived.has(article.url))
  }, [articles, blogCollection])
  // 宪法可视化报告是本地内置条目，不经过网络抓取，始终置顶合成；合并时间线按日期倒序
  const displayArticles = useMemo(() => sortArticlesByDateDesc(withConstitutionEntry(activeArticles)), [activeArticles])

  const filtered = useMemo(() => {
    const bySource = listFilter.source === 'archived' ? archivedArticles : articlesForFilter(displayArticles, listFilter)
    const q = query.trim().toLowerCase()
    if (!q) return bySource
    return bySource.filter(
      (a) =>
        a.title?.toLowerCase().includes(q) ||
        (a.summary ?? '').toLowerCase().includes(q)
    )
  }, [displayArticles, archivedArticles, query, listFilter])
  const blogOrder = useMemo(
    () => reconcileBlogOrder(blogCollection, displayArticles),
    [blogCollection, displayArticles]
  )
  const derivedMineGroups = useMemo(
    () => deriveBlogMineGroups(displayArticles, blogCollection),
    [displayArticles, blogCollection]
  )
  const mineGroups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const matches = (article: AnthropicArticleMeta) =>
      articlesForFilter([article], listFilter).length > 0 &&
      (!q || article.title?.toLowerCase().includes(q) || (article.summary ?? '').toLowerCase().includes(q))
    return {
      saved: derivedMineGroups.saved.filter(matches),
      read: derivedMineGroups.read.filter(matches),
      favorite: derivedMineGroups.favorite.filter(matches),
    }
  }, [derivedMineGroups, query, listFilter])
  const wallGroups = useMemo(() => {
    const matches = (article: AnthropicArticleMeta) => articlesForFilter([article], listFilter).length > 0
    return {
      saved: derivedMineGroups.saved.filter(matches),
      read: derivedMineGroups.read.filter(matches),
      favorite: derivedMineGroups.favorite.filter(matches),
    }
  }, [derivedMineGroups, listFilter])
  const wallArticles = useMemo(
    () => listFilter.source === 'archived'
      ? archivedArticles
      : sortBlogArticles(articlesForFilter(displayArticles, listFilter), wallSort),
    [displayArticles, archivedArticles, listFilter, wallSort]
  )
  const allPinned = useMemo(() => listFilter.source === 'archived' ? [] : globalPinnedItems(filtered.filter(article => !article.local), contentPins, 'blogArticles', article => blogPinKey(article.url)), [filtered, listFilter, contentPins])
  const normalFiltered = useMemo(() => listFilter.source === 'archived' ? filtered : normalItems(filtered.filter(article => !article.local), contentPins, 'blogArticles', article => blogPinKey(article.url)), [filtered, listFilter, contentPins])
  const sourceSpecificList = listFilter.view === 'all' && listFilter.source !== 'all' && listFilter.source !== 'archived'
  const sourceGroupedUrls = new Set(Object.values(mineGroups).flatMap(group => group.map(article => article.url)))
  const otherFiltered = sourceSpecificList ? normalFiltered.filter(article => !sourceGroupedUrls.has(article.url)) : normalFiltered
  const fixedFiltered = useMemo(() => filtered.filter(article => article.local), [filtered])

  // 加载收藏夹
  useEffect(() => {
    void loadBlogCollection()
  }, [])

  // 进入页面即恢复上次阅读的文章(2026-09-22 用户反馈):文章仍在列表(isSaved
  // 且 filePath 匹配)才恢复,被外部删除则静默跳过。restoredRef 保证每次挂载
  // 只恢复一次——用户在本页主动关闭阅读器后不会被重新拉开。
  // 不等 loading(2026-10-02 根因):loading 会被后台「自动检测新文章」的网络请求
  // 置 true,网络慢/不可达时恢复被拖延 ~10s;只要列表已有文章(持久化缓存)
  // 就够做 stillThere 判定,无需等后台刷新。
  const lastAnthropicReaderFile = useStore((s) => s.lastAnthropicReaderFile)
  const restoredRef = useRef(false)
  useEffect(() => {
    if (restoredRef.current) return
    if (readerFilePath) { restoredRef.current = true; return }
    if (!lastAnthropicReaderFile) return
    if (articles.length === 0) return // 缓存尚未载入,等下一次渲染
    const stillThere = activeArticles.some((a) => a.isSaved && a.filePath === lastAnthropicReaderFile)
    restoredRef.current = true
    if (stillThere) {
      void openReader(lastAnthropicReaderFile, { restoreCompanion: false })
      // 对照槽恢复(2026-09-29 spec):只恢复「退出时还开着」的对照——
      // lastArticleCompanion 在 ✕ closeArticleCompanion 时已清 null,关过的不会被重新拉开
      const lac = useStore.getState().lastArticleCompanion
      if (lac && lac.mainKey === lastAnthropicReaderFile) {
        void useStore.getState().selectArticleCompanion('anthropic', lac.mainKey, lac.filePath)
      }
    }
  }, [activeArticles, loading, readerFilePath, lastAnthropicReaderFile, openReader])

  // 自动检测新文章
  useEffect(() => {
    let cancelled = false
    const check = async () => {
      if (loading) return
      const result = await discover({ commit: false })
      if (cancelled) return
      if (result.ok) {
        const newUrls = findNewArticleUrls(articles, result.articles)
        if (newUrls.length > 0) {
          setNewArticleCount(newUrls.length)
          setPendingArticles(result.articles.filter((a) => newUrls.includes(a.url)))
          setPendingLastFetchedAt(result.lastFetchedAt)
        }
      } else {
        setCheckError(result.error)
      }
    }
    check()
    return () => {
      cancelled = true
    }
  }, [checkKey])

  const handleRefresh = async () => {
    if (pendingArticles.length > 0 && pendingLastFetchedAt) {
      mergeArticles(pendingArticles, pendingLastFetchedAt)
      setNewArticleCount(0)
      setPendingArticles([])
      setPendingLastFetchedAt(null)
    } else {
      await discover()
      setNewArticleCount(0)
    }
  }

  const handleRetryCheck = () => {
    setCheckError(null)
    setCheckKey((k) => k + 1)
  }

  const openOrImportArticle = useCallback(async (article: AnthropicArticleMeta) => {
    const current = useStore.getState().anthropicBlogCache.articles.find(candidate => candidate.url === article.url)
    if (current?.importing) {
      await useStore.getState().cancelAnthropicImport(article.url)
      return
    }
    // 只有右栏实际显示对照时才拦截；折叠或旁读可见时，残留的 mode 不影响主文切换。
    const state = useStore.getState()
    const companionVisible = !state.articleAssistantGuideCollapsed
      && state.articlePanelMode.anthropic === 'companion'
      && !(state.assistantPlacement === 'sidebar' && state.assistantSession?.isOpen)
    if (readerFilePath && companionVisible && article.isSaved && article.filePath) {
      state.showToast('博客不能加入对照，请从写作或笔记中选择')
      return
    }
    // 本地内置条目（宪法报告）直接打开报告视图
    if (article.local === 'constitution') {
      openConstitutionReport()
      return
    }
    // Same logic as AnthropicArticleRow: open saved file, or re-import if missing.
    if (article.isSaved && article.filePath) {
      try {
        await ipc.readMd(article.filePath)
        await openReader(article.filePath)
        return
      } catch {
        // fall through to re-import
      }
    }
    await importArticle(article.url)
  }, [importArticle, openReader, openConstitutionReport, readerFilePath])

  const openFromDirList = useCallback(async (article: AnthropicArticleMeta) => {
    await openOrImportArticle(article)
    onItemOpened?.()
  }, [openOrImportArticle, onItemOpened])

  const renderFilteredArticle = (article: AnthropicArticleMeta, pinnedView = false) => {
    const inCol = blogCollection.entries.some(e => e.sourceUrl === article.url)
    const isRead = blogCollection.read.some(r => r.sourceUrl === article.url)
    const row = (
      <AnthropicArticleRow
        key={article.url}
        article={article}
        theme={theme}
        showUnimport
        onOpenArticle={openFromDirList}
        onRequestDelete={(a) => setPendingDelete({ kind: 'mine', article: a })}
        inCollection={inCol}
        onToggleCollection={article.isSaved && article.filePath ? () => void toggleBlogCollection({ sourceUrl: article.url, filePath: article.filePath!, title: article.title }) : undefined}
        isRead={isRead}
        onToggleRead={article.isSaved && article.filePath ? () => void toggleBlogRead({ sourceUrl: article.url, filePath: article.filePath!, title: article.title }) : undefined}
      />
    )
    return pinnedView ? <PinnedBlogArticleDnd key={article.url} article={article} orderedArticles={allPinned}>{row}</PinnedBlogArticleDnd> : row
  }

  const listInner = (
        pickerOpen ? (
          <CompanionWritingPicker
            theme={theme}
            currentArticle={pickerCurrentArticle ? { url: pickerCurrentArticle.url, title: pickerCurrentArticle.title } : null}
            onPickFile={(p) => { void useStore.getState().selectArticleCompanion('anthropic', useStore.getState().anthropicReaderFilePath ?? 'anthropic-main', p); onItemOpened?.() }}
          />
        ) : dirListContainer === undefined && effectiveListCollapsed ? (
          <div className="flex flex-col items-center py-3 gap-3 overflow-y-auto h-full">
            {newArticleCount > 0 && (
              <span
                className={`min-w-[18px] px-1 py-0.5 rounded-full text-[10px] text-center ${
                  isAcademic ? 'bg-ember text-white' : 'bg-[#1a1a1a] text-white'
                }`}
              >
                {newArticleCount}
              </span>
            )}
            {filtered.map((article) => (
              <button
                key={article.url}
                type="button"
                data-testid="anthropic-list-rail-thumb"
                onClick={() => openOrImportArticle(article)}
              aria-label={`打开 ${article.title}`}
                title={article.title}
                className={`shrink-0 rounded overflow-hidden focus:outline-none focus:ring-2 focus:ring-ember/50 ${
                  article.isSaved ? 'border-2 border-ember' : 'border-2 border-transparent'
                }`}
              >
                {article.imageUrl ? (
                  <img
                    src={article.imageUrl}
                    alt=""
                    className="w-10 h-10 object-cover"
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <div
                    className={`w-10 h-10 flex items-center justify-center text-sm font-serif ${themeClasses.skeleton} ${themeClasses.muted}`}
                  >
                    {article.local === 'constitution' ? '§' : 'A'}
                  </div>
                )}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-col min-h-full">
            {checkError && (
              <div className={`px-4 py-2 border-b ${themeClasses.border} shrink-0`}>
                <button
                  type="button"
                  data-testid="anthropic-list-check-error"
                  onClick={handleRetryCheck}
                  title={checkError.message || '检测失败，点击重试'}
                  className={`flex items-center gap-2 text-xs rounded transition-colors ${
                    isAcademic
                      ? 'text-wine hover:bg-wine/10'
                      : 'text-[#8a3a3a] hover:bg-[#8a3a3a]/10'
                  }`}
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                  <span>{checkError.message || '检测失败，点击重试'}</span>
                </button>
              </div>
            )}

            {ANTHROPIC_SOURCES.filter((s) => sectionStatus?.[s.key]?.error).map((s) => (
              <div key={s.key} className={`px-4 py-2 border-b ${themeClasses.border} shrink-0`}>
                <button
                  type="button"
                  data-testid="anthropic-section-error"
                  data-section={s.key}
                  onClick={() => discover()}
                  disabled={loading}
                  className={`flex items-center gap-2 text-xs rounded transition-colors ${
                    isAcademic
                      ? 'text-wine hover:bg-wine/10'
                      : 'text-[#8a3a3a] hover:bg-[#8a3a3a]/10'
                  }`}
                >
                  <span>{s.label} 栏目更新失败：{sectionStatus?.[s.key]?.error?.message || '点击重试'}</span>
                </button>
              </div>
            ))}

            {newArticleCount > 0 && (
              <div className={`px-4 py-2 border-b ${themeClasses.border} shrink-0`}>
                <button
                  type="button"
                  data-testid="anthropic-new-articles-prompt"
                  title={pendingLastFetchedAt ? `更新于 ${new Date(pendingLastFetchedAt).toLocaleString('zh-CN')}` : undefined}
                  onClick={handleRefresh}
                  disabled={loading}
                  className={`w-full text-left text-xs px-3 py-2 rounded flex items-center justify-between disabled:opacity-60 ${themeClasses.button}`}
                >
                  <span>发现 {newArticleCount} 篇新文章</span>
                  <span>刷新 →</span>
                </button>
              </div>
            )}

            <div className={`px-4 py-2 border-b ${themeClasses.border} shrink-0`}>
              <input
                type="text"
                aria-label="搜索博客文章"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索标题或摘要…"
                className={`w-full px-3 py-1.5 rounded text-sm border ${themeClasses.inputBg} ${themeClasses.inputText} ${themeClasses.inputPlaceholder} ${themeClasses.inputBorder}`}
              />
            </div>

            <div className={`px-4 py-2 border-b ${themeClasses.border} shrink-0`} data-testid="anthropic-section-filter">
              <BlogFilterTabs area="list" value={listFilter} onChange={setListFilter} theme={theme} />
            </div>

            <BlogRecommendationStatus theme={theme} area="list" />

            <div
              data-testid="anthropic-article-list"
              className="mx-4 my-3 shrink-0"
              style={{ willChange: 'transform', transform: 'translateZ(0)' }}
            >
              {loading && articles.length === 0 && (
                <div className="space-y-3">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className={`h-24 rounded animate-pulse ${themeClasses.skeleton}`} />
                  ))}
                </div>
              )}

              {error && (
                <AnthropicErrorMessage error={error} onRetry={() => discover()} theme={theme} />
              )}

              {!loading && !error && listFilter.view === 'mine' && (
                <BlogCollectionSection
                  theme={theme}
                  groups={mineGroups}
                  order={blogOrder}
                  collapsedGroups={listCollapsedGroups}
                  onToggleGroup={group => setListCollapsedGroups(current => ({ ...current, [group]: !current[group] }))}
                  onReorder={request => { void reorderBlog(request) }}
                  onOpenArticle={openFromDirList}
                  onRequestDelete={setPendingDelete}
                />
              )}

              {!loading && !error && listFilter.view === 'all' && (
                <>
                  {filtered.length === 0 && (
                    <div className={`text-center py-12 text-sm ${themeClasses.muted}`}>
                      {articles.length === 0 ? (
                        <p>暂无文章，正在自动检测新文章…</p>
                      ) : (
                        <p>没有匹配"{query}"的文章。</p>
                      )}
                    </div>
                  )}

                  <div className="space-y-3">{fixedFiltered.map(article => renderFilteredArticle(article))}</div>
                  <PinnedSection scope="blogArticles" count={allPinned.length}>
                    <div className="space-y-3">{allPinned.map(article => renderFilteredArticle(article, true))}</div>
                  </PinnedSection>
                  {sourceSpecificList && (
                    <BlogCollectionSection
                      theme={theme}
                      groups={mineGroups}
                      order={blogOrder}
                      collapsedGroups={listCollapsedGroups}
                      onToggleGroup={group => setListCollapsedGroups(current => ({ ...current, [group]: !current[group] }))}
                      onReorder={request => { void reorderBlog(request) }}
                      onOpenArticle={openFromDirList}
                      onRequestDelete={setPendingDelete}
                      sourceMode
                    />
                  )}
                  <div className="space-y-3">{otherFiltered.map(article => renderFilteredArticle(article))}</div>
                </>
              )}
            </div>
          </div>
        )
  )

  return (
    <div
      data-testid="anthropic-blog-panel"
      className={`blog-panel-shell relative flex-1 flex min-w-0 overflow-hidden z-[5] ${themeClasses.panelBg}`}
    >
      <style>{KEYFRAME_STYLES}</style>
      {dirListContainer !== undefined ? (
        dirListContainer ? createPortal(
          <div data-testid="anthropic-blog-dir-list" className={`flex h-full w-full flex-col ${isAcademic ? 'text-parchment' : 'text-[#1a1a1a]'}`}>
            <div className={`flex shrink-0 items-center justify-between border-b px-3 py-2.5 ${themeClasses.border}`}>
              <span className={`text-sm font-serif ${isAcademic ? 'text-parchment' : 'text-[#2a1f1a]'}`}>{pickerOpen ? '选对照文' : 'Anthropic 博客'}</span>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">{listInner}</div>
          </div>,
          dirListContainer,
        ) : null
      ) : !immersive && (
        <BriefingListColumn
          collapsed={effectiveListCollapsed}
          renderWhenCollapsed
          onToggle={() => {
            setAutoCollapsedByRail(false)
            setListCollapsed(!effectiveListCollapsed)
          }}
          theme={theme}
          width={80}
          stableScrollbar
          title={pickerOpen ? '选对照文' : 'Anthropic 博客'}
        >
          {listInner}
        </BriefingListColumn>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        {constitutionReportOpen ? (
          <ConstitutionReportView theme={theme} />
        ) : readerFilePath ? (
          <AnthropicArticleReader
            filePath={readerFilePath}
            theme={theme}
            scrollMemoryKey={readerFilePath}
          />
        ) : (
          <div className="relative flex-1 min-h-0">
            <div className="pointer-events-none absolute top-4 right-[148px] z-20 flex items-start gap-1">
              {isAcademic && (
                <SwapPaintingButton
                  surface="briefing"
                  data-testid="anthropic-swap-painting-button"
                  className="text-parchment/70 hover:text-parchment"
                />
              )}
              <button type="button" data-testid="briefing-font-size-decrease"
                disabled={fontSize === 'sm'}
                aria-label="减小字号"
                onClick={() => void decreaseFontSize()}
                className={`text-sm disabled:opacity-20 disabled:cursor-not-allowed ${fontSizeBtnCls}`}
                title="减小字号">−</button>
              <button type="button" data-testid="briefing-font-size-increase"
                disabled={fontSize === '7xl'}
                aria-label="增大字号"
                onClick={() => void increaseFontSize()}
                className={`text-sm disabled:opacity-20 disabled:cursor-not-allowed ${fontSizeBtnCls}`}
                title="增大字号">+</button>
            </div>
            <BlogWall
              articles={wallArticles}
              loading={loading}
              filter={listFilter}
              sortBy={wallSort}
              groups={wallGroups}
              order={blogOrder}
              collapsedGroups={wallCollapsedGroups}
              onToggleGroup={group => setWallCollapsedGroups(current => ({ ...current, [group]: !current[group] }))}
              onReorder={request => { void reorderBlog(request) }}
              onFilterChange={setListFilter}
              onSortByChange={setWallSort}
              onOpenArticle={article => { void openOrImportArticle(article) }}
              onClearFilters={() => setListFilter({ view: 'all', source: 'all' })}
              theme={theme}
              showFilters={false}
            />
          </div>
        )}
      </div>

      {readerFilePath && readerBody && (
        <ArticleAssistantPanel
          articleType="anthropic-article"
          parentPath={readerFilePath}
          articleTitle={readerTitle ?? undefined}
          articleContent={readerBody}
          theme={theme}
          source="anthropic"
        />
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title={pendingDelete?.kind === 'collection' ? '移出收藏并删除' : pendingDelete?.kind === 'read' ? '移出已读并删除' : '取消导入'}
        icon="trash"
        confirmLabel="删除"
        confirmVariant="danger"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const target = pendingDelete
          setPendingDelete(null)
          if (!target) return
          if (target.kind === 'mine') {
            if (target.article.filePath) void deleteAnthropicArticle(target.article.filePath)
          } else {
            if (target.kind === 'collection') void removeBlogCollection(target.sourceUrl)
            else void removeBlogRead(target.sourceUrl)
            void deleteAnthropicArticle(target.filePath)
          }
        }}
      >
        <p>「{pendingDelete?.kind === 'mine' ? pendingDelete.article.title : pendingDelete?.title}」的文章文件将被删除。</p>
        <p className="mt-2">卡片回到待导入状态，其他标记保留；将同时删除该文章的旁注对话、标注与导读。</p>
      </ConfirmDialog>
    </div>
  )
}

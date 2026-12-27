import { useEffect, useState } from 'react'
import type { DragEvent } from 'react'
import type { AnthropicArticleMeta, BlogMineGroup, BlogOrder, BlogReorderRequest, BriefingTheme } from '@shared/index'
import { coverImageUrl, type BlogWallSort } from '@/lib/anthropic-articles'
import type { BlogViewFilter } from '@/lib/section-filter'
import { ANTHROPIC_SOURCES, LEGACY_SECTION_META, sectionOf } from '@/lib/anthropic-sections'
import { BlogFilterTabs } from './BlogFilterTabs'
import { BlogMineGroupSection } from './BlogMineGroupSection'
import { BlogRecommendationTools } from './BlogRecommendationTools'
import { AlbumCard } from '@/components/album-wall/AlbumCard'
import { AlbumGrid, AlbumWall } from '@/components/album-wall/AlbumWall'
import { AlbumGroupSection } from '@/components/album-wall/AlbumGroupSection'
import { PinnedSection } from '@/components/PinnedSection'
import { PinnedBlogArticleDnd } from './PinnedBlogArticleDnd'
import { globalPinnedItems, normalItems } from '@/lib/content-pins'
import { useStore } from '@/store'
import { blogPinKey } from '@/lib/blog-groups'
import { ImportSpinner } from './blog-icons'
import { BlogCardActions } from './BlogCardActions'
import { BlogRecommendView } from './BlogRecommendView'
import { BlogRecommendationStatus } from './BlogRecommendationStatus'

interface Props {
  articles: AnthropicArticleMeta[]
  loading: boolean
  filter: BlogViewFilter
  sortBy: BlogWallSort
  groups: Record<BlogMineGroup, AnthropicArticleMeta[]>
  order: BlogOrder
  collapsedGroups: Record<BlogMineGroup, boolean>
  onToggleGroup: (group: BlogMineGroup) => void
  onReorder: (request: BlogReorderRequest) => void
  onFilterChange: (filter: BlogViewFilter) => void
  onSortByChange: (sort: BlogWallSort) => void
  onOpenArticle: (article: AnthropicArticleMeta) => void
  onClearFilters: () => void
  theme?: BriefingTheme
  showFilters?: boolean
}

const LABELS: Record<BlogMineGroup, string> = { saved: '已保存', read: '已读', favorite: '收藏' }
const ARTICLE_MIME = 'application/x-blog-article'
const GROUP_MIME = 'application/x-blog-group'

function WallCard({ article, group, onOpenArticle, onReorder, pinnedView = false, reorder = true, theme = 'academic' }: {
  article: AnthropicArticleMeta
  group?: BlogMineGroup
  onOpenArticle: (article: AnthropicArticleMeta) => void
  onReorder: (request: BlogReorderRequest) => void
  pinnedView?: boolean
  reorder?: boolean
  theme?: BriefingTheme
}) {
  const isAcademic = theme !== 'newspaper'
  const importing = !!article.importing
  const section = article.local === 'constitution'
    ? null
    : ANTHROPIC_SOURCES.find(item => item.key === sectionOf(article)) ?? LEGACY_SECTION_META[sectionOf(article)]
  const color = section?.color ?? '#6b5d52'

  const dropArticle = (event: DragEvent<HTMLElement>) => {
    if (!reorder || !group || !event.dataTransfer.types.includes(ARTICLE_MIME)) return
    try {
      const payload = JSON.parse(event.dataTransfer.getData(ARTICLE_MIME)) as { group: BlogMineGroup; sourceUrl: string }
      if (payload.group !== group || payload.sourceUrl === article.url) return
      event.preventDefault()
      event.stopPropagation()
      const rect = event.currentTarget.getBoundingClientRect()
      onReorder({
        kind: 'article',
        group,
        sourceUrl: payload.sourceUrl,
        targetUrl: article.url,
        placement: event.clientX > rect.left + rect.width / 2 ? 'after' : 'before',
      })
    } catch { return }
  }

  return (
    <AlbumCard
      testId={`blog-wall-card-${article.url}`}
      title={article.title}
      onOpen={() => onOpenArticle(article)}
      onDragOver={pinnedView || !reorder ? undefined : event => { if (group && event.dataTransfer.types.includes(ARTICLE_MIME)) event.preventDefault() }}
      onDrop={pinnedView ? undefined : dropArticle}
      className={importing ? `border-l-[3px] ${isAcademic ? 'border-l-ember' : 'border-l-[#1a1a1a]'}` : ''}
      style={{
        background: `linear-gradient(135deg, ${color}88, ${color}22 58%, #1a120d)`,
        ...(importing ? { animation: `borderPulse${isAcademic ? '' : 'Newspaper'} 1s ease-in-out infinite` } : {}),
      }}
      topLeft={importing ? (
        <>
          <div
            data-testid={`blog-wall-import-shimmer-${article.url}`}
            className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px]"
            style={{
              background: isAcademic
                ? 'linear-gradient(90deg, transparent, #d97757, transparent)'
                : 'linear-gradient(90deg, transparent, #1a1a1a, transparent)',
              width: '60%',
              animation: 'shimmer 1.2s ease-in-out infinite',
            }}
          />
          <span className={`absolute left-2 top-2 z-20 inline-flex items-center gap-1 rounded bg-black/55 px-1.5 py-0.5 text-[10px] ${isAcademic ? 'text-ember' : 'text-[#f0e2c8]'}`}>
            <ImportSpinner size={12} />导入中…
          </span>
        </>
      ) : group && reorder ? (
        <span
          data-testid={`blog-wall-article-handle-${article.url}`}
          title="拖拽排序"
          draggable
          onClick={event => event.stopPropagation()}
          onDragStart={event => {
            event.stopPropagation()
            event.dataTransfer.setData(ARTICLE_MIME, JSON.stringify({ group, sourceUrl: article.url }))
            event.dataTransfer.effectAllowed = 'move'
          }}
          className="absolute left-2 top-2 z-20 cursor-grab rounded bg-black/45 px-1.5 py-0.5 text-xs text-white/85 opacity-0 transition-opacity group-hover:opacity-100"
        >⠿</span>
      ) : undefined}
      fallback={<div data-testid={`blog-wall-cover-fallback-${article.url}`} className="absolute inset-0 bg-[#241b16]">
        <div data-testid={`blog-wall-cover-fallback-label-${article.url}`} className="absolute inset-x-0 top-0 flex h-[38%] items-center justify-center px-4 text-center font-serif text-sm leading-snug text-[#e8d5b7]">
          {section?.label ?? 'Anthropic'}
        </div>
      </div>}
      cover={article.imageUrl ? <img src={coverImageUrl(article.imageUrl)} alt="" loading="lazy" decoding="async" onError={event => { event.currentTarget.style.display = 'none' }} className="absolute inset-0 h-full w-full bg-[#241b16] object-contain" /> : undefined}
      topRight={<div className="absolute right-2 top-2 z-10 flex items-center gap-1">
        {article.isSaved && <span data-testid={`blog-wall-saved-${article.url}`} className="rounded bg-black/70 px-1.5 py-0.5 text-[11px] leading-tight text-white">已导入</span>}
        <BlogCardActions article={article} theme={theme} inCollection={false} isRead={false}
          testIdPrefix="blog-wall-action" pinTestId={`pin-blog-wall-${article.url}`}
          pinClassName="bg-black/35 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
          className="flex h-7 items-center gap-1 rounded bg-black/35 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100" />
      </div>}
      titleClassName="line-clamp-3 text-[13px] group-hover:line-clamp-none"
      scrimStyle={{ background: 'linear-gradient(180deg, rgba(16,10,7,0) 24%, rgba(16,10,7,.55) 46%, rgba(16,10,7,.90) 66%, rgba(16,10,7,.97) 100%)' }}
      meta={<div className="mt-2 text-[#f0e2c8]" style={{ fontSize: 'max(12px, var(--briefing-list-meta-size, 12px))' }}>{section?.label ?? 'Anthropic'}{article.publishedAt ? <> · <span className="whitespace-nowrap">{article.publishedAt.slice(0, 10)}</span></> : ''}</div>}
    />
  )
}

export function BlogWall({
  articles, loading, filter, sortBy, groups, order, collapsedGroups, onToggleGroup, onReorder,
  onFilterChange, onSortByChange, onOpenArticle, onClearFilters, theme = 'academic',
  showFilters = true,
}: Props) {
  const isAcademic = theme !== 'newspaper'
  const contentPins = useStore(state => state.contentPins)
  const historyCount = useStore(state => state.blogCollection.history.length)
  const recommendViewVersion = useStore(state => state.recommendViewVersion)
  // 默认收起成一行摘要，首屏优先展示用户的阅读库；新推荐批次或手动点击时自动/手动展开。
  const [recommendationCollapsed, setRecommendationCollapsed] = useState(true)
  useEffect(() => {
    if (recommendViewVersion > 0) setRecommendationCollapsed(false)
  }, [recommendViewVersion])
  const pinnedMine = globalPinnedItems(order.groups.flatMap(group => groups[group]), contentPins, 'blogArticles', article => blogPinKey(article.url))
  const normalGroups = Object.fromEntries(order.groups.map(group => [group, normalItems(groups[group], contentPins, 'blogArticles', article => blogPinKey(article.url))])) as Record<BlogMineGroup, AnthropicArticleMeta[]>
  const pinnedAll = filter.source === 'archived' ? [] : globalPinnedItems(articles.filter(article => !article.local), contentPins, 'blogArticles', article => blogPinKey(article.url))
  const normalAll = filter.source === 'archived' ? articles : normalItems(articles.filter(article => !article.local), contentPins, 'blogArticles', article => blogPinKey(article.url))
  const fixedAll = articles.filter(article => article.local)
  const selectCls = `text-[11px] border rounded px-2 py-1 outline-none ${isAcademic ? 'bg-[#2a1f1a] text-[#e8d5b7] border-parchment/20 focus:border-ember' : 'bg-[#f5f2ed] text-[#2a1f1a] border-[#c9c3b8] focus:border-[#8a3a3a]'}`
  const optionCls = isAcademic ? 'bg-[#2a1f1a] text-[#e8d5b7]' : 'bg-[#f5f2ed] text-[#2a1f1a]'
  const hasArticles = filter.view === 'mine'
    ? Object.values(groups).some(group => group.length > 0)
    : articles.length > 0
  const sourceSpecific = filter.view === 'all' && filter.source !== 'all' && filter.source !== 'archived'
  const sourceGroupedUrls = new Set(order.groups.flatMap(group => normalGroups[group].map(article => article.url)))
  const sourceRemaining = normalAll.filter(article => !sourceGroupedUrls.has(article.url))

  const grid = (items: AnthropicArticleMeta[], group?: BlogMineGroup, pinnedView = false, reorder = true) => (
    <AlbumGrid minWidth={210} testId={group ? `blog-wall-${group}-order` : undefined} order={group ? items.map(article => article.url).join(',') : undefined}>
      {items.map(article => {
        const card = <WallCard key={article.url} article={article} group={group} onOpenArticle={onOpenArticle} onReorder={onReorder} pinnedView={pinnedView} reorder={reorder} theme={theme} />
        return pinnedView ? <PinnedBlogArticleDnd key={article.url} article={article} orderedArticles={items}>{card}</PinnedBlogArticleDnd> : card
      })}
    </AlbumGrid>
  )

  const dropGroup = (event: DragEvent<HTMLElement>, target: BlogMineGroup) => {
    if (!event.dataTransfer.types.includes(GROUP_MIME)) return
    const source = event.dataTransfer.getData(GROUP_MIME) as BlogMineGroup
    if (!LABELS[source] || source === target) return
    event.preventDefault()
    const rect = event.currentTarget.getBoundingClientRect()
    onReorder({ kind: 'group', source, target, placement: event.clientY > rect.top + rect.height / 2 ? 'after' : 'before' })
  }

  return (
    <AlbumWall domain="blog" testId="blog-wall" className={isAcademic ? 'text-parchment' : 'text-[#1a1a1a]'}>
      <h1 className="sr-only">夜航简报 · 博客</h1>
      <h2 className="sr-only">博客文章分组</h2>
      <div className={`flex flex-wrap items-center gap-2 pr-24 ${showFilters || filter.view === 'all' ? 'pb-5' : 'pb-2'}`}>
        {showFilters && <BlogFilterTabs area="wall" value={filter} onChange={onFilterChange} theme={theme} />}
        {filter.view === 'all' && (
          <select data-testid="blog-wall-sort-select" aria-label="排序博客" value={sortBy} onChange={event => onSortByChange(event.target.value as BlogWallSort)} className={selectCls}>
            <option className={optionCls} value="newest">最新发布</option>
            <option className={optionCls} value="oldest">最早发布</option>
          </select>
        )}
      </div>
      <BlogRecommendationStatus theme={theme} area="wall" onOpen={() => {
        setRecommendationCollapsed(false)
        onFilterChange({ view: 'mine', source: 'all' })
      }} />
      {loading && !hasArticles ? (
        <div data-testid="blog-wall-loading" className={`flex h-[calc(100%-3rem)] items-center justify-center text-sm ${isAcademic ? 'text-parchment/80' : 'text-[#5c4f44]'}`}>正在加载博客…</div>
      ) : filter.view === 'mine' ? (
        <div>
          <AlbumGroupSection
            groupKey="recommendation"
            testIdPrefix="wall"
            label="推荐记录"
            count={historyCount}
            collapsed={recommendationCollapsed}
            onToggle={() => setRecommendationCollapsed(current => !current)}
            headerClassName="text-lg"
            headerAction={<BlogRecommendationTools theme={theme} />}
          >
            <BlogRecommendView theme={theme} />
          </AlbumGroupSection>
          <div className="mt-7">
            <PinnedSection scope="blogArticles" count={pinnedMine.length}>{grid(pinnedMine, undefined, true)}</PinnedSection>
            <div className="space-y-7">
              {order.groups.map(group => (
                <BlogMineGroupSection
                  key={group}
                  area="wall"
                  group={group}
                  label={LABELS[group]}
                  count={normalGroups[group].length}
                  collapsed={collapsedGroups[group]}
                  onToggle={() => onToggleGroup(group)}
                  onGroupDragStart={event => { event.dataTransfer.setData(GROUP_MIME, group); event.dataTransfer.effectAllowed = 'move' }}
                  onGroupDragOver={event => { if (event.dataTransfer.types.includes(GROUP_MIME)) event.preventDefault() }}
                  onGroupDrop={event => dropGroup(event, group)}
                >
                  {normalGroups[group].length > 0 ? grid(normalGroups[group], group) : null}
                </BlogMineGroupSection>
              ))}
            </div>
          </div>
        </div>
      ) : articles.length === 0 ? (
        <div className={`flex h-[calc(100%-3rem)] flex-col items-center justify-center gap-3 text-sm ${isAcademic ? 'text-parchment/80' : 'text-[#5c4f44]'}`}>
          <p>当前筛选下暂无文章</p>
          <button type="button" data-testid="blog-wall-clear-filters" onClick={onClearFilters} className={isAcademic ? 'text-ember' : 'text-[#8a3a3a]'}>清空筛选</button>
        </div>
      ) : sourceSpecific ? (
        <>
          <PinnedSection scope="blogArticles" count={pinnedAll.length}>{grid(pinnedAll, undefined, true)}</PinnedSection>
          <div className="space-y-7">
            {order.groups.filter(group => normalGroups[group].length > 0).map(group => (
              <BlogMineGroupSection
                key={group}
                area="wall"
                group={group}
                label={LABELS[group]}
                count={normalGroups[group].length}
                collapsed={collapsedGroups[group]}
                onToggle={() => onToggleGroup(group)}
                draggable={false}
                onGroupDragStart={() => {}}
                onGroupDragOver={() => {}}
                onGroupDrop={() => {}}
              >
                {grid(normalGroups[group], group, false, false)}
              </BlogMineGroupSection>
            ))}
          </div>
          {sourceRemaining.length > 0 && <div data-testid="blog-wall-source-remaining" className="mt-7">{grid(sourceRemaining, undefined, false, false)}</div>}
        </>
      ) : (
        <>
          {fixedAll.length > 0 && <div className="mb-5">{grid(fixedAll)}</div>}
          <PinnedSection scope="blogArticles" count={pinnedAll.length}>{grid(pinnedAll, undefined, true)}</PinnedSection>
          {grid(normalAll)}
        </>
      )}
    </AlbumWall>
  )
}

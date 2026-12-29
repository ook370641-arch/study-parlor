import { useState } from 'react'
import type { DragEvent, ReactNode } from 'react'
import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'
import { BRIEFING_LIST_STYLES } from '@/lib/briefing-font-size'
import { ANTHROPIC_SOURCES, LEGACY_SECTION_META, sectionOf } from '@/lib/anthropic-sections'
import type { AnthropicArticleMeta, BlogCollectionEntry, BlogMineGroup, BlogOrder, BlogReadEntry, BlogReorderRequest, BriefingTheme } from '@shared/index'
import { AnthropicArticleRow } from './AnthropicArticleRow'
import { BlogMineGroupSection } from './BlogMineGroupSection'
import { BlogRecommendationTools } from './BlogRecommendationTools'
import { PinnedSection } from '@/components/PinnedSection'
import { AlbumGroupSection } from '@/components/album-wall/AlbumGroupSection'
import { PinnedBlogArticleDnd } from './PinnedBlogArticleDnd'
import { globalPinnedItems, normalItems } from '@/lib/content-pins'
import { blogPinKey } from '@/lib/blog-groups'
import { BlogCardActions } from './BlogCardActions'

export type BlogDeleteRequest =
  | { kind: 'mine'; article: AnthropicArticleMeta }
  | { kind: 'collection' | 'read'; sourceUrl: string; filePath: string; title: string }

interface Props {
  theme?: BriefingTheme
  groups: Record<BlogMineGroup, AnthropicArticleMeta[]>
  order: BlogOrder
  collapsedGroups: Record<BlogMineGroup, boolean>
  onToggleGroup: (group: BlogMineGroup) => void
  onReorder: (request: BlogReorderRequest) => void
  onOpenArticle: (article: AnthropicArticleMeta) => void | Promise<void>
  onRequestDelete: (request: BlogDeleteRequest) => void
  sourceMode?: boolean
}

const LABELS: Record<BlogMineGroup, string> = { saved: '已保存', read: '已读', favorite: '收藏' }
const EMPTY_TEXT: Record<BlogMineGroup, string> = {
  saved: '暂无已保存文章',
  read: '暂无已读文章',
  favorite: '尚无收藏——点右侧 ↻ 生成第一批，或点文章行的书签手动收藏',
}
const ARTICLE_MIME = 'application/x-blog-article'
const GROUP_MIME = 'application/x-blog-group'

export function isMissingFileError(err: unknown): boolean {
  if (!err) return false
  if (typeof err === 'string') return /\bENOENT\b|no such file or directory|not found|不存在|已被删除/i.test(err)
  if (typeof err !== 'object') return false
  const record = err as { code?: unknown; message?: unknown; error?: unknown }
  if (typeof record.code === 'string' && record.code.toUpperCase() === 'ENOENT') return true
  const text = [record.message, record.error].filter((v): v is string => typeof v === 'string').join(' ')
  return /\bENOENT\b|no such file or directory|not found|不存在|已被删除/i.test(text)
}

function formatDate(iso: string | null | undefined) {
  if (!iso) return '未知日期'
  try {
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return iso
    return date.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
  } catch {
    return iso
  }
}

function isRecent(iso: string | null | undefined) {
  if (!iso) return false
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return false
  const now = new Date()
  const cutoff = new Date(now)
  cutoff.setMonth(cutoff.getMonth() - 6)
  return date >= cutoff && date <= now
}

function CardThumb({ imageUrl, isAcademic, recent }: { imageUrl?: string | null; isAcademic: boolean; recent: boolean }) {
  return (
    <div className="relative h-14 w-14 shrink-0">
      {imageUrl
        ? <img src={imageUrl} alt="" className="h-14 w-14 rounded object-cover" loading="lazy" decoding="async" />
        : <div className={`flex h-14 w-14 items-center justify-center rounded text-xs ${isAcademic ? 'bg-parchment/10 text-parchment/40' : 'bg-[#e8e4de] text-[#6b5d52]/60'}`}>无配图</div>}
      {recent && <span data-testid="blog-recent-tag" className="absolute -right-1 -top-1 rounded bg-[#a63f22] px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-white shadow-sm">NEW</span>}
    </div>
  )
}

export function BlogCollectionSection({
  theme = 'academic', groups, order, collapsedGroups, onToggleGroup, onReorder, onOpenArticle, onRequestDelete, sourceMode = false,
}: Props) {
  const isAcademic = theme !== 'newspaper'
  const collection = useStore(state => state.blogCollection)
  const recommendRunning = useStore(state => state.recommendRunning)
  const fontSize = useStore(state => state.briefingFontSize)
  const toggleBlogCollection = useStore(state => state.toggleBlogCollection)
  const openRecommendView = useStore(state => state.openRecommendView)
  const toggleBlogRead = useStore(state => state.toggleBlogRead)
  const removeBlogCollection = useStore(state => state.removeBlogCollection)
  const removeBlogRead = useStore(state => state.removeBlogRead)
  const showToast = useStore(state => state.showToast)
  const contentPins = useStore(state => state.contentPins)
  const [expandedReason, setExpandedReason] = useState<string | null>(null)
  const [recommendationCollapsed, setRecommendationCollapsed] = useState(false)
  const [draggingArticleUrl, setDraggingArticleUrl] = useState<string | null>(null)
  const [dragOverArticleUrl, setDragOverArticleUrl] = useState<string | null>(null)
  const listStyles = BRIEFING_LIST_STYLES[fontSize]
  const muted = isAcademic ? 'text-parchment/80' : 'text-[#5c4f44]'
  const pinnedArticles = sourceMode ? [] : globalPinnedItems(order.groups.flatMap(group => groups[group]), contentPins, 'blogArticles', article => blogPinKey(article.url))
  const normalGroups = Object.fromEntries(order.groups.map(group => [group, normalItems(groups[group], contentPins, 'blogArticles', article => blogPinKey(article.url))])) as Record<BlogMineGroup, AnthropicArticleMeta[]>
  const groupOf = (article: AnthropicArticleMeta) => order.groups.find(group => groups[group].some(item => item.url === article.url)) ?? 'saved'

  const openMarkedFile = async (article: AnthropicArticleMeta, onGone: () => Promise<void>, message: string) => {
    let result: unknown
    try {
      result = await ipc.readMd(article.filePath ?? '')
    } catch (err) {
      if (isMissingFileError(err)) {
        showToast(message)
        await onGone()
      } else {
        showToast('无法读取本地文件（可能正被占用或暂无权限），请重试')
      }
      return
    }
    if (result && typeof result === 'object' && (result as { ok?: unknown }).ok === false) {
      if (isMissingFileError(result)) {
        showToast(message)
        await onGone()
      } else {
        showToast('无法读取本地文件（可能正被占用或暂无权限），请重试')
      }
      return
    }
    onOpenArticle(article)
  }

  const dropArticle = (event: DragEvent<HTMLElement>, group: BlogMineGroup, targetUrl: string) => {
    if (!event.dataTransfer.types.includes(ARTICLE_MIME)) return
    event.preventDefault()
    event.stopPropagation()
    try {
      const payload = JSON.parse(event.dataTransfer.getData(ARTICLE_MIME)) as { group: BlogMineGroup; sourceUrl: string }
      if (payload.group !== group || payload.sourceUrl === targetUrl) return
      const rect = event.currentTarget.getBoundingClientRect()
      onReorder({ kind: 'article', group, sourceUrl: payload.sourceUrl, targetUrl, placement: event.clientY > rect.top + rect.height / 2 ? 'after' : 'before' })
    } catch { return }
  }

  const dropGroup = (event: DragEvent<HTMLElement>, target: BlogMineGroup) => {
    if (!event.dataTransfer.types.includes(GROUP_MIME)) return
    event.preventDefault()
    const source = event.dataTransfer.getData(GROUP_MIME) as BlogMineGroup
    if (!LABELS[source] || source === target) return
    const rect = event.currentTarget.getBoundingClientRect()
    onReorder({ kind: 'group', source, target, placement: event.clientY > rect.top + rect.height / 2 ? 'after' : 'before' })
  }

  const clearArticleDrag = () => {
    setDraggingArticleUrl(null)
    setDragOverArticleUrl(null)
  }

  const renderCard = (group: BlogMineGroup, article: AnthropicArticleMeta, pinnedView = false) => {
    let card: ReactNode
    const sectionKey = sectionOf(article)
    const section = article.local === 'constitution'
      ? null
      : ANTHROPIC_SOURCES.find(item => item.key === sectionKey) ?? LEGACY_SECTION_META[sectionKey] ?? null
    if (group === 'saved') {
      card = <AnthropicArticleRow article={article} theme={theme} showUnimport inCollection={false}
        onToggleCollection={article.importing ? undefined : () => void toggleBlogCollection({ sourceUrl: article.url, filePath: article.filePath!, title: article.title })}
        isRead={false} onToggleRead={article.importing ? undefined : () => void toggleBlogRead({ sourceUrl: article.url, filePath: article.filePath!, title: article.title })}
        onOpenArticle={onOpenArticle} onRequestDelete={target => onRequestDelete({ kind: 'mine', article: target })} />
    } else if (group === 'read') {
      const entry = collection.read.find(item => item.sourceUrl === article.url)
      if (!entry) return null
      card = <ReadCard entry={entry} isAcademic={isAcademic} titleSize={listStyles.title}
        imageUrl={article.imageUrl} dateIso={article.publishedAt ?? entry.readAt} section={section}
        article={article} inCollection={collection.entries.some(item => item.sourceUrl === article.url)}
        onToggleCollection={() => void toggleBlogCollection({ sourceUrl: article.url, filePath: entry.filePath, title: entry.title })}
        onToggleRead={() => void toggleBlogRead({ sourceUrl: article.url, filePath: entry.filePath, title: entry.title })}
        onOpen={() => void openMarkedFile(article, () => removeBlogRead(article.url), '该文件已被删除，已从已读移除')}
        onRemove={() => onRequestDelete({ kind: 'read', sourceUrl: article.url, filePath: entry.filePath, title: entry.title })} />
    } else {
      const entry = collection.entries.find(item => item.sourceUrl === article.url)
      if (!entry) return null
      card = <CollectionCard entry={entry} isAcademic={isAcademic} titleSize={listStyles.title} metaSize={listStyles.meta}
        imageUrl={article.imageUrl} recommendedAt={formatDate(entry.addedAt)} section={section}
        article={article}
        onToggleCollection={() => void toggleBlogCollection({ sourceUrl: article.url, filePath: entry.filePath, title: entry.title })}
        recent={isRecent(article.publishedAt ?? entry.addedAt)}
        isRead={collection.read.some(item => item.sourceUrl === article.url)} expanded={expandedReason === article.url}
        onToggleReason={() => setExpandedReason(current => current === article.url ? null : article.url)}
        onOpen={() => void openMarkedFile(article, () => removeBlogCollection(article.url), '该文件已被删除，已从收藏夹移除')}
        onRemove={() => onRequestDelete({ kind: 'collection', sourceUrl: article.url, filePath: entry.filePath, title: entry.title })}
        onToggleRead={() => void toggleBlogRead({ sourceUrl: article.url, filePath: entry.filePath, title: entry.title })} />
    }
    return (
      <div key={article.url} data-testid={`blog-${group}-card-${article.url}`}
        className={`group/article relative ${draggingArticleUrl === article.url ? 'opacity-40' : ''} ${dragOverArticleUrl === article.url ? 'rounded ring-1 ring-ember' : ''}`}
        onDragOver={pinnedView || sourceMode ? undefined : event => {
          if (!event.dataTransfer.types.includes(ARTICLE_MIME)) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          setDragOverArticleUrl(article.url)
        }}
        onDrop={pinnedView || sourceMode ? undefined : event => { clearArticleDrag(); dropArticle(event, group, article.url) }}>
        {!pinnedView && !sourceMode && <span data-testid={`blog-list-article-handle-${article.url}`} title="拖拽排序" draggable onClick={event => event.stopPropagation()}
          onDragStart={event => {
            event.stopPropagation()
            event.dataTransfer.setData(ARTICLE_MIME, JSON.stringify({ group, sourceUrl: article.url }))
            event.dataTransfer.effectAllowed = 'move'
            setDraggingArticleUrl(article.url)
          }}
          onDragEnd={clearArticleDrag}
          className="absolute left-0 top-1 z-20 flex h-6 w-4 cursor-grab items-center justify-center rounded opacity-0 transition-opacity active:cursor-grabbing group-hover/article:opacity-100">⠿</span>}
        {card}
      </div>
    )
  }

  return (
    <div data-testid="blog-collection-section" className={`shrink-0 border-b px-0 py-2 ${isAcademic ? 'border-slate/30' : 'border-[#c9c3b8]'}`}>
      {!sourceMode && (
        <AlbumGroupSection
          groupKey="recommendation"
          testIdPrefix="list"
          label="推荐记录"
          count={collection.history.length}
          collapsed={recommendationCollapsed}
          onToggle={() => setRecommendationCollapsed(current => !current)}
          headerAction={<BlogRecommendationTools theme={theme} />}
        >
          {collection.history[0] ? (
            <button
              type="button"
              data-testid="blog-rec-history"
              onClick={() => openRecommendView(collection.history[0].batch)}
              className={`mt-1.5 flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left ${isAcademic ? 'border-ember/25 bg-ember/5 text-parchment hover:bg-ember/10' : 'border-[#8a3a3a]/25 bg-[#8a3a3a]/5 text-[#1a1a1a] hover:bg-[#8a3a3a]/10'}`}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate" title={`第 ${collection.history[0].batch} 批 · ${collection.history[0].focus ?? '推荐记录'}`} style={{ fontSize: listStyles.title }}>第 {collection.history[0].batch} 批 · {collection.history[0].focus ?? '推荐记录'}</span>
                <span className={`mt-1 block ${muted}`} style={{ fontSize: listStyles.meta }}>
                  {collection.history[0].picks?.length ?? 0} 篇推荐 · {formatDate(collection.history[0].generatedAt)}
                </span>
              </span>
              <span className={`flex h-7 w-7 items-center justify-center text-lg ${isAcademic ? 'text-parchment/85' : 'text-[#5c4f44]'}`}>›</span>
            </button>
          ) : (
            <p className={`py-2 ${muted}`} style={{ fontSize: listStyles.meta }}>暂无推荐记录，点右上角生成第一批。</p>
          )}
        </AlbumGroupSection>
      )}
      <PinnedSection scope="blogArticles" count={pinnedArticles.length}>
        <div className="space-y-1.5">{pinnedArticles.map(article => {
          const group = groupOf(article)
          return <PinnedBlogArticleDnd key={article.url} article={article} orderedArticles={pinnedArticles}>
            {renderCard(group, article, true)}
          </PinnedBlogArticleDnd>
        })}</div>
      </PinnedSection>
      {order.groups.filter(group => !sourceMode || normalGroups[group].length > 0).map(group => (
        <BlogMineGroupSection key={group} area="list" group={group} label={LABELS[group]} count={normalGroups[group].length}
          draggable={!sourceMode}
          collapsed={collapsedGroups[group]} onToggle={() => onToggleGroup(group)}
          onGroupDragStart={event => { event.dataTransfer.setData(GROUP_MIME, group); event.dataTransfer.effectAllowed = 'move' }}
          onGroupDragOver={event => { if (event.dataTransfer.types.includes(GROUP_MIME)) event.preventDefault() }}
          onGroupDrop={event => dropGroup(event, group)}
        >
          <div data-testid={`blog-list-${group}-order`}
            data-order={normalGroups[group].map(article => article.url).join(',')}
            className="mt-1.5 space-y-1.5">
            {!sourceMode && normalGroups[group].length === 0 && (!recommendRunning || group !== 'favorite') && (
              <p data-testid={group === 'favorite' ? 'blog-collection-empty' : `blog-${group}-empty`} className={muted} style={{ fontSize: 'max(12px, var(--briefing-list-meta-size, 12px))' }}>{EMPTY_TEXT[group]}</p>
            )}
            {normalGroups[group].map(article => renderCard(group, article))}
          </div>
        </BlogMineGroupSection>
      ))}
    </div>
  )
}

function ReadCard({ entry, article, inCollection, isAcademic, titleSize, imageUrl, dateIso, section, onOpen, onRemove, onToggleCollection, onToggleRead }: {
  entry: BlogReadEntry
  article: AnthropicArticleMeta
  inCollection: boolean
  isAcademic: boolean
  titleSize: string
  imageUrl?: string | null
  dateIso: string
  section: { label: string; color: string } | null
  onOpen: () => void
  onRemove: () => void
  onToggleCollection: () => void
  onToggleRead: () => void
}) {
  return (
    <div className={`group relative rounded border border-l-[3px] border-l-ember p-4 ${isAcademic ? 'bg-ink/30 border-parchment/10' : 'bg-white border-[#1a1a1a]/10'}`}>
      <div className="flex items-start gap-3">
        <CardThumb imageUrl={imageUrl} isAcademic={isAcademic} recent={isRecent(dateIso)} />
        <div className="min-w-0 flex-1">
          <button type="button" data-testid={`blog-read-open-${entry.sourceUrl}`} onClick={onOpen}
            className={`block w-full text-left ${isAcademic ? 'text-parchment hover:text-ember' : 'text-[#1a1a1a] hover:text-ember'}`}
            style={{ fontSize: titleSize }}><span className="line-clamp-2" title={entry.title}>{entry.title}</span></button>
          <div className="mt-1 flex min-w-0 items-center gap-1">
            {section && <span data-testid={`blog-read-source-${entry.sourceUrl}`}
              className="inline-block shrink-0 max-w-full truncate rounded-full border px-1 py-0.5 text-[11px] leading-tight"
              title={section.label}
              style={isAcademic ? { borderColor: `${section.color}80`, backgroundColor: `${section.color}24`, color: '#f0bfa8' } : { borderColor: `${section.color}66`, backgroundColor: `${section.color}14`, color: '#5c4f44' }}>{section.label}</span>}
            <BlogCardActions article={article} inCollection={inCollection} isRead onToggleCollection={onToggleCollection} onToggleRead={onToggleRead}
              onRequestDelete={onRemove} theme={isAcademic ? 'academic' : 'newspaper'} />
          </div>
        </div>
      </div>
    </div>
  )
}

function CollectionCard({ entry, article, isAcademic, titleSize, metaSize, imageUrl, recommendedAt, recent, section, isRead, expanded, onToggleReason, onOpen, onRemove, onToggleRead, onToggleCollection }: {
  entry: BlogCollectionEntry
  article: AnthropicArticleMeta
  isAcademic: boolean
  titleSize: string
  metaSize: string
  imageUrl?: string | null
  recommendedAt: string
  recent: boolean
  section: { label: string; color: string } | null
  isRead: boolean
  expanded: boolean
  onToggleReason: () => void
  onOpen: () => void
  onRemove: () => void
  onToggleRead: () => void
  onToggleCollection: () => void
}) {
  return (
    <div className={`group relative rounded border border-l-[3px] border-l-ember p-4 ${isAcademic ? 'bg-ink/30 border-parchment/10' : 'bg-white border-[#1a1a1a]/10'}`}>
      <div className="flex items-start gap-3">
        <CardThumb imageUrl={imageUrl} isAcademic={isAcademic} recent={recent} />
        <div className="min-w-0 flex-1">
          <button type="button" data-testid={`blog-collection-open-${entry.sourceUrl}`} onClick={onOpen}
            className={`block w-full text-left ${isAcademic ? 'text-parchment hover:text-ember' : 'text-[#1a1a1a] hover:text-ember'}`}
            style={{ fontSize: titleSize }}><span className="line-clamp-2" title={entry.title}>{entry.title}</span></button>
          <div className="mt-1 flex min-w-0 items-center gap-1">
            {entry.origin === 'recommend' && <button type="button" data-testid={`blog-collection-reason-${entry.sourceUrl}`} onClick={onToggleReason}
              aria-label="推荐理由"
              className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border px-1 text-xs leading-none hover:bg-ember/10 ${isAcademic ? 'border-ember/40 text-ember' : 'border-[#9a3b24]/40 text-[#9a3b24]'}`}
              title="推荐理由">&#128161;</button>}
            {section && <span data-testid={`blog-collection-source-${entry.sourceUrl}`}
              className="inline-block shrink-0 max-w-full truncate rounded-full border px-1 py-0.5 text-[11px] leading-tight"
              title={section.label}
              style={isAcademic ? { borderColor: `${section.color}80`, backgroundColor: `${section.color}24`, color: '#f0bfa8' } : { borderColor: `${section.color}66`, backgroundColor: `${section.color}14`, color: '#5c4f44' }}>{section.label}</span>}
            <BlogCardActions article={article} inCollection isRead={isRead} onToggleCollection={onToggleCollection} onToggleRead={onToggleRead}
              onRequestDelete={onRemove} theme={isAcademic ? 'academic' : 'newspaper'} />
          </div>
        </div>
      </div>
      {expanded && entry.origin === 'recommend' && (
        <div className={`mt-1.5 leading-relaxed ${isAcademic ? 'text-parchment/60' : 'text-[#6b5d52]'}`} style={{ fontSize: metaSize }}>
          <p><span className="text-ember">推荐日期：</span>{recommendedAt}</p>
          {entry.guide && <p><span className="text-ember">导读：</span>{entry.guide}</p>}
          <p><span className="text-ember">为什么推荐：</span>{entry.reason}</p>
          {entry.gap && <p className="mt-0.5"><span className="text-ember">补上缺口：</span>{entry.gap}</p>}
        </div>
      )}
    </div>
  )
}

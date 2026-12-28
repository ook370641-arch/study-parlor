import { memo, useCallback, useState } from 'react'
import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'
import { ANTHROPIC_SOURCES, LEGACY_SECTION_META, sectionOf } from '@/lib/anthropic-sections'
import { findBatchForUrl } from '@/lib/blog-rec-lookup'
import { coverImageUrl } from '@/lib/anthropic-articles'
import { ImportSpinner } from './blog-icons'
import type { AnthropicArticleMeta, BriefingTheme } from '@shared/index'
import { BlogCardActions } from './BlogCardActions'

interface Props {
  article: AnthropicArticleMeta
  theme?: BriefingTheme
  onRequestDelete?: (article: AnthropicArticleMeta) => void
  showUnimport?: boolean
  inCollection?: boolean
  onToggleCollection?: () => void
  isRead?: boolean
  onToggleRead?: () => void
  onOpenArticle?: (article: AnthropicArticleMeta) => void | Promise<void>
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

export const AnthropicArticleRow = memo(function AnthropicArticleRow({ article, theme = 'academic', onRequestDelete, inCollection, onToggleCollection, isRead, onToggleRead, onOpenArticle }: Props) {
  const isAcademic = theme !== 'newspaper'
  const importArticle = useStore((s) => s.importAnthropicArticle)
  const cancelImport = useStore((s) => s.cancelAnthropicImport)
  const openReader = useStore((s) => s.openAnthropicReader)
  const openConstitutionReport = useStore((s) => s.openConstitutionReport)
  const openRecommendView = useStore((s) => s.openRecommendView)
  const recBatch = useStore((s) => findBatchForUrl(s.blogCollection.history, article.url))
  const importing = !!article.importing
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)

  const handleClick = useCallback(async () => {
    if (importing) {
      // Clicking during import cancels it（按 url 定向取消，不影响其他并行导入）
      await cancelImport(article.url)
      return
    }
    if (onOpenArticle) {
      if (!article.local && !(article.isSaved && article.filePath)) {
        await onOpenArticle(article)
        return
      }
      onOpenArticle(article)
      return
    }
    // 本地内置条目（宪法报告）直接打开报告视图
    if (article.local === 'constitution') {
      openConstitutionReport()
      return
    }

    // 只有右栏实际显示对照时才拦截；折叠或旁读可见时，残留的 mode 不影响主文切换。
    const state = useStore.getState()
    const companionVisible = !state.articleAssistantGuideCollapsed
      && state.articlePanelMode.anthropic === 'companion'
      && !(state.assistantPlacement === 'sidebar' && state.assistantSession?.isOpen)
    if (companionVisible && article.isSaved && article.filePath) {
      state.showToast('博客不能加入对照，请从写作或笔记中选择')
      return
    }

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
  }, [importing, article, onOpenArticle, cancelImport, importArticle, openReader, openConstitutionReport])

  // --- Theme-dependent classes ---
  const bgClass = isAcademic ? 'bg-ink/30' : 'bg-white'
  const hoverBorder = isAcademic ? 'hover:border-ember/50' : 'hover:border-[#1a1a1a]/50'
  const titleColor = isAcademic ? 'text-parchment' : 'text-[#1a1a1a]'
  const placeholderBg = isAcademic ? 'bg-parchment/10' : 'bg-[#e8e4de]'
  const placeholderText = isAcademic ? 'text-parchment/40' : 'text-[#6b5d52]/60'
  const titleHover = isAcademic ? 'group-hover:text-ember' : 'group-hover:text-[#1a1a1a]'

  // 栏目色签：本地内置条目（宪法报告）不显示；旧文章无 section 时从 URL 回推；
  // 五源查 ANTHROPIC_SOURCES，institute（遗留）查 LEGACY_SECTION_META
  const sectionKey = sectionOf(article)
  const section = article.local === 'constitution'
    ? null
    : ANTHROPIC_SOURCES.find((s) => s.key === sectionKey)
      ?? LEGACY_SECTION_META[sectionKey]
      ?? null
  const recent = isRecent(article.publishedAt)

  // Left border by state
  let borderClass: string
  const borderStyle: React.CSSProperties = importing
    ? { animation: `borderPulse${isAcademic ? '' : 'Newspaper'} 1s ease-in-out infinite` }
    : {}
  if (importing) {
    borderClass = isAcademic
      ? 'border-l-[3px] border-l-ember border-t-[rgba(232,213,183,0.12)] border-r-[rgba(232,213,183,0.12)] border-b-[rgba(232,213,183,0.12)]'
      : 'border-l-[3px] border-l-[#1a1a1a] border-t-[#c9c3b8]/30 border-r-[#c9c3b8]/30 border-b-[#c9c3b8]/30'
  } else if (article.isSaved) {
    borderClass = isAcademic
      ? 'border-l-[3px] border-l-ember border-t-[rgba(232,213,183,0.12)] border-r-[rgba(232,213,183,0.12)] border-b-[rgba(232,213,183,0.12)]'
      : 'border-l-[3px] border-l-[#1a1a1a] border-t-[#c9c3b8]/30 border-r-[#c9c3b8]/30 border-b-[#c9c3b8]/30'
  } else {
    borderClass = isAcademic
      ? 'border-l-[3px] border-l-[rgba(232,213,183,0.12)] border-t-[rgba(232,213,183,0.12)] border-r-[rgba(232,213,183,0.12)] border-b-[rgba(232,213,183,0.12)]'
      : 'border-l-[3px] border-l-[#c9c3b8]/30 border-t-[#c9c3b8]/30 border-r-[#c9c3b8]/30 border-b-[#c9c3b8]/30'
  }

  // Spinner SVG for importing state — extracted outside component (ImportSpinner above)

  return (
    <div
      role="button"
      tabIndex={0}
      data-testid="anthropic-article-row"
      onClick={handleClick}
      onKeyDown={event => {
        if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return
        event.preventDefault()
        void handleClick()
      }}
      onContextMenu={event => {
        if (!article.isSaved || !article.filePath || !onRequestDelete) return
        event.preventDefault()
        setMenu({ x: event.clientX, y: event.clientY })
      }}
      className={`w-full cursor-pointer text-left rounded border p-4 transition-colors group relative overflow-hidden ${borderClass} ${bgClass} ${hoverBorder}`}
      style={borderStyle}
    >
      {/* Shimmer sweep line during import */}
      {importing && (
        <div
          className="absolute top-0 h-[2px] pointer-events-none z-10"
          style={{
            background: isAcademic
              ? 'linear-gradient(90deg, transparent, #d97757, transparent)'
              : 'linear-gradient(90deg, transparent, #1a1a1a, transparent)',
            width: '60%',
            animation: 'shimmer 1.2s ease-in-out infinite',
          }}
        />
      )}

      <div className="flex items-start gap-3">
        <div className="relative h-14 w-14 shrink-0">
          {article.imageUrl ? (
            <img
              src={coverImageUrl(article.imageUrl)}
              alt=""
              className={`h-14 w-14 object-cover rounded ${placeholderBg}`}
              loading="lazy"
              decoding="async"
            />
          ) : article.local === 'constitution' ? (
            <div className={`h-14 w-14 rounded flex items-center justify-center text-2xl font-serif ${placeholderBg} ${isAcademic ? 'text-ember' : 'text-[#6b5d52]'}`}>
              §
            </div>
          ) : (
            <div className={`h-14 w-14 rounded flex items-center justify-center text-xs ${placeholderBg} ${placeholderText}`}>
              无配图
            </div>
          )}
          {recent && <span data-testid="blog-recent-tag" className="absolute -right-1 -top-1 rounded bg-[#a63f22] px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-white shadow-sm">NEW</span>}
        </div>

        <div className="flex-1 min-w-0">
          <h3
            data-testid="anthropic-article-title"
            title={article.title}
            className={`font-serif transition-colors line-clamp-2 ${titleColor} ${titleHover}`}
            style={{ fontSize: 'var(--briefing-list-title-size)' }}
          >
            {article.title}
            {importing && <ImportSpinner className="ml-1.5" />}
          </h3>
          <div className="mt-1 flex min-w-0 items-center gap-1 whitespace-nowrap">
            {importing && (
              <span
                className={`min-w-0 truncate ${isAcademic ? 'text-parchment/50' : 'text-[#6b5d52]'}`}
                style={{ fontSize: 'max(12px, var(--briefing-list-meta-size, 12px))' }}
              >导入中…</span>
            )}
            {section && (
              <span
                data-testid="anthropic-section-tag"
                className="inline-block shrink-0 max-w-full truncate px-1 py-0.5 rounded-full border text-[11px] leading-tight"
                title={section.label}
                style={isAcademic
                  ? { borderColor: `${section.color}80`, backgroundColor: `${section.color}24`, color: '#f0bfa8' }
                  : { borderColor: `${section.color}66`, backgroundColor: `${section.color}14`, color: '#5c4f44' }}
              >
                {section.label}
              </span>
            )}
            {recBatch != null && (
              <span
                data-testid="blog-rec-badge"
                role="button"
                tabIndex={0}
                title={`来自第 ${recBatch} 批推荐，点击查看推荐页`}
                onClick={(e) => { e.stopPropagation(); e.preventDefault(); openRecommendView(recBatch) }}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
                  e.preventDefault()
                  e.stopPropagation()
                  openRecommendView(recBatch)
                }}
                className={`inline-block shrink-0 px-2 py-0.5 rounded-full border border-ember/40 cursor-pointer ${isAcademic ? 'text-ember' : 'text-[#8a3a3a]'}`}
                style={{ fontSize: 'max(12px, var(--briefing-list-meta-size, 12px))' }}
              >
                ◆{recBatch}
              </span>
            )}
            {article.local === 'constitution' && (
              <span
                data-testid="anthropic-constitution-pill"
                className={`inline-block px-2 py-0.5 rounded-full border text-[11px] ${
                  isAcademic ? 'border-ember/40 text-ember' : 'border-[#6b5d52]/40 text-[#5c4f44]'
                }`}
              >
                交互报告
              </span>
            )}
            <BlogCardActions article={article} theme={theme} inCollection={!!inCollection} isRead={!!isRead}
              onToggleCollection={onToggleCollection} onToggleRead={onToggleRead}
              onRequestDelete={onRequestDelete && article.isSaved && article.filePath && !article.local
                ? () => onRequestDelete(article) : undefined} menu={menu} onMenuChange={setMenu} />
          </div>
        </div>
      </div>
      {/* Hidden element for E2E selectors — indicates saved state without text badge */}
      {article.isSaved && <span data-testid="anthropic-article-saved" className="sr-only" />}
    </div>
  )
})

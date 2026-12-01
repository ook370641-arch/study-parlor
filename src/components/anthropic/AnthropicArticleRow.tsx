import { memo, useState, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'
import { ANTHROPIC_SOURCES, LEGACY_SECTION_META, sectionOf } from '@/lib/anthropic-sections'
import { findBatchForUrl } from '@/lib/blog-rec-lookup'
import { coverImageUrl } from '@/lib/anthropic-articles'
import { BlogDeleteButton, BookIcon, BookmarkIcon } from './blog-icons'
import type { AnthropicArticleMeta, BriefingTheme } from '@shared/index'
import { BlogPinButton } from './BlogPinButton'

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

// Extracted outside component to avoid re-creating on every render
function ImportSpinner() {
  return (
    <svg
      className="inline-flex ml-1.5 animate-spin align-middle"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      style={{ opacity: 0.8 }}
    >
      <circle cx="12" cy="12" r="10" strokeOpacity="0.25" />
      <path d="M12 2a10 10 0 0 1 10 10" strokeLinecap="round" />
    </svg>
  )
}

export const AnthropicArticleRow = memo(function AnthropicArticleRow({ article, theme = 'academic', onRequestDelete, showUnimport, inCollection, onToggleCollection, isRead, onToggleRead, onOpenArticle }: Props) {
  const isAcademic = theme !== 'newspaper'
  const importArticle = useStore((s) => s.importAnthropicArticle)
  const cancelImport = useStore((s) => s.cancelAnthropicImport)
  const openReader = useStore((s) => s.openAnthropicReader)
  const openConstitutionReport = useStore((s) => s.openConstitutionReport)
  const openRecommendView = useStore((s) => s.openRecommendView)
  const recBatch = useStore((s) => findBatchForUrl(s.blogCollection.history, article.url))
  const [importing, setImporting] = useState(false)

  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => {
    if (!menu) return
    const h = () => setMenu(null)
    document.addEventListener('click', h)
    return () => document.removeEventListener('click', h)
  }, [menu])

  const handleClick = useCallback(async () => {
    if (importing) {
      // Clicking during import cancels it（按 url 定向取消，不影响其他并行导入）
      cancelImport(article.url)
      setImporting(false)
      return
    }
    if (onOpenArticle) {
      if (!article.local && !(article.isSaved && article.filePath)) {
        setImporting(true)
        try {
          await onOpenArticle(article)
        } finally {
          setImporting(false)
        }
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

    // 对照模式：已保存文章改为在右侧对照槽打开（主区正文不变）。
    // 路由必须可见：强制展开导读面板 + toast，否则面板折叠时点了像没反应（2026-09-23 根因）
    if (useStore.getState().articlePanelMode.anthropic === 'companion' && article.isSaved && article.filePath) {
      const st = useStore.getState()
      const main = st.anthropicReaderFilePath
      if (main === article.filePath) {
        st.showToast('该文章已在主区打开')
        return
      }
      st.setArticleAssistantGuideCollapsed(false)
      st.showToast('已在右侧对照区打开')
      await st.selectArticleCompanion('anthropic', main ?? 'anthropic-main', article.filePath)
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

    setImporting(true)
    try {
      await importArticle(article.url)
    } finally {
      setImporting(false)
    }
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
      onContextMenu={(e) => {
        if (!article.isSaved || !article.filePath) return
        e.preventDefault()
        setMenu({ x: e.clientX, y: e.clientY })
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
          {recent && <span data-testid="blog-recent-tag" className="absolute -right-1 -top-1 rounded bg-ember px-1 py-0.5 text-[8px] font-semibold leading-none text-white shadow-sm">NEW</span>}
        </div>

        <div className="flex-1 min-w-0">
          <h3
            data-testid="anthropic-article-title"
            className={`font-serif transition-colors line-clamp-2 ${
              importing ? '' : 'group-hover:line-clamp-none'
            } ${titleColor} ${titleHover}`}
            style={{ fontSize: 'var(--briefing-list-title-size)' }}
          >
            {article.title}
            {importing && <ImportSpinner />}
          </h3>
          <div className="mt-1 flex items-center gap-1 whitespace-nowrap">
            {importing && (
              <span
                className={`shrink-0 ${isAcademic ? 'text-parchment/50' : 'text-[#6b5d52]'}`}
                style={{ fontSize: 'var(--briefing-list-meta-size)' }}
              >导入中…</span>
            )}
            {section && (
              <span
                data-testid="anthropic-section-tag"
                className="inline-block shrink-0 px-1 py-0.5 rounded-full border text-[9px]"
                style={{ borderColor: `${section.color}66`, color: section.color }}
              >
                {section.label}
              </span>
            )}
            {recBatch != null && (
              <span
                data-testid="blog-rec-badge"
                role="button"
                title={`来自第 ${recBatch} 批推荐，点击查看推荐页`}
                onClick={(e) => { e.stopPropagation(); e.preventDefault(); openRecommendView(recBatch) }}
                className="inline-block px-2 py-0.5 rounded-full border border-ember/40 text-ember cursor-pointer"
                style={{ fontSize: 'var(--briefing-list-meta-size)' }}
              >
                ◆{recBatch}
              </span>
            )}
            {article.local === 'constitution' && (
              <span
                data-testid="anthropic-constitution-pill"
                className={`inline-block px-2 py-0.5 rounded-full border text-[10px] ${
                  isAcademic ? 'border-ember/40 text-ember' : 'border-[#6b5d52]/40 text-[#6b5d52]'
                }`}
              >
                交互报告
              </span>
            )}
            {(!article.local || onToggleCollection || onToggleRead || (showUnimport && onRequestDelete)) && (
              <span data-testid="anthropic-row-actions" className="ml-auto flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                <BlogPinButton article={article} testId={`pin-blog-${article.url}`} />
                {onToggleCollection && (
                  <span
                    data-testid="blog-fav-toggle"
                    role="button"
                    aria-pressed={inCollection}
                    title={inCollection ? '取消收藏' : '收藏'}
                    onClick={(e) => { e.stopPropagation(); e.preventDefault(); onToggleCollection() }}
                    className={`inline-flex h-7 w-7 items-center justify-center leading-none ${
                      inCollection
                        ? 'text-ember'
                        : isAcademic ? 'text-parchment/30 hover:text-ember' : 'text-[#6b5d52]/40 hover:text-ember'
                    }`}
                  >
                    <BookmarkIcon active={inCollection} />
                  </span>
                )}
                {onToggleRead && (
                  <span
                    data-testid="blog-read-mark"
                    role="button"
                    aria-pressed={isRead}
                    title={isRead ? '已读（点击取消）' : '标为已读'}
                    onClick={(e) => { e.stopPropagation(); e.preventDefault(); onToggleRead() }}
                    className={`inline-flex h-7 w-7 items-center justify-center leading-none ${
                      isRead
                        ? 'text-ember'
                        : isAcademic ? 'text-parchment/30 hover:text-ember' : 'text-[#6b5d52]/40 hover:text-ember'
                    }`}
                  >
                    <BookIcon active={isRead} />
                  </span>
                )}
                {showUnimport && onRequestDelete && article.isSaved && article.filePath && !article.local && (
                  <BlogDeleteButton theme={theme} testId="anthropic-row-unimport" title="取消导入（删除文章）"
                    onClick={() => onRequestDelete(article)} />
                )}
                {article.isSaved && article.filePath && !article.local && (
                  <span
                    data-testid="anthropic-row-more"
                    role="button"
                    tabIndex={0}
                    title="更多操作"
                    onClick={event => {
                      event.stopPropagation()
                      event.preventDefault()
                      const rect = event.currentTarget.getBoundingClientRect()
                      setMenu({ x: rect.right - 72, y: rect.bottom + 4 })
                    }}
                    onKeyDown={event => {
                      if (event.key !== 'Enter' && event.key !== ' ') return
                      event.preventDefault()
                      const rect = event.currentTarget.getBoundingClientRect()
                      setMenu({ x: rect.right - 72, y: rect.bottom + 4 })
                    }}
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center text-parchment/45 hover:text-ember"
                  >⋯</span>
                )}
              </span>
            )}
          </div>
        </div>
      </div>
      {/* Hidden element for E2E selectors — indicates saved state without text badge */}
      {article.isSaved && <span data-testid="anthropic-article-saved" className="sr-only" />}
      {menu && createPortal(
        <div
          data-testid="anthropic-row-menu"
          className="fixed z-50 bg-ink border border-parchment/20 rounded shadow-lg py-1 text-xs"
          style={{ left: menu.x, top: menu.y }}
        >
          <button
            type="button"
            data-testid="anthropic-row-delete"
            className="block w-full text-left px-3 py-1.5 hover:bg-parchment/10 text-red-400"
            onClick={() => {
              setMenu(null)
              onRequestDelete?.(article)
            }}
          >
            删除
          </button>
        </div>,
        document.body
      )}
    </div>
  )
})

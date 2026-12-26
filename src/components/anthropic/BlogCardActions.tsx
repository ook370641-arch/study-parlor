import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { AnthropicArticleMeta, BriefingTheme } from '@shared/index'
import { useStore } from '@/store'
import { BlogPinButton } from './BlogPinButton'
import { BookIcon, BookmarkIcon, HistoryIcon } from './blog-icons'

export function BlogCardActions({ article, theme = 'academic', inCollection, isRead, onToggleCollection, onToggleRead, onRequestDelete, menu: controlledMenu, onMenuChange, className, testIdPrefix = 'blog-card', pinTestId, pinClassName = '' }: {
  article: AnthropicArticleMeta
  theme?: BriefingTheme
  inCollection: boolean
  isRead: boolean
  onToggleCollection?: () => void
  onToggleRead?: () => void
  onRequestDelete?: () => void
  menu?: { x: number; y: number } | null
  onMenuChange?: (menu: { x: number; y: number } | null) => void
  className?: string
  testIdPrefix?: string
  pinTestId?: string
  pinClassName?: string
}) {
  const isAcademic = theme !== 'newspaper'
  const archived = useStore(state => state.blogCollection.archived?.some(entry => entry.sourceUrl === article.url) ?? false)
  const archiveBlogArticle = useStore(state => state.archiveBlogArticle)
  const restoreBlogArticle = useStore(state => state.restoreBlogArticle)
  const [internalMenu, setInternalMenu] = useState<{ x: number; y: number } | null>(null)
  const menu = controlledMenu === undefined ? internalMenu : controlledMenu
  const setMenu = onMenuChange ?? setInternalMenu

  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [menu])

  const actionClass = (active = false) => `inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded transition-colors ${
    active ? 'text-ember' : isAcademic ? 'text-parchment/75 hover:text-ember' : 'text-[#4f443b] hover:text-[#8a3a3a]'
  }`

  if (article.local && !onToggleCollection && !onToggleRead && !onRequestDelete) return null

  return (
    <div data-testid={`${testIdPrefix}-actions-${article.url}`}
      className={className ?? `absolute bottom-2.5 right-2.5 z-10 ml-auto flex h-7 shrink-0 flex-nowrap items-center gap-1 rounded-md border px-0.5 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 ${isAcademic ? 'border-parchment/15 bg-[#2a1f1a]/95' : 'border-[#d0c8bc] bg-white/95'}`}>
      {archived ? (
        <button type="button" data-testid={`${testIdPrefix}-restore-${article.url}`} title="恢复" aria-label="恢复"
          onClick={event => { event.stopPropagation(); void restoreBlogArticle(article.url) }} className={actionClass()}>
          <HistoryIcon />
        </button>
      ) : <BlogPinButton article={article} testId={pinTestId ?? `pin-blog-${article.url}`}
        className={`h-7 w-7 ${pinClassName}`} />}
      {!archived && onToggleRead && (
        <button type="button" data-testid={`blog-read-toggle-${article.url}`} aria-pressed={isRead}
          aria-label={isRead ? '取消已读' : '标为已读'}
          title={isRead ? '已读（点击取消）' : '标为已读'} onClick={event => { event.stopPropagation(); onToggleRead() }} className={actionClass(isRead)}>
          <BookIcon active={isRead} />
        </button>
      )}
      {(onRequestDelete || (!archived && !article.local)) && (
        <button type="button" data-testid={`${testIdPrefix}-more-${article.url}`} title="更多操作" aria-label="更多操作"
          onClick={event => {
            event.stopPropagation()
            const rect = event.currentTarget.getBoundingClientRect()
            setMenu({ x: Math.max(8, rect.right - 112), y: rect.bottom + 4 })
          }}
          className={actionClass()}>⋯</button>
      )}
      {menu && createPortal(
        <div data-testid="anthropic-row-menu" onClick={event => event.stopPropagation()}
          className={`fixed z-50 rounded border py-1 text-xs shadow-lg ${isAcademic ? 'border-parchment/20 bg-ink text-parchment' : 'border-[#d0c8bc] bg-white text-[#2a2420]'}`}
          style={{ left: menu.x, top: menu.y, width: 112 }}>
          {!archived && onToggleCollection && (
            <button type="button" data-testid={`blog-favorite-toggle-${article.url}`} aria-pressed={inCollection}
              className={`flex w-full items-center gap-2 px-3 py-1.5 text-left ${isAcademic ? 'text-parchment/90 hover:bg-parchment/10' : 'text-[#2a2420] hover:bg-black/5'}`}
              onClick={() => { setMenu(null); onToggleCollection() }}>
              <BookmarkIcon active={inCollection} />
              {inCollection ? '取消收藏' : '收藏'}
            </button>
          )}
          {!archived && !article.local && (
            <button type="button" data-testid={`${testIdPrefix}-archive-${article.url}`}
              className={`block w-full px-3 py-1.5 text-left ${isAcademic ? 'text-parchment/90 hover:bg-parchment/10' : 'text-[#2a2420] hover:bg-black/5'}`}
              onClick={() => { setMenu(null); void archiveBlogArticle(article) }}>归档</button>
          )}
          {onRequestDelete && <button type="button" data-testid={`${testIdPrefix}-delete-${article.url}`}
            className={`block w-full px-3 py-1.5 text-left ${isAcademic ? 'text-red-400 hover:bg-parchment/10' : 'text-[#9b2c2c] hover:bg-black/5'}`}
            onClick={() => { setMenu(null); onRequestDelete() }}>删除</button>}
        </div>,
        document.body
      )}
    </div>
  )
}

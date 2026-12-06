import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { AnthropicArticleMeta, BriefingTheme } from '@shared/index'
import { BlogPinButton } from './BlogPinButton'
import { BookIcon, BookmarkIcon } from './blog-icons'

export function BlogCardActions({ article, theme = 'academic', inCollection, isRead, onToggleCollection, onToggleRead, onRequestDelete, menu: controlledMenu, onMenuChange }: {
  article: AnthropicArticleMeta
  theme?: BriefingTheme
  inCollection: boolean
  isRead: boolean
  onToggleCollection?: () => void
  onToggleRead?: () => void
  onRequestDelete?: () => void
  menu?: { x: number; y: number } | null
  onMenuChange?: (menu: { x: number; y: number } | null) => void
}) {
  const isAcademic = theme !== 'newspaper'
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
    active ? 'text-ember' : isAcademic ? 'text-parchment/30 hover:text-ember' : 'text-[#6b5d52]/40 hover:text-ember'
  }`

  return (
    <div data-testid={`blog-card-actions-${article.url}`}
      className="mt-2 flex h-7 w-full flex-nowrap items-center justify-end gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
      <BlogPinButton article={article} testId={`pin-blog-${article.url}`} className="h-7 w-7" />
      {onToggleCollection && (
        <button type="button" data-testid={`blog-favorite-toggle-${article.url}`} aria-pressed={inCollection}
          title={inCollection ? '取消收藏' : '收藏'} onClick={event => { event.stopPropagation(); onToggleCollection() }} className={actionClass(inCollection)}>
          <BookmarkIcon active={inCollection} />
        </button>
      )}
      {onToggleRead && (
        <button type="button" data-testid={`blog-read-toggle-${article.url}`} aria-pressed={isRead}
          title={isRead ? '已读（点击取消）' : '标为已读'} onClick={event => { event.stopPropagation(); onToggleRead() }} className={actionClass(isRead)}>
          <BookIcon active={isRead} />
        </button>
      )}
      {onRequestDelete && (
        <button type="button" data-testid={`blog-card-more-${article.url}`} title="更多操作" aria-label="更多操作"
          onClick={event => {
            event.stopPropagation()
            const rect = event.currentTarget.getBoundingClientRect()
            setMenu({ x: Math.max(8, rect.right - 112), y: rect.bottom + 4 })
          }}
          className={actionClass()}>⋯</button>
      )}
      {menu && createPortal(
        <div data-testid="anthropic-row-menu" onClick={event => event.stopPropagation()}
          className="fixed z-50 rounded border border-parchment/20 bg-ink py-1 text-xs shadow-lg"
          style={{ left: menu.x, top: menu.y }}>
          <button type="button" data-testid={`blog-card-delete-${article.url}`}
            className="block w-full px-3 py-1.5 text-left text-red-400 hover:bg-parchment/10"
            onClick={() => { setMenu(null); onRequestDelete?.() }}>删除</button>
        </div>,
        document.body
      )}
    </div>
  )
}

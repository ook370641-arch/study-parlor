import type { DragEvent, ReactNode } from 'react'
import type { AnthropicArticleMeta } from '@shared/index'
import { moveOrderedKey } from '@/lib/content-pins'
import { useStore } from '@/store'
import { blogPinKey } from '@/lib/blog-groups'

const MIME = 'application/x-pinned-blog-article'

export function PinnedBlogArticleDnd({ article, orderedArticles, children, handleTestId, handleClassName }: {
  article: AnthropicArticleMeta
  orderedArticles: AnthropicArticleMeta[]
  children: ReactNode
  handleTestId?: string
  handleClassName?: string
}) {
  const key = blogPinKey(article.url)
  return (
    <div
      className="group/pinned relative"
      onDragOver={event => {
        if (!event.dataTransfer.types.includes(MIME)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
      }}
      onDrop={(event: DragEvent<HTMLElement>) => {
        const source = event.dataTransfer.getData(MIME)
        if (!source || source === key) return
        event.preventDefault()
        const rect = event.currentTarget.getBoundingClientRect()
        const placement = event.clientY > rect.top + rect.height / 2 ? 'after' : 'before'
        const keys = moveOrderedKey(orderedArticles.map(item => blogPinKey(item.url)), source, key, placement)
        void useStore.getState().reorderContentPins('blogArticles', keys)
      }}
    >
      <span
        data-testid={handleTestId ?? `pinned-blog-article-handle-${article.url}`}
        title="拖拽排序"
        draggable
        onClick={event => event.stopPropagation()}
        onDragStart={event => {
          event.stopPropagation()
          event.dataTransfer.setData(MIME, key)
          event.dataTransfer.effectAllowed = 'move'
        }}
        className={handleClassName ?? 'absolute left-0 top-1 z-20 flex h-6 w-4 cursor-grab items-center justify-center rounded opacity-0 transition-opacity active:cursor-grabbing group-hover/pinned:opacity-100 group-focus-within/pinned:opacity-100'}
      >⠿</span>
      {children}
    </div>
  )
}

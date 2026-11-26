import type { DragEvent, ReactNode } from 'react'
import type { AnthropicArticleMeta } from '@shared/index'
import { moveOrderedKey } from '@/lib/content-pins'
import { useStore } from '@/store'
import { blogPinKey } from '@/lib/blog-groups'

const MIME = 'application/x-pinned-blog-article'

export function PinnedBlogArticleDnd({ article, orderedArticles, children }: {
  article: AnthropicArticleMeta
  orderedArticles: AnthropicArticleMeta[]
  children: ReactNode
}) {
  const key = blogPinKey(article.url)
  return (
    <div
      draggable
      onDragStart={event => {
        event.dataTransfer.setData(MIME, key)
        event.dataTransfer.effectAllowed = 'move'
      }}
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
      {children}
    </div>
  )
}

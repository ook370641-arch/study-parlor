import type { AnthropicArticleMeta } from '@shared/index'
import { PinToggleButton } from '@/components/PinToggleButton'
import { useStore } from '@/store'
import { blogPinKey } from '@/lib/blog-groups'

export function BlogPinButton({ article, testId, className = '' }: {
  article: AnthropicArticleMeta
  testId?: string
  className?: string
}) {
  const key = blogPinKey(article.url)
  const pinned = useStore(state => state.contentPins.blogArticles.includes(key))
  if (article.local) return null
  return (
    <PinToggleButton
      testId={testId}
      title={article.title}
      pinned={pinned}
      onToggle={() => { void useStore.getState().toggleContentPin('blogArticles', key) }}
      className={className}
    />
  )
}

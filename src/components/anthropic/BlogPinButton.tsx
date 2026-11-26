import type { AnthropicArticleMeta } from '@shared/index'
import { PinToggleButton } from '@/components/PinToggleButton'
import { useStore } from '@/store'

export function BlogPinButton({ article, testId, className = '' }: {
  article: AnthropicArticleMeta
  testId?: string
  className?: string
}) {
  const pinned = useStore(state => state.contentPins.blogArticles.includes(article.url))
  if (article.local) return null
  return (
    <PinToggleButton
      testId={testId}
      title={article.title}
      pinned={pinned}
      onToggle={() => { void useStore.getState().toggleContentPin('blogArticles', article.url) }}
      className={className}
    />
  )
}

import { useState } from 'react'
import { useStore } from '@/store'
import type { BriefingTheme } from '@shared/index'
import { RefreshIcon } from './blog-icons'
import { BlogRecommendDialog } from './BlogRecommendDialog'

export function BlogRecommendationTools({ theme = 'academic', showStart = false }: { theme?: BriefingTheme; showStart?: boolean }) {
  const isAcademic = theme !== 'newspaper'
  const recommendRunning = useStore(state => state.recommendRunning)
  const startBlogRecommend = useStore(state => state.startBlogRecommend)
  const cancelBlogRecommend = useStore(state => state.cancelBlogRecommend)
  const [dialogOpen, setDialogOpen] = useState(false)
  const buttonClass = `flex h-7 w-7 items-center justify-center rounded border transition-colors ${
    isAcademic
      ? 'border-ember/40 text-ember hover:bg-ember/10'
      : 'border-[#6b5d52]/40 text-[#4f443b] hover:bg-[#6b5d52]/10'
  }`

  return (
    <>
      <div data-testid="blog-recommendation-tools" className="flex items-center gap-2">
        {showStart && !recommendRunning ? (
          <button type="button" data-testid="blog-recommend-button" onClick={() => setDialogOpen(true)}
            className={`rounded border px-3 py-1.5 text-xs ${isAcademic ? 'border-ember/40 text-ember hover:bg-ember/10' : 'border-[#6b5d52]/40 text-[#6b5d52] hover:bg-[#6b5d52]/10'}`}>
            生成第一批推荐
          </button>
        ) : (
          <button
            type="button"
            data-testid="blog-recommend-button"
            title={recommendRunning ? '取消推荐' : '重新推荐'}
            aria-label={recommendRunning ? '取消推荐' : '重新推荐'}
            onClick={() => recommendRunning ? void cancelBlogRecommend() : setDialogOpen(true)}
            className={buttonClass}
          >
            {recommendRunning ? '✕' : <RefreshIcon size={13} />}
          </button>
        )}
      </div>
      {dialogOpen && (
        <BlogRecommendDialog
          theme={theme}
          onCancel={() => setDialogOpen(false)}
          onStart={note => {
            setDialogOpen(false)
            void startBlogRecommend(note)
          }}
        />
      )}
    </>
  )
}

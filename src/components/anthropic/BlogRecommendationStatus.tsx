import { useStore } from '@/store'
import type { BriefingTheme } from '@shared/index'
import { ImportSpinner } from './blog-icons'

const STAGES = [
  { key: 'context', label: '分析写作上下文', detail: '收藏、已读与写作资料' },
  { key: 'profile', label: '构建你的画像', detail: '兴趣方向与知识缺口' },
  { key: 'search', label: '搜索前沿博客', detail: '检索与筛选候选文章' },
  { key: 'pick', label: '精选本地文章', detail: '生成导读与推荐理由' },
] as const

export function BlogRecommendationStatus({ theme = 'academic', area, onOpen }: {
  theme?: BriefingTheme
  area: 'list' | 'wall'
  onOpen?: () => void
}) {
  const running = useStore(state => state.recommendRunning)
  const stage = useStore(state => state.recommendStage)
  const cancel = useStore(state => state.cancelBlogRecommend)
  const isAcademic = theme !== 'newspaper'
  if (!running) return null

  const stageIndex = Math.max(0, STAGES.findIndex(item => item.key === (stage ?? 'context')))
  const current = STAGES[stageIndex]
  const muted = isAcademic ? 'text-parchment/55' : 'text-[#6b5d52]'
  const surface = isAcademic
    ? 'border-ember/25 bg-[#2a1f1a]/95 text-parchment'
    : 'border-[#8a3a3a]/25 bg-[#f5f2ed]/95 text-[#1a1a1a]'

  return (
    <div
      data-testid={`blog-run-status-${area}`}
      role={onOpen ? 'button' : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen}
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return
        if (!onOpen || (event.key !== 'Enter' && event.key !== ' ')) return
        event.preventDefault()
        onOpen()
      }}
      className={`${area === 'wall' ? 'sticky -top-6 z-20 mb-4' : 'sticky top-0 z-20 mx-4 my-3 shrink-0'} flex items-center gap-2 rounded-md border px-3 py-2 shadow-lg backdrop-blur ${surface}`}
    >
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ember/10 text-ember">
        <ImportSpinner size={14} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs" title={`正在推荐 · ${current.label}`}>正在推荐 · {current.label}</div>
        <div className={`mt-0.5 text-[10px] ${muted}`}>第 {stageIndex + 1} 步，共 {STAGES.length} 步</div>
      </div>
      <div className={`h-0.5 w-20 overflow-hidden rounded ${isAcademic ? 'bg-parchment/10' : 'bg-[#1a1a1a]/10'}`}>
        <div className="h-full w-1/3 bg-ember" style={{ animation: 'blogRecProgress 1.7s ease-in-out infinite' }} />
      </div>
      {onOpen && <span className={`hidden text-[10px] xl:inline ${muted}`}>点击查看进度</span>}
      <button
        type="button"
        data-testid={`blog-run-status-${area}-cancel`}
        title="取消推荐"
        aria-label="取消推荐"
        onClick={event => {
          event.stopPropagation()
          void cancel()
        }}
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded ${muted} hover:text-ember`}
      >
        ✕
      </button>
    </div>
  )
}

export function BlogRecommendationProgress({ theme = 'academic' }: { theme?: BriefingTheme }) {
  const stage = useStore(state => state.recommendStage)
  const cancel = useStore(state => state.cancelBlogRecommend)
  const isAcademic = theme !== 'newspaper'
  const stageIndex = Math.max(0, STAGES.findIndex(item => item.key === (stage ?? 'context')))
  const current = STAGES[stageIndex]
  const muted = isAcademic ? 'text-parchment/50' : 'text-[#6b5d52]'

  return (
    <div data-testid="blog-rec-progress" className="px-1 py-5">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-full border border-ember/25 text-ember">
          <ImportSpinner size={17} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-serif text-sm">正在生成新一批推荐</h3>
          <p className={`mt-1 text-xs ${muted}`}>{current.label} · {current.detail}</p>
        </div>
        <button type="button" data-testid="blog-rec-progress-cancel" onClick={() => void cancel()}
          className={`rounded border px-2 py-1 text-xs ${muted} hover:text-ember`}>✕ 取消</button>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        {STAGES.map((item, index) => {
          const state = index < stageIndex ? 'done' : index === stageIndex ? 'current' : 'pending'
          return (
            <div key={item.key} data-testid={`blog-rec-stage-${item.key}`} data-state={state}
              className={`border-t pt-3 text-xs ${state === 'current' ? 'border-ember/50 text-ember' : state === 'done' ? 'border-green-700/40 ' + muted : 'border-parchment/10 ' + muted}`}>
              <div className="font-medium">{String(index + 1).padStart(2, '0')} · {item.label}</div>
              <div className="mt-1 text-[10px] opacity-75">{item.detail}</div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

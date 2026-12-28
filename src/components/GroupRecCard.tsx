import { useState, useCallback, useEffect } from 'react'
import { useStore } from '@/store'
import type { Group } from '@shared/index'
import { ipc } from '@/lib/ipc'
import { StarOrbit } from './StarOrbit'
import { BRIEFING_CONTRAST_TOKENS } from '@/lib/briefing-ui-contract'

export function GroupRecCard({
  group,
  topics,
  onClickTopic
}: {
  group: Group
  topics: { dirName: string; title: string }[]
  onClickTopic: (topic: string) => void
}) {
  const theme = useStore((s) => s.briefingTheme)
  const isAcademic = theme !== 'newspaper'
  const inspirationStrategy = useStore((s) => s.inspirationStrategy)
  const cached = useStore((s) => s.groupInspirations[group.id])
  const setGroupInspiration = useStore((s) => s.setGroupInspiration)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [lastRefresh, setLastRefresh] = useState(0)

  const recommendation = cached ?? null

  const load = useCallback(async (skipDebounce = false) => {
    const now = Date.now()
    if (!skipDebounce && now - lastRefresh < 5000) return // 5s debounce for auto-load
    setLoading(true)
    setError(false)
    setErrorMsg('')
    try {
      const result = await ipc.llmGroupInspiration({
        groupName: group.name,
        topics,
        strategy: inspirationStrategy
      })
      setGroupInspiration(group.id, result)
      setLastRefresh(now)
    } catch (err: any) {
      const msg = String(err?.message ?? err)
      console.error('[GroupRecCard] load error:', msg)
      setErrorMsg(msg)
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [group.id, group.name, topics, lastRefresh, setGroupInspiration, inspirationStrategy])

  const refresh = useCallback(() => {
    load(true)
  }, [load])

  // 首次加载：无缓存且无错误时才触发
  useEffect(() => {
    if (!cached && !error) {
      load()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (loading && !recommendation) {
    return (
      <div data-testid="group-rec-card-loading" className={`flex h-[3.5em] break-inside-avoid items-center justify-center gap-2 ${isAcademic ? 'bg-ink/70 border-slate/40' : 'bg-white border-[#1a1a1a]/12'} backdrop-blur-md border rounded px-3 py-2`}>
        <StarOrbit starCount={3} radius={8} period={3000} showLines={false} />
        <span className={`text-[0.65em] font-sans italic tracking-wide ${isAcademic ? 'text-parchment/40' : 'text-[#999]'}`}>正在浮现…</span>
      </div>
    )
  }

  if (error) {
    return (
      <button
        onClick={() => load()}
        title={errorMsg || '重新推荐'}
        className={`flex h-[3.5em] w-full break-inside-avoid items-center text-left ${isAcademic ? 'bg-ink/70 border-slate/40' : 'bg-white border-[#1a1a1a]/12'} backdrop-blur-md border rounded py-2 px-3 hover:border-ember/50 transition-colors`}
      >
        <span className={`truncate text-[0.65em] font-sans ${isAcademic ? 'text-parchment/40' : 'text-[#999]'}`}>这次联结很模糊，再试一次</span>
      </button>
    )
  }

  if (!recommendation) return null

  return (
    <div
      data-testid="group-rec-card"
      title={`${group.name}：${recommendation.topic}`}
      className={`relative h-[3.5em] break-inside-avoid ${isAcademic ? 'bg-ink/70 border-slate/40 hover:bg-ink/80' : 'bg-white border-[#1a1a1a]/12 hover:bg-[#f8f8f6]'} backdrop-blur-md border rounded overflow-hidden hover:border-ember/60 transition-all cursor-pointer group`}
      onClick={(e) => {
        const target = e.target as HTMLElement
        if (target.closest('[data-refresh]')) return
        onClickTopic(recommendation.topic)
      }}
    >
      {/* 左侧色条 - hover 时流光扫过 */}
      <div
        className="absolute left-0 top-0 bottom-0 w-[3px] rounded-l overflow-hidden transition-all group-hover:w-1"
        style={{ backgroundColor: group.color }}
      >
        <div
          className="absolute inset-0 opacity-0 group-hover:animate-lightSweep"
          style={{
            background: 'linear-gradient(180deg, transparent 0%, rgba(255,255,255,0.2) 50%, transparent 100%)',
          }}
        />
      </div>

      <div className="relative flex h-full items-center gap-2 px-3 py-2">
        {/* Loading overlay */}
        {loading && (
          <div className={`absolute inset-0 ${isAcademic ? 'bg-ink/60' : 'bg-white/80'} backdrop-blur-sm z-10 flex items-center justify-center gap-2`}>
            <StarOrbit starCount={3} radius={8} period={3000} showLines={false} />
          <span className="text-[10px] font-sans italic tracking-wide" style={{ color: isAcademic ? BRIEFING_CONTRAST_TOKENS.mutedAcademic : BRIEFING_CONTRAST_TOKENS.mutedNewspaper }}>
              正在浮现…
            </span>
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div data-testid="group-rec-title" title={recommendation.topic} className={`truncate font-serif text-[0.9em] ${isAcademic ? 'text-parchment' : 'text-[#1a1a1a]'} font-semibold`}>
            {recommendation.topic}
          </div>
          <div data-testid="group-rec-hook" title={recommendation.hook} className="mt-1 truncate text-[0.65em] leading-none italic" style={{ color: isAcademic ? BRIEFING_CONTRAST_TOKENS.mutedAcademic : BRIEFING_CONTRAST_TOKENS.mutedNewspaper }}>
            {recommendation.hook}
          </div>
        </div>
        <button
          data-testid="group-rec-refresh"
          data-refresh
          onClick={(e) => {
            e.stopPropagation()
            refresh()
          }}
          disabled={loading}
          className={`w-5 h-5 shrink-0 flex items-center justify-center rounded transition-all ${loading ? 'animate-spin' : ''} ${isAcademic ? 'text-parchment/40 hover:text-ember hover:bg-ember/10' : 'text-[#aaa] hover:text-[#1a1a1a] hover:bg-[#1a1a1a]/5'}`}
          title="换一个"
        >
          ↻
        </button>
      </div>
    </div>
  )
}

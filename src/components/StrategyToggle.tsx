import { useState } from 'react'
import { useStore } from '@/store'

const STRATEGY_META: Record<string, { label: string; color: string }> = {
  v1: { label: '领域盲区', color: '#d97757' },
  v2: { label: '知识树分支', color: '#7c9cb5' },
  v3: { label: '知识闭环', color: '#6b8f71' },
}

export function StrategyToggle() {
  const theme = useStore((s) => s.briefingTheme)
  const isAcademic = theme !== 'newspaper'
  const inspirationStrategy = useStore((s) => s.inspirationStrategy)
  const setInspirationStrategy = useStore((s) => s.setInspirationStrategy)
  const [hovered, setHovered] = useState(false)

  const cycle = () => {
    const order: Array<'v1' | 'v2' | 'v3'> = ['v1', 'v2', 'v3']
    const idx = order.indexOf(inspirationStrategy)
    const next = order[(idx + 1) % order.length]
    setInspirationStrategy(next)
  }

  const meta = STRATEGY_META[inspirationStrategy]
  const borderColor = meta.color + '80' // 50% opacity
  const fullName = `${meta.label}（${inspirationStrategy}）`
  const fullDescription = `当前推荐策略：${fullName}。点击切换到下一策略`

  return (
    <div data-testid="strategy-toggle" className="relative">
      <button
        type="button"
        onClick={cycle}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        aria-label={`推荐策略：${fullName}，点击切换`}
        className="h-7 min-h-7 w-auto min-w-7 px-2 flex items-center justify-center rounded text-xs font-sans font-medium whitespace-nowrap transition-all"
        style={{
          color: meta.color,
          border: `1px solid ${hovered ? meta.color : borderColor}`,
        }}
        title={fullDescription}
      >
        <span>{inspirationStrategy}</span>
        <span className="ml-1">{meta.label}</span>
      </button>
      <span role="status" aria-live="polite" className="sr-only">当前推荐策略：{meta.label}</span>
      {hovered && (
        <div role="tooltip" className={`pointer-events-none absolute right-0 top-8 z-20 whitespace-nowrap ${isAcademic ? 'bg-ink/95 border-slate/40' : 'bg-white border-[#1a1a1a]/12'} border rounded px-2 py-1`}>
          <span className={`text-xs ${isAcademic ? 'text-parchment/85' : 'text-[#4a3f37]'} font-sans`}>
            当前策略: {inspirationStrategy} {meta.label} · 点击切换
          </span>
        </div>
      )}
    </div>
  )
}

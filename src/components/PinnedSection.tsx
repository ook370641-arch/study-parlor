import type { ReactNode } from 'react'
import type { ContentPinScope } from '@shared/index'
import { useStore } from '@/store'

export function PinnedSection({ scope, count, children, className = '' }: {
  scope: ContentPinScope
  count: number
  children: ReactNode
  className?: string
}) {
  const isAcademic = useStore(state => state.briefingTheme) !== 'newspaper'
  if (count === 0) return null
  return (
    <section data-testid={`pinned-section-${scope}`} className={`mb-4 border-b py-2 ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'} ${className}`}>
      <div className={`mb-1 flex items-center gap-1.5 px-1 py-1 text-[0.75em] ${isAcademic ? 'text-parchment/50' : 'text-[#2a1f1a]/50'}`}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor"><path d="M9 4h6l-1 5 3 3v1H7v-1l3-3-1-5Z" /><path d="M12 13v7" fill="none" stroke="currentColor" strokeWidth="1.7" /></svg>
        <span className="font-serif">置顶</span>
        <span className="opacity-55">{count}</span>
      </div>
      {children}
    </section>
  )
}

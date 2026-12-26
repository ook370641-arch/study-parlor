import { ANTHROPIC_SOURCES } from '@/lib/anthropic-sections'
import { selectBlogSource, selectBlogView, type BlogSourceFilter, type BlogView, type BlogViewFilter } from '@/lib/section-filter'
import type { BriefingTheme } from '@shared/index'

interface Props {
  area: 'list' | 'wall'
  value: BlogViewFilter
  onChange: (next: BlogViewFilter) => void
  theme?: BriefingTheme
}

export function BlogFilterTabs({ area, value, onChange, theme = 'academic' }: Props) {
  const isAcademic = theme !== 'newspaper'
  const muted = isAcademic ? 'text-parchment/80 hover:text-parchment' : 'text-[#5c5046] hover:text-[#2a1f1a]'
  const buttonClass = (active: boolean) =>
    `min-h-7 shrink-0 whitespace-nowrap rounded px-2.5 py-1 text-xs transition-colors ${active
      ? isAcademic ? 'bg-[#8a3a22] text-[#fbeadd]' : 'bg-[#1a1a1a]/10 text-[#1a1a1a]'
      : muted}`

  const viewButton = (view: BlogView, label: string) => {
    const active = value.view === view
    const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      const nextView: BlogView = view === 'mine' ? 'all' : 'mine'
      onChange(selectBlogView(value, nextView))
      const tabs = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
      tabs?.[nextView === 'mine' ? 0 : 1]?.focus()
    }
    return (
      <button
        key={`view-${view}`}
        type="button"
        role="tab"
        data-testid={`${area}-view-${view}`}
        aria-selected={active}
        tabIndex={active ? 0 : -1}
        onClick={() => onChange(selectBlogView(value, view))}
        onKeyDown={onKeyDown}
        className={buttonClass(active)}
      >
        {label}
      </button>
    )
  }

  return (
    <div className={`flex max-w-full min-w-0 items-center gap-2 ${area === 'list' ? 'flex-wrap' : 'flex-nowrap'}`} data-testid={`${area}-blog-filter-tabs`}>
      <div role="tablist" aria-label="博客视图" className={`inline-flex shrink-0 items-center gap-0.5 rounded-md border p-0.5 ${isAcademic ? 'border-parchment/15' : 'border-[#6b5d52]/20'}`} data-testid={`${area}-view-filter-row`}>
        {viewButton('mine', '我的')}
        {viewButton('all', '全部')}
      </div>
      <div className="flex min-w-0 max-w-full items-center gap-2" data-testid={`${area}-source-filter-row`}>
        <select
          id={`${area}-source-select`}
          data-testid={`${area}-source-select`}
          aria-label="按来源筛选"
          value={value.source}
          onChange={event => onChange(selectBlogSource(value, event.target.value as BlogSourceFilter))}
          className={`min-h-8 min-w-0 max-w-full rounded border px-2 py-1 text-xs outline-none ${isAcademic ? 'border-parchment/25 bg-[#2a1f1a] text-parchment' : 'border-[#c9c3b8] bg-[#f5f2ed] text-[#2a1f1a]'}`}
        >
          <option data-testid={`${area}-source-all`} value="all">全部来源</option>
          {ANTHROPIC_SOURCES.map(source => (
            <option key={source.key} data-testid={`${area}-source-${source.key}`} value={source.key}>{source.label}</option>
          ))}
          {value.view === 'all' && <option data-testid={`${area}-source-archived`} value="archived">已归档</option>}
        </select>
      </div>
    </div>
  )
}

import type { MouseEvent } from 'react'

export function PinToggleButton({ pinned, title, onToggle, testId, className = '' }: {
  pinned: boolean
  title: string
  onToggle: () => void
  testId?: string
  className?: string
}) {
  const stop = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    onToggle()
  }
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={pinned}
      aria-label={`${pinned ? '取消置顶' : '置顶'}《${title}》`}
      title={`${pinned ? '取消置顶' : '置顶'}《${title}》`}
      onClick={stop}
      onMouseDown={event => event.stopPropagation()}
      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded transition-colors ${pinned ? 'text-ember' : 'text-parchment/45 hover:text-ember'} ${className}`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill={pinned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 4h6l-1 5 3 3v1H7v-1l3-3-1-5Z" />
        <path d="M12 13v7" fill="none" />
      </svg>
    </button>
  )
}

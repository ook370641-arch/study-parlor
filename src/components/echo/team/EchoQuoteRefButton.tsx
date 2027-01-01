import { createContext, useContext } from 'react'
import { useEchoTeamStore } from '@/store/echo-team'

export const EMPTY_QUOTE_REFS: string[] = []

/** 由 EchoSidePanel 提供的轻提示回调：浮卡经 React Portal 挂载时 context 依然穿透生效。 */
export const EchoQuoteFeedbackContext = createContext<((added: boolean) => void) | null>(null)

export function useHasQuoteRef(text: string): boolean {
  const clean = text.trim()
  const refs = useEchoTeamStore(s => s.quotedRefsByTarget[s.activeTarget] || EMPTY_QUOTE_REFS)
  return Boolean(clean) && refs.some(q => q.trim() === clean)
}

export function toggleQuoteReference(text: string): boolean {
  const clean = text.trim()
  if (!clean) return false
  const store = useEchoTeamStore.getState()
  const target = store.activeTarget
  const list = store.quotedRefsByTarget[target] || []
  const matchIdxs: number[] = []
  list.forEach((q, i) => { if (q.trim() === clean) matchIdxs.push(i) })
  if (matchIdxs.length > 0) {
    for (let i = matchIdxs.length - 1; i >= 0; i--) store.removeQuotedReference(target, matchIdxs[i])
    return false
  }
  store.insertQuotedReference(clean)
  return true
}

const QUOTE_ICON_STROKE = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9.5 7.5H6.8A2.3 2.3 0 0 0 4.5 9.8v1.2A2.3 2.3 0 0 0 6.8 13.3h1.7V9.5H4.8M19.5 7.5h-2.7a2.3 2.3 0 0 0-2.3 2.3v1.2a2.3 2.3 0 0 0 2.3 2.3h1.7V9.5h-3.7" />
  </svg>
)

const QUOTE_ICON_FILLED = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M9.6 6.8H6.6A3.1 3.1 0 0 0 3.5 9.9v4.5A2.6 2.6 0 0 0 6.1 17h1.8A2.6 2.6 0 0 0 10.5 14.4v-5.1A2.5 2.5 0 0 0 9.6 6.8Zm10 0h-3a3.1 3.1 0 0 0-3.1 3.1v4.5A2.6 2.6 0 0 0 16.1 17h1.8a2.6 2.6 0 0 0 2.6-2.6v-5.1a2.5 2.5 0 0 0-.9-2.5Z" />
  </svg>
)

export function EchoQuoteRefButton({ text, isAcademic, testId, onAfterChange, className = '' }: {
  text: string
  isAcademic: boolean
  testId?: string
  compact?: boolean
  label?: string
  onAfterChange?: (added: boolean) => void
  className?: string
}) {
  const already = useHasQuoteRef(text)
  const notifyBar = useContext(EchoQuoteFeedbackContext)

  const onClick = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!text.trim()) return
    const added = toggleQuoteReference(text)
    notifyBar?.(added)
    onAfterChange?.(added)
  }

  return (
    <button
      type="button"
      data-testid={testId}
      data-quoted={already ? 'true' : 'false'}
      aria-pressed={already}
      aria-label={already ? '已引用，点击取消引用' : '引用到当前对话'}
      title={already ? '已引用，点击取消引用' : '引用到当前对话'}
      onClick={onClick}
      className={`w-6 h-6 shrink-0 inline-flex items-center justify-center rounded-md border-none cursor-pointer transition-colors p-0 bg-transparent ${
        already
          ? (isAcademic ? 'text-[#e07c58] bg-[#e07c58]/[0.16]' : 'text-[#b04a27] bg-[#b04a27]/[0.12]')
          : (isAcademic ? 'text-parchment/60 hover:text-[#f2a487] hover:bg-white/[0.06]' : 'text-[#857768] hover:text-[#b04a27] hover:bg-black/[0.05]')
      } ${className}`}
    >
      {already ? QUOTE_ICON_FILLED : QUOTE_ICON_STROKE}
    </button>
  )
}

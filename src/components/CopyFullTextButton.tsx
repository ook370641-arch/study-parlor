import { useStore } from '@/store'
import type { BriefingTheme } from '@shared/index'

export function CopyFullTextButton({ content, theme, testId = 'copy-full-text', compact = false }: {
  content: string
  theme: BriefingTheme
  testId?: string
  compact?: boolean
}) {
  const showToast = useStore(s => s.showToast)

  return (
    <button
      type="button"
      data-testid={testId}
      aria-label="复制全文"
      title="复制全文"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(content)
          showToast('已复制全文')
        } catch {
          showToast('复制全文失败')
        }
      }}
      className={compact
        ? `pointer-events-auto ${theme === 'newspaper' ? 'swap-btn-newspaper w-9 h-9 flex items-center justify-center' : 'swap-btn'}`
        : `inline-flex shrink-0 items-center gap-1 rounded border px-2 py-1 text-xs ${theme === 'newspaper'
          ? 'border-[#c9c3b8] text-[#6b5d52] hover:text-[#1a1a1a]'
          : 'border-parchment/20 text-parchment/70 hover:text-parchment'}`}
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className={compact ? 'h-4 w-4' : 'h-3.5 w-3.5'} fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="6" y="6" width="9" height="10" rx="1.5" />
        <path d="M13 6V4.5A1.5 1.5 0 0 0 11.5 3h-7A1.5 1.5 0 0 0 3 4.5v8A1.5 1.5 0 0 0 4.5 14H6" />
      </svg>
      {!compact && '复制全文'}
    </button>
  )
}

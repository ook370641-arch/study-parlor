import { useEffect, useCallback, useId, useRef } from 'react'
import { useStore } from '@/store'

type ConfirmDialogProps = {
  open: boolean
  title: string
  icon: 'warning' | 'trash'
  children: React.ReactNode
  confirmLabel: string
  confirmVariant: 'danger' | 'primary'
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  open,
  title,
  icon,
  children,
  confirmLabel,
  confirmVariant,
  onConfirm,
  onCancel
}: ConfirmDialogProps) {
  const isAcademic = useStore(s => s.briefingTheme) !== 'newspaper'
  const titleId = useId()
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.key === 'Escape') onCancel()
  }, [onCancel])

  useEffect(() => {
    if (!open) return
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, handleKeyDown])

  useEffect(() => {
    if (!open) return
    cancelBtnRef.current?.focus()
  }, [open])

  if (!open) return null

  const trapTab = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
    if (buttons.length === 0) return
    const first = buttons[0]
    const last = buttons[buttons.length - 1]
    if (e.shiftKey && (document.activeElement === first || !e.currentTarget.contains(document.activeElement))) {
      e.preventDefault(); last.focus()
    } else if (!e.shiftKey && (document.activeElement === last || !e.currentTarget.contains(document.activeElement))) {
      e.preventDefault(); first.focus()
    }
  }

  const iconMap = {
    warning: '⚠',
    trash: '\u{1F5D1}'
  }
  const confirmBg = isAcademic
    ? (confirmVariant === 'danger' ? '#8a3a3a' : '#d97757')
    : (confirmVariant === 'danger' ? '#b42318' : '#1a1a1a')
  const confirmShadow = confirmVariant === 'danger'
    ? (isAcademic ? '2px 2px 0 0 #6a2a2a' : 'none')
    : (isAcademic ? '2px 2px 0 0 #3a5a6a' : 'none')
  const confirmActiveShadow = confirmVariant === 'danger'
    ? (isAcademic ? '1px 1px 0 0 #6a2a2a' : 'none')
    : (isAcademic ? '1px 1px 0 0 #3a5a6a' : 'none')

  return (
    <div
      data-testid="confirm-dialog"
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: 'rgba(20,15,12,0.85)' }}
      onClick={onCancel}
    >
      <div
        data-testid="confirm-dialog-panel"
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`rounded-lg p-7 max-w-md w-[90%] ${isAcademic ? 'bg-ink text-parchment border border-slate/50' : 'bg-white text-[#1a1a1a] border border-black/15'}`}
        style={{ boxShadow: '0 20px 60px rgba(0,0,0,0.5)' }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={trapTab}
      >
        <div className="text-2xl mb-3" style={{ color: '#8a3a3a' }}>
          {iconMap[icon]}
        </div>
        <h3 id={titleId} className={`font-serif text-lg font-semibold mb-3 ${isAcademic ? 'text-parchment' : 'text-[#1a1a1a]'}`}>
          {title}
        </h3>
        <div
          className={`text-sm leading-relaxed mb-6 ${isAcademic ? '' : 'text-[#2a2420]'}`}
          style={isAcademic ? { color: 'rgba(232,213,183,0.6)' } : undefined}
        >
          {children}
        </div>
        <div className="flex gap-3 justify-end">
          <button
            ref={cancelBtnRef}
            type="button"
            data-testid="confirm-dialog-cancel"
            onClick={onCancel}
            className={`px-4 py-2 text-sm rounded border font-sans transition-colors shrink-0 whitespace-nowrap ${isAcademic ? '' : 'bg-[#f5f2ed] text-[#2a2420] border-black/20'}`}
            style={isAcademic ? {
              background: 'transparent',
              borderColor: 'rgba(58,90,106,0.5)',
              color: 'rgba(232,213,183,0.7)'
            } : undefined}
            onMouseEnter={(e) => {
              if (!isAcademic) return
              e.currentTarget.style.borderColor = 'rgba(232,213,183,0.5)'
              e.currentTarget.style.color = '#e8d5b7'
            }}
            onMouseLeave={(e) => {
              if (!isAcademic) return
              e.currentTarget.style.borderColor = 'rgba(58,90,106,0.5)'
              e.currentTarget.style.color = 'rgba(232,213,183,0.7)'
            }}
          >
            {confirmVariant === 'danger' ? '你还没有准备好' : '维持现状'}
          </button>
          <button
            type="button"
            data-testid="confirm-dialog-confirm"
            onClick={onConfirm}
            className={`px-4 py-2 text-sm rounded font-sans transition-all shrink-0 whitespace-nowrap ${isAcademic ? '' : (confirmVariant === 'danger' ? 'bg-[#b42318] text-white' : 'bg-[#1a1a1a] text-white')}`}
            style={{
              background: confirmBg,
              color: isAcademic ? '#e8d5b7' : '#ffffff',
              boxShadow: confirmShadow,
            }}
            onMouseDown={(e) => {
              e.currentTarget.style.transform = 'translate(1px, 1px)'
              e.currentTarget.style.boxShadow = confirmActiveShadow
            }}
            onMouseUp={(e) => {
              e.currentTarget.style.transform = 'translate(0, 0)'
              e.currentTarget.style.boxShadow = confirmShadow
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

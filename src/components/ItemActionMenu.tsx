import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '@/store'

export type ItemAction = { label: string; onSelect: () => void; danger?: boolean; testId?: string }

export function ItemActionMenu({ mode, items, children, label = '更多操作', testId, triggerClassName = '', showTrigger = false }: {
  mode: 'click' | 'contextmenu'
  items: ItemAction[]
  children: ReactNode
  label?: string
  testId?: string
  triggerClassName?: string
  /** In contextmenu mode, also render a visible keyboard-focusable trigger button. */
  showTrigger?: boolean
}) {
  const theme = useStore(s => s.briefingTheme)
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const close = () => setPosition(null)

  useEffect(() => {
    if (!position) return
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node) && !rootRef.current?.contains(event.target as Node)) close()
    }
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', close)
    }
  }, [position])

  const open = (x: number, y: number) => {
    const menuWidth = 144
    const menuHeight = items.length * 36 + 10
    setPosition({
      x: Math.max(8, Math.min(x, window.innerWidth - menuWidth - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - menuHeight - 8)),
    })
  }
  const onTrigger = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    const rect = event.currentTarget.getBoundingClientRect()
    open(rect.right - 144, rect.bottom + 4)
  }

  return (
    <div
      ref={rootRef}
      className={mode === 'click' ? 'inline-flex shrink-0' : showTrigger ? 'relative' : 'contents'}
      onContextMenu={mode === 'contextmenu' ? event => {
        event.preventDefault()
        event.stopPropagation()
        open(event.clientX, event.clientY)
      } : undefined}
    >
      {mode === 'click' ? (
        <button type="button" data-testid={testId} aria-label={label} title={label} onClick={onTrigger} onMouseDown={event => event.stopPropagation()} className={`inline-flex h-6 w-6 items-center justify-center rounded hover:text-ember ${theme === 'newspaper' ? 'text-[#5c5046]' : 'text-parchment/45'} ${triggerClassName}`}>
          {children}
        </button>
      ) : children}
      {mode === 'contextmenu' && showTrigger && (
        <button
          type="button"
          data-testid={testId ?? 'item-action-menu-trigger'}
          aria-label={label}
          title={label}
          onClick={onTrigger}
          onMouseDown={event => event.stopPropagation()}
          className={`absolute right-1.5 top-1.5 z-20 inline-flex h-7 w-7 items-center justify-center rounded text-sm outline-none focus-visible:ring-2 focus-visible:ring-ember ${theme === 'newspaper' ? 'bg-white/90 text-[#2a2420] hover:bg-white' : 'bg-black/25 text-parchment/85 hover:text-parchment'} ${triggerClassName}`}
        >
          ⋯
        </button>
      )}
      {position && createPortal(
        <div ref={menuRef} data-testid="item-action-menu" style={{ left: position.x, top: position.y }} className={`fixed z-[90] w-36 rounded-md border p-1 shadow-xl ${theme === 'newspaper' ? 'border-[#1a1a1a]/15 bg-[#faf8f4] text-[#1a1a1a]' : 'border-slate/30 bg-ink text-parchment'}`}>
          {items.map(item => (
            <button
              key={item.label}
              type="button"
              data-testid={item.testId}
              onClick={event => {
                event.preventDefault()
                event.stopPropagation()
                close()
                item.onSelect()
              }}
              className={`block w-full rounded px-2.5 py-2 text-left text-xs hover:bg-ember/10 ${item.danger ? (theme === 'newspaper' ? 'text-[#b42318]' : 'text-red-300') : ''}`}
            >
              {item.label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  )
}

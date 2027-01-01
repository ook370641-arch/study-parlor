import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useEchoTeamStore } from '@/store/echo-team'

type ButtonPos = { top: number; left: number }

function computeButtonPos(rect: DOMRect, w: number, h: number): ButtonPos {
  const vw = window.innerWidth || 1024
  const vh = window.innerHeight || 768
  const top = Math.max(8, Math.min(rect.top + rect.height / 2 - h / 2, Math.max(8, vh - h - 8)))
  let left = rect.right + 8
  if (left + w > vw - 8) left = Math.max(8, vw - w - 8)
  return { top, left }
}

/**
 * 聊天气泡选中文字 → 浮动「添加到聊天」胶囊（Orca 同款引用进输入框交互）。
 * 浮层紧贴选区右侧、与选区同一行高度，绝不压上一行/下一行正文。
 */
export function BubbleSelectionQuote({ containerRef, dark = false }: { containerRef: RefObject<HTMLElement | null>; dark?: boolean }) {
  const [pos, setPos] = useState<ButtonPos | null>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const textRef = useRef('')
  const rectRef = useRef<DOMRect | null>(null)
  const rafRef = useRef<number | null>(null)

  const hide = useCallback(() => {
    setPos(prev => (prev === null ? prev : null))
  }, [])

  const evaluate = useCallback(() => {
    const sel = typeof window !== 'undefined' && typeof window.getSelection === 'function' ? window.getSelection() : null
    const container = containerRef.current
    if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !container) { hide(); return }
    const anchorIn = sel.anchorNode ? container.contains(sel.anchorNode) : false
    const focusIn = sel.focusNode ? container.contains(sel.focusNode) : false
    if (!anchorIn || !focusIn) { hide(); return }
    const raw = sel.toString().trim()
    if (!raw) { hide(); return }

    const lastRange = sel.getRangeAt(sel.rangeCount - 1)
    let rect = lastRange.getBoundingClientRect()
    if (!rect || rect.width === 0) rect = sel.getRangeAt(0).getBoundingClientRect()
    if (!rect) { hide(); return }

    textRef.current = raw
    rectRef.current = rect
    setPos(computeButtonPos(rect, 112, 24))
  }, [containerRef, hide])

  const scheduleEvaluate = useCallback(() => {
    if (rafRef.current !== null) return
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null
      evaluate()
    })
  }, [evaluate])

  useEffect(() => {
    const onMouseUp = () => scheduleEvaluate()
    const onSelectionChange = () => {
      const sel = typeof window.getSelection === 'function' ? window.getSelection() : null
      if (!sel || sel.isCollapsed) hide()
      else scheduleEvaluate()
    }
    const onKeyUp = (e: KeyboardEvent) => { if (e.key === 'Shift' || e.key.startsWith('Arrow')) scheduleEvaluate() }
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') hide() }
    const onDocDown = (e: MouseEvent) => {
      if (btnRef.current && e.target instanceof Node && btnRef.current.contains(e.target)) return
      hide()
    }
    document.addEventListener('mouseup', onMouseUp)
    document.addEventListener('selectionchange', onSelectionChange)
    document.addEventListener('keyup', onKeyUp)
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onDocDown)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
      rafRef.current = null
      document.removeEventListener('mouseup', onMouseUp)
      document.removeEventListener('selectionchange', onSelectionChange)
      document.removeEventListener('keyup', onKeyUp)
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onDocDown)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [scheduleEvaluate, hide])

  // 渲染后按按钮真实宽/高二次修正，保证与选区垂直居中同一行
  useEffect(() => {
    if (!pos) return
    const btn = btnRef.current
    const rect = rectRef.current
    if (!btn || !rect) return
    const next = computeButtonPos(rect, btn.offsetWidth || 112, btn.offsetHeight || 24)
    if (next.left !== pos.left || next.top !== pos.top) setPos(next)
  }, [pos])

  if (!pos || typeof document === 'undefined') return null

  return createPortal(
    <button
      ref={btnRef}
      type="button"
      data-testid="echo-selection-add-to-chat"
      onMouseDown={e => { e.preventDefault() }}
      onClick={() => {
        const sel = typeof window.getSelection === 'function' ? window.getSelection() : null
        let raw = sel?.toString() || ''
        if (!raw.trim()) raw = textRef.current
        let clean = raw.trim()
        if (clean.length > 1000) clean = clean.slice(0, 1000) + '…'
        if (clean) useEchoTeamStore.getState().insertQuotedReference(clean)
        try { window.getSelection()?.removeAllRanges() } catch { /* ignore */ }
        hide()
        document.querySelector<HTMLTextAreaElement>('[data-testid="echo-team-composer-input"]')?.focus()
      }}
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 h-6 text-[12px] leading-none whitespace-nowrap select-none cursor-pointer transition-colors ${
        dark
          ? 'bg-[#2f251d] border border-parchment/20 text-parchment/95 shadow-md hover:bg-[#3b2f25]'
          : 'bg-white border border-black/10 text-[#3b2f26] shadow-md hover:bg-[#f6f1e8]'
      }`}
      style={{ position: 'fixed', top: pos.top, left: pos.left, zIndex: 9999, userSelect: 'none', whiteSpace: 'nowrap' }}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 7H5v5h4c0 2.5-1 4-2.5 5" /><path d="M20 7h-4v5h4c0 2.5-1 4-2.5 5" />
      </svg>
      添加到聊天
    </button>,
    document.body,
  )
}

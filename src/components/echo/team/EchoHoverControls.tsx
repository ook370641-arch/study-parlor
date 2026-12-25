import { useEffect, useRef, useState } from 'react'
import { useStore } from '@/store'
import { SWAP_TOTAL_MS } from '@/lib/motion-presets'
import { formatAttribution } from '@/lib/paintings'

export function EchoHoverControls({ className = '' }: { className?: string }) {
  const theme = useStore(s => s.briefingTheme)
  const painting = useStore(s => s.currentPaintings?.briefing)
  const swap = useStore(s => s.swapPainting)
  const decrease = useStore(s => s.decreaseWritingUIFontSize)
  const increase = useStore(s => s.increaseWritingUIFontSize)
  const [locked, setLocked] = useState(false)
  const timer = useRef<number | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  const isAcademic = theme !== 'newspaper'
  const btnStyle = {
    background: isAcademic ? 'rgba(255,240,218,0.08)' : 'rgba(40,30,20,0.06)',
    color: isAcademic ? 'rgba(243,231,211,0.88)' : 'rgba(41,35,29,0.78)',
  }
  return (
    <div
      data-testid="echo-hover-painting-controls"
      className={`echo-hover-tools flex items-center gap-1 rounded-full px-2 py-1 shrink-0 ${className}`}
      style={{
        background: isAcademic ? 'rgba(22,16,12,0.78)' : 'rgba(255,252,247,0.94)',
        boxShadow: '0 10px 28px rgba(0,0,0,0.22)',
        border: `1px solid ${isAcademic ? 'rgba(244,226,200,0.08)' : 'rgba(74,52,32,0.1)'}`,
      }}
    >
      {isAcademic && painting && (
        <>
          <span className="italic text-[10.5px] text-parchment/65 max-w-[150px] truncate mr-1 select-none">{formatAttribution(painting)}</span>
          <button
            type="button" data-testid="study-controls-swap-painting" aria-label="换一幅画" title="换画"
            disabled={locked}
            onClick={() => {
              if (locked) return
              setLocked(true); void swap?.('briefing')
              timer.current = window.setTimeout(() => setLocked(false), SWAP_TOTAL_MS)
            }}
            className="px-2 h-7 rounded-full border-none cursor-pointer text-[11.5px] disabled:opacity-50"
            style={btnStyle}
          >换画</button>
        </>
      )}
      <button type="button" data-testid="study-controls-font-size-decrease" aria-label="减小界面字号" title="减小界面字号" onClick={() => void decrease?.()} className="w-7 h-7 rounded-full border-none cursor-pointer text-xs" style={btnStyle}>A−</button>
      <button type="button" data-testid="study-controls-font-size-increase" aria-label="增大界面字号" title="增大界面字号" onClick={() => void increase?.()} className="w-7 h-7 rounded-full border-none cursor-pointer text-xs" style={btnStyle}>A+</button>
    </div>
  )
}

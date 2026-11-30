import { useEffect, useRef, useState } from 'react'

export function useTransientScrollbar(active: boolean) {
  const [scrolling, setScrolling] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!active) setScrolling(false)
    return () => { if (timer.current) clearTimeout(timer.current) }
  }, [active])

  const onScroll = () => {
    if (!active) return
    setScrolling(true)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setScrolling(false), 700)
  }

  return { scrolling, onScroll }
}

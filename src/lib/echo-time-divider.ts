const THIRTY_MINUTES_MS = 30 * 60 * 1000

function isSameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

export function shouldShowTimeDivider(prevTs?: number, nextTs?: number): boolean {
  if (typeof prevTs !== 'number' || typeof nextTs !== 'number' || !Number.isFinite(prevTs) || !Number.isFinite(nextTs)) return false
  if (nextTs <= prevTs) return false
  if (nextTs - prevTs >= THIRTY_MINUTES_MS) return true
  return !isSameLocalDay(new Date(prevTs), new Date(nextTs))
}

export function formatTimeDivider(ts: number, now: number = Date.now()): string {
  const d = new Date(ts)
  const n = new Date(now)
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (isSameLocalDay(d, n)) return hm
  if (isSameLocalDay(d, new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1))) return `昨天 ${hm}`
  const datePart = `${d.getMonth() + 1}月${d.getDate()}日`
  return d.getFullYear() !== n.getFullYear() ? `${d.getFullYear()}年${datePart} ${hm}` : `${datePart} ${hm}`
}

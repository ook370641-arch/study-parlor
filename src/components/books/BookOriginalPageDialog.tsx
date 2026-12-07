import { useEffect, useRef, useState } from 'react'
import { ipc } from '@/lib/ipc'

export function BookOriginalPageDialog({ bookDir, pageRange, onClose }: {
  bookDir: string
  pageRange: [number, number]
  onClose: () => void
}) {
  const [start, end] = pageRange
  const [page, setPage] = useState(start)
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const loadingRef = useRef(false)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  useEffect(() => {
    let current = true
    loadingRef.current = true
    setLoading(true)
    setImageUrl(null)
    setError(false)
    void ipc.booksReadOriginalPage({ bookDir, page })
      .then(result => { if (current) setImageUrl(result.imageUrl) })
      .catch(() => { if (current) setError(true) })
      .finally(() => {
        if (current) {
          loadingRef.current = false
          setLoading(false)
        }
      })
    return () => { current = false }
  }, [bookDir, page])

  const navigate = (value: number) => {
    const next = Math.max(start, Math.min(end, value))
    if (loadingRef.current || next === page) return
    loadingRef.current = true
    setLoading(true)
    setPage(next)
  }

  return (
    <div data-testid="book-original-dialog" role="dialog" aria-modal="true" aria-label="PDF 原文" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={onClose}>
      <div className="flex h-full w-full max-w-6xl flex-col overflow-hidden rounded-lg border border-parchment/20 bg-[#17110e] text-parchment shadow-2xl" onClick={event => event.stopPropagation()}>
        <div className="flex shrink-0 items-center gap-2 border-b border-parchment/15 px-3 py-2 text-xs">
          <strong className="mr-2 font-serif text-sm">PDF 原文</strong>
          <button data-testid="book-original-prev" type="button" disabled={loading || page <= start} onClick={() => navigate(page - 1)} className="rounded border border-parchment/20 px-2 py-1 disabled:opacity-25">上一页</button>
          <label className="flex items-center gap-1 text-parchment/60">
            页
            <input
              data-testid="book-original-page-input"
              type="number"
              min={start}
              max={end}
              value={page}
              disabled={loading}
              onChange={event => {
                const next = Number(event.target.value)
                if (Number.isInteger(next)) navigate(next)
              }}
              className="w-16 rounded border border-parchment/20 bg-[#2a1f1a] px-1.5 py-1 text-center text-parchment outline-none"
            />
          </label>
          <span data-testid="book-original-page-label" className="text-parchment/50">{page} / {end}</span>
          <button data-testid="book-original-next" type="button" disabled={loading || page >= end} onClick={() => navigate(page + 1)} className="rounded border border-parchment/20 px-2 py-1 disabled:opacity-25">下一页</button>
          <button data-testid="book-original-close" type="button" onClick={onClose} className="ml-auto rounded px-2 py-1 text-parchment/60 hover:text-parchment" aria-label="关闭 PDF 原文">✕</button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto bg-black/30 p-4">
          {error ? <div className="flex h-full items-center justify-center text-sm text-red-200/70">PDF 页面读取失败</div>
            : imageUrl ? <img data-testid="book-original-image" src={imageUrl} alt={`PDF 第 ${page} 页`} className="mx-auto h-auto w-auto max-w-none bg-white shadow-lg" />
              : <div className="flex h-full items-center justify-center text-sm text-parchment/45">正在读取 PDF 第 {page} 页…</div>}
        </div>
      </div>
    </div>
  )
}

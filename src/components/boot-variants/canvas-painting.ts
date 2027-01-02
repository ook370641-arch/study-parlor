import { useEffect, useState } from 'react'

export type PaintingSource = HTMLImageElement | ImageBitmap

export interface MotionFrame {
  visualP: number
  time: number
  handoff: number
}

export interface SceneViewBox {
  left: number
  top: number
  width: number
  height: number
}

export interface BootSceneProps {
  motionRef: { current: MotionFrame }
  uiP: number
  uiTime: number
  url: string | null
  focus: string
  viewBox: SceneViewBox
  source: PaintingSource | null
  bright?: boolean
  bokehPalette?: string[]
}

type Listener = (src: PaintingSource | null) => void
const sourceCache = new Map<string, PaintingSource>()
const sourceListeners = new Map<string, Set<Listener>>()
const sourceLoading = new Set<string>()

/** 加载并解码画作（同源 HTTP 缓存命中，模块级缓存不重复创建位图）。 */
export function loadPaintingSource(url: string, onReady: (src: PaintingSource | null) => void): () => void {
  const cached = sourceCache.get(url)
  if (cached) {
    onReady(cached)
    return () => {}
  }
  let set = sourceListeners.get(url)
  if (!set) {
    set = new Set()
    sourceListeners.set(url, set)
  }
  const listener: Listener = (src) => { if (src) onReady(src) }
  set.add(listener)

  if (!sourceLoading.has(url)) {
    sourceLoading.add(url)
    const im = new Image()
    const finish = (src: PaintingSource) => {
      sourceCache.set(url, src)
      sourceLoading.delete(url)
      const cbs = sourceListeners.get(url)
      sourceListeners.delete(url)
      cbs?.forEach(cb => cb(src))
    }
    im.onload = () => {
      if (typeof createImageBitmap === 'function') {
        createImageBitmap(im).then(bm => finish(bm)).catch(() => finish(im))
      } else {
        finish(im)
      }
    }
    im.onerror = () => {
      sourceLoading.delete(url)
      const cbs = sourceListeners.get(url)
      sourceListeners.delete(url)
      cbs?.forEach(cb => cb(null))
    }
    im.src = url
  }

  return () => {
    const cur = sourceListeners.get(url)
    cur?.delete(listener)
  }
}

export function sourceSize(src: PaintingSource): [number, number] {
  if (src instanceof HTMLImageElement) return [src.naturalWidth || src.width, src.naturalHeight || src.height]
  return [src.width, src.height]
}

/** cover 等比裁切绘制到 (0,0,w,h)，可额外乘 coverScale（>1 做放大显影模糊层）。 */
export function drawCover(
  ctx: CanvasRenderingContext2D,
  src: PaintingSource,
  w: number,
  h: number,
  focus: string,
  coverScale = 1,
) {
  const [sw, sh] = sourceSize(src)
  if (!sw || !sh) return
  const scale = Math.max(w / sw, h / sh) * coverScale
  const m = focus.match(/([\d.]+)%\s+([\d.]+)%/)
  const fx = m ? Number(m[1]) / 100 : 0.5
  const fy = m ? Number(m[2]) / 100 : 0.5
  const dw = sw * scale, dh = sh * scale
  const dx = (w - dw) * fx
  const dy = (h - dh) * fy
  ctx.drawImage(src, dx, dy, dw, dh)
}

export function makeCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return c
}

const DEFAULT_BOKEH_PALETTE = ['#6a5a46', '#3a3028', '#9c8466', '#4a3d2f', '#7d6b52', '#2a221c']
const bokehCache = new Map<string, string[]>()

function toHex(n: number): string {
  const v = Math.max(0, Math.min(255, Math.round(n)))
  return v.toString(16).padStart(2, '0')
}

/** 从封面画作采样 6 个低饱和暖散景色（24×24 小画布一次性采样，不在 rAF 内运行）。 */
export function useBokehPalette(url: string | null | undefined): string[] {
  const [palette, setPalette] = useState<string[]>(() => (url && bokehCache.get(url)) || DEFAULT_BOKEH_PALETTE)
  useEffect(() => {
    if (!url) {
      setPalette(DEFAULT_BOKEH_PALETTE)
      return
    }
    const cached = bokehCache.get(url)
    if (cached) {
      setPalette(cached)
      return
    }
    let cancelled = false
    const im = new Image()
    im.onload = () => {
      if (cancelled) return
      try {
        const cv = makeCanvas(24, 24)
        const ctx = cv?.getContext('2d')
        if (!cv || !ctx) return
        ctx.drawImage(im, 0, 0, 24, 24)
        const data = ctx.getImageData(0, 0, 24, 24).data
        const points: [number, number][] = [[5, 6], [18, 5], [12, 12], [4, 19], [19, 18], [12, 4]]
        const cols = points.map(([x, y]) => {
          const k = (y * 24 + x) * 4
          const r = data[k] * 0.86 + 22
          const g = data[k + 1] * 0.8 + 14
          const b = data[k + 2] * 0.72 + 10
          return `#${toHex(r)}${toHex(g)}${toHex(b)}`
        })
        bokehCache.set(url, cols)
        setPalette(cols)
      } catch {
        // 跨源或解码失败保留默认色板
      }
    }
    im.src = url
    return () => { cancelled = true }
  }, [url])
  return palette
}

/**
 * 组件内联 <style> 样式（仅本组件挂载时挂载，卸载自动移除）：
 * 所有 class 与 @keyframes 统一 spbv- 前缀，不污染全局 CSS。
 */
export const BOOT_VARIANT_STYLES = `
@keyframes spbv-ink-pulse {
  0%, 100% { transform: scale(0.88); opacity: 0.68; }
  50% { transform: scale(1.12); opacity: 1; }
}
@keyframes spbv-ink-core-breathe {
  0%, 100% { transform: scale(1); opacity: 0.86; }
  50% { transform: scale(1.1); opacity: 1; }
}
@keyframes spbv-ink-ring-expand {
  0% { transform: scale(0.12); opacity: 0; }
  14% { opacity: 0.85; }
  100% { transform: scale(1); opacity: 0; }
}
@keyframes spbv-dust-breathe {
  0%, 100% { opacity: 0.55; }
  50% { opacity: 1; }
}
@keyframes spbv-bokeh-drift {
  0%, 100% { transform: translate(0px, 0px); }
  33% { transform: translate(10px, -8px); }
  66% { transform: translate(-7px, 9px); }
}
.spbv-early-halo {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(196,124,68,0.24) 0%, rgba(168,104,58,0.15) 38%, rgba(140,82,46,0.07) 62%, rgba(120,70,38,0) 80%);
}
.spbv-ink-pulse-core {
  position: absolute;
  left: 24px;
  top: 24px;
  width: 72px;
  height: 72px;
  border-radius: 50%;
  background: radial-gradient(circle at 42% 38%, rgba(168,104,58,0.88) 0%, rgba(138,80,44,0.78) 36%, rgba(116,68,38,0.6) 62%, rgba(100,58,32,0) 100%);
  filter: blur(1.5px);
  will-change: transform, opacity;
  animation: spbv-ink-pulse 2.4s ease-in-out infinite;
}
.spbv-core-breathe {
  transform-box: fill-box;
  transform-origin: center;
  animation: spbv-ink-core-breathe 3.8s ease-in-out infinite;
}
.spbv-ripple-breathe {
  transform-box: fill-box;
  transform-origin: center;
  animation: spbv-ink-ring-expand 4.8s cubic-bezier(0.16, 0.6, 0.36, 1) infinite;
}
.spbv-dust-breathe {
  animation: spbv-dust-breathe 5s ease-in-out infinite;
}
.spbv-bokeh-drift {
  animation: spbv-bokeh-drift 26s ease-in-out infinite;
  will-change: transform, opacity;
  transition: opacity 0.18s linear;
}
.spbv-line-grow {
  transition: stroke-dashoffset 0.12s linear;
}
`

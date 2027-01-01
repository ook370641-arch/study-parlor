import { useEffect, useState } from 'react'
import { useStore } from '@/store'
import { manifest } from '@/lib/paintings'
import type { BootCarouselVariantId } from '@/lib/boot-carousel'
import { COVER_VIGNETTE, Ie, parseFocus } from './media-math'
import InkAMedium from './InkAMedium'
import RefinedBleedB from './RefinedBleedB'
import RefinedBokehC from './RefinedBokehC'
import { BootBottomFields, DustBreath } from './BootBreathAndFields'

export type NewBootVariantId = Exclude<BootCarouselVariantId, 'original'>

const DEFAULT_BOKEH_PALETTE = ['#6a5a46', '#3a3028', '#9c8466', '#4a3d2f', '#7d6b52', '#2a221c']
const bokehCache = new Map<string, string[]>()

function toHex(n: number): string {
  const v = Math.max(0, Math.min(255, Math.round(n)))
  return v.toString(16).padStart(2, '0')
}

/** 从当前封面画作确定性抽取 6 个散景色板（同源可读像素时），失败回落暖褐默认色板 */
function useBokehPalette(url: string | undefined): string[] {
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
        const cv = document.createElement('canvas')
        cv.width = 24
        cv.height = 24
        const ctx = cv.getContext('2d')
        if (!ctx) return
        ctx.drawImage(im, 0, 0, 24, 24)
        const data = ctx.getImageData(0, 0, 24, 24).data
        const points: [number, number][] = [[5, 6], [18, 5], [12, 12], [4, 19], [19, 18], [12, 4]]
        const cols = points.map(([x, y]) => {
          const k = (y * 24 + x) * 4
          // 略压亮偏暖，贴近原型低饱和暖散景色板
          const r = data[k] * 0.86 + 22
          const g = data[k + 1] * 0.8 + 14
          const b = data[k + 2] * 0.72 + 10
          return `#${toHex(r)}${toHex(g)}${toHex(b)}`
        })
        bokehCache.set(url, cols)
        setPalette(cols)
      } catch {
        // file:// 画布跨源或解码失败时保留默认色板
      }
    }
    im.src = url
    return () => { cancelled = true }
  }, [url])
  return palette
}

export interface BootMediaVisualProps {
  variant: NewBootVariantId
  progress: number
  stage: string
  time: number
  handoff: number
}

/**
 * 三个新案（A 墨池显影旧 A / B 晕染封板 / C 散景封板）的 1920×1080 内部舞台：
 * 通过 object-cover 等效 transform 映射到任意窗口尺寸，圆孔与掩膜保持正圆，
 * 内层画作与下方 SurfaceBackground 的 object-cover + objectPosition 像素级对齐。
 */
export function BootMediaVisual({ variant, progress, stage, time, handoff }: BootMediaVisualProps) {
  const [box, setBox] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth || 1920 : 1920,
    h: typeof window !== 'undefined' ? window.innerHeight || 1080 : 1080,
  }))
  const [hostEl, setHostEl] = useState<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!hostEl) return
    const update = () => {
      const w = hostEl.clientWidth || hostEl.getBoundingClientRect().width
      const h = hostEl.clientHeight || hostEl.getBoundingClientRect().height
      if (w > 0 && h > 0) setBox(prev => (prev.w === w && prev.h === h ? prev : { w, h }))
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(update)
    ro.observe(hostEl)
    return () => ro.disconnect()
  }, [hostEl])

  const painting = useStore(s => s.currentPaintings.cover)
  const url = painting?.url
  const focus = manifest.find(p => p.url === url)?.focus ?? '50% 50%'
  const bokehPalette = useBokehPalette(variant === 'bokeh-c' ? url : undefined)

  const u = Ie(0, 1, handoff)
  const veilOpacity = 1 - u
  const fieldOpacity = 1 - u

  const [fx, fy] = parseFocus(focus)
  const scale = Math.max(box.w / 1920, box.h / 1080)
  const offsetX = (box.w - 1920 * scale) * fx
  const offsetY = (box.h - 1080 * scale) * fy
  // 视口逆映射回 1920×1080 stage 的矩形：内层画作盒经 stage 变换后精确等于屏幕 (0,0,W,H)，
  // 使 CSS object-fit: cover 按真实视口宽高比裁切，与 SurfaceBackground 像素级一致
  const viewBox = {
    left: -offsetX / scale,
    top: -offsetY / scale,
    width: box.w / scale,
    height: box.h / scale,
  }

  // p 很小时保持纯 #1a1410 暗底（与原生 splash 首帧一致），2→14 平滑揭开介质
  const introOpacity = 1 - Ie(2, 14, progress)
  const mediumPainting = { src: url ?? '', focus, bright: false, bokehPalette }

  return (
    <div ref={setHostEl} className="absolute inset-0 overflow-hidden" data-testid={`boot-media-${variant}`}>
      <div
        data-testid="boot-media-fade-layer"
        data-field-opacity={fieldOpacity.toFixed(4)}
        className="absolute inset-0"
        style={{ opacity: fieldOpacity }}
      >
        <div
          className="absolute left-0 top-0 overflow-hidden"
          style={{
            width: 1920,
            height: 1080,
            transform: `translate(${offsetX.toFixed(2)}px, ${offsetY.toFixed(2)}px) scale(${scale.toFixed(6)})`,
            transformOrigin: '0 0',
          }}
        >
          {url && (
            <img
              src={url}
              alt=""
              className="object-cover"
              style={{ position: 'absolute', left: viewBox.left, top: viewBox.top, width: viewBox.width, height: viewBox.height, objectPosition: focus, zIndex: 0 }}
            />
          )}

          {variant === 'ink-a' && (
            <InkAMedium p={progress} u={u} painting={mediumPainting} time={time} coreScale={0} imgBox={viewBox} />
          )}
          {variant === 'bleed-b' && (
            <RefinedBleedB p={progress} time={time} painting={mediumPainting} veilOpacity={veilOpacity} fieldOpacity={fieldOpacity} breath="dust" viewBox={viewBox} />
          )}
          {variant === 'bokeh-c' && (
            <RefinedBokehC p={progress} time={time} painting={mediumPainting} veilOpacity={veilOpacity} fieldOpacity={fieldOpacity} breath="dust" imgBox={viewBox} />
          )}

          {/* 开画暗底缓揭层：p≤2 为纯 #1a1410，随介质显影退掉 */}
          {introOpacity > 0.001 && (
            <div
              data-testid="boot-intro-brown-veil"
              className="absolute inset-0 pointer-events-none"
              style={{ backgroundColor: '#1a1410', opacity: introOpacity, zIndex: 26 }}
            />
          )}

          {/* 封面同款暗角（开画暗底退开后渐入，交接末段随 1-u 归零） */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{ zIndex: 27, background: COVER_VIGNETTE, opacity: (1 - u) * Ie(2, 14, progress) }}
          />

          {/* 微光呼吸尘：A 用 (960,486)，B/C 沿用封板 (960,490) */}
          <DustBreath
            time={time}
            opacity={fieldOpacity}
            cx={960}
            cy={variant === 'ink-a' ? 486 : 490}
          />
        </div>
      </div>
      {/* 底部阶段字 / EMERGING / 进度条用视口原生坐标，与原生 splash 逐像素对齐 */}
      <BootBottomFields p={progress} stage={stage} opacity={fieldOpacity} bright={false} time={time} />
    </div>
  )
}

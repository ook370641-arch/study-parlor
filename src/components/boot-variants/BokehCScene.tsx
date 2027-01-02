import React, { useEffect, useRef } from 'react'
import { Ie, quint, lerp } from './media-utils'
import { drawCover, makeCanvas, type BootSceneProps, type PaintingSource, type SceneViewBox } from './canvas-painting'
import { DustField } from './StarMap'

const STAGE_THRESHOLDS = [0, 2, 15, 50, 75, 95]

const BOKEH_SPOTS: { x: number; y: number; r: number; ci: number; ph: number }[] = [
  { x: 280, y: 210, r: 148, ci: 0, ph: 0.2 },
  { x: 560, y: 170, r: 118, ci: 2, ph: 1.1 },
  { x: 880, y: 250, r: 136, ci: 3, ph: 2.3 },
  { x: 1240, y: 185, r: 160, ci: 1, ph: 3.2 },
  { x: 1580, y: 240, r: 130, ci: 4, ph: 4.0 },
  { x: 1740, y: 470, r: 152, ci: 5, ph: 5.2 },
  { x: 1490, y: 520, r: 112, ci: 0, ph: 0.8 },
  { x: 410, y: 490, r: 156, ci: 1, ph: 2.7 },
  { x: 180, y: 640, r: 124, ci: 3, ph: 3.9 },
  { x: 520, y: 790, r: 138, ci: 4, ph: 5.6 },
  { x: 940, y: 770, r: 120, ci: 5, ph: 1.6 },
  { x: 1350, y: 810, r: 145, ci: 2, ph: 2.9 },
  { x: 1660, y: 760, r: 116, ci: 0, ph: 4.4 },
  { x: 760, y: 390, r: 92, ci: 3, ph: 3.5 },
]

const DEFAULT_BOKEH_PALETTE = ['#6a5a46', '#3a3028', '#9c8466', '#4a3d2f', '#7d6b52', '#2a221c']
const BOKEH_ALPHA_PROFILE = Array.from({ length: 17 }, (_, k) => {
  const frac = k / 16
  return { offset: 0.32 + 0.68 * frac, alpha: 1 - Ie(0, 1, frac) }
})

function hexA(hex: string, a: number): string {
  const h = hex.replace('#', '')
  const r = parseInt(h.slice(0, 2), 16)
  const g = parseInt(h.slice(2, 4), 16)
  const b = parseInt(h.slice(4, 6), 16)
  return `rgba(${r},${g},${b},${a})`
}

function lastStage(p: number): number {
  let t = 0
  STAGE_THRESHOLDS.forEach(v => { if (p >= v) t = v })
  return t
}

const MW = 480
const MH = 270

interface MediumProps {
  motionRef: BootSceneProps['motionRef']
  cw: number
  ch: number
  focus: string
  viewBox: SceneViewBox
  source: PaintingSource
}

/**
 * 焦外散景与焦内清晰层全部在 <canvas> 内合成：
 * - 去掉原版每帧重建 17-stop mask-image 字符串导致的全屏 mask 重栅格化；
 * - 焦外 blur(36→8) 在低分辨率 scratch 上按分桶缓存（每桶一次，绝不每帧全屏 blur）；
 * - 散景光斑圆盘改纯 CSS transform/opacity 动画（合成线程驱动）。
 */
const BokehCanvasMedium = React.memo(function BokehCanvasMedium({
  motionRef, cw, ch, focus, viewBox, source,
}: MediumProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const mainCv = canvasRef.current
    if (!mainCv) return
    const mctx = mainCv.getContext('2d')
    if (!mctx) return
    mainCv.width = cw
    mainCv.height = ch
    if (!document.createElement('canvas').getContext('2d')) return

    const mk = (w: number, h: number) => {
      const c = makeCanvas(w, h)!
      return { c, ctx: c.getContext('2d')! }
    }
    const mask = mk(MW, MH)
    const tmpSharp = mk(cw, ch)
    const sharpBase = mk(cw, ch)
    drawCover(sharpBase.ctx, source, cw, ch, focus)
    const bokehCache = new Map<string, HTMLCanvasElement>()
    const ratio = (cw / viewBox.width) * 0.5

    const getBokehBase = (p: number) => {
      const blur = lerp(36, 8, Ie(8, 94, p))
      const blurQ = Math.round(blur / 3) * 3
      const briQ = Math.round(lerp(0.82, 0.97, Ie(10, 96, p)) * 25) / 25
      const conQ = Math.round(lerp(1.06, 1.03, Ie(10, 96, p)) * 50) / 50
      const satQ = Math.round(lerp(0.86, 1.12, Ie(10, 96, p)) * 16) / 16
      const sepQ = Math.round(lerp(0.3, 0.02, Ie(10, 96, p)) * 20) / 20
      const key = `${blurQ}|${briQ}|${conQ}|${satQ}|${sepQ}`
      const hit = bokehCache.get(key)
      if (hit) return hit
      const half = mk(Math.round(cw * 0.5), Math.round(ch * 0.5))
      const hw = half.c.width, hh = half.c.height
      half.ctx.filter = `blur(${(blurQ * ratio).toFixed(1)}px) brightness(${briQ}) contrast(${conQ}) saturate(${satQ}) sepia(${sepQ})`
      drawCover(half.ctx, source, hw, hh, focus, 1.06)
      half.ctx.filter = 'none'
      if (bokehCache.size >= 16) {
        const oldest = bokehCache.keys().next().value
        if (oldest !== undefined) bokehCache.delete(oldest)
      }
      bokehCache.set(key, half.c)
      return half.c
    }

    let rafId = 0
    let cancelled = false
    let lastDraw = 0
    const draw = (now: number) => {
      if (cancelled) return
      if (now - lastDraw < 28) {
        rafId = requestAnimationFrame(draw)
        return
      }
      lastDraw = now
      const p = motionRef.current.visualP

      const stageIdx = (() => {
        let idx = 0
        STAGE_THRESHOLDS.forEach((t, i) => { if (p >= t) idx = i })
        return idx
      })()
      const sinceStage = p - STAGE_THRESHOLDS[stageIdx]
      const focusSettle = Math.exp(-sinceStage / 5.5) * 0.055 * (p > 2 ? 1 : 0.3)
      const baseR = lerp(115, 1780, quint(2, 96, p))
      const focusR = baseR * (1 - focusSettle)

      // 焦平面圆孔 mask（1920 stage 内圆心 (960, 490.32)）映射到 MW×MH 小画布
      const mcx = ((960 - viewBox.left) / viewBox.width) * MW
      const mcy = ((490.32 - viewBox.top) / viewBox.height) * MH
      const mR = (focusR * 1.04 / viewBox.width) * MW
      mask.ctx.clearRect(0, 0, MW, MH)
      const grad = mask.ctx.createRadialGradient(mcx, mcy, 0, mcx, mcy, Math.max(1, mR))
      grad.addColorStop(0, 'rgba(0,0,0,1)')
      for (const s of BOKEH_ALPHA_PROFILE) {
        grad.addColorStop(Math.min(1, s.offset), `rgba(0,0,0,${s.alpha.toFixed(4)})`)
      }
      mask.ctx.fillStyle = grad
      mask.ctx.fillRect(0, 0, MW, MH)

      // 未合焦薄雾暖调
      mctx.globalCompositeOperation = 'source-over'
      mctx.globalAlpha = 1
      mctx.drawImage(getBokehBase(p), 0, 0, cw, ch)

      // 焦内原色清晰层
      tmpSharp.ctx.globalCompositeOperation = 'source-over'
      tmpSharp.ctx.globalAlpha = 1
      tmpSharp.ctx.clearRect(0, 0, cw, ch)
      tmpSharp.ctx.drawImage(sharpBase.c, 0, 0)
      tmpSharp.ctx.globalCompositeOperation = 'destination-in'
      tmpSharp.ctx.imageSmoothingEnabled = true
      tmpSharp.ctx.drawImage(mask.c, 0, 0, cw, ch)
      tmpSharp.ctx.globalCompositeOperation = 'source-over'
      mctx.drawImage(tmpSharp.c, 0, 0)

      const finalClean = Ie(92, 99, p)
      if (finalClean > 0.001) {
        mctx.globalAlpha = finalClean
        drawCover(mctx, source, cw, ch, focus)
        mctx.globalAlpha = 1
      }

      rafId = requestAnimationFrame(draw)
    }
    rafId = requestAnimationFrame(draw)
    return () => {
      cancelled = true
      cancelAnimationFrame(rafId)
    }
  }, [motionRef, source, cw, ch, focus, viewBox])

  return <canvas ref={canvasRef} className="block pointer-events-none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
})

function FocusTicks({ p }: { p: number }) {
  const vis = Ie(6, 18, p) * (1 - Ie(46, 72, p))
  if (vis <= 0.002) return null
  const s = lerp(210, 96, quint(4, 72, p)) * (1 - Math.exp(-(p - lastStage(p)) / 6) * 0.04)
  const l = 20
  const c = 960, y = 490
  const corners = [
    `M ${c - s} ${y - s + l} L ${c - s} ${y - s} L ${c - s + l} ${y - s}`,
    `M ${c + s - l} ${y - s} L ${c + s} ${y - s} L ${c + s} ${y - s + l}`,
    `M ${c - s} ${y + s - l} L ${c - s} ${y + s} L ${c - s + l} ${y + s}`,
    `M ${c + s - l} ${y + s} L ${c + s} ${y + s} L ${c + s} ${y + s - l}`,
  ]
  return (
    <svg width={1920} height={1080} viewBox="0 0 1920 1080" className="absolute inset-0 pointer-events-none" style={{ zIndex: 21, opacity: vis }}>
      {corners.map((d, i) => <path key={i} d={d} fill="none" stroke="rgba(236,202,152,0.34)" strokeWidth={1.05} strokeLinecap="round" opacity={0.48} />)}
    </svg>
  )
}

export default function BokehCScene({ motionRef, uiP, uiTime, focus, viewBox, source, bright = false, bokehPalette }: BootSceneProps) {
  const palette = bokehPalette && bokehPalette.length > 0 ? bokehPalette : DEFAULT_BOKEH_PALETTE
  const cw = Math.min(1200, Math.max(640, Math.round(viewBox.width * 0.65)))
  const ch = Math.max(360, Math.round(cw * (viewBox.height / viewBox.width)))

  const stageIdx = (() => {
    let idx = 0
    STAGE_THRESHOLDS.forEach((t, i) => { if (uiP >= t) idx = i })
    return idx
  })()
  const sinceStage = uiP - STAGE_THRESHOLDS[stageIdx]
  const focusSettle = Math.exp(-sinceStage / 5.5) * 0.055 * (uiP > 2 ? 1 : 0.3)
  const baseR = lerp(115, 1780, quint(2, 96, uiP))
  const focusR = baseR * (1 - focusSettle)
  const vignetteOp = (1 - Ie(30, 96, uiP)) * 0.65

  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none" data-testid="bokeh-c-scene" style={{ background: '#1a1410' }}>
      <div style={{ position: 'absolute', left: viewBox.left, top: viewBox.top, width: viewBox.width, height: viewBox.height }}>
        {source && <BokehCanvasMedium motionRef={motionRef} cw={cw} ch={ch} focus={focus} viewBox={viewBox} source={source} />}
      </div>

      {/* 圆形柔斑散景：无 blur filter、无每帧 left/top 布局，位移用合成器 CSS 动画，透明度按 20Hz 平滑过渡 */}
      <div className="absolute inset-0">
        {BOKEH_SPOTS.map((s, i) => {
          const dx = Math.sin(uiTime * 0.3 + s.ph) * 10
          const dy = Math.cos(uiTime * 0.26 + s.ph * 1.3) * 9
          const dist = Math.hypot(s.x + dx - 960, s.y + dy - 490)
          const fadeByFocus = 1 - Ie(focusR - 180, focusR + 60, dist)
          const op = 0.04 + ((i * 7) % 6) * 0.008
          const alpha = op * fadeByFocus
          if (alpha <= 0.002) return null
          const rawCol = palette[s.ci % palette.length]
          return (
            <div
              key={`bk-${i}`}
              className="spbv-bokeh-drift"
              style={{
                position: 'absolute',
                left: s.x - s.r,
                top: s.y - s.r,
                width: s.r * 2,
                height: s.r * 2,
                borderRadius: '50%',
                opacity: alpha,
                animationDelay: `${-(s.ph * 5.1).toFixed(2)}s`,
                background: `radial-gradient(circle, ${rawCol} 0%, ${rawCol} 56%, ${hexA(rawCol, 0.72)} 74%, ${hexA(rawCol, 0.22)} 88%, ${hexA(rawCol, 0)} 100%)`,
                boxShadow: 'inset 0 0 0 999px rgba(218,172,112,0.22)',
              }}
            />
          )
        })}
      </div>

      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: 'radial-gradient(ellipse 90% 86% at 50% 45.4%, rgba(22,15,10,0) 38%, rgba(22,15,10,0.46) 100%)',
          opacity: vignetteOp,
        }}
      />

      <FocusTicks p={uiP} />
      <DustField time={uiTime} opacity={1} bright={bright} seedOffset={3.3} />
    </div>
  )
}

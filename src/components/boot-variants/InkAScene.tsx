import React, { useEffect, useMemo, useRef } from 'react'
import { Ie, lerp } from './media-utils'
import {
  drawCover, makeCanvas, type BootSceneProps, type PaintingSource,
  type SceneViewBox,
} from './canvas-painting'
import { StarMap } from './StarMap'

interface Lobe { cx: number; cy: number; dx: number; dy: number; ph: number; t0: number; t1: number; maxR: number; aspect: number }

const LOBES: Lobe[] = [
  { cx: 960, cy: 486, dx: 34, dy: 26, ph: 0.0, t0: 2, t1: 62, maxR: 820, aspect: 0.84 },
  { cx: 750, cy: 415, dx: 42, dy: 30, ph: 1.3, t0: 9, t1: 73, maxR: 720, aspect: 0.76 },
  { cx: 1195, cy: 520, dx: -38, dy: 34, ph: 2.5, t0: 16, t1: 79, maxR: 760, aspect: 0.9 },
  { cx: 520, cy: 625, dx: 44, dy: -32, ph: 3.6, t0: 22, t1: 86, maxR: 780, aspect: 0.72 },
  { cx: 1390, cy: 345, dx: -46, dy: -28, ph: 4.8, t0: 31, t1: 90, maxR: 800, aspect: 0.8 },
  { cx: 1330, cy: 760, dx: -34, dy: -38, ph: 5.9, t0: 38, t1: 95, maxR: 820, aspect: 0.74 },
]

const MW = 480
const MH = 270

function drawLobeMask(
  ctx: CanvasRenderingContext2D,
  grad: CanvasGradient,
  p: number,
  time: number,
  lag: number,
  scaleMul: number,
  vb: SceneViewBox,
) {
  ctx.clearRect(0, 0, MW, MH)
  for (const l of LOBES) {
    const grow = Ie(l.t0 + lag, l.t1, p)
    if (grow <= 0.001) continue
    const rx = Math.max(0.1, grow * l.maxR * scaleMul)
    const ry = Math.max(0.1, grow * l.maxR * l.aspect * scaleMul)
    const sx = l.cx + Math.sin(time * 0.34 + l.ph) * l.dx
    const sy = l.cy + Math.cos(time * 0.29 + l.ph) * l.dy
    const mx = ((sx - vb.left) / vb.width) * MW
    const my = ((sy - vb.top) / vb.height) * MH
    const mrx = (rx / vb.width) * MW
    const mry = (ry / vb.height) * MH
    // 单位半径 1000 的预建渐变通过 CTM 缩放映射，每帧零渐变字符串重建
    ctx.save()
    ctx.translate(mx, my)
    ctx.scale(mrx / 1000, mry / 1000)
    ctx.fillStyle = grad
    ctx.fillRect(-1000, -1000, 2000, 2000)
    ctx.restore()
  }
}

function makeMaskGrad(ctx: CanvasRenderingContext2D): CanvasGradient {
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1000)
  g.addColorStop(0, 'rgba(0,0,0,1)')
  g.addColorStop(0.44, 'rgba(0,0,0,1)')
  g.addColorStop(0.58, 'rgba(0,0,0,0.92)')
  g.addColorStop(0.76, 'rgba(0,0,0,0.42)')
  g.addColorStop(1, 'rgba(0,0,0,0)')
  return g
}

function cacheSet(map: Map<string, HTMLCanvasElement>, key: string, cv: HTMLCanvasElement) {
  map.set(key, cv)
  if (map.size > 4) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
}

interface MediumLayerProps {
  motionRef: BootSceneProps['motionRef']
  viewBox: SceneViewBox
  cw: number
  ch: number
  focus: string
  url: string | null
  source: PaintingSource | null
}

const InkCanvasMedium = React.memo(function InkCanvasMedium({
  motionRef, viewBox, cw, ch, focus, url, source,
}: MediumLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const cloudRef = useRef<HTMLDivElement>(null)
  const warmRef = useRef<HTMLDivElement>(null)
  const mistRef = useRef<HTMLDivElement>(null)
  const centerGlowRef = useRef<HTMLDivElement>(null)
  const cleanImgRef = useRef<HTMLImageElement>(null)

  useEffect(() => {
    const mainCv = canvasRef.current
    if (!mainCv || !source) return
    const mainCtx = mainCv.getContext('2d')
    if (!mainCtx) return
    mainCv.width = cw
    mainCv.height = ch

    const mk = (w: number, h: number) => {
      const c = makeCanvas(w, h)!
      return { c, ctx: c.getContext('2d')! }
    }
    if (!document.createElement('canvas').getContext('2d')) return

    const maskOut = mk(MW, MH)
    const maskSharp = mk(MW, MH)
    const maskOutGrad = makeMaskGrad(maskOut.ctx)
    const maskSharpGrad = makeMaskGrad(maskSharp.ctx)
    const tmpHalf = mk(cw, ch)
    const tmpSharp = mk(cw, ch)
    const poolBase = mk(cw, ch)
    const halfScratch = mk(cw, ch)
    const sharpScratch = mk(cw, ch)
    const halfCache = new Map<string, HTMLCanvasElement>()
    const sharpCache = new Map<string, HTMLCanvasElement>()

    const ratio = cw / viewBox.width
    // 深墨显影池底层（blur 34px 只预渲染一次，此后每帧仅 globalAlpha 变化）
    poolBase.ctx.fillStyle = '#1a1410'
    poolBase.ctx.fillRect(0, 0, cw, ch)
    poolBase.ctx.filter = `blur(${(34 * ratio).toFixed(1)}px) saturate(0.36) brightness(0.32) sepia(0.38)`
    drawCover(poolBase.ctx, source, cw, ch, focus, 1.08)
    poolBase.ctx.filter = 'none'

    const getHalfBase = (p: number) => {
      const blurQ = Math.round(lerp(20, 4, Ie(10, 88, p)) * 0.7) / 0.7
      const satQ = Math.round(lerp(0.3, 0.84, Ie(12, 88, p)) * 10) / 10
      const briQ = Math.round(lerp(0.48, 0.85, Ie(8, 90, p)) * 12) / 12
      const sepQ = Math.round(lerp(0.44, 0.03, Ie(12, 82, p)) * 10) / 10
      const key = `${blurQ}|${satQ}|${briQ}|${sepQ}`
      let cv = halfCache.get(key)
      if (!cv) {
        const sc = halfScratch.ctx
        sc.globalAlpha = 1
        sc.globalCompositeOperation = 'source-over'
        sc.clearRect(0, 0, cw, ch)
        sc.filter = `blur(${(blurQ * ratio).toFixed(1)}px) saturate(${satQ}) brightness(${briQ}) sepia(${sepQ})`
        drawCover(sc, source, cw, ch, focus)
        sc.filter = 'none'
        const tint = lerp(0.2, 0.0, Ie(16, 88, p))
        if (tint > 0.004) {
          sc.fillStyle = `rgba(26,17,11,${tint.toFixed(3)})`
          sc.fillRect(0, 0, cw, ch)
        }
        const copy = mk(cw, ch)
        copy.ctx.drawImage(halfScratch.c, 0, 0)
        cacheSet(halfCache, key, copy.c)
        cv = copy.c
      }
      return cv
    }

    const getSharpBase = (p: number) => {
      const blurQ = Math.round(lerp(2.4, 0, Ie(16, 88, p)) * 2.5) / 2.5
      const satQ = Math.round(lerp(0.62, 1, Ie(20, 95, p)) * 12) / 12
      const briQ = Math.round(lerp(0.78, 1, Ie(20, 95, p)) * 16) / 16
      const key = `${blurQ}|${satQ}|${briQ}`
      let cv = sharpCache.get(key)
      if (!cv) {
        const sc = sharpScratch.ctx
        sc.globalAlpha = 1
        sc.globalCompositeOperation = 'source-over'
        sc.clearRect(0, 0, cw, ch)
        if (blurQ > 0.05) sc.filter = `blur(${(blurQ * ratio).toFixed(2)}px) saturate(${satQ}) brightness(${briQ})`
        else sc.filter = `saturate(${satQ}) brightness(${briQ})`
        drawCover(sc, source, cw, ch, focus)
        sc.filter = 'none'
        const copy = mk(cw, ch)
        copy.ctx.drawImage(sharpScratch.c, 0, 0)
        cacheSet(sharpCache, key, copy.c)
        cv = copy.c
      }
      return cv
    }

    let rafId = 0
    let cancelled = false
    let lastP = -1
    let lastTime = -1
    const draw = () => {
      if (cancelled) return
      const p = motionRef.current.visualP
      const time = motionRef.current.time
      if (Math.abs(p - lastP) > 0.005 || Math.abs(time - lastTime) > 0.005) {
        lastP = p
        lastTime = time

        drawLobeMask(maskOut.ctx, maskOutGrad, p, time, 0, 1.06, viewBox)
        drawLobeMask(maskSharp.ctx, maskSharpGrad, p, time, 12, 0.86, viewBox)

        // 半显影层（外圈遮罩）
        tmpHalf.ctx.globalCompositeOperation = 'source-over'
        tmpHalf.ctx.clearRect(0, 0, cw, ch)
        tmpHalf.ctx.drawImage(getHalfBase(p), 0, 0)
        tmpHalf.ctx.globalCompositeOperation = 'destination-in'
        tmpHalf.ctx.imageSmoothingEnabled = true
        tmpHalf.ctx.drawImage(maskOut.c, 0, 0, cw, ch)
        tmpHalf.ctx.globalCompositeOperation = 'source-over'

        // 精显影层（内圈遮罩）
        tmpSharp.ctx.globalCompositeOperation = 'source-over'
        tmpSharp.ctx.clearRect(0, 0, cw, ch)
        tmpSharp.ctx.drawImage(getSharpBase(p), 0, 0)
        tmpSharp.ctx.globalCompositeOperation = 'destination-in'
        tmpSharp.ctx.imageSmoothingEnabled = true
        tmpSharp.ctx.drawImage(maskSharp.c, 0, 0, cw, ch)
        tmpSharp.ctx.globalCompositeOperation = 'source-over'

        mainCtx.globalCompositeOperation = 'source-over'
        mainCtx.globalAlpha = 1
        mainCtx.fillStyle = '#1a1410'
        mainCtx.fillRect(0, 0, cw, ch)
        mainCtx.globalAlpha = lerp(0.85, 0.18, Ie(30, 94, p))
        mainCtx.drawImage(poolBase.c, 0, 0)
        mainCtx.globalAlpha = 1
        mainCtx.drawImage(tmpHalf.c, 0, 0)
        mainCtx.drawImage(tmpSharp.c, 0, 0)

        if (cloudRef.current) cloudRef.current.style.opacity = lerp(1, 0.15, Ie(35, 96, p)).toFixed(3)
        if (warmRef.current) warmRef.current.style.opacity = lerp(1, 0, Ie(25, 75, p)).toFixed(3)
        if (mistRef.current) mistRef.current.style.opacity = lerp(0.52, 0, Ie(20, 98, p)).toFixed(3)
        if (centerGlowRef.current) centerGlowRef.current.style.opacity = (1 - Ie(50, 92, p)).toFixed(3)
        if (cleanImgRef.current) {
          const fc = Ie(90, 99, p)
          cleanImgRef.current.style.opacity = fc.toFixed(3)
          cleanImgRef.current.style.visibility = fc > 0.005 ? 'visible' : 'hidden'
        }
      }
      rafId = requestAnimationFrame(draw)
    }
    rafId = requestAnimationFrame(draw)
    return () => {
      cancelled = true
      cancelAnimationFrame(rafId)
    }
  }, [motionRef, source, cw, ch, viewBox, focus])

  const cleanInitial = Ie(90, 99, motionRef.current.visualP)

  return (
    <>
      <canvas
        ref={canvasRef}
        className="block pointer-events-none"
        style={{ position: 'absolute', left: viewBox.left, top: viewBox.top, width: viewBox.width, height: viewBox.height }}
      />
      {/* 墨池表面暖墨云（固定渐变串，仅改 opacity） */}
      <div
        ref={cloudRef}
        className="absolute inset-0 pointer-events-none"
        style={{
          background: [
            'radial-gradient(ellipse 680px 420px at 28% 36%, rgba(46,26,14,0.55) 0%, transparent 70%)',
            'radial-gradient(ellipse 760px 480px at 74% 62%, rgba(40,23,13,0.58) 0%, transparent 72%)',
            'radial-gradient(ellipse 920px 640px at 50% 48%, rgba(20,13,9,0.44) 0%, transparent 74%)',
          ].join(', '),
        }}
      />
      {/* 开场暖琥珀显影液微光 */}
      <div
        ref={warmRef}
        className="absolute inset-0 pointer-events-none"
        style={{
          background: 'radial-gradient(ellipse 1320px 900px at 50% 45%, rgba(110,64,34,0.44) 0%, rgba(70,41,23,0.28) 52%, rgba(40,25,15,0.12) 74%, transparent 88%)',
        }}
      />
      {/* 外围薄墨雾 */}
      <div
        ref={mistRef}
        className="absolute inset-0 pointer-events-none"
        style={{
          background: 'radial-gradient(ellipse 120% 115% at 50% 46%, transparent 32%, rgba(24,16,11,0.72) 76%, rgba(20,14,10,0.92) 100%)',
          opacity: 0.52,
        }}
      />
      {/* 中心暖琥珀微光 */}
      <div
        ref={centerGlowRef}
        className="absolute inset-0 pointer-events-none"
        style={{ background: 'radial-gradient(circle 760px at 50% 45%, rgba(217,119,87,0.08) 0%, transparent 70%)' }}
      />
      {source && (
        <img
          ref={cleanImgRef}
          src={url ?? undefined}
          alt=""
          className="pointer-events-none"
          style={{
            position: 'absolute', left: viewBox.left, top: viewBox.top, width: viewBox.width, height: viewBox.height,
            objectFit: 'cover', objectPosition: focus, opacity: cleanInitial,
            visibility: cleanInitial > 0.005 ? 'visible' : 'hidden',
          }}
        />
      )}
    </>
  )
})

export default function InkAScene({ motionRef, uiP, url, focus, viewBox, source, bright = false }: BootSceneProps) {
  const cw = useMemo(() => Math.min(1280, Math.max(480, Math.round(viewBox.width * 0.7))), [viewBox.width])
  const ch = useMemo(() => Math.max(270, Math.round(cw * (viewBox.height / viewBox.width))), [cw, viewBox])

  return (
    <div className="absolute inset-0 overflow-hidden" data-testid="ink-a-scene">
      <div className="absolute inset-0" style={{ background: '#1a1410' }} />
      <InkCanvasMedium
        motionRef={motionRef}
        viewBox={viewBox}
        cw={cw}
        ch={ch}
        focus={focus}
        url={url}
        source={source}
      />
      <StarMap p={uiP} opacity={1} bright={bright} coreScale={0} />
    </div>
  )
}

import React, { useEffect, useRef } from 'react'
import { Ie, lerp, clamp01, breath5 } from './media-utils'
import { drawCover, makeCanvas, type BootSceneProps, type PaintingSource } from './canvas-painting'
import { DustField } from './StarMap'

const MW = 640
const MH = 360
// 封板双层超宽 smoothstep 浓度斜坡（封板曲线不动）
const BAND_OUT = 0.132
const BAND_IN = 0.152
const INNER_LAG = 0.062
const NOISE_AMT = 0.32

// 预计算纸纤维场量化值与阈值 LUT：每帧 23 万像素只做整数偏移 + 查表写 alpha 字节（无 exp / 无 smoothstep 浮点链）
const Q_SCALE = 8192
const LUT_SHIFT = 65536
const LUT_LEN = 131072
const outAlphaLut = new Uint8Array(LUT_LEN)
const inAlphaLut = new Uint8Array(LUT_LEN)
const rimBaseLut = new Uint16Array(LUT_LEN)

let fieldQ: Uint16Array | null = null

function valueNoiseGrid(gw: number, gh: number, seed: number): Float32Array {
  const g = new Float32Array(gw * gh)
  let s = seed >>> 0
  for (let i = 0; i < g.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; g[i] = (s >>> 8) / 16777216 }
  return g
}

function sampleSmoothGrid(g: Float32Array, gw: number, gh: number, u: number, v: number): number {
  const fx = u * gw, fy = v * gh
  const x0 = Math.max(0, Math.min(gw - 1, Math.floor(fx)))
  const y0 = Math.max(0, Math.min(gh - 1, Math.floor(fy)))
  const x1 = Math.min(gw - 1, x0 + 1)
  const y1 = Math.min(gh - 1, y0 + 1)
  const tx = fx - Math.floor(fx), ty = fy - Math.floor(fy)
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty)
  const a = g[y0 * gw + x0] + (g[y0 * gw + x1] - g[y0 * gw + x0]) * sx
  const b = g[y1 * gw + x0] + (g[y1 * gw + x1] - g[y1 * gw + x0]) * sx
  return a + (b - a) * sy
}

function ensureFieldsAndLuts() {
  if (fieldQ) return
  const gA = valueNoiseGrid(26, 16, 90210)
  const gB = valueNoiseGrid(52, 32, 51771)
  const gC = valueNoiseGrid(130, 74, 31137)
  fieldQ = new Uint16Array(MW * MH)
  let idx = 0
  for (let y = 0; y < MH; y++) {
    const v = y / MH
    for (let x = 0; x < MW; x++) {
      const u = x / MW
      const n = 0.62 * sampleSmoothGrid(gA, 26, 16, u, v) + 0.31 * sampleSmoothGrid(gB, 52, 32, u, v) + 0.07 * sampleSmoothGrid(gC, 130, 74, u, v)
      const dx = (u - 0.5) / 0.52
      const dy = (v - 0.454) / 0.46
      const fb = Math.sqrt(dx * dx + dy * dy) * 0.72 + (n - 0.5) * NOISE_AMT
      // fb 范围约 [-0.2, 1.2]，偏移 +1 后量化到 Uint16，0 附近仍保留 8192 精度
      fieldQ[idx++] = Math.round((fb + 1) * Q_SCALE)
    }
  }
  for (let i = 0; i < LUT_LEN; i++) {
    // 差值 qDiff = fieldQ - edgeQ（fieldQ 含 +1 偏移），故真实 d = (qDiff - Q_SCALE) / Q_SCALE
    const qDiff = i - LUT_SHIFT
    const d = (qDiff - Q_SCALE) / Q_SCALE
    let tOut = (d + BAND_OUT * 0.5) / BAND_OUT
    tOut = tOut < 0 ? 0 : tOut > 1 ? 1 : tOut
    outAlphaLut[i] = Math.round((1 - tOut * tOut * (3 - 2 * tOut)) * 255)

    let tIn = (d + INNER_LAG + BAND_IN * 0.5) / BAND_IN
    tIn = tIn < 0 ? 0 : tIn > 1 ? 1 : tIn
    inAlphaLut[i] = Math.round((1 - tIn * tIn * (3 - 2 * tIn)) * 255)

    const e1 = d / 0.03
    const rimA = 0.15 * Math.exp(-e1 * e1) * 255
    rimBaseLut[i] = Math.min(65535, Math.round(rimA * 256))
  }
}

function drawIntoMasked(
  tmp: CanvasRenderingContext2D,
  base: HTMLCanvasElement,
  maskCv: HTMLCanvasElement,
  cw: number,
  ch: number,
) {
  tmp.globalCompositeOperation = 'source-over'
  tmp.globalAlpha = 1
  tmp.clearRect(0, 0, cw, ch)
  tmp.drawImage(base, 0, 0, cw, ch)
  tmp.globalCompositeOperation = 'destination-in'
  tmp.imageSmoothingEnabled = true
  tmp.imageSmoothingQuality = 'low'
  tmp.drawImage(maskCv, 0, 0, cw, ch)
  tmp.globalCompositeOperation = 'source-over'
}

interface MediumProps {
  motionRef: BootSceneProps['motionRef']
  cw: number
  ch: number
  focus: string
  source: PaintingSource
}

const BleedCanvasMedium = React.memo(function BleedCanvasMedium({ motionRef, cw, ch, focus, source }: MediumProps) {
  const mainRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const mainCv = mainRef.current
    if (!mainCv) return
    const mctx = mainCv.getContext('2d')
    if (!mctx) return
    ensureFieldsAndLuts()
    mainCv.width = cw
    mainCv.height = ch

    const mk = (w: number, h: number) => {
      const c = makeCanvas(w, h)!
      return { c, ctx: c.getContext('2d')! }
    }
    if (!document.createElement('canvas').getContext('2d')) return

    const maskOutCv = mk(MW, MH)
    const maskInCv = mk(MW, MH)
    const rimCv = mk(MW, MH)
    const mOutData = maskOutCv.ctx.createImageData(MW, MH)
    const mInData = maskInCv.ctx.createImageData(MW, MH)
    const rimData = rimCv.ctx.createImageData(MW, MH)
    // RGB 固定，仅每帧写 alpha
    for (let k = 0; k < mOutData.data.length; k += 4) {
      mOutData.data[k] = 255; mOutData.data[k + 1] = 255; mOutData.data[k + 2] = 255
      mInData.data[k] = 255; mInData.data[k + 1] = 255; mInData.data[k + 2] = 255
      rimData.data[k] = 50; rimData.data[k + 1] = 29; rimData.data[k + 2] = 16
    }

    const midCv = mk(cw, ch)
    midCv.ctx.filter = 'saturate(0.52) sepia(0.24) brightness(0.86) contrast(1.04)'
    drawCover(midCv.ctx, source, cw, ch, focus)
    midCv.ctx.filter = 'none'

    const baseCv = mk(cw, ch)
    const tmpMid = mk(cw, ch)
    const tmpSharp = mk(cw, ch)
    const sharpBase = mk(cw, ch)
    drawCover(sharpBase.ctx, source, cw, ch, focus)
    let baseKey = ''

    let rafId = 0
    let cancelled = false
    let lastDraw = 0

    const draw = (now: number) => {
      if (cancelled) return
      // 介质显影以 ~30fps 更新（单次 <4ms），外层渐隐与文字由合成器/全帧率驱动
      if (now - lastDraw < 30) {
        rafId = requestAnimationFrame(draw)
        return
      }
      lastDraw = now
      const p = motionRef.current.visualP
      const time = motionRef.current.time

      const breathPush = Math.sin((time / 5.4) * Math.PI * 2) * 0.01
      const edgePos = lerp(0.04, 1.46, Math.pow(clamp01(p / 96), 1.38)) + breathPush
      const rimVis = Ie(1.5, 6, p) * (1 - Ie(1.16, 1.48, edgePos))

      const mOut = mOutData.data
      const mIn = mInData.data
      const rData = rimData.data
      const fbq = fieldQ!
      const edgeQ = Math.round(edgePos * Q_SCALE)
      const loopShift = edgeQ - LUT_SHIFT
      const drawRim = rimVis > 0.004
      const rimMul = rimVis / 256

      for (let i = 0, k = 0; i < MW * MH; i++, k += 4) {
        const idx = fbq[i] - loopShift // = (fbq[i] - edgeQ) + LUT_SHIFT
        mOut[k + 3] = outAlphaLut[idx]
        mIn[k + 3] = inAlphaLut[idx]
        if (drawRim) {
          const ra = rimBaseLut[idx] * rimMul
          rData[k + 3] = ra > 46 ? 46 : (ra | 0)
        }
      }

      maskOutCv.ctx.putImageData(mOutData, 0, 0)
      maskInCv.ctx.putImageData(mInData, 0, 0)

      const b5 = breath5(time, 5)
      const baseAlpha = lerp(0.32, 0.36, Ie(0, 95, p)) * (0.88 + 0.24 * b5)
      const blurQ = Math.round(lerp(1.6, 0.8, Ie(0, 95, p)) * 2) / 2
      const sepQ = Math.round(lerp(0.62, 0.3, Ie(8, 92, p)) * 20) / 20
      const satQ = Math.round(lerp(0.4, 0.72, Ie(8, 92, p)) * 20) / 20
      const briQ = Math.round(lerp(1.06, 1.12, Ie(0, 95, p)) * 20) / 20
      const nextKey = `${blurQ}|${sepQ}|${satQ}|${briQ}|${Math.round(baseAlpha * 200)}`

      if (baseKey !== nextKey) {
        baseKey = nextKey
        const bctx = baseCv.ctx
        bctx.globalAlpha = 1
        bctx.filter = 'none'
        bctx.fillStyle = '#261b12'
        bctx.fillRect(0, 0, cw, ch)
        bctx.globalAlpha = baseAlpha
        bctx.filter = `blur(${blurQ}px) sepia(${sepQ}) saturate(${satQ}) brightness(${briQ}) contrast(1.04)`
        drawCover(bctx, source, cw, ch, focus)
        bctx.globalAlpha = 1
        bctx.filter = 'none'
        const g = bctx.createRadialGradient(cw * 0.5, ch * 0.46, cw * 0.12, cw * 0.5, ch * 0.46, cw * 0.62)
        g.addColorStop(0, 'rgba(32,22,14,0.03)')
        g.addColorStop(0.78, 'rgba(32,22,14,0.09)')
        g.addColorStop(1, 'rgba(28,19,12,0.16)')
        bctx.fillStyle = g
        bctx.fillRect(0, 0, cw, ch)
      }

      drawIntoMasked(tmpMid.ctx, midCv.c, maskOutCv.c, cw, ch)
      drawIntoMasked(tmpSharp.ctx, sharpBase.c, maskInCv.c, cw, ch)

      mctx.globalCompositeOperation = 'source-over'
      mctx.globalAlpha = 1
      mctx.imageSmoothingEnabled = true
      mctx.imageSmoothingQuality = 'low'
      mctx.drawImage(baseCv.c, 0, 0)
      mctx.drawImage(tmpMid.c, 0, 0)
      mctx.drawImage(tmpSharp.c, 0, 0)
      if (drawRim) {
        rimCv.ctx.putImageData(rimData, 0, 0)
        mctx.drawImage(rimCv.c, 0, 0, cw, ch)
      }
      const finalClean = Ie(86, 96, p)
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
  }, [motionRef, source, cw, ch, focus])

  return <canvas ref={mainRef} className="block pointer-events-none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
})

export default function BleedBScene({ motionRef, uiTime, focus, viewBox, source, bright = false }: BootSceneProps) {
  const cw = Math.min(1200, Math.max(640, Math.round(viewBox.width * 0.65)))
  const ch = Math.max(360, Math.round(cw * (viewBox.height / viewBox.width)))
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none" data-testid="bleed-b-scene" style={{ background: '#261b12' }}>
      <div style={{ position: 'absolute', left: viewBox.left, top: viewBox.top, width: viewBox.width, height: viewBox.height }}>
        {source && <BleedCanvasMedium motionRef={motionRef} cw={cw} ch={ch} focus={focus} source={source} />}
      </div>
      <DustField time={uiTime} opacity={1} bright={bright} seedOffset={4.2} />
    </div>
  )
}

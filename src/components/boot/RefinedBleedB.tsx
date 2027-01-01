import { useEffect, useRef, useState } from 'react'
import { Ie, lerp } from './media-math'
import { DustField } from './DustField'
import { breath5 } from './BootBreathAndFields'

type BreathKind = 'dust' | 'none'
interface BalancePainting { src: string; focus: string; bright?: boolean }

export interface RefinedBleedBProps {
  p: number
  time: number
  painting: BalancePainting
  veilOpacity: number
  fieldOpacity: number
  breath: BreathKind
  viewBox?: { left: number; top: number; width: number; height: number }
}

const MW = 640
const MH = 360
// 双层超宽 smoothstep 浓度斜坡：外层淡墨显形宽坡 + 内侧原色浓色跟进宽坡（消除亮白前沿硬切感）
const BAND_OUT = 0.132
const BAND_IN = 0.152
const INNER_LAG = 0.062
const NOISE_AMT = 0.32

let fieldBaseSoft: Float32Array | null = null

function clamp01(v: number) { return Math.max(0, Math.min(1, v)) }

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

function ensureFields() {
  if (fieldBaseSoft) return
  // 同一组平衡 3 分形纸纤维格点种子，略收最高频细碎权重，让毛边呈连续水色丝缕而非碎点噪点
  const gA = valueNoiseGrid(26, 16, 90210)
  const gB = valueNoiseGrid(52, 32, 51771)
  const gC = valueNoiseGrid(130, 74, 31137)
  fieldBaseSoft = new Float32Array(MW * MH)
  for (let y = 0; y < MH; y++) {
    const v = y / MH
    for (let x = 0; x < MW; x++) {
      const u = x / MW
      const n = 0.62 * sampleSmoothGrid(gA, 26, 16, u, v) + 0.31 * sampleSmoothGrid(gB, 52, 32, u, v) + 0.07 * sampleSmoothGrid(gC, 130, 74, u, v)
      const dx = (u - 0.5) / 0.52
      const dy = (v - 0.454) / 0.46
      const rn = Math.sqrt(dx * dx + dy * dy)
      fieldBaseSoft[y * MW + x] = rn * 0.72 + (n - 0.5) * NOISE_AMT
    }
  }
}

const bitmapCache = new Map<string, HTMLImageElement | ImageBitmap>()
const loadingSrcs = new Set<string>()

function getSource(painting: BalancePainting, onReady: () => void): HTMLImageElement | ImageBitmap | null {
  const cached = bitmapCache.get(painting.src)
  if (cached) return cached
  if (loadingSrcs.has(painting.src)) return null
  loadingSrcs.add(painting.src)
  const im = new Image()
  im.onload = () => {
    if (typeof createImageBitmap === 'function') {
      createImageBitmap(im).then(bm => {
        bitmapCache.set(painting.src, bm)
        onReady()
      }).catch(() => {
        bitmapCache.set(painting.src, im)
        onReady()
      })
    } else {
      bitmapCache.set(painting.src, im)
      onReady()
    }
  }
  im.src = painting.src
  return null
}

function drawCover(ctx: CanvasRenderingContext2D, src: CanvasImageSource, w: number, h: number, sw: number, sh: number, focus: string) {
  const scale = Math.max(w / sw, h / sh)
  const m = focus.match(/([\d.]+)%\s+([\d.]+)%/)
  const fx = m ? Number(m[1]) / 100 : 0.5
  const fy = m ? Number(m[2]) / 100 : 0.5
  const sx = ((sw * scale - w) * fx) / scale
  const sy = ((sh * scale - h) * fy) / scale
  ctx.drawImage(src, sx, sy, w / scale, h / scale, 0, 0, w, h)
}

export default function RefinedBleedB({ p, time, painting, veilOpacity, fieldOpacity, breath, viewBox = { left: 0, top: 0, width: 1920, height: 1080 } }: RefinedBleedBProps) {
  const cw = Math.max(16, Math.round(1280 * (viewBox.width / 1920)))
  const ch = Math.max(16, Math.round(cw * (viewBox.height / viewBox.width)))
  const mainRef = useRef<HTMLCanvasElement>(null)
  const offRef = useRef<{
    cw: number
    ch: number
    maskOutCv: HTMLCanvasElement
    maskInCv: HTMLCanvasElement
    rimCv: HTMLCanvasElement
    tmpMidCv: HTMLCanvasElement
    tmpSharpCv: HTMLCanvasElement
    midCv: HTMLCanvasElement
    baseCv: HTMLCanvasElement
    maskOutImg: ImageData
    maskInImg: ImageData
    rimImg: ImageData
    midKey: string
    baseKey: string
  } | null>(null)
  const [, setTick] = useState(0)

  useEffect(() => {
    if (offRef.current && (offRef.current.cw !== cw || offRef.current.ch !== ch)) {
      offRef.current = null
    }
    if (!offRef.current) {
      const mk = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c }
      if (!document.createElement('canvas').getContext('2d')) return
      const maskOutCv = mk(MW, MH)
      const maskInCv = mk(MW, MH)
      const rimCv = mk(MW, MH)
      offRef.current = {
        cw,
        ch,
        maskOutCv, maskInCv, rimCv,
        tmpMidCv: mk(cw, ch),
        tmpSharpCv: mk(cw, ch),
        midCv: mk(cw, ch),
        baseCv: mk(cw, ch),
        maskOutImg: maskOutCv.getContext('2d')!.createImageData(MW, MH),
        maskInImg: maskInCv.getContext('2d')!.createImageData(MW, MH),
        rimImg: rimCv.getContext('2d')!.createImageData(MW, MH),
        midKey: '',
        baseKey: '',
      }
    }
  }, [cw, ch])

  useEffect(() => {
    const mainCv = mainRef.current
    if (!mainCv) return
    mainCv.width = cw
    mainCv.height = ch
    ensureFields()
    const src = getSource(painting, () => setTick(t => t + 1))
    if (!src || !offRef.current) return
    const o = offRef.current

    const sw = (src as ImageBitmap).width || (src as HTMLImageElement).naturalWidth
    const sh = (src as ImageBitmap).height || (src as HTMLImageElement).naturalHeight

    // 1) 双层纤维阈值推进：外圈淡墨宽坡先行，内侧浓色宽坡后跟
    const breathPush = Math.sin((time / 5.4) * Math.PI * 2) * 0.01
    const edgePos = lerp(0.04, 1.46, Math.pow(clamp01(p / 96), 1.38)) + breathPush
    const rimVis = Ie(1.5, 6, p) * (1 - Ie(1.16, 1.48, edgePos))

    const mOut = o.maskOutImg.data
    const mIn = o.maskInImg.data
    const rData = o.rimImg.data
    const fb = fieldBaseSoft!
    const halfOut = BAND_OUT * 0.5
    const halfIn = BAND_IN * 0.5
    for (let i = 0, k = 0; i < MW * MH; i++, k += 4) {
      const d = fb[i] - edgePos

      // 外层：淡墨/中间调显形（超宽 smoothstep 0→1，未洇区也平滑过渡）
      let tOut = (d + halfOut) / BAND_OUT
      tOut = tOut < 0 ? 0 : tOut > 1 ? 1 : tOut
      const wetOut = 1 - tOut * tOut * (3 - 2 * tOut)
      mOut[k] = 255; mOut[k + 1] = 255; mOut[k + 2] = 255
      mOut[k + 3] = (wetOut * 255) | 0

      // 内层：原色浓色跟进（相对外沿滞后 INNER_LAG + 更宽 smoothstep）
      const dIn = d + INNER_LAG
      let tIn = (dIn + halfIn) / BAND_IN
      tIn = tIn < 0 ? 0 : tIn > 1 ? 1 : tIn
      const wetIn = 1 - tIn * tIn * (3 - 2 * tIn)
      mIn[k] = 255; mIn[k + 1] = 255; mIn[k + 2] = 255
      mIn[k + 3] = (wetIn * 255) | 0

      // 极淡水色积线（宽而淡，不像硬贴图边）
      const e1 = d / 0.03
      const rimA = rimVis * (0.15 * Math.exp(-e1 * e1))
      rData[k] = 50
      rData[k + 1] = 29
      rData[k + 2] = 16
      rData[k + 3] = Math.min(46, (rimA * 255) | 0)
    }
    o.maskOutCv.getContext('2d')!.putImageData(o.maskOutImg, 0, 0)
    o.maskInCv.getContext('2d')!.putImageData(o.maskInImg, 0, 0)
    o.rimCv.getContext('2d')!.putImageData(o.rimImg, 0, 0)

    // 2) 中间淡墨显色层静态预渲染（每张画只算一次滤镜）
    if (o.midKey !== painting.src) {
      o.midKey = painting.src
      const mctx = o.midCv.getContext('2d')!
      mctx.globalCompositeOperation = 'source-over'
      mctx.filter = 'none'
      mctx.clearRect(0, 0, cw, ch)
      mctx.filter = 'saturate(0.52) sepia(0.24) brightness(0.86) contrast(1.04)'
      drawCover(mctx, src, cw, ch, sw, sh, painting.focus)
      mctx.filter = 'none'
    }

    // 3) 底层浅透底影缓存（加约 0.8px 柔焦与暖纸温润，保留连续浅透轮廓）
    const b5 = breath5(time, 5)
    const mediumBreath = breath === 'none' ? (0.88 + 0.24 * b5) : 1
    const baseAlpha = lerp(0.32, 0.36, Ie(0, 95, p)) * mediumBreath
    const blurQ = Math.round(lerp(1.6, 0.8, Ie(0, 95, p)) * 2) / 2
    const sepQ = Math.round(lerp(0.62, 0.3, Ie(8, 92, p)) * 20) / 20
    const satQ = Math.round(lerp(0.4, 0.72, Ie(8, 92, p)) * 20) / 20
    const briQ = Math.round(lerp(1.06, 1.12, Ie(0, 95, p)) * 20) / 20
    const baseKey = `${cw}x${ch}|${painting.src}|${blurQ}|${sepQ}|${satQ}|${briQ}|${Math.round(baseAlpha * 200)}`

    if (o.baseKey !== baseKey) {
      o.baseKey = baseKey
      const bctx = o.baseCv.getContext('2d')!
      bctx.globalAlpha = 1
      bctx.filter = 'none'
      bctx.fillStyle = '#261b12'
      bctx.fillRect(0, 0, cw, ch)
      bctx.globalAlpha = baseAlpha
      bctx.filter = `blur(${blurQ}px) sepia(${sepQ}) saturate(${satQ}) brightness(${briQ}) contrast(1.04)`
      drawCover(bctx, src, cw, ch, sw, sh, painting.focus)
      bctx.globalAlpha = 1
      bctx.filter = 'none'
      const g = bctx.createRadialGradient(cw * 0.5, ch * 0.46, cw * 0.12, cw * 0.5, ch * 0.46, cw * 0.62)
      g.addColorStop(0, 'rgba(32,22,14,0.03)')
      g.addColorStop(0.78, 'rgba(32,22,14,0.09)')
      g.addColorStop(1, 'rgba(28,19,12,0.16)')
      bctx.fillStyle = g
      bctx.fillRect(0, 0, cw, ch)
    }

    // 4) 淡墨中间调层（外圈遮罩）
    const tm = o.tmpMidCv.getContext('2d')!
    tm.globalCompositeOperation = 'source-over'
    tm.clearRect(0, 0, cw, ch)
    tm.drawImage(o.midCv, 0, 0)
    tm.globalCompositeOperation = 'destination-in'
    tm.imageSmoothingEnabled = true
    tm.imageSmoothingQuality = 'low'
    tm.drawImage(o.maskOutCv, 0, 0, cw, ch)
    tm.globalCompositeOperation = 'source-over'

    // 5) 原色清晰层（内圈遮罩，慢于淡墨层跟进）
    const ts = o.tmpSharpCv.getContext('2d')!
    ts.globalCompositeOperation = 'source-over'
    ts.clearRect(0, 0, cw, ch)
    drawCover(ts, src, cw, ch, sw, sh, painting.focus)
    ts.globalCompositeOperation = 'destination-in'
    ts.imageSmoothingEnabled = true
    ts.imageSmoothingQuality = 'low'
    ts.drawImage(o.maskInCv, 0, 0, cw, ch)
    ts.globalCompositeOperation = 'source-over'

    // 6) 主画布单画布合成：浅透底影 → 淡墨中间调 → 原色浓彩 → 极淡水痕 → 末段洁净
    const mctx = mainCv.getContext('2d')
    if (!mctx) return
    mctx.globalCompositeOperation = 'source-over'
    mctx.imageSmoothingEnabled = true
    mctx.imageSmoothingQuality = 'low'
    mctx.drawImage(o.baseCv, 0, 0)
    mctx.drawImage(o.tmpMidCv, 0, 0)
    mctx.drawImage(o.tmpSharpCv, 0, 0)
    mctx.drawImage(o.rimCv, 0, 0, cw, ch)
    const finalClean = Ie(86, 96, p)
    if (finalClean > 0.001) {
      mctx.globalAlpha = finalClean
      drawCover(mctx, src, cw, ch, sw, sh, painting.focus)
      mctx.globalAlpha = 1
    }
  })

  const b5 = breath5(time, 5)
  return (
    <>
      <div className="absolute inset-0 overflow-hidden pointer-events-none" style={{ opacity: veilOpacity, zIndex: 2, background: '#261b12' }}>
        <canvas
          ref={mainRef}
          width={cw}
          height={ch}
          data-breath={breath}
          style={{ position: 'absolute', left: viewBox.left, top: viewBox.top, width: viewBox.width, height: viewBox.height, display: 'block' }}
        />
      </div>

      <DustField time={time} opacity={fieldOpacity * (breath === 'none' ? (0.66 + 0.34 * b5) : 1)} bright={painting.bright} seedOffset={4.2} />
    </>
  )
}

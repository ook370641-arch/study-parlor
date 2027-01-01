import { Ie, quint, lerp } from './media-math'
import { DustField } from './DustField'
import { breath5 } from './BootBreathAndFields'

const STAGE_THRESHOLDS = [0, 2, 15, 50, 75, 95]
type BreathKind = 'dust' | 'none'
interface BalancePainting { src: string; focus: string; bright?: boolean; bokehPalette: string[] }

interface Props {
  p: number
  time: number
  painting: BalancePainting
  veilOpacity: number
  fieldOpacity: number
  breath: BreathKind
}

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

function hexA(hex: string, a: number): string {
  const h = hex.replace('#', '')
  const r = parseInt(h.slice(0, 2), 16)
  const g = parseInt(h.slice(2, 4), 16)
  const b = parseInt(h.slice(4, 6), 16)
  return `rgba(${r},${g},${b},${a})`
}

const DEFAULT_IMG_BOX = { left: 0, top: 0, width: 1920, height: 1080 }

export default function RefinedBokehC({ p, time, painting, veilOpacity, fieldOpacity, breath, imgBox = DEFAULT_IMG_BOX }: Props & { imgBox?: { left: number; top: number; width: number; height: number } }) {
  const stageIdx = (() => {
    let idx = 0
    STAGE_THRESHOLDS.forEach((t, i) => { if (p >= t) idx = i })
    return idx
  })()
  const sinceStage = p - STAGE_THRESHOLDS[stageIdx]
  const focusSettle = Math.exp(-sinceStage / 5.5) * 0.055 * (p > 2 ? 1 : 0.3)

  const baseR = lerp(115, 1780, quint(2, 96, p))
  const focusR = baseR * (1 - focusSettle)

  const stopsCount = 16
  const cleanStops = Array.from({ length: stopsCount + 1 }, (_, k) => {
    const frac = k / stopsCount
    const rFrac = 0.32 + 0.68 * frac
    const a = 1 - Ie(0, 1, frac)
    return `rgba(0,0,0,${a.toFixed(4)}) ${(rFrac * 100).toFixed(2)}%`
  })
  const dofMask = `radial-gradient(circle ${(focusR * 1.04).toFixed(1)}px at 50% 45.4%, rgba(0,0,0,1) 0%, rgba(0,0,0,1) 32%, ${cleanStops.join(', ')}, rgba(0,0,0,0) 100%)`

  // 未合焦薄雾暖调（略降饱和偏暖灰），焦内原色不变，随超宽 smoothstep 焦平面自然润恢复
  const bokehBlur = lerp(36, 8, Ie(8, 94, p))
  const bokehBrightness = lerp(0.82, 0.97, Ie(10, 96, p))
  const bokehContrast = lerp(1.06, 1.03, Ie(10, 96, p))
  const bokehSat = lerp(0.86, 1.12, Ie(10, 96, p))
  const bokehSepia = lerp(0.3, 0.02, Ie(10, 96, p))
  const finalClean = Ie(92, 99, p)
  const b5 = breath5(time, 5)

  return (
    <>
      <div className="absolute inset-0 overflow-hidden pointer-events-none" style={{ opacity: veilOpacity, zIndex: 2, background: '#1a1410' }}>
        <img
          src={painting.src}
          alt=""
          className="object-cover"
          style={{
            position: 'absolute', ...imgBox, objectPosition: painting.focus,
            filter: `blur(${bokehBlur.toFixed(2)}px) brightness(${bokehBrightness.toFixed(3)}) contrast(${bokehContrast.toFixed(3)}) saturate(${bokehSat.toFixed(3)}) sepia(${bokehSepia.toFixed(3)})`,
            transform: 'scale(1.06)',
          }}
        />

        {breath === 'none' && (
          <div
            className="absolute inset-0"
            style={{
              background: 'radial-gradient(ellipse 1100px 740px at 50% 45%, rgba(24,16,10,0.24) 0%, rgba(24,16,10,0.12) 55%, rgba(24,16,10,0.26) 100%)',
              opacity: 0.5 + 0.5 * (1 - b5),
            }}
          />
        )}

        <div className="absolute inset-0" style={{ WebkitMaskImage: dofMask, maskImage: dofMask }}>
          <img
            src={painting.src}
            alt=""
            className="object-cover"
            style={{ position: "absolute", ...imgBox, objectPosition: painting.focus }}
          />
        </div>

        {/* 圆形柔斑散景：取自画作色板、偏暖低饱和、alpha 0.04–0.085、边缘径向羽化 */}
        {BOKEH_SPOTS.map((s, i) => {
          const dx = Math.sin(time * 0.3 + s.ph) * 10
          const dy = Math.cos(time * 0.26 + s.ph * 1.3) * 9
          const x = s.x + dx
          const y = s.y + dy
          const dist = Math.hypot(x - 960, y - 490)
          const fadeByFocus = 1 - Ie(focusR - 180, focusR + 60, dist)
          const op = 0.04 + ((i * 7) % 6) * 0.008 // 0.04..0.08
          const alpha = op * fadeByFocus
          if (alpha <= 0.002) return null
          const rawCol = painting.bokehPalette[s.ci % painting.bokehPalette.length]
          const warmOverlay = 'rgba(218,172,112,0.22)'
          return (
            <div
              key={`bk-${i}`}
              style={{
                position: 'absolute',
                left: x - s.r,
                top: y - s.r,
                width: s.r * 2,
                height: s.r * 2,
                borderRadius: '50%',
                opacity: alpha,
                filter: 'blur(5px)',
                background: `radial-gradient(circle, ${rawCol} 0%, ${rawCol} 56%, ${hexA(rawCol, 0.72)} 74%, ${hexA(rawCol, 0.22)} 88%, ${hexA(rawCol, 0)} 100%)`,
                boxShadow: `inset 0 0 0 999px ${warmOverlay}`,
              }}
            />
          )
        })}

        <div
          className="absolute inset-0"
          style={{
            background: 'radial-gradient(ellipse 90% 86% at 50% 45.4%, rgba(22,15,10,0) 38%, rgba(22,15,10,0.46) 100%)',
            opacity: (1 - Ie(30, 96, p)) * 0.65,
          }}
        />

        {finalClean > 0 && (
          <img src={painting.src} alt="" className="object-cover" style={{ position: "absolute", ...imgBox, objectPosition: painting.focus, opacity: finalClean }} />
        )}
      </div>

      <FocusTicks p={p} opacity={fieldOpacity} />
      <DustField time={time} opacity={fieldOpacity * (breath === 'none' ? (0.66 + 0.34 * b5) : 1)} bright={painting.bright} seedOffset={3.3} />
    </>
  )
}

function FocusTicks({ p, opacity }: { p: number; opacity: number }) {
  const vis = Ie(6, 18, p) * (1 - Ie(46, 72, p)) * opacity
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

function lastStage(p: number): number {
  let t = 0
  STAGE_THRESHOLDS.forEach(v => { if (p >= v) t = v })
  return t
}

import React, { useId } from 'react'
import { Ie, lerp } from './media-utils'

export const CORE = { x: 960, y: 486 }

export const NEURAL_NODES = [
  { x: 30, y: 35 }, { x: 70, y: 30 }, { x: 75, y: 55 },
  { x: 65, y: 70 }, { x: 35, y: 65 }, { x: 25, y: 50 },
  { x: 50, y: 25 }, { x: 80, y: 42 }, { x: 55, y: 75 },
  { x: 40, y: 78 }, { x: 20, y: 40 }, { x: 72, y: 65 },
]

export const NEURAL_CONNECTIONS: [number, number][] = [
  [0, 5], [5, 1], [1, 2], [2, 3], [3, 4], [4, 0],
  [5, 7], [7, 8], [8, 4], [0, 6], [6, 1], [2, 7], [3, 8],
]

export const INK_BLOBS = [
  { w: 100, h: 70, dx: 4, dy: -4, rotate: 25, blur: 5, threshold: 35 },
  { w: 80, h: 60, dx: -8, dy: 4, rotate: -30, blur: 6, threshold: 42 },
  { w: 70, h: 80, dx: -2, dy: -8, rotate: 10, blur: 7, threshold: 50 },
  { w: 90, h: 50, dx: 8, dy: 8, rotate: -15, blur: 5, threshold: 58 },
  { w: 60, h: 90, dx: -6, dy: 0, rotate: 40, blur: 8, threshold: 65 },
]

export const RINGS = [
  { size: 60, threshold: 10 },
  { size: 110, threshold: 20 },
  { size: 160, threshold: 30 },
  { size: 220, threshold: 40 },
]

const DUST_MOTES = (() => {
  let seed = 4219
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 }
  const pts: { x: number; y: number; r: number; phase: number }[] = []
  for (let i = 0; i < 28; i++) {
    const a = rand() * Math.PI * 2
    const rr = 0.28 + rand() * 0.72
    pts.push({
      x: CORE.x + Math.cos(a) * 700 * rr,
      y: CORE.y + Math.sin(a) * 395 * rr,
      r: 1.1 + rand() * 1.3,
      phase: rand(),
    })
  }
  const links: [number, number][] = []
  const seen = new Set<string>()
  for (let i = 0; i < pts.length; i++) {
    let best = -1, bd = Infinity
    for (let j = 0; j < pts.length; j++) {
      if (i === j) continue
      const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y)
      if (d < bd) { bd = d; best = j }
    }
    if (best >= 0 && bd < 235) {
      const key = i < best ? `${i}-${best}` : `${best}-${i}`
      if (!seen.has(key)) { seen.add(key); links.push(i < best ? [i, best] : [best, i]) }
    }
  }
  return { pts, links }
})()

interface StarMapProps {
  p: number
  opacity?: number
  bright?: boolean
  coreScale?: number
}

export const StarMap = React.memo(function StarMap({
  p,
  opacity = 1,
  bright = false,
  coreScale = 0,
}: StarMapProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  if (opacity <= 0.001) return null

  const nodes = NEURAL_NODES.map(n => ({ x: (n.x / 100) * 1920, y: (n.y / 100) * 1080 }))
  const coreGrow = 20 + Math.min(1, p / 15) * 40
  const dropScale = coreScale * (coreGrow / 60)
  const bgWarmth = p > 10 ? Math.min(0.3, ((p - 10) / 40) * 0.3) : 0
  const lineBaseAlpha = bright ? 0.76 : 0.64

  return (
    <div className="absolute inset-0 pointer-events-none" style={{ opacity, zIndex: 20 }}>
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(ellipse 1100px 760px at ${CORE.x}px ${CORE.y}px, rgba(34,20,11,${bright ? '0.03' : (0.08 + bgWarmth * 0.12).toFixed(3)}) 0%, rgba(34,20,11,${bright ? '0.015' : (0.04 + bgWarmth * 0.06).toFixed(3)}) 52%, transparent 78%)`,
        }}
      />

      <svg width={1920} height={1080} viewBox="0 0 1920 1080" className="absolute inset-0 overflow-visible">
        <defs>
          <radialGradient id={`core-glow-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f5be88" stopOpacity={bright ? 0.26 : 0.5} />
            <stop offset="22%" stopColor="#e0824f" stopOpacity={bright ? 0.14 : 0.26} />
            <stop offset="55%" stopColor="#c46232" stopOpacity={bright ? 0.05 : 0.09} />
            <stop offset="100%" stopColor="#d97757" stopOpacity={0} />
          </radialGradient>
          <radialGradient id={`core-drop-${uid}`} cx="40%" cy="35%" r="60%">
            <stop offset="0%" stopColor="#d89a62" stopOpacity={0.78} />
            <stop offset="42%" stopColor="#8a4f2b" stopOpacity={0.52} />
            <stop offset="78%" stopColor="#4a2814" stopOpacity={0.2} />
            <stop offset="100%" stopColor="#3a2212" stopOpacity={0} />
          </radialGradient>
          <radialGradient id={`blob-g-${uid}`} cx="38%" cy="34%" r="62%">
            <stop offset="0%" stopColor="#9c5630" stopOpacity={0.3} />
            <stop offset="50%" stopColor="#6b3a1f" stopOpacity={0.13} />
            <stop offset="100%" stopColor="#3a2212" stopOpacity={0} />
          </radialGradient>
          <radialGradient id={`node-halo-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f0a868" stopOpacity={0.5} />
            <stop offset="45%" stopColor="#d97757" stopOpacity={0.18} />
            <stop offset="100%" stopColor="#d97757" stopOpacity={0} />
          </radialGradient>
          {NEURAL_CONNECTIONS.map((conn, i) => {
            const n1 = nodes[conn[0]]
            const n2 = nodes[conn[1]]
            return (
              <linearGradient
                key={`lg-${i}`}
                id={`lg-${uid}-${i}`}
                gradientUnits="userSpaceOnUse"
                x1={n1.x}
                y1={n1.y}
                x2={n2.x}
                y2={n2.y}
              >
                <stop offset="0%" stopColor="#e0935c" stopOpacity={0} />
                <stop offset="20%" stopColor="#f1d4a6" stopOpacity={0.95} />
                <stop offset="80%" stopColor="#f1d4a6" stopOpacity={0.95} />
                <stop offset="100%" stopColor="#e0935c" stopOpacity={0} />
              </linearGradient>
            )
          })}
        </defs>

        {INK_BLOBS.map((b, i) => {
          const bp = b.threshold < p ? Math.min(1, (p - b.threshold) / 20) : 0
          if (bp <= 0) return null
          const cx = CORE.x + b.dx * 4.5
          const cy = CORE.y + b.dy * 4.5
          // 直接用多层半透明椭圆替代 SVG feGaussianBlur（避免每帧重跑高斯滤镜位图）
          return (
            <g key={`blob-${i}`} opacity={bp * 0.22}>
              <ellipse cx={cx} cy={cy} rx={b.w * 2.3} ry={b.h * 2.3} transform={`rotate(${b.rotate} ${cx} ${cy})`} fill={`url(#blob-g-${uid})`} />
              <ellipse cx={cx} cy={cy} rx={b.w * 1.6} ry={b.h * 1.6} transform={`rotate(${b.rotate} ${cx} ${cy})`} fill={`url(#blob-g-${uid})`} opacity={0.8} />
            </g>
          )
        })}

        {RINGS.map((r, i) => {
          const rp = p > r.threshold ? Math.min(1, (p - r.threshold) / 30) : 0
          if (rp <= 0) return null
          return (
            <circle
              key={`ring-${i}`}
              cx={CORE.x}
              cy={CORE.y}
              r={r.size * 1.7 * rp}
              fill="none"
              stroke="rgba(190,118,68,0.38)"
              strokeWidth={1.3}
              opacity={rp * 0.6}
            />
          )
        })}

        <g opacity={lerp(0.3, 0.5, Ie(4, 24, p))}>
          {[0, 1, 2, 3].map(i => (
            <circle
              key={`rip-${i}`}
              className="spbv-ripple-breathe"
              cx={CORE.x}
              cy={CORE.y}
              r={265}
              fill="none"
              stroke="rgba(240,204,152,0.6)"
              strokeWidth={0.95}
              style={{ animationDelay: `${-i * 1.2}s` }}
            />
          ))}
        </g>

        {/* 密折线星图大网：原版 13 条主拓扑折线 + 次级连边，随进度逐条显影 */}
        {NEURAL_CONNECTIONS.map((conn, i) => {
          const t0 = 10 + i * 2.4
          const draw = Ie(t0, t0 + 17, p)
          if (draw <= 0.005) return null
          const n1 = nodes[conn[0]]
          const n2 = nodes[conn[1]]
          const mx = (n1.x + n2.x) / 2
          const my = (n1.y + n2.y) / 2
          const dx = n2.x - n1.x
          const dy = n2.y - n1.y
          const cx = mx - dy * 0.06
          const cy = my + dx * 0.06
          const d = `M ${n1.x.toFixed(1)} ${n1.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${n2.x.toFixed(1)} ${n2.y.toFixed(1)}`
          const alpha = lineBaseAlpha * Math.min(1, Ie(t0, t0 + 8, p) + 0.35)
          return (
            <g key={`edge-${i}`} opacity={alpha}>
              <path d={d} fill="none" stroke="#e0824f" strokeWidth={4.2} strokeLinecap="round" pathLength={100} strokeDasharray={100} strokeDashoffset={100 * (1 - draw)} opacity={0.16} className="spbv-line-grow" />
              <path d={d} fill="none" stroke={`url(#lg-${uid}-${i})`} strokeWidth={1.65} strokeLinecap="round" pathLength={100} strokeDasharray={100} strokeDashoffset={100 * (1 - draw)} className="spbv-line-grow" />
            </g>
          )
        })}

        {/* coreScale=0（A 案）：不画旧橙球，仅保留暖琥珀环境光晕 */}
        {coreScale < 0.5 && (
          <circle className="spbv-core-breathe" cx={CORE.x} cy={CORE.y} r={460} fill={`url(#core-glow-${uid})`} opacity={0.72} />
        )}

        <g transform={`translate(${CORE.x} ${CORE.y}) scale(${dropScale.toFixed(4)})`}>
          <circle className="spbv-core-breathe" cx={0} cy={0} r={195} fill={`url(#core-glow-${uid})`} />
          <circle cx={0} cy={0} r={50} fill={`url(#core-drop-${uid})`} />
          <circle cx={0} cy={0} r={12} fill="none" stroke="rgba(248,196,138,0.44)" strokeWidth={1} />
          <circle cx={0} cy={0} r={3.2} fill="#fbe3ba" opacity={0.95} />
        </g>

        {DUST_MOTES.links.map(([ia, ib], k) => {
          const pa = DUST_MOTES.pts[ia]
          const pb = DUST_MOTES.pts[ib]
          const t0 = 8 + ((k * 7) % 13) * 1.4
          const a = (0.3 + 0.7 * Ie(t0, t0 + 14, p)) * 0.22
          if (a <= 0.01) return null
          return (
            <line
              key={`dust-l-${k}`}
              x1={pa.x}
              y1={pa.y}
              x2={pb.x}
              y2={pb.y}
              stroke="#e8c290"
              strokeWidth={0.8}
              opacity={a}
              strokeLinecap="round"
            />
          )
        })}
        {DUST_MOTES.pts.map((m, k) => {
          const t0 = 4 + m.phase * 24
          const a = (0.34 + 0.66 * Ie(t0, t0 + 12, p)) * 0.62
          if (a <= 0.01) return null
          return (
            <circle
              key={`dust-${k}`}
              cx={m.x}
              cy={m.y}
              r={m.r}
              fill={k % 3 === 0 ? '#f2a36f' : '#f3dcb4'}
              opacity={a}
            />
          )
        })}

        {nodes.map((n, i) => {
          const t0 = 10 + (i / NEURAL_NODES.length) * 28
          const vis = p > t0 ? Ie(t0, t0 + 16, p) : 0
          if (vis <= 0.01) return null
          const dotR = 2.1 + (i % 3) * 0.95
          return (
            <g key={`node-${i}`} transform={`translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`} opacity={vis}>
              <circle cx={0} cy={0} r={dotR * 6.5} fill={`url(#node-halo-${uid})`} opacity={0.85} />
              <circle cx={0} cy={0} r={dotR * 2.7} fill="none" stroke="rgba(232,170,110,0.85)" strokeOpacity={0.42} strokeWidth={0.95} />
              <circle cx={0} cy={0} r={dotR} fill="#f7e8cf" />
            </g>
          )
        })}
      </svg>
    </div>
  )
})

export const DustField = React.memo(function DustField({
  time,
  opacity = 1,
  bright = false,
  seedOffset = 0,
}: {
  time: number
  opacity?: number
  bright?: boolean
  seedOffset?: number
}) {
  if (opacity <= 0.002) return null
  const base = [[676, 356], [1218, 342], [804, 678], [1180, 646], [560, 540], [1396, 512]]
  const pos = base.map(([x, y], i) => ({
    x: x + Math.sin(time * 0.42 + i * 1.7 + seedOffset) * 6,
    y: y + Math.cos(time * 0.36 + i * 1.3 + seedOffset) * 5,
  }))
  const links: [number, number][] = [[0, 1], [0, 4], [1, 3], [2, 4]]
  const col = bright ? '132,74,38' : '220,170,120'
  return (
    <svg width={1920} height={1080} viewBox="0 0 1920 1080" className="absolute inset-0 pointer-events-none" style={{ zIndex: 21, opacity }}>
      {links.map(([a, b], i) => {
        const al = 0.065 + 0.045 * (0.5 + 0.5 * Math.sin((time / (5.6 + i * 0.4)) * Math.PI * 2 + i * 1.9))
        return <line key={`dl-${i}`} x1={pos[a].x} y1={pos[a].y} x2={pos[b].x} y2={pos[b].y} stroke={`rgba(${col},${al.toFixed(3)})`} strokeWidth={0.85} strokeLinecap="round" />
      })}
      {pos.map((p, i) => {
        const al = 0.09 + 0.06 * (0.5 + 0.5 * Math.sin((time / 5.2) * Math.PI * 2 + i * 1.4))
        return (
          <g key={`dn-${i}`} opacity={al}>
            <circle cx={p.x} cy={p.y} r={5.5} fill={`rgba(${col},0.16)`} />
            <circle cx={p.x} cy={p.y} r={1.75} fill={`rgba(${col},1)`} />
          </g>
        )
      })}
    </svg>
  )
})

export const DustBreath = React.memo(function DustBreath({
  opacity = 1,
  cx = 960,
  cy = 486,
}: {
  opacity?: number
  cx?: number
  cy?: number
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  if (opacity <= 0.002) return null
  return (
    <div
      data-testid="breath-dust"
      className="absolute pointer-events-none spbv-dust-breathe"
      style={{ left: cx, top: cy, width: 0, height: 0, opacity, zIndex: 28 }}
    >
      <svg width={48} height={48} viewBox="-24 -24 48 48" style={{ position: 'absolute', left: -24, top: -24, overflow: 'visible' }}>
        <defs>
          <radialGradient id={`dg-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f6d8ab" stopOpacity={0.18} />
            <stop offset="34%" stopColor="#ecc089" stopOpacity={0.1} />
            <stop offset="68%" stopColor="#e0a868" stopOpacity={0.03} />
            <stop offset="100%" stopColor="#e0a868" stopOpacity={0} />
          </radialGradient>
        </defs>
        <circle cx={0} cy={0} r={10} fill={`url(#dg-${uid})`} />
        <circle cx={0} cy={0} r={1.6} fill="#f2d2a8" opacity={0.85} />
      </svg>
    </div>
  )
})

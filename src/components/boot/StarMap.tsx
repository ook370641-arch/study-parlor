import React from 'react'
import { Ie, lerp } from './media-math'

export const CORE = { x: 960, y: 486 }

// 原版 LoadingScreen.tsx 的 12 个神经节点（百分比）
export const NEURAL_NODES = [
  { x: 30, y: 35 }, { x: 70, y: 30 }, { x: 75, y: 55 },
  { x: 65, y: 70 }, { x: 35, y: 65 }, { x: 25, y: 50 },
  { x: 50, y: 25 }, { x: 80, y: 42 }, { x: 55, y: 75 },
  { x: 40, y: 78 }, { x: 20, y: 40 }, { x: 72, y: 65 },
]

// 原版 13 条连接关系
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


interface StarMapProps {
  p: number
  opacity?: number
  nodePositions?: { x: number; y: number }[]
  nodeColors?: (string | null)[]
  bright?: boolean
  uid?: string
  coreScale?: number
  hideNodeDots?: boolean
  lineOpacityScale?: number
}

export function StarMap({
  p,
  opacity = 1,
  nodePositions,
  nodeColors,
  bright = false,
  uid = 'sm',
  coreScale = 1,
  hideNodeDots = false,
  lineOpacityScale = 1,
}: StarMapProps) {
  if (opacity <= 0.001) return null

  const nodes = nodePositions ?? NEURAL_NODES.map(n => ({ x: (n.x / 100) * 1920, y: (n.y / 100) * 1080 }))
  const coreGrow = 20 + Math.min(1, p / 15) * 40
  const dropScale = coreScale * (coreGrow / 60)
  const bgWarmth = p > 10 ? Math.min(0.3, ((p - 10) / 40) * 0.3) : 0
  const lineBaseAlpha = (bright ? 0.76 : 0.64) * lineOpacityScale

  // 微尘星点层（确定性散布，围绕主星图形成细密星云尘埃质感，不抢主节点）
  const DUST_MOTES = React.useMemo(() => {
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
    // 每颗微尘连向最近一颗近邻（仅短连线，避免蜘蛛网）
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
  }, [])

  return (
    <div className="absolute inset-0 pointer-events-none" style={{ opacity, zIndex: 20 }}>
      {/* 极轻暖墨氛围（不做可见深色圆斑，亮画上靠线条自身柔暗影保持清晰） */}
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(ellipse 1100px 760px at ${CORE.x}px ${CORE.y}px, rgba(34,20,11,${bright ? '0.03' : (0.08 + bgWarmth * 0.12).toFixed(3)}) 0%, rgba(34,20,11,${bright ? '0.015' : (0.04 + bgWarmth * 0.06).toFixed(3)}) 52%, transparent 78%)`,
        }}
      />

      <svg
        width={1920}
        height={1080}
        viewBox="0 0 1920 1080"
        className="absolute inset-0 overflow-visible"
        style={{ filter: bright ? 'drop-shadow(0 1px 3px rgba(10,6,3,0.8)) drop-shadow(0 0 8px rgba(10,6,3,0.35))' : 'drop-shadow(0 1px 5px rgba(12,7,4,0.45))' }}
      >
        <defs>
          <radialGradient id={`core-glow-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f5be88" stopOpacity={bright ? 0.26 : 0.5} />
            <stop offset="22%" stopColor="#e0824f" stopOpacity={bright ? 0.14 : 0.26} />
            <stop offset="55%" stopColor="#c46232" stopOpacity={bright ? 0.05 : 0.09} />
            <stop offset="100%" stopColor="#d97757" stopOpacity={0} />
          </radialGradient>
          <radialGradient id={`core-drop-${uid}`} cx="40%" cy="35%" r="60%">
            {bright ? (
              <>
                <stop offset="0%" stopColor="#5c341c" stopOpacity={0.72} />
                <stop offset="45%" stopColor="#2e1a0e" stopOpacity={0.55} />
                <stop offset="80%" stopColor="#1e1108" stopOpacity={0.18} />
                <stop offset="100%" stopColor="#1a1008" stopOpacity={0} />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor="#d89a62" stopOpacity={0.78} />
                <stop offset="42%" stopColor="#8a4f2b" stopOpacity={0.52} />
                <stop offset="78%" stopColor="#4a2814" stopOpacity={0.2} />
                <stop offset="100%" stopColor="#3a2212" stopOpacity={0} />
              </>
            )}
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
          <filter id={`blur-blob-${uid}`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="26" />
          </filter>
          <filter id={`blur-line-${uid}`} x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" />
          </filter>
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

        {/* 原版 5 个混沌墨晕 blob */}
        {INK_BLOBS.map((b, i) => {
          const bp = b.threshold < p ? Math.min(1, (p - b.threshold) / 20) : 0
          if (bp <= 0) return null
          const cx = CORE.x + b.dx * 4.5
          const cy = CORE.y + b.dy * 4.5
          return (
            <ellipse
              key={`blob-${i}`}
              cx={cx}
              cy={cy}
              rx={b.w * 2.3}
              ry={b.h * 2.3}
              transform={`rotate(${b.rotate} ${cx} ${cy})`}
              fill={`url(#blob-g-${uid})`}
              filter={`url(#blur-blob-${uid})`}
              opacity={bp * (bright ? 0.28 : 1.1)}
            />
          )
        })}

        {/* 原版 4 个涟漪圈 */}
        {RINGS.map((r, i) => {
          const rp = p > r.threshold ? Math.min(1, (p - r.threshold) / 30) : 0
          if (rp <= 0) return null
          const rad = r.size * 1.7 * rp
          return (
            <circle
              key={`ring-${i}`}
              cx={CORE.x}
              cy={CORE.y}
              r={rad}
              fill="none"
              stroke="rgba(190,118,68,0.38)"
              strokeWidth={1.3}
              opacity={rp * 0.6}
            />
          )
        })}

        {/* 慢呼吸涟漪圈：p≈0 保留柔和可见的暖色涟漪底光（不变拓扑，仅避免开场全暗） */}
        <g opacity={lerp(0.3, 0.5, Ie(4, 24, p))}>
          {[0, 1, 2, 3].map(i => (
            <circle
              key={`rip-${i}`}
              className="ripple-breathe-anim"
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

        {/* 神经曲线连接（随进度逐条生长，原版 13 条拓扑） */}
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
              <path
                d={d}
                fill="none"
                stroke="#e0824f"
                strokeWidth={4.2}
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray={100}
                strokeDashoffset={100 * (1 - draw)}
                opacity={0.2}
                filter={`url(#blur-line-${uid})`}
              />
              <path
                d={d}
                fill="none"
                stroke={`url(#lg-${uid}-${i})`}
                strokeWidth={1.65}
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray={100}
                strokeDashoffset={100 * (1 - draw)}
              />
            </g>
          )
        })}

        {/* coreScale=0（A 案）时不画墨核圆球，但保留不缩放的暖琥珀环境光晕，开场即有温度 */}
        {coreScale < 0.5 && (
          <circle className="core-breathe-anim" cx={CORE.x} cy={CORE.y} r={460} fill={`url(#core-glow-${uid})`} opacity={0.72} />
        )}

        {/* 呼吸墨核 */}
        <g transform={`translate(${CORE.x} ${CORE.y}) scale(${dropScale.toFixed(4)})`}>
          <circle className="core-breathe-anim" cx={0} cy={0} r={195} fill={`url(#core-glow-${uid})`} />
          <circle cx={0} cy={0} r={50} fill={`url(#core-drop-${uid})`} />
          <circle cx={0} cy={0} r={12} fill="none" stroke="rgba(248,196,138,0.44)" strokeWidth={1} />
          <circle cx={0} cy={0} r={3.2} fill="#fbe3ba" opacity={0.95} />
        </g>

        {/* 微尘星点与短丝连线（p=0 起即有柔和星尘星云底，随进度增亮） */}
        {DUST_MOTES.links.map(([ia, ib], k) => {
          const pa = DUST_MOTES.pts[ia]
          const pb = DUST_MOTES.pts[ib]
          const t0 = 8 + ((k * 7) % 13) * 1.4
          const a = (0.3 + 0.7 * Ie(t0, t0 + 14, p)) * (bright ? 0.3 : 0.22)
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

        {/* 微尘节点 */}
        {!hideNodeDots && nodes.map((n, i) => {
          const t0 = 10 + (i / NEURAL_NODES.length) * 28
          const vis = p > t0 ? Ie(t0, t0 + 16, p) : 0
          if (vis <= 0.01) return null
          const tint = nodeColors?.[i]
          const dotR = (2.1 + (i % 3) * 0.95) * (tint ? 1.2 : 1)
          const col = tint ?? '#f7e8cf'
          return (
            <g key={`node-${i}`} transform={`translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`} opacity={vis}>
              <circle cx={0} cy={0} r={dotR * (tint ? 9 : 6.5)} fill={`url(#node-halo-${uid})`} opacity={tint ? 1 : 0.85} />
              <circle cx={0} cy={0} r={dotR * 2.7} fill="none" stroke={tint ?? 'rgba(232,170,110,0.85)'} strokeOpacity={tint ? 0.8 : 0.42} strokeWidth={0.95} />
              <circle cx={0} cy={0} r={dotR} fill={col} />
            </g>
          )
        })}
      </svg>
    </div>
  )
}


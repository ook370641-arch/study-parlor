export function DustField({
  time,
  opacity = 1,
  bright = false,
  seedOffset = 0,
  positions,
}: {
  time: number
  opacity?: number
  bright?: boolean
  seedOffset?: number
  positions?: [number, number][]
}) {
  if (opacity <= 0.002) return null
  const base = positions || [[676, 356], [1218, 342], [804, 678], [1180, 646], [560, 540], [1396, 512]]
  const pos = base.map(([x, y], i) => ({
    x: x + Math.sin(time * 0.42 + i * 1.7 + seedOffset) * 6,
    y: y + Math.cos(time * 0.36 + i * 1.3 + seedOffset) * 5,
  }))
  const links: [number, number][] = [[0, 1], [0, 4], [1, 3], [2, 4]]
  const col = bright ? '132,74,38' : '220,170,120'
  return (
    <svg width={1920} height={1080} viewBox="0 0 1920 1080" className="absolute inset-0 pointer-events-none" style={{ zIndex: 21, opacity }}>
      {links.map(([a, b], i) => {
        if (a >= pos.length || b >= pos.length) return null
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
}

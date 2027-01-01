import { useId } from 'react'
import { clamp } from './media-math'
import { formatBootStageLabel } from '@/lib/boot-stage-label'

export function breath5(time: number, period = 5): number {
  return 0.5 + 0.5 * Math.sin((time / period) * Math.PI * 2 - Math.PI / 2)
}

/**
 * 微光呼吸尘（原型 BreathFeature kind="dust"）：3.2px 暖米金核心 + r≤10px 柔晕，
 * 5s 正弦明度起伏，无圈无描边不缩放。
 */
export function DustBreath({
  time,
  opacity = 1,
  cx = 960,
  cy = 486,
}: {
  time: number
  opacity?: number
  cx?: number
  cy?: number
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  if (opacity <= 0.002) return null
  const b = breath5(time, 5.0)
  const coreAlpha = 0.55 + 0.37 * b // 0.55 ↔ 0.92
  const haloAlpha = 0.10 + 0.12 * b // 0.10 ↔ 0.22
  return (
    <div
      data-testid="breath-dust"
      data-core-alpha={coreAlpha.toFixed(3)}
      data-halo-alpha={haloAlpha.toFixed(3)}
      className="absolute pointer-events-none"
      style={{ left: cx, top: cy, width: 0, height: 0, opacity, zIndex: 28 }}
    >
      <svg width={48} height={48} viewBox="-24 -24 48 48" style={{ position: 'absolute', left: -24, top: -24, overflow: 'visible' }}>
        <defs>
          <radialGradient id={`dg-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f6d8ab" stopOpacity={haloAlpha.toFixed(3)} />
            <stop offset="34%" stopColor="#ecc089" stopOpacity={(haloAlpha * 0.55).toFixed(3)} />
            <stop offset="68%" stopColor="#e0a868" stopOpacity={(haloAlpha * 0.16).toFixed(3)} />
            <stop offset="100%" stopColor="#e0a868" stopOpacity={0} />
          </radialGradient>
        </defs>
        <circle cx={0} cy={0} r={10} fill={`url(#dg-${uid})`} />
        <circle cx={0} cy={0} r={1.6} fill="#f2d2a8" opacity={coreAlpha.toFixed(3)} />
      </svg>
    </div>
  )
}

const SANS_STACK = '"Source Han Sans SC", "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif'

/**
 * 原型 BalanceDNA BottomFields 视觉样式（暖橙阶段字、EMERGING 默认明度微呼吸、3px 进度条），
 * 阶段文字用真实 boot 的 stage 字符串，进度用真实 p。
 */
export function BootBottomFields({
  p,
  stage,
  opacity = 1,
  bright = false,
  wordBreath,
  time = 0,
}: {
  p: number
  stage: string
  opacity?: number
  bright?: boolean
  wordBreath?: number
  time?: number
}) {
  if (opacity <= 0.001) return null
  const breath = wordBreath !== undefined ? wordBreath : (0.5 + 0.5 * Math.sin((time / 5.6) * Math.PI * 2))
  const emergingAlpha = wordBreath !== undefined ? (0.28 + 0.26 * breath) : (0.32 + breath * 0.08)
  const emergingGlow = wordBreath !== undefined
    ? `0 1px 6px rgba(0,0,0,0.88), 0 0 ${(8 + 10 * breath).toFixed(1)}px rgba(240,198,138,${(0.22 + 0.35 * breath).toFixed(3)})`
    : '0 1px 6px rgba(0,0,0,0.88)'
  return (
    <div data-testid="boot-bottom-fields" className="absolute inset-0 pointer-events-none" style={{ opacity, zIndex: 32 }}>
      <div
        className="absolute inset-x-0 bottom-0"
        style={{
          height: bright ? 90 : 64,
          background: bright
            ? 'linear-gradient(to top, rgba(16,11,8,0.76) 0%, rgba(16,11,8,0.38) 52%, rgba(16,11,8,0) 100%)'
            : 'linear-gradient(to top, rgba(16,11,8,0.58) 0%, rgba(16,11,8,0) 100%)',
        }}
      />
      <div
        data-testid="boot-stage-label"
        className="absolute"
        style={{
          bottom: 16, left: 20, fontSize: 12.5, letterSpacing: 1.2,
          fontFamily: SANS_STACK,
          color: p < 100 ? 'rgba(228,130,92,0.94)' : 'rgba(232,213,183,0.55)',
          textShadow: '0 1px 5px rgba(0,0,0,0.95), 0 0 10px rgba(0,0,0,0.6)',
        }}
      >
        {formatBootStageLabel(p, stage)}
      </div>
      <div
        data-testid="boot-emerging-label"
        className="absolute"
        style={{
          bottom: 44, left: '50%', transform: 'translateX(-50%)', fontSize: 11, letterSpacing: 4, paddingLeft: 4,
          fontFamily: SANS_STACK,
          color: `rgba(234,216,186,${emergingAlpha.toFixed(3)})`,
          textShadow: emergingGlow, whiteSpace: 'nowrap',
        }}
      >
        EMERGING
      </div>
      <div className="absolute" style={{ bottom: 0, left: 0, right: 0, height: 3, background: 'rgba(232,213,183,0.06)' }}>
        <div
          data-testid="boot-progress-fill"
          style={{
            height: '100%', width: `${clamp(p, 0, 100)}%`,
            background: 'linear-gradient(90deg, #d97757, rgba(217,119,87,0.4))',
            boxShadow: wordBreath !== undefined ? `0 0 ${(6 + 8 * breath).toFixed(1)}px rgba(228,130,86,${(0.3 + 0.4 * breath).toFixed(3)})` : undefined,
          }}
        />
      </div>
    </div>
  )
}

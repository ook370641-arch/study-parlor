import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { smoothstep01 } from '@/lib/handoff-curve'
import { bootCarouselVariantFromIndex, type BootCarouselVariantId } from '@/lib/boot-carousel'
import { formatBootStageLabel } from '@/lib/boot-stage-label'
import { stepVisualProgress } from '@/lib/boot-visual-progress'
import { BootMediaVisual } from '@/components/boot/BootMediaVisual'

// 12 个神经节点的相对位置（百分比）
const NEURAL_NODES = [
  { x: 30, y: 35 }, { x: 70, y: 30 }, { x: 75, y: 55 },
  { x: 65, y: 70 }, { x: 35, y: 65 }, { x: 25, y: 50 },
  { x: 50, y: 25 }, { x: 80, y: 42 }, { x: 55, y: 75 },
  { x: 40, y: 78 }, { x: 20, y: 40 }, { x: 72, y: 65 },
]

// 节点连接关系 [from, to]
const NEURAL_CONNECTIONS = [
  [0, 5], [5, 1], [1, 2], [2, 3], [3, 4], [4, 0],
  [5, 7], [7, 8], [8, 4], [0, 6], [6, 1], [2, 7], [3, 8],
]

// 5 个墨斑 blob 的配置（threshold 延后，让节点先出现）
const INK_BLOBS = [
  { w: 100, h: 70, dx: 4, dy: -4, rotate: 25, blur: 5, threshold: 35 },
  { w: 80, h: 60, dx: -8, dy: 4, rotate: -30, blur: 6, threshold: 42 },
  { w: 70, h: 80, dx: -2, dy: -8, rotate: 10, blur: 7, threshold: 50 },
  { w: 90, h: 50, dx: 8, dy: 8, rotate: -15, blur: 5, threshold: 58 },
  { w: 60, h: 90, dx: -6, dy: 0, rotate: 40, blur: 8, threshold: 65 },
]

// 4 层涟漪环（threshold 提前）
const RINGS = [
  { size: 60, threshold: 10 },
  { size: 110, threshold: 20 },
  { size: 160, threshold: 30 },
  { size: 220, threshold: 40 },
]

const HANDOFF_DURATION_MS = 1100

function cachedBootSnapshot() {
  if (typeof window === 'undefined') return null
  return window.api?.getCachedBootProgress?.() ?? null
}

interface LoadingScreenProps {
  onComplete?: () => void
  readyToExit?: boolean
  /** handoff 线性进度 h（0→1）回调，供封面同步语录延迟淡入与左下按钮末端就位 */
  onHandoffProgress?: (handoff: number) => void
  /** 仅测试/预览定格用：固定 progress 与 handoff（veilOpacity=1-smoothstep(handoff)），不启动自动 rAF */
  testOverride?: { progress: number; handoff: number; time?: number; stage?: string }
  /** 四案变体；未传时读 window.api.bootCarouselVariant，缺失/非法回落 'original' */
  variant?: BootCarouselVariantId
  /** 非原版介质层挂载宿主（放在封面画作上方、语录与按钮下方）；不传则自身 fixed 全屏 */
  overlayHost?: HTMLElement | null
}

export function LoadingScreen({ onComplete, readyToExit = true, onHandoffProgress, testOverride, variant, overlayHost }: LoadingScreenProps) {
  const resolvedVariant: BootCarouselVariantId =
    variant ?? bootCarouselVariantFromIndex(typeof window !== 'undefined' ? window.api?.bootCarouselVariant : undefined)
  const isNonOriginal = resolvedVariant !== 'original'
  const [progress, setProgress] = useState(() => cachedBootSnapshot()?.progress ?? 0)
  const [stage, setStage] = useState(() => cachedBootSnapshot()?.stage ?? '初始化')
  const [visible, setVisible] = useState(true)
  const [bootDone, setBootDone] = useState(() => cachedBootSnapshot()?.completed ?? false)
  const [handoffOpacity, setHandoffOpacity] = useState<number | null>(null)
  const [handoffLinear, setHandoffLinear] = useState<number | null>(null)
  const [motion, setMotion] = useState(() => ({ time: 0, visualP: cachedBootSnapshot()?.progress ?? 0 }))
  const rawProgressRef = useRef(cachedBootSnapshot()?.progress ?? 0)
  const lastRawAdvanceRef = useRef(Date.now())
  const onCompleteRef = useRef(onComplete)
  onCompleteRef.current = onComplete
  const onHandoffProgressRef = useRef(onHandoffProgress)
  onHandoffProgressRef.current = onHandoffProgress

  useEffect(() => {
    // 使用 window.api 直接调用，避免依赖 ipc 模块（store 尚未初始化）
    if (!window.api) return
    // boot:complete 事件与 bootStart() 返回的 alreadyCompleted 是两条独立路径，
    // reload 场景下会同时命中。守卫确保只进入一次收尾。
    let signaled = false
    const finish = () => {
      if (signaled) return
      signaled = true
      rawProgressRef.current = 100
      setProgress(100)
      setStage('就绪')
      setBootDone(true)
    }
    const unsubProgress = window.api.onBootProgress((s, p) => {
      if (p !== rawProgressRef.current) {
        rawProgressRef.current = p
        lastRawAdvanceRef.current = Date.now()
      }
      setStage(s)
      setProgress(p)
    })
    const unsubComplete = window.api.onBootComplete(finish)
    if (window.api.getCachedBootProgress?.()?.completed) finish()
    window.api.bootStart().then((result) => {
      // If boot already completed before this renderer mounted (e.g. after reload),
      // trigger completion locally to avoid relying on a race-prone event.
      if (result?.alreadyCompleted) finish()
    })
    return () => {
      unsubProgress()
      unsubComplete()
    }
  }, [])

  // 封面预挂载在下方，遮罩层 A（纯实色 #1a1410）与层 B（加载元素）平行以 1-smoothstep(h) 渐隐 1100ms。
  // 加载期和 h=0 时两层 opacity 均为 1（背景完全不透明，画作 0% 不透）；h>0 后画作才从纯棕底里渐亮。
  useEffect(() => {
    if (testOverride || !bootDone || !readyToExit) return
    let finished = false
    let rafId = 0
    const startTime = Date.now()
    const completeOnce = () => {
      if (finished) return
      finished = true
      cancelAnimationFrame(rafId)
      window.clearTimeout(fallbackTimer)
      setHandoffOpacity(0)
      setHandoffLinear(1)
      onHandoffProgressRef.current?.(1)
      setVisible(false)
      onCompleteRef.current?.()
    }
    const tick = () => {
      if (finished) return
      const h = Math.min(1, Math.max(0, (Date.now() - startTime) / HANDOFF_DURATION_MS))
      const u = smoothstep01(h)
      setHandoffOpacity(1 - u)
      setHandoffLinear(h)
      onHandoffProgressRef.current?.(h)
      if (h < 1) rafId = requestAnimationFrame(tick)
      else completeOnce()
    }
    rafId = requestAnimationFrame(tick)
    // 标签页不可见导致 rAF 节流时的兜底：保证 onComplete 必定且只调用一次
    const fallbackTimer = window.setTimeout(completeOnce, HANDOFF_DURATION_MS + 100)
    return () => {
      finished = true
      cancelAnimationFrame(rafId)
      window.clearTimeout(fallbackTimer)
    }
  }, [bootDone, readyToExit, testOverride])

  // 单一 rAF 同时驱动新案介质呼吸时间 time 与视觉显影进度 visualP（单调微爬升不冻结、完成收敛 100、离场即停）
  useEffect(() => {
    if (!isNonOriginal || testOverride || !visible) return
    let rafId = 0
    let cancelled = false
    const startTime = Date.now()
    let lastTick = startTime
    const tick = () => {
      if (cancelled) return
      const now = Date.now()
      const dtSec = Math.max(0, (now - lastTick) / 1000)
      lastTick = now
      const secSinceAdvance = (now - lastRawAdvanceRef.current) / 1000
      setMotion(prev => ({
        time: (now - startTime) / 1000,
        visualP: stepVisualProgress(prev.visualP, rawProgressRef.current, dtSec, secSinceAdvance),
      }))
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => {
      cancelled = true
      cancelAnimationFrame(rafId)
    }
  }, [isNonOriginal, testOverride, visible])

  if (!visible) return null

  // 计算各视觉元素的激活状态（testOverride 供精确像素帧对比）
  const effectiveProgress = testOverride ? testOverride.progress : progress
  const effectiveVisualProgress = testOverride ? testOverride.progress : motion.visualP
  const rootProgress = isNonOriginal ? effectiveVisualProgress : effectiveProgress
  const effectiveStage = formatBootStageLabel(rootProgress, testOverride?.stage ?? stage)
  const veilOpacity = testOverride
    ? 1 - smoothstep01(testOverride.handoff)
    : handoffOpacity === null ? 1 : handoffOpacity

  if (isNonOriginal) {
    const handoff = testOverride ? testOverride.handoff : (handoffLinear ?? 0)
    const time = testOverride ? (testOverride.time ?? testOverride.progress * 0.12) : motion.time
    const node = (
      <div
        className={overlayHost ? 'absolute inset-0 pointer-events-none' : 'fixed inset-0 z-50 pointer-events-none'}
        data-testid="loading-screen-root"
        data-variant={resolvedVariant}
        data-progress={effectiveVisualProgress.toFixed(1)}
        style={{ background: 'transparent', opacity: 1 }}
      >
        <BootMediaVisual
          variant={resolvedVariant}
          progress={effectiveVisualProgress}
          stage={effectiveStage}
          time={time}
          handoff={handoff}
        />
      </div>
    )
    return overlayHost ? createPortal(node, overlayHost) : node
  }

  const inkCenterSize = 20 + Math.min(1, effectiveProgress / 15) * 40 // 20px -> 60px
  const bgWarmth = effectiveProgress > 10 ? Math.min(0.3, ((effectiveProgress - 10) / 40) * 0.3) : 0

  return (
    <div
      className="fixed inset-0 z-50"
      data-testid="loading-screen-root"
      data-progress={effectiveProgress.toFixed(1)}
      style={{
        background: 'transparent',
        opacity: 1,
        transition: 'none',
      }}
    >
      {/* 子层 A：纯实色底棕层（无半透明渐变漏画，veilOpacity=1 时画作 100% 不可见） */}
      <div
        data-testid="loading-veil-bg"
        className="absolute inset-0"
        style={{ backgroundColor: '#1a1410', opacity: veilOpacity }}
      />

      {/* 子层 B：原版全部内部加载元素与原暖色背景，平行受 veilOpacity 控制 */}
      <div
        data-testid="loading-veil-elements"
        className="absolute inset-0"
        style={{
          opacity: veilOpacity,
          background:
            bgWarmth > 0
              ? `linear-gradient(to bottom, rgba(35,22,12,${bgWarmth}), #1a1410)`
              : '#1a1410',
        }}
      >
      {/* ===== 墨滴中心 ===== */}
      <div
        className="absolute"
        style={{
          left: '50%',
          top: '50%',
          width: inkCenterSize,
          height: inkCenterSize,
          transform: 'translate(-50%, -50%)',
          borderRadius: '50%',
          background:
            'radial-gradient(circle at 40% 35%, rgba(130,75,40,0.7) 0%, rgba(90,50,28,0.5) 50%, transparent 70%)',
          filter: 'blur(2px)',
          transition: 'width 0.3s ease-out, height 0.3s ease-out',
        }}
      />

      {/* ===== 涟漪环 ===== */}
      {RINGS.map((ring, i) => {
        const active = effectiveProgress > ring.threshold
        const ringProgress = active
          ? Math.min(1, (effectiveProgress - ring.threshold) / 30)
          : 0
        return (
          <div
            key={i}
            className="absolute"
            style={{
              left: '50%',
              top: '50%',
              width: ring.size * ringProgress,
              height: ring.size * ringProgress,
              transform: 'translate(-50%, -50%)',
              borderRadius: '50%',
              border: `1.5px solid rgba(100,60,30,${ringProgress * 0.3})`,
              opacity: ringProgress * 0.4,
              transition: 'all 0.5s ease-out',
            }}
          />
        )
      })}

      {/* ===== 墨斑 blob ===== */}
      {INK_BLOBS.map((blob, i) => {
        const active = effectiveProgress > blob.threshold
        const blobProgress = active
          ? Math.min(1, (effectiveProgress - blob.threshold) / 20)
          : 0
        return (
          <div
            key={i}
            className="absolute"
            style={{
              left: `calc(50% + ${blob.dx}px)`,
              top: `calc(50% + ${blob.dy}px)`,
              width: blob.w,
              height: blob.h,
              transform: `translate(-50%, -50%) rotate(${blob.rotate}deg)`,
              borderRadius: '50%',
              background:
                'radial-gradient(ellipse at 30% 30%, rgba(110,65,35,0.25) 0%, transparent 70%)',
              filter: `blur(${blob.blur}px)`,
              opacity: blobProgress,
              transition: 'opacity 0.8s ease-out',
            }}
          />
        )
      })}

      {/* ===== 神经节点 ===== */}
      {NEURAL_NODES.map((node, i) => {
        const threshold = 20 + (i / NEURAL_NODES.length) * 40
        const active = effectiveProgress > threshold
        const nodeProgress = active
          ? Math.min(1, (effectiveProgress - threshold) / 25)
          : 0
        const size = 2 + (i % 3) * 1.2
        return (
          <div
            key={i}
            className="absolute"
            style={{
              left: `${node.x}%`,
              top: `${node.y}%`,
              width: size,
              height: size,
              borderRadius: '50%',
              background: `rgba(217,119,87,${nodeProgress * 0.4})`,
              boxShadow: `0 0 8px rgba(217,119,87,${nodeProgress * 0.25})`,
              transform: 'translate(-50%, -50%)',
              transition: 'all 0.6s ease-out',
            }}
          />
        )
      })}

      {/* ===== 连接线 ===== */}
      {NEURAL_CONNECTIONS.map((conn, i) => {
        const threshold = 50 + (i / NEURAL_CONNECTIONS.length) * 35
        const active = effectiveProgress > threshold
        const lineProgress = active
          ? Math.min(0.6, ((effectiveProgress - threshold) / 25) * 0.6)
          : 0
        const n1 = NEURAL_NODES[conn[0]]
        const n2 = NEURAL_NODES[conn[1]]
        const dx = n2.x - n1.x
        const dy = n2.y - n1.y
        const len = Math.sqrt(dx * dx + dy * dy)
        const angle = (Math.atan2(dy, dx) * 180) / Math.PI
        return (
          <div
            key={`line-${i}`}
            className="absolute"
            style={{
              left: `${n1.x}%`,
              top: `${n1.y}%`,
              width: `${len}%`,
              height: 1.5,
              transformOrigin: 'left center',
              transform: `rotate(${angle}deg)`,
              background: `linear-gradient(90deg, rgba(217,119,87,0), rgba(217,119,87,${lineProgress * 0.3}), rgba(217,119,87,0))`,
              opacity: lineProgress,
              transition: 'opacity 0.8s ease-out',
            }}
          />
        )
      })}

      {/* ===== EMERGING 标签 ===== */}
      <div
        className="absolute"
        style={{
          bottom: 44,
          left: '50%',
          transform: 'translateX(-50%)',
          fontSize: 10,
          letterSpacing: 4,
          color: `rgba(232,213,183,${
            effectiveProgress > 75 ? Math.min(0.35, ((effectiveProgress - 75) / 25) * 0.35) : 0
          })`,
          transition: 'color 1s ease-out',
        }}
      >
        EMERGING
      </div>

      {/* ===== 阶段文字 ===== */}
      <div
        className="absolute"
        style={{
          bottom: 16,
          left: 14,
          fontSize: 10,
          letterSpacing: 1,
          color:
            effectiveProgress < 100
              ? 'rgba(217,119,87,0.7)'
              : 'rgba(232,213,183,0.4)',
          transition: 'color 0.3s ease',
        }}
      >
        {effectiveStage}
      </div>

      {/* ===== 进度条 ===== */}
      <div
        className="absolute"
        style={{ bottom: 0, left: 0, right: 0, height: 3, background: 'rgba(232,213,183,0.05)' }}
      >
        <div
          style={{
            height: '100%',
            width: `${effectiveProgress}%`,
            background: 'linear-gradient(90deg, #d97757, rgba(217,119,87,0.4))',
            transition: 'width 0.1s linear',
          }}
        />
      </div>

      {/* ===== Vignette 压暗边缘 ===== */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ boxShadow: 'inset 0 0 100px 30px rgba(0,0,0,0.55)' }}
      />
      </div>
    </div>
  )
}

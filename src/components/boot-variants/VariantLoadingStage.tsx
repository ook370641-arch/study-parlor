import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '@/store'
import { manifest } from '@/lib/paintings'
import { smoothstep01 } from '@/lib/handoff-curve'
import { Ie, COVER_VIGNETTE, formatBootStageLabel, parseFocus, stepVisualProgress } from './media-utils'
import { BOOT_VARIANT_STYLES, loadPaintingSource, useBokehPalette, type PaintingSource } from './canvas-painting'
import InkAScene from './InkAScene'
import BleedBScene from './BleedBScene'
import BokehCScene from './BokehCScene'
import { DustBreath } from './StarMap'

export type NewBootVariant = 'ink-a' | 'bleed-b' | 'bokeh-c'

export interface VariantLoadingStageProps {
  variant: NewBootVariant
  onComplete?: () => void
  readyToExit?: boolean
  onHandoffProgress?: (h: number) => void
  /** 仅供单测/预览定格：固定 progress 与 handoff，不启动自动 rAF/计时器 */
  testOverride?: { progress: number; handoff: number; time?: number }
}

const HANDOFF_DURATION_MS = 1100

/**
 * A/B/C 三个新方案共用的自包含隔离外壳：
 * - 不改 LoadingScreen.tsx；自身订阅 boot 进度/完成事件（signaled 防重复，alreadyCompleted 兜底，cachedBootProgress 防回跳）；
 * - 末段 1100ms 以 1-smoothstep(h) 渐隐介质层并回调 onHandoffProgress(h)，让下方预挂载 Cover 走原版 baseline 曲线；
 * - 前段叠加与原生首屏同位置 (50%,50%) 同款 72px 暖琥珀呼吸球（含 120px 柔光晕），画作介质就绪且 visualP 在 12→26 间柔和淡出，全程无无球棕屏段；
 * - 内部视觉 rAF 直接写 ref style + motionRef（仅星图等轻 SVG 以 20Hz uiP 刷新），React 不随 60fps 重渲染。
 */
export function VariantLoadingStage({
  variant,
  onComplete,
  readyToExit = true,
  onHandoffProgress,
  testOverride,
}: VariantLoadingStageProps) {
  const [initialCached] = useState(() => window.api?.getCachedBootProgress?.() ?? null)
  const [stage, setStage] = useState(initialCached?.stage ?? '初始化')
  const [bootDone, setBootDone] = useState(initialCached?.completed ?? false)
  const [visible, setVisible] = useState(true)
  const [uiState, setUiState] = useState(() => ({ p: initialCached?.progress ?? 0, time: 0 }))
  const [box, setBox] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth || 1920 : 1920,
    h: typeof window !== 'undefined' ? window.innerHeight || 1080 : 1080,
  }))
  const [hostEl, setHostEl] = useState<HTMLDivElement | null>(null)

  const rawProgressRef = useRef(initialCached?.progress ?? 0)
  const lastRawAdvanceRef = useRef(Date.now())
  const motionRef = useRef({ visualP: initialCached?.progress ?? 0, time: 0, handoff: 0 })
  const timeOriginRef = useRef<number | null>(null)
  const handoffRef = useRef(0)
  const veilBgRef = useRef<HTMLDivElement>(null)
  const mediaLayerRef = useRef<HTMLDivElement>(null)
  const earlyBallRef = useRef<HTMLDivElement>(null)
  const progressFillRef = useRef<HTMLDivElement>(null)
  const vignetteRef = useRef<HTMLDivElement>(null)
  const onCompleteRef = useRef(onComplete)
  onCompleteRef.current = onComplete
  const onHandoffProgressRef = useRef(onHandoffProgress)
  onHandoffProgressRef.current = onHandoffProgress

  const painting = useStore(s => s.currentPaintings.cover)
  const url = painting?.url ?? null
  const focus = manifest.find(p => p.url === url)?.focus ?? '50% 50%'
  const [source, setSource] = useState<PaintingSource | null>(null)
  const bokehPalette = useBokehPalette(variant === 'bokeh-c' ? url : undefined)

  useEffect(() => {
    if (!url) {
      setSource(null)
      return
    }
    let cancelled = false
    setSource(null)
    const unsub = loadPaintingSource(url, (src) => {
      if (!cancelled) setSource(src)
    })
    return () => {
      cancelled = true
      unsub()
    }
  }, [url])

  // 视口尺寸监听（仅窗口缩放变化，不随帧重算）
  useEffect(() => {
    if (!hostEl) return
    const update = () => {
      const w = hostEl.clientWidth || hostEl.getBoundingClientRect().width || window.innerWidth
      const h = hostEl.clientHeight || hostEl.getBoundingClientRect().height || window.innerHeight
      if (w > 0 && h > 0) setBox(prev => (prev.w === w && prev.h === h ? prev : { w, h }))
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(update)
    ro.observe(hostEl)
    return () => ro.disconnect()
  }, [hostEl])

  // boot IPC 订阅（与原版 LoadingScreen 同语义：signaled 守卫 + alreadyCompleted 兜底）
  useEffect(() => {
    if (testOverride || !window.api) return
    let signaled = false
    const finish = () => {
      if (signaled) return
      signaled = true
      rawProgressRef.current = 100
      setStage('就绪')
      setBootDone(true)
    }
    const unsubProgress = window.api.onBootProgress((s, p) => {
      if (p !== rawProgressRef.current) {
        rawProgressRef.current = p
        lastRawAdvanceRef.current = Date.now()
      }
      setStage(prev => (prev === s ? prev : s))
    })
    const unsubComplete = window.api.onBootComplete(finish)
    if (window.api.getCachedBootProgress?.()?.completed) finish()
    window.api.bootStart().then((result) => {
      if (result?.alreadyCompleted) finish()
    }).catch(() => {})
    return () => {
      unsubProgress()
      unsubComplete()
    }
  }, [testOverride])

  // 连续视觉时间轴与 visualP 驱动（rAF 直接写 ref；20Hz 同步一次轻量 uiP 供星图/散景/阶段字）
  useEffect(() => {
    if (testOverride || !visible) return
    let rafId = 0
    let cancelled = false
    if (timeOriginRef.current === null) timeOriginRef.current = Date.now()
    const startTime = timeOriginRef.current
    let lastTick = Date.now()
    let lastUi = 0
    const tick = () => {
      if (cancelled) return
      const now = Date.now()
      const dtSec = Math.max(0, (now - lastTick) / 1000)
      lastTick = now
      const secSinceAdvance = (now - lastRawAdvanceRef.current) / 1000
      const prev = motionRef.current
      const visualP = stepVisualProgress(prev.visualP, rawProgressRef.current, dtSec, secSinceAdvance)
      const time = (now - startTime) / 1000
      const veil = 1 - smoothstep01(handoffRef.current)
      motionRef.current = { visualP, time, handoff: handoffRef.current }

      const ballBase = source ? 1 - Ie(12, 26, visualP) : 1
      if (earlyBallRef.current) earlyBallRef.current.style.opacity = (ballBase * veil).toFixed(4)
      if (progressFillRef.current) progressFillRef.current.style.transform = `scaleX(${(visualP / 100).toFixed(4)})`
      if (vignetteRef.current) vignetteRef.current.style.opacity = (Ie(2, 14, visualP) * veil).toFixed(4)

      if (now - lastUi >= 50 || visualP >= 99.95) {
        lastUi = now
        setUiState(prevUi => (Math.abs(prevUi.p - visualP) > 0.02 ? { p: visualP, time } : prevUi))
      }
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => {
      cancelled = true
      cancelAnimationFrame(rafId)
    }
  }, [testOverride, visible, source])

  // 末段 1100ms smoothstep 交接（严格单次 onComplete，1200ms setTimeout 兜底）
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
      handoffRef.current = 1
      motionRef.current.handoff = 1
      if (veilBgRef.current) veilBgRef.current.style.opacity = '0'
      if (mediaLayerRef.current) mediaLayerRef.current.style.opacity = '0'
      onHandoffProgressRef.current?.(1)
      setVisible(false)
      onCompleteRef.current?.()
    }
    const tick = () => {
      if (finished) return
      const h = Math.min(1, Math.max(0, (Date.now() - startTime) / HANDOFF_DURATION_MS))
      const u = smoothstep01(h)
      handoffRef.current = h
      motionRef.current.handoff = h
      const veil = 1 - u
      if (veilBgRef.current) veilBgRef.current.style.opacity = veil.toFixed(4)
      if (mediaLayerRef.current) mediaLayerRef.current.style.opacity = veil.toFixed(4)
      onHandoffProgressRef.current?.(h)
      if (h < 1) rafId = requestAnimationFrame(tick)
      else completeOnce()
    }
    rafId = requestAnimationFrame(tick)
    const fallbackTimer = window.setTimeout(completeOnce, HANDOFF_DURATION_MS + 100)
    return () => {
      finished = true
      cancelAnimationFrame(rafId)
      window.clearTimeout(fallbackTimer)
    }
  }, [bootDone, readyToExit, testOverride])

  const effectiveP = testOverride ? testOverride.progress : uiState.p
  const effectiveTime = testOverride ? (testOverride.time ?? testOverride.progress * 0.12) : uiState.time
  const effectiveHandoff = testOverride ? testOverride.handoff : handoffRef.current
  const veil = 1 - smoothstep01(effectiveHandoff)

  // testOverride 定格时同步一次 motionRef 供 canvas 场景绘制该帧
  useEffect(() => {
    if (!testOverride) return
    motionRef.current = { visualP: testOverride.progress, time: effectiveTime, handoff: testOverride.handoff }
    handoffRef.current = testOverride.handoff
  }, [testOverride, effectiveTime])

  const [fx, fy] = parseFocus(focus)
  const stageTransform = useMemo(() => {
    const scale = Math.max(box.w / 1920, box.h / 1080)
    const offsetX = (box.w - 1920 * scale) * fx
    const offsetY = (box.h - 1080 * scale) * fy
    return {
      scale,
      offsetX,
      offsetY,
      viewBox: {
        left: -offsetX / scale,
        top: -offsetY / scale,
        width: box.w / scale,
        height: box.h / scale,
      },
    }
  }, [box.w, box.h, fx, fy])

  if (!visible) return null

  const earlyBallOpacity = (source ? 1 - Ie(12, 26, effectiveP) : 1) * veil
  const effectiveStage = formatBootStageLabel(testOverride ? testOverride.progress : uiState.p, stage)

  return (
    <div
      ref={setHostEl}
      className="fixed inset-0 z-50"
      data-testid="variant-loading-root"
      data-variant={variant}
      data-progress={effectiveP.toFixed(1)}
      style={{ background: 'transparent', opacity: 1 }}
    >
      <style>{BOOT_VARIANT_STYLES}</style>

      {/* 子层 A：纯实色 #1a1410 底（加载期完全不透画作） */}
      <div
        ref={veilBgRef}
        data-testid="variant-veil-bg"
        className="absolute inset-0"
        style={{ backgroundColor: '#1a1410', opacity: testOverride ? veil : 1 }}
      />

      {/* 子层 B：方案介质层（opacity = 1 - smoothstep01(handoff)） */}
      <div
        ref={mediaLayerRef}
        data-testid="variant-media-layer"
        className="absolute inset-0 overflow-hidden"
        style={{ opacity: testOverride ? veil : 1 }}
      >
        <div
          className="absolute overflow-hidden"
          style={{
            left: 0,
            top: 0,
            width: 1920,
            height: 1080,
            transform: `translate(${stageTransform.offsetX.toFixed(2)}px, ${stageTransform.offsetY.toFixed(2)}px) scale(${stageTransform.scale.toFixed(6)})`,
            transformOrigin: '0 0',
          }}
        >
          {variant === 'ink-a' && (
            <InkAScene
              motionRef={motionRef}
              uiP={effectiveP}
              uiTime={effectiveTime}
              url={url}
              focus={focus}
              viewBox={stageTransform.viewBox}
              source={source}
            />
          )}
          {variant === 'bleed-b' && (
            <BleedBScene
              motionRef={motionRef}
              uiP={effectiveP}
              uiTime={effectiveTime}
              url={url}
              focus={focus}
              viewBox={stageTransform.viewBox}
              source={source}
            />
          )}
          {variant === 'bokeh-c' && (
            <BokehCScene
              motionRef={motionRef}
              uiP={effectiveP}
              uiTime={effectiveTime}
              url={url}
              focus={focus}
              viewBox={stageTransform.viewBox}
              source={source}
              bokehPalette={bokehPalette}
            />
          )}

          {/* 封面同款暗角随介质渐入 */}
          <div
            ref={vignetteRef}
            className="absolute inset-0 pointer-events-none"
            style={{ zIndex: 27, background: COVER_VIGNETTE, opacity: Ie(2, 14, effectiveP) * veil }}
          />

          {/* 微光呼吸尘 dust */}
          <DustBreath opacity={1} cx={960} cy={variant === 'ink-a' ? 486 : 490} />
        </div>

        {/* 前段呼吸球衔接层：与 index.html 原生呼吸球同款 72px 核心 + 120px 光晕，同位置 (50%,50%) */}
        <div
          ref={earlyBallRef}
          data-testid="variant-early-ball"
          className="absolute pointer-events-none"
          style={{
            left: '50%',
            top: '50%',
            width: 120,
            height: 120,
            marginLeft: -60,
            marginTop: -60,
            zIndex: 31,
            opacity: testOverride ? earlyBallOpacity : 1,
          }}
        >
          <div className="spbv-early-halo" />
          <div className="spbv-ink-pulse-core" />
        </div>

        {/* 底部阶段字 / EMERGING / 3px 进度条（视口原生坐标，与原版一致） */}
        <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 32 }}>
          <div
            data-testid="variant-stage-label"
            className="absolute"
            style={{
              bottom: 16, left: 14, fontSize: 10, letterSpacing: 1,
              fontFamily: '"Source Han Sans SC", system-ui, sans-serif',
              color: effectiveStage === '就绪' ? 'rgba(232,213,183,0.4)' : 'rgba(217,119,87,0.85)',
            }}
          >
            {effectiveStage}
          </div>
          <div
            className="absolute"
            style={{
              bottom: 44, left: '50%', transform: 'translateX(-50%)',
              fontSize: 10, letterSpacing: 4, color: 'rgba(232,213,183,0.28)',
              fontFamily: '"Source Han Sans SC", system-ui, sans-serif',
            }}
          >
            EMERGING
          </div>
          <div className="absolute" style={{ bottom: 0, left: 0, right: 0, height: 3, background: 'rgba(232,213,183,0.06)', overflow: 'hidden' }}>
            <div
              ref={progressFillRef}
              data-testid="variant-progress-fill"
              style={{
                height: '100%', width: '100%',
                transform: `scaleX(${Math.min(1, Math.max(0, effectiveP / 100)).toFixed(4)})`,
                transformOrigin: 'left center',
                background: 'linear-gradient(90deg, #d97757, rgba(217,119,87,0.4))',
              }}
            />
          </div>
        </div>
      </div>
    </div>
  )
}

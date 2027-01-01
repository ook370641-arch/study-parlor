import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { useStore } from '@/store'
import { Input } from '@/components/Input'
import { Button } from '@/components/Button'
import { SurfaceBackground } from '@/components/SurfaceBackground'
import { SwapPaintingButton } from '@/components/SwapPaintingButton'
import { DeletePaintingButton } from '@/components/DeletePaintingButton'
import { PaintingCropButton } from '@/components/PaintingCropButton'
import { Quote } from '@/components/Quote'
import { preloadBriefingPage, preloadEchoPage } from '@/lib/page-preload'
import { enterFormalEchoFromCover, startEchoDemoFlow } from '@/lib/echo-demo-session'
import { leftOpacityForHandoff, quoteOpacityForHandoff, smoothstep01 } from '@/lib/handoff-curve'
import { Ie, lerp } from '@/components/boot/media-math'
import type { BootCarouselVariantId } from '@/lib/boot-carousel'

interface CoverProps {
  /** handoff 过渡中的线性进度 h（0→1）；不传（undefined）为正常封面态，渲染与交互完全不变 */
  handoffProgress?: number
  /** 四案轮播变体：三个新案使用原型显影语录/左下曲线并在交接期间隐藏右上按钮；'original'/缺省保持 baseline */
  bootVariant?: BootCarouselVariantId
  /** 新案 boot 进度 p（定格预览传入；正常模式由 onBootProgress 本地订阅） */
  bootProgress?: number
  /** 可选介质覆盖层（渲染在 SurfaceBackground 之后、语录与按钮之前） */
  bootOverlay?: ReactNode
}

export function Cover({ handoffProgress, bootVariant, bootProgress, bootOverlay }: CoverProps) {
  const profile = useStore(s => s.profile)
  const patchProfile = useStore(s => s.patchProfile)
  const goto = useStore(s => s.goto)
  const paintingDeleteEnabled = useStore(s => s.paintingDeleteEnabled)
  const [name, setName] = useState('')
  const [demoStarting, setDemoStarting] = useState(false)
  const isNewVariantBoot = bootVariant !== undefined && bootVariant !== 'original'
  const readCachedBootP = () => {
    if (typeof window === 'undefined') return 0
    const c = window.api?.getCachedBootProgress?.()
    return c ? (c.completed ? 100 : c.progress) : 0
  }
  const [liveBootProgress, setLiveBootProgress] = useState(readCachedBootP)

  useEffect(() => {
    if (!isNewVariantBoot || bootProgress !== undefined) return
    const api = typeof window !== 'undefined' ? window.api : undefined
    if (!api) return
    const syncFromCache = () => {
      const c = api.getCachedBootProgress?.()
      if (c) setLiveBootProgress(c.completed ? 100 : c.progress)
    }
    syncFromCache()
    const unsubProgress = api.onBootProgress?.((_stage, p) => setLiveBootProgress(p))
    const unsubComplete = api.onBootComplete?.(() => setLiveBootProgress(100))
    return () => {
      unsubProgress?.()
      unsubComplete?.()
    }
  }, [isNewVariantBoot, bootProgress])

  const effProgress = bootProgress ?? liveBootProgress
  const u = smoothstep01(handoffProgress ?? 0)

  const leftStyle: CSSProperties = {
    textShadow: '0 1px 8px rgba(0,0,0,0.6)',
    ...(handoffProgress !== undefined
      ? isNewVariantBoot
        ? {
            opacity: Ie(0.25, 0.95, u),
            pointerEvents: handoffProgress >= 1 ? ('auto' as const) : ('none' as const),
          }
        : { opacity: leftOpacityForHandoff(handoffProgress), pointerEvents: handoffProgress >= 1 ? 'auto' : 'none' }
      : {}),
  }

  const quoteStyle: CSSProperties | undefined =
    handoffProgress === undefined
      ? undefined
      : isNewVariantBoot
        ? {
            opacity: lerp(Ie(4, 22, effProgress) * 0.92, 1, u),
            ...(handoffProgress >= 1 ? {} : { transform: `translateY(${((1 - u) * 4).toFixed(2)}px)` }),
          }
        : { opacity: quoteOpacityForHandoff(handoffProgress) }

  const briefingButtonClass = `bg-parchment text-ink shadow-[3px_3px_0_0_#d97757]
    hover:shadow-[2px_2px_0_0_#d97757]
    active:shadow-none
    transition-shadow duration-100`

  const onEnter = async () => {
    const n = name.trim()
    if (!n) return
    await patchProfile({ name: n })
    goto('briefing')
  }

  return (
    <div className="relative h-full w-full overflow-hidden">
      <SurfaceBackground surface="cover" />
      {bootOverlay}

      <div className="absolute inset-0 pointer-events-none
                      shadow-[inset_0_0_120px_rgba(0,0,0,0.55)]" />

      {(!isNewVariantBoot || handoffProgress === undefined) && (
      <div className="absolute top-4 right-4 flex items-center gap-2">
        <SwapPaintingButton surface="cover" />
        {paintingDeleteEnabled && <DeletePaintingButton surface="cover" />}
        <PaintingCropButton />
      </div>
      )}

      <div className="absolute bottom-12 left-12 right-12 z-[5] flex flex-col sm:flex-row justify-between items-start sm:items-end gap-6">
        <div className="flex flex-col items-start gap-4 max-w-[380px]"
             style={leftStyle}>
        {profile.name ? (
          <>
            <div className="text-2xl">迷路了吗，{profile.name}</div>
            <button
              type="button"
              data-testid="echo-demo-entry"
              disabled={demoStarting}
              onClick={() => {
                if (demoStarting) return
                setDemoStarting(true)
                void startEchoDemoFlow().catch(err => {
                  console.warn('[echo-demo] 启动演示失败:', err)
                }).finally(() => setDemoStarting(false))
              }}
              className="relative inline-block px-6 py-2 font-sans text-base transition-shadow duration-100
                         bg-[#241a13]/80 text-parchment/95 border border-parchment/35
                         shadow-[3px_3px_0_0_#3a5a6a] backdrop-blur-sm
                         hover:bg-[#241a13]/95 hover:text-parchment hover:border-parchment/55 hover:shadow-[2px_2px_0_0_#3a5a6a]
                         active:shadow-none disabled:opacity-60"
            >点亮灯火（测试）</button>
            <Button
              data-testid="cover-light-button"
              onMouseEnter={() => { void preloadEchoPage() }}
              onFocus={() => { void preloadEchoPage() }}
              onClick={() => void enterFormalEchoFromCover(goto)}
            >点亮灯火</Button>
            <Button
              data-testid="cover-briefing-button"
              onMouseEnter={() => { void preloadBriefingPage() }}
              onFocus={() => { void preloadBriefingPage() }}
              onClick={() => goto('briefing')}
              className={briefingButtonClass}
            >
              夜航简报
            </Button>
          </>
        ) : (
          <>
            <div className="font-sans text-parchment/60">第一次到来,告诉我你的名字</div>
            <Input data-testid="cover-name-input" value={name} onChange={e => setName(e.target.value)}
                   onKeyDown={e => e.key === 'Enter' && onEnter()}
                   placeholder="..."
                   autoFocus className="w-64 text-lg" />
            <Button data-testid="cover-enter-button" onClick={onEnter} disabled={!name.trim()}>进入夜话</Button>
            <Button
              data-testid="cover-briefing-button"
              onMouseEnter={() => { void preloadBriefingPage() }}
              onFocus={() => { void preloadBriefingPage() }}
              onClick={() => goto('briefing')}
              disabled={!name.trim()}
              className={briefingButtonClass}
            >
              夜航简报
            </Button>
          </>
        )}
        </div>
        <div
          className="max-w-[420px]"
          data-testid="cover-quote-wrap"
          style={quoteStyle}
        >
          <Quote surface="cover" />
        </div>
      </div>
    </div>
  )
}

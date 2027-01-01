import { useState } from 'react'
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
import { leftOpacityForHandoff, quoteOpacityForHandoff } from '@/lib/handoff-curve'

interface CoverProps {
  /** handoff 过渡中的线性进度 h（0→1）；不传（undefined）为正常封面态，渲染与交互完全不变 */
  handoffProgress?: number
}

export function Cover({ handoffProgress }: CoverProps) {
  const profile = useStore(s => s.profile)
  const patchProfile = useStore(s => s.patchProfile)
  const goto = useStore(s => s.goto)
  const paintingDeleteEnabled = useStore(s => s.paintingDeleteEnabled)
  const [name, setName] = useState('')
  const [demoStarting, setDemoStarting] = useState(false)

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

      <div className="absolute inset-0 pointer-events-none
                      shadow-[inset_0_0_120px_rgba(0,0,0,0.55)]" />

      <div className="absolute top-4 right-4 flex items-center gap-2">
        <SwapPaintingButton surface="cover" />
        {paintingDeleteEnabled && <DeletePaintingButton surface="cover" />}
        <PaintingCropButton />
      </div>

      <div className="absolute bottom-12 left-12 right-12 z-[5] flex flex-col sm:flex-row justify-between items-start sm:items-end gap-6">
        <div className="flex flex-col items-start gap-4 max-w-[380px]"
             style={{
               textShadow: '0 1px 8px rgba(0,0,0,0.6)',
               ...(handoffProgress !== undefined
                 ? { opacity: leftOpacityForHandoff(handoffProgress), pointerEvents: handoffProgress >= 1 ? 'auto' : 'none' }
                 : {}),
             }}>
        {profile.name ? (
          <>
            <div className="text-2xl">迷路了吗，{profile.name}</div>
            <Button
              data-testid="echo-demo-entry"
              disabled={demoStarting}
              onClick={() => {
                if (demoStarting) return
                setDemoStarting(true)
                void startEchoDemoFlow().catch(err => {
                  console.warn('[echo-demo] 启动演示失败:', err)
                }).finally(() => setDemoStarting(false))
              }}
              className="bg-[#241a13]/75 text-parchment/90 border border-parchment/30 shadow-[3px_3px_0_0_rgba(15,10,8,0.45)]
                         hover:bg-[#241a13]/90 hover:text-parchment hover:border-parchment/50 hover:shadow-[2px_2px_0_0_rgba(15,10,8,0.45)]
                         active:shadow-none backdrop-blur-sm"
            >点亮灯火（测试）</Button>
            <Button
              data-testid="cover-light-button"
              onMouseEnter={() => { void preloadEchoPage() }}
              onFocus={() => { void preloadEchoPage() }}
              onClick={() => void enterFormalEchoFromCover()}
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
          style={handoffProgress === undefined ? undefined : { opacity: quoteOpacityForHandoff(handoffProgress) }}
        >
          <Quote surface="cover" />
        </div>
      </div>
    </div>
  )
}

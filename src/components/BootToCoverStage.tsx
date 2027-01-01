import { useState, type ReactNode, type RefObject } from 'react'
import { LoadingScreen } from '@/components/LoadingScreen'
import { bootCarouselVariantFromIndex, type BootCarouselVariantId } from '@/lib/boot-carousel'
import { useStore } from '@/store'

interface BootToCoverStageProps {
  isBooting: boolean
  preMountReady: boolean
  readyToExit: boolean
  routeFallback: ReactNode
  onBootComplete: () => void
  /** 主区容器 ref（App 用于轮询预挂载封面画作 img.complete） */
  mainAreaRef?: RefObject<HTMLDivElement | null>
  /** 渲染主区页面（cover 时传 handoffProgress；过渡完成传 undefined 恢复正常态）；新案额外传 bootVariant 与定格进度 */
  renderMain: (
    handoffProgress?: number,
    bootVariant?: BootCarouselVariantId,
    bootProgress?: number,
  ) => ReactNode
  /** 仅预览像素对比用：冻结在指定 handoff 进度与加载 progress */
  testHandoff?: { h: number; progress: number; time?: number }
  /** 可选：预览页用于显示当前 handoff 百分比 */
  onHandoffProgress?: (h: number) => void
  /** 指定四案变体；不传取 window.api.bootCarouselVariant */
  variant?: BootCarouselVariantId
}

/**
 * App 与预览页共用的「预挂载封面 + LoadingScreen 渐隐」舞台。
 * 只在本组件内维护 handoff 进度 state（App 顶层不随 rAF 重渲染），
 * 过渡前后主分支 JSX 位置恒定，<Cover /> DOM 节点不卸载重建。
 * 原版案保持纯棕底 + 元素双层 1-smoothstep(h) 渐隐；三个新案把显影介质层
 * portal 到 z-[2] 宿主（画作之上、Cover z-[5] 语录与按钮之下），保证全页只有一份 Quote/画作 DOM。
 */
export function BootToCoverStage({
  isBooting,
  preMountReady,
  readyToExit,
  routeFallback,
  onBootComplete,
  mainAreaRef,
  renderMain,
  testHandoff,
  onHandoffProgress,
  variant,
}: BootToCoverStageProps) {
  const [handoffProgress, setHandoffProgress] = useState<number | undefined>(undefined)
  const [windowVariant] = useState<BootCarouselVariantId>(() =>
    bootCarouselVariantFromIndex(typeof window !== 'undefined' ? window.api?.bootCarouselVariant : undefined),
  )
  const resolvedVariant = variant ?? windowVariant
  const isNewVariant = resolvedVariant !== 'original'
  const [overlayHost, setOverlayHost] = useState<HTMLDivElement | null>(null)
  const currentPage = useStore(s => s.currentPage)

  const showMain = !isBooting || preMountReady || Boolean(testHandoff)
  const coverHandoff = testHandoff ? testHandoff.h : isBooting ? (handoffProgress ?? 0) : undefined
  const overlayActive = (isBooting || Boolean(testHandoff)) && isNewVariant

  return (
    <div
      ref={(el) => {
        if (mainAreaRef) {
          (mainAreaRef as { current: HTMLDivElement | null }).current = el
        }
      }}
      className="relative min-h-0 flex-1"
    >
      {showMain
        ? isNewVariant
          ? renderMain(
              coverHandoff,
              resolvedVariant,
              testHandoff ? testHandoff.progress : undefined,
            )
          : renderMain(coverHandoff)
        : routeFallback}
      {overlayActive && (
        <div
          ref={setOverlayHost}
          data-testid="boot-overlay-host"
          className={`fixed inset-0 pointer-events-none ${currentPage === 'cover' ? 'z-[2]' : 'z-40'}`}
        />
      )}
      {(isBooting || testHandoff) && (
        <LoadingScreen
          onComplete={onBootComplete}
          readyToExit={readyToExit}
          onHandoffProgress={(h) => {
            setHandoffProgress(h)
            onHandoffProgress?.(h)
          }}
          testOverride={testHandoff ? { progress: testHandoff.progress, handoff: testHandoff.h, ...(testHandoff.time !== undefined ? { time: testHandoff.time } : {}) } : undefined}
          variant={resolvedVariant}
          overlayHost={isNewVariant ? overlayHost : undefined}
        />
      )}
    </div>
  )
}

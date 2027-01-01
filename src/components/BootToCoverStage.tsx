import { useRef, useState, type ReactNode, type RefObject } from 'react'
import { LoadingScreen } from '@/components/LoadingScreen'

interface BootToCoverStageProps {
  isBooting: boolean
  preMountReady: boolean
  readyToExit: boolean
  routeFallback: ReactNode
  onBootComplete: () => void
  /** 主区容器 ref（App 用于轮询预挂载封面画作 img.complete） */
  mainAreaRef?: RefObject<HTMLDivElement | null>
  /** 渲染主区页面（cover 时传 handoffProgress；过渡完成传 undefined 恢复正常态） */
  renderMain: (handoffProgress?: number) => ReactNode
  /** 仅预览像素对比用：冻结在指定 handoff 进度与加载 progress */
  testHandoff?: { h: number; progress: number }
  /** 可选：预览页用于显示当前 handoff 百分比 */
  onHandoffProgress?: (h: number) => void
}

/**
 * App 与预览页共用的「预挂载封面 + LoadingScreen 平行双层渐隐」舞台。
 * 只在本组件内维护 handoff 进度 state（App 顶层不随 rAF 重渲染），
 * 过渡前后主分支 JSX 位置恒定，<Cover /> DOM 节点不卸载重建。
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
}: BootToCoverStageProps) {
  const [handoffProgress, setHandoffProgress] = useState<number | undefined>(undefined)
  const innerRef = useRef<HTMLDivElement | null>(null)

  const showMain = !isBooting || preMountReady || Boolean(testHandoff)
  const coverHandoff = testHandoff ? testHandoff.h : isBooting ? (handoffProgress ?? 0) : undefined

  return (
    <div
      ref={(el) => {
        innerRef.current = el
        if (mainAreaRef) {
          (mainAreaRef as { current: HTMLDivElement | null }).current = el
        }
      }}
      className="relative min-h-0 flex-1"
    >
      {showMain ? renderMain(coverHandoff) : routeFallback}
      {(isBooting || testHandoff) && (
        <LoadingScreen
          onComplete={onBootComplete}
          readyToExit={readyToExit}
          onHandoffProgress={(h) => {
            setHandoffProgress(h)
            onHandoffProgress?.(h)
          }}
          testOverride={testHandoff ? { progress: testHandoff.progress, handoff: testHandoff.h } : undefined}
        />
      )}
    </div>
  )
}

import { useStore } from '@/store'
import { SwapPaintingButton } from '@/components/SwapPaintingButton'
import { FontStepperPair } from '@/components/briefing/FontStepperPair'

/**
 * Echo 统一外观工具条：换画 + 字体（正文 briefingFontSize）+ 界面（列表/资产 writingUIFontSize）。
 * 与简报 BriefingReaderControls 共用 SwapPaintingButton / FontStepperPair 同一套按钮造型。
 */
export function EchoHoverControls({ className = '' }: { className?: string }) {
  const theme = useStore(s => s.briefingTheme)
  const painting = useStore(s => s.currentPaintings?.briefing)
  const briefingFontSize = useStore(s => s.briefingFontSize)
  const decreaseBody = useStore(s => s.decreaseBriefingFontSize)
  const increaseBody = useStore(s => s.increaseBriefingFontSize)
  const writingUIFontSize = useStore(s => s.writingUIFontSize)
  const decrease = useStore(s => s.decreaseWritingUIFontSize)
  const increase = useStore(s => s.increaseWritingUIFontSize)

  const isAcademic = theme !== 'newspaper'
  return (
    <div className={`group/appear relative ${className}`}>
      <div
        data-testid="echo-hover-painting-controls"
        className={`pointer-events-none opacity-0 group-hover/appear:pointer-events-auto group-hover/appear:opacity-100 group-focus-within/appear:pointer-events-auto group-focus-within/appear:opacity-100 transition-opacity duration-150 flex max-w-max flex-nowrap items-center gap-1.5 shrink-0 [&_.swap-btn]:!h-8 [&_.swap-btn]:!w-8`}
      >
      {isAcademic && painting && (
        <SwapPaintingButton
          surface="briefing"
          theme={theme}
          data-testid="study-controls-swap-painting"
          className="relative shrink-0 text-parchment/70 hover:text-parchment [&_[data-testid='painting-label']]:absolute [&_[data-testid='painting-label']]:right-full [&_[data-testid='painting-label']]:bottom-1/2 [&_[data-testid='painting-label']]:mr-2 [&_[data-testid='painting-label']]:whitespace-nowrap"
        />
      )}
      <FontStepperPair
        theme={theme}
        label="字体"
        pairTitle="字体：聊天正文字号"
        decreaseTestId="echo-body-font-decrease"
        increaseTestId="echo-body-font-increase"
        decreaseAriaLabel="减小阅读字号"
        increaseAriaLabel="增大阅读字号"
        onDecrease={() => void decreaseBody?.()}
        onIncrease={() => void increaseBody?.()}
        decreaseDisabled={briefingFontSize === 'sm'}
        increaseDisabled={briefingFontSize === '7xl'}
      />
      <FontStepperPair
        theme={theme}
        label="界面"
        pairTitle="界面：左栏/资产区/控件文字字号"
        decreaseTestId="study-controls-font-size-decrease"
        increaseTestId="study-controls-font-size-increase"
        decreaseAriaLabel="减小界面字号"
        increaseAriaLabel="增大界面字号"
        onDecrease={() => void decrease?.()}
        onIncrease={() => void increase?.()}
        decreaseDisabled={writingUIFontSize === 'sm'}
        increaseDisabled={writingUIFontSize === '7xl'}
      />
      </div>
    </div>
  )
}

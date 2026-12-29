import { SwapPaintingButton } from '@/components/SwapPaintingButton'
import { CopyFullTextButton } from '@/components/CopyFullTextButton'
import { useStore } from '@/store'
import type { BriefingFontSize, BriefingTheme } from '@shared/index'
import { FontStepperPair } from './FontStepperPair'

type Props = {
  theme: BriefingTheme
  fontSize: BriefingFontSize
  onDecrease: () => void
  onIncrease: () => void
  swapTestId: string
  fontTestIdPrefix: string
  disabled?: boolean
  disabledTitle?: string
  immersiveDisabled?: boolean
  copyContent?: string
  copyTestId?: string
}

/**
 * 中间主区顶部工具行内的外观工具条（文档流内右对齐，不再 absolute 悬浮压正文卡片）。
 * 沉浸模式下留在顶部细带内 opacity-0，鼠标移入（或键盘 focus-within）浮现可退出，Esc 仍由页面级处理。
 */
export function BriefingReaderControls({
  theme,
  fontSize,
  onDecrease,
  onIncrease,
  swapTestId,
  fontTestIdPrefix,
  disabled = false,
  disabledTitle,
  immersiveDisabled = false,
  copyContent,
  copyTestId,
}: Props) {
  const isAcademic = theme !== 'newspaper'
  const immersive = useStore((s) => s.immersiveMode)
  const toggleImmersive = useStore((s) => s.toggleImmersiveMode)
  const writingUIFontSize = useStore((s) => s.writingUIFontSize)
  const adjustBriefingUIFontSize = useStore((s) => s.adjustBriefingUIFontSize)
  const iconBtnCls = `pointer-events-auto !h-8 !w-8 ${isAcademic ? 'swap-btn' : 'swap-btn-newspaper flex items-center justify-center'}`

  return (
    <div className={`pointer-events-none relative w-max max-w-full ${immersive ? 'group/reader' : ''}`}>
      <div
        data-testid="reader-controls"
        className={`pointer-events-auto flex max-w-max flex-nowrap items-center gap-1.5 transition-opacity duration-200 [&_.swap-btn]:!h-8 [&_.swap-btn]:!w-8 ${immersive ? 'opacity-0 group-hover/reader:opacity-100 group-focus-within:opacity-100' : ''}`}
      >
        {isAcademic && (
          <SwapPaintingButton
            surface="briefing"
            theme={theme}
            data-testid={swapTestId}
            className="relative shrink-0 text-parchment/70 hover:text-parchment [&_[data-testid='painting-label']]:absolute [&_[data-testid='painting-label']]:right-full [&_[data-testid='painting-label']]:bottom-1/2 [&_[data-testid='painting-label']]:mr-2 [&_[data-testid='painting-label']]:whitespace-nowrap"
          />
        )}
        {copyContent !== undefined && (
          <CopyFullTextButton content={copyContent} theme={theme} testId={copyTestId} compact />
        )}
        <button
          type="button"
          data-testid={`${fontTestIdPrefix}-immersive-toggle`}
          disabled={immersiveDisabled}
          onClick={toggleImmersive}
          aria-pressed={immersive}
          aria-label={immersive ? '退出沉浸模式' : '进入沉浸模式'}
          className={`${iconBtnCls} disabled:opacity-20 disabled:cursor-not-allowed ${immersive ? 'text-ember' : ''}`}
          title={immersive ? '退出沉浸模式 (Esc)' : '沉浸模式'}
          style={!isAcademic && !immersive ? { color: '#1a1a1a' } : undefined}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-4 h-4"
          >
            <path d="M8 3H5a2 2 0 0 0-2 2v3" />
            <path d="M16 3h3a2 2 0 0 1 2 2v3" />
            <path d="M8 21H5a2 2 0 0 1-2-2v-3" />
            <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
          </svg>
        </button>
        <FontStepperPair
          theme={theme}
          label="字体"
          pairTitle="阅读/正文字号（字体），正文与标题联动"
          decreaseTestId={`${fontTestIdPrefix}-font-size-decrease`}
          increaseTestId={`${fontTestIdPrefix}-font-size-increase`}
          decreaseAriaLabel="减小阅读字号"
          increaseAriaLabel="增大阅读字号"
          onDecrease={onDecrease}
          onIncrease={onIncrease}
          decreaseDisabled={disabled || fontSize === 'sm'}
          increaseDisabled={disabled || fontSize === '7xl'}
          disabledTitle={disabled && disabledTitle ? disabledTitle : undefined}
        />
        <FontStepperPair
          theme={theme}
          label="界面"
          pairTitle="界面字号，列表与控件联动"
          decreaseTestId={`${fontTestIdPrefix}-ui-font-decrease`}
          increaseTestId={`${fontTestIdPrefix}-ui-font-increase`}
          decreaseAriaLabel="减小界面字号"
          increaseAriaLabel="增大界面字号"
          onDecrease={() => void adjustBriefingUIFontSize(-1)}
          onIncrease={() => void adjustBriefingUIFontSize(1)}
          decreaseDisabled={disabled || writingUIFontSize === 'sm'}
          increaseDisabled={disabled || writingUIFontSize === '7xl'}
          disabledTitle={disabled && disabledTitle ? disabledTitle : undefined}
        />
      </div>
    </div>
  )
}

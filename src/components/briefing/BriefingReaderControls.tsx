import { SwapPaintingButton } from '@/components/SwapPaintingButton'
import { CopyFullTextButton } from '@/components/CopyFullTextButton'
import { useStore } from '@/store'
import type { BriefingFontSize, BriefingTheme } from '@shared/index'

type Props = {
  theme: BriefingTheme
  fontSize: BriefingFontSize
  onDecrease: () => void
  onIncrease: () => void
  swapTestId: string
  fontTestIdPrefix: string
  disabled?: boolean
  disabledTitle?: string
  label?: string
  immersiveDisabled?: boolean
  belowTopNav?: boolean
  copyContent?: string
  copyTestId?: string
}

export function BriefingReaderControls({
  theme,
  fontSize,
  onDecrease,
  onIncrease,
  swapTestId,
  fontTestIdPrefix,
  disabled = false,
  disabledTitle,
  label = '阅读字号',
  immersiveDisabled = false,
  belowTopNav = false,
  copyContent,
  copyTestId,
}: Props) {
  const isAcademic = theme !== 'newspaper'
  const immersive = useStore((s) => s.immersiveMode)
  const toggleImmersive = useStore((s) => s.toggleImmersiveMode)
  const writingUIFontSize = useStore((s) => s.writingUIFontSize)
  const adjustBriefingUIFontSize = useStore((s) => s.adjustBriefingUIFontSize)
  const iconBtnCls = `pointer-events-auto !h-8 !w-8 ${isAcademic ? 'swap-btn' : 'swap-btn-newspaper flex items-center justify-center'}`
  const stepBtnCls = `pointer-events-auto h-7 w-7 min-h-[28px] min-w-[28px] rounded-full inline-flex items-center justify-center text-base font-medium leading-none transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
    isAcademic
      ? 'bg-[#1a120d]/90 text-[#f3e5cf] border border-parchment/40 hover:bg-ember hover:text-[#1a120d]'
      : 'bg-white text-[#1a1a1a] border border-[#1a1a1a]/30 hover:bg-[#1a1a1a]/10'
  }`
  const pairCls = `pointer-events-none flex items-center gap-0.5 rounded-full px-1 py-0.5 ${
    isAcademic ? 'bg-[#1a120d]/80 text-[#e8d5b7] border border-parchment/15' : 'bg-white/95 text-[#1a1a1a] border border-[#1a1a1a]/15'
  }`
  const pairLabelCls = 'pointer-events-none select-none text-xs font-medium'

  return (
    <div className={`pointer-events-none absolute ${belowTopNav ? 'top-[84px]' : 'top-4'} right-[148px] z-20 w-max max-w-[calc(100vw-2rem)] ${immersive ? 'group/reader -m-3 p-3' : ''}`}>
      <div
        data-testid="reader-controls"
        className={`pointer-events-none flex max-w-max flex-nowrap items-center gap-1 transition-opacity duration-200 [&_.swap-btn]:!h-8 [&_.swap-btn]:!w-8 ${immersive ? 'opacity-0 group-hover/reader:opacity-100 group-focus-within:opacity-100' : ''}`}
      >
        {isAcademic && (
          <SwapPaintingButton
            surface="briefing"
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
        <div className={pairCls} title="阅读字号，正文与标题联动">
          <span className={pairLabelCls}>阅读</span>
          <button
            type="button"
            data-testid={`${fontTestIdPrefix}-font-size-decrease`}
            disabled={disabled || fontSize === 'sm'}
            onClick={onDecrease}
            aria-label="减小阅读字号"
            className={stepBtnCls}
            title={disabled && disabledTitle ? disabledTitle : `减小${label}`}
          >
            −
          </button>
          <button
            type="button"
            data-testid={`${fontTestIdPrefix}-font-size-increase`}
            disabled={disabled || fontSize === '7xl'}
            onClick={onIncrease}
            aria-label="增大阅读字号"
            className={stepBtnCls}
            title={disabled && disabledTitle ? disabledTitle : `增大${label}`}
          >
            +
          </button>
        </div>
        <div className={pairCls} title="界面字号，列表与控件联动">
          <span className={pairLabelCls}>界面</span>
          <button
            type="button"
            data-testid={`${fontTestIdPrefix}-ui-font-decrease`}
            disabled={disabled || writingUIFontSize === 'sm'}
            onClick={() => void adjustBriefingUIFontSize(-1)}
            aria-label="减小界面字号"
            className={stepBtnCls}
            title={disabled && disabledTitle ? disabledTitle : '减小界面字号'}
          >
            −
          </button>
          <button
            type="button"
            data-testid={`${fontTestIdPrefix}-ui-font-increase`}
            disabled={disabled || writingUIFontSize === '7xl'}
            onClick={() => void adjustBriefingUIFontSize(1)}
            aria-label="增大界面字号"
            className={stepBtnCls}
            title={disabled && disabledTitle ? disabledTitle : '增大界面字号'}
          >
            +
          </button>
        </div>
      </div>
    </div>
  )
}

import type { BriefingTheme } from '@shared/index'

type Props = {
  theme: BriefingTheme
  label: string
  pairTitle: string
  decreaseTestId: string
  increaseTestId: string
  decreaseAriaLabel: string
  increaseAriaLabel: string
  onDecrease: () => void
  onIncrease: () => void
  decreaseDisabled?: boolean
  increaseDisabled?: boolean
  disabledTitle?: string
}

/** 简报与 Echo 共用的圆角胶囊字号步进器（pairCls + 圆形 −/+ 小圆钮）。 */
export function FontStepperPair({
  theme,
  label,
  pairTitle,
  decreaseTestId,
  increaseTestId,
  decreaseAriaLabel,
  increaseAriaLabel,
  onDecrease,
  onIncrease,
  decreaseDisabled = false,
  increaseDisabled = false,
  disabledTitle,
}: Props) {
  const isAcademic = theme !== 'newspaper'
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
    <div className={pairCls} title={pairTitle}>
      <span className={pairLabelCls}>{label}</span>
      <button
        type="button"
        data-testid={decreaseTestId}
        disabled={decreaseDisabled}
        onClick={onDecrease}
        aria-label={decreaseAriaLabel}
        className={stepBtnCls}
        title={decreaseDisabled && disabledTitle ? disabledTitle : decreaseAriaLabel}
      >
        −
      </button>
      <button
        type="button"
        data-testid={increaseTestId}
        disabled={increaseDisabled}
        onClick={onIncrease}
        aria-label={increaseAriaLabel}
        className={stepBtnCls}
        title={increaseDisabled && disabledTitle ? disabledTitle : increaseAriaLabel}
      >
        +
      </button>
    </div>
  )
}

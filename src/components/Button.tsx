import { ButtonHTMLAttributes, forwardRef } from 'react'
import type { BriefingTheme } from '@shared/index'
import { useStore } from '@/store'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'ghost'
  theme?: BriefingTheme
}

export const Button = forwardRef<HTMLButtonElement, Props>(
  ({ variant = 'primary', theme, className = '', children, ...rest }, ref) => {
    const globalTheme = useStore(s => s.briefingTheme)
    const isAcademic = (theme ?? globalTheme) !== 'newspaper'

    if (variant === 'ghost') {
      const ghostCls = isAcademic
        ? 'text-parchment/80 hover:text-parchment'
        : 'text-[#1a1a1a]/70 hover:text-[#1a1a1a]'
      return (
        <button ref={ref}
          className={`px-4 py-2 transition-colors ${ghostCls} ${className}`}
          {...rest}>
          {children}
        </button>
      )
    }

    const primaryCls = isAcademic
      ? `bg-ember text-ink
         shadow-[3px_3px_0_0_#3a5a6a]
         hover:shadow-[2px_2px_0_0_#3a5a6a]
         active:shadow-none`
      : `bg-white text-[#1a1a1a] border border-[#1a1a1a]/15
         shadow-[2px_2px_0_0_rgba(0,0,0,0.1)]
         hover:shadow-[1px_1px_0_0_rgba(0,0,0,0.1)]
         active:shadow-none`

    // Keep the native hit area stationary: translating on :active can put an
    // edge press outside the button before mouseup, cancelling the click.
    // The shrinking shadow still provides hover/press feedback.
    return (
      <button ref={ref}
        className={`relative inline-block px-6 py-2 font-sans
                    transition-shadow duration-100
                    ${primaryCls} ${className}`}
        {...rest}>
        {children}
      </button>
    )
  }
)
Button.displayName = 'Button'

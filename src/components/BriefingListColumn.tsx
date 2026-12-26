import type { ReactNode } from 'react'
import type { BriefingTheme } from '@shared/index'

interface Props {
  collapsed: boolean
  onToggle?: () => void
  theme: BriefingTheme
  width?: 44 | 56 | 64 | 80 // Tailwind spacing units (w-44=176px, w-56=224px, w-64=256px, w-80=320px); 44 for dates, 64 for writing, 80 for blog list
  title: string
  /** 折叠时也渲染 children（博客列折叠后要显示缩略图 rail 在这栏里）。
   *  默认 false：折叠即卸载内容——否则卡片会被压进 56px 窄栏，挤成一列碎字。 */
  renderWhenCollapsed?: boolean
  /** 标题行右侧、折叠按钮左侧的附加控件（如 demo 的 `i` 说明入口）。折叠态不渲染，避免 56px 窄栏塞两个按钮。 */
  headerExtra?: ReactNode
  stableScrollbar?: boolean
  uiFontSize?: string
  children: React.ReactNode
}

export function BriefingListColumn({ collapsed, onToggle, theme, width = 64, title, renderWhenCollapsed = false, headerExtra, stableScrollbar = false, uiFontSize, children }: Props) {
  const isAcademic = theme !== 'newspaper'

  const themeClasses = isAcademic
    ? {
        bg: 'border border-parchment/15 rounded-xl',
        border: '',
        headerText: 'text-parchment',
        text: 'text-parchment',
        toggle: 'text-parchment/60 hover:text-parchment',
        headerBorder: 'border-b border-[rgba(232,213,183,0.18)]',
      }
    : {
        bg: 'bg-[#e8e4de]',
        border: 'border-r border-[#c9c3b8]',
        headerText: 'text-[#2a1f1a]',
        text: 'text-[#1a1a1a]',
        toggle: 'text-[#4a3f37] hover:text-[#1a1a1a]',
        headerBorder: 'border-b border-[#c9c3b8]',
      }

  const widthClass = width === 80 ? 'w-80' : width === 56 ? 'w-56' : width === 44 ? 'w-44' : 'w-64'

  return (
    <aside
      data-testid="briefing-list-column"
      style={{ fontSize: uiFontSize }}
      className={`h-full flex flex-col transition-[width] duration-200 ease-out ${collapsed ? 'w-14 overflow-hidden' : widthClass} ${themeClasses.bg} ${themeClasses.border} ${themeClasses.text} z-[5]`}
    >
      <div className={`flex items-center ${collapsed ? 'flex-col justify-center gap-3 px-1 py-3' : 'justify-between px-3 py-4'} ${themeClasses.headerBorder}`}>
        {!collapsed && <span className={`${uiFontSize ? 'text-[0.9em]' : 'text-sm'} font-serif ${themeClasses.headerText}`}>{title}</span>}
        {!collapsed && (headerExtra || onToggle) && (
          <div className="flex items-center gap-1 shrink-0">
            {headerExtra}
            {onToggle && (
              <button
                data-testid="briefing-list-column-toggle"
                onClick={onToggle}
                aria-label={collapsed ? '展开列表' : '收起列表'}
                className={`w-7 h-7 min-w-[28px] min-h-[28px] rounded-full flex items-center justify-center text-sm transition-colors ${
                  isAcademic ? 'text-parchment/60 hover:text-parchment hover:bg-parchment/10' : 'text-[#2a1f1a]/60 hover:text-[#2a1f1a] hover:bg-[#1a1a1a]/5'
                }`}
                title={collapsed ? '展开列表' : '收起列表'}
              >
                {collapsed ? '▶' : '◀'}
              </button>
            )}
          </div>
        )}
        {collapsed && onToggle && (
          <button
            data-testid="briefing-list-column-toggle"
            onClick={onToggle}
            aria-label="展开列表"
            className={`w-7 h-7 min-w-[28px] min-h-[28px] rounded-full flex items-center justify-center text-sm transition-colors ${
              isAcademic ? 'text-parchment/60 hover:text-parchment hover:bg-parchment/10' : 'text-[#2a1f1a]/60 hover:text-[#2a1f1a] hover:bg-[#1a1a1a]/5'
            }`}
            title="展开列表"
          >
            ▶
          </button>
        )}
        {collapsed && (
          <span
            data-testid="briefing-list-collapsed-label"
            className={`[writing-mode:vertical-rl] select-none text-xs font-serif tracking-widest ${themeClasses.headerText}`}
          >
            {title}
          </span>
        )}
      </div>
      {collapsed && !renderWhenCollapsed ? (
        <div className="flex-1 min-h-0" />
      ) : (
        <div
          className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${collapsed ? 'overflow-x-hidden' : ''}`}
          style={{ willChange: 'transform', transform: 'translateZ(0)', scrollbarGutter: stableScrollbar ? 'stable' : undefined }}
        >
          {children}
        </div>
      )}
    </aside>
  )
}

import { useStore } from '@/store'
import type { BriefingTheme } from '@shared/index'
import { BriefingThemeToggle } from './briefing/BriefingThemeToggle'
import { companionPickerTarget } from '@/lib/companion-picker'
import { withStudySaved } from '@/lib/study-navigation'

interface Props {
  collapsed: boolean
  onToggle: () => void
  theme: BriefingTheme
  onSourceSelect?: () => void
}

export function AnthropicIcon() {
  return (
    <svg
      data-testid="briefing-source-icon-anthropic"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
    >
      <path
        fill="#d97757"
        fillRule="evenodd"
        d="M12 3 21 21h-4.2l-1.6-3.8H8.8L7.2 21H3L12 3Zm0 5.6 1.7 5h-3.4l1.7-5Z"
      />
    </svg>
  )
}

export function StudyIcon() {
  return (
    <svg
      data-testid="briefing-source-icon-study"
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
    >
      <defs>
        <linearGradient id="study-flame-outer-gradient" x1="7" y1="4" x2="17" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f6c85f" />
          <stop offset="0.55" stopColor="#d97757" />
          <stop offset="1" stopColor="#c94b64" />
        </linearGradient>
      </defs>
      <g
        data-testid="study-icon-flame"
        stroke="url(#study-flame-outer-gradient)"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 2.8c.45 2.1-2.15 3.35-2.15 5.55a2.15 2.15 0 0 0 4.3 0c0-1.1-.65-2.05-1.2-2.85 1.75.85 3.05 2.25 3.05 4.05a4 4 0 0 1-7.95.55c-.3-2.95 2.7-4.85 3.95-7.3Z" />
      </g>
      <g
        data-testid="study-icon-book"
        stroke="url(#study-flame-outer-gradient)"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3 14.1c2.65-.65 5.35-.2 7.65 1.35v5.35c-2.3-1.55-5-2-7.65-1.35v-5.35Z" />
        <path d="M21 14.1c-2.65-.65-5.35-.2-7.65 1.35v5.35c2.3-1.55 5-2 7.65-1.35v-5.35Z" />
        <path d="M12 15.45v5.35" />
      </g>
    </svg>
  )
}

export function BriefingSourceSidebar({ collapsed, onToggle, theme, onSourceSelect }: Props) {
  const source = useStore((s) => s.briefingSource)
  const setSource = useStore((s) => s.setBriefingSource)
  const picker = useStore((s) => s.writingCompanionPicker)
  const goto = useStore((s) => s.goto)
  const currentPage = useStore((s) => s.currentPage)

  // 对照挑选器语境下的来源点击拦截（spec 2026-09-16）：
  // 对照 tab 下点「写作」= 左栏换写作树挑选器（不跳转）；再点「写作」或当前栏目 = 回文章列表。
  const handleNavClick = async (id: string) => {
    const s = useStore.getState()
    if (id === 'writing') {
      if (s.writingCompanionPicker) { s.closeWritingCompanionPicker(); return }
      const target = companionPickerTarget({
        briefingSource: s.briefingSource,
        articlePanelMode: s.articlePanelMode,
        articleAssistantGuideCollapsed: s.articleAssistantGuideCollapsed,
        anthropicReaderFilePath: s.anthropicReaderFilePath,
        activeBookChapterPath: s.activeChapter?.path ?? null,
      })
      if (target) {
        if (s.articleAssistantGuideCollapsed) s.setArticleAssistantGuideCollapsed(false)
        s.openWritingCompanionPicker(target)
        return
      }
    } else if (s.writingCompanionPicker && id === s.briefingSource) {
      s.closeWritingCompanionPicker()
      return
    }
    await withStudySaved(async () => {
      await setSource(id as typeof source)
      if (useStore.getState().currentPage === 'study') await goto('briefing')
      onSourceSelect?.()
    })
  }
  const plate = useStore((s) => s.paintingPlateEnabled)
  const painting = useStore((s) => s.currentPaintings.briefing)
  const togglePlate = useStore((s) => s.togglePaintingPlate)
  const isAcademic = theme !== 'newspaper'

  const themeClasses = isAcademic
    ? {
        bg: 'border border-parchment/15 rounded-xl',
        border: '',
        headerText: 'text-parchment',
        text: 'text-parchment',
        toggle: 'text-parchment/80 hover:text-parchment',
        active: 'bg-[#f6e3d3] text-[#a84326]',
        inactive: 'text-parchment/80 hover:bg-[rgba(232,213,183,0.06)]',
        headerBorder: 'border-b border-[rgba(232,213,183,0.18)]',
        railBorder: 'border-t border-[rgba(232,213,183,0.18)]',
      }
    : {
        bg: 'bg-[#e8e4de]',
        border: 'border-r border-[#c9c3b8]',
        headerText: 'text-[#2a1f1a]',
        text: 'text-[#1a1a1a]',
        toggle: 'text-[#4a3f37] hover:text-[#1a1a1a]',
        active: 'bg-[#8a3a3a]/10 text-[#8a3a3a]',
        inactive: 'text-[#2a1f1a]/70 hover:bg-[rgba(0,0,0,0.04)]',
        headerBorder: 'border-b border-[#c9c3b8]',
        railBorder: 'border-t border-[#c9c3b8]',
      }

  const base = `w-full border-l-[3px] border-transparent text-left py-2 transition-colors flex items-center gap-3 ${collapsed ? 'justify-center px-2' : 'px-3'} ${collapsed ? '' : 'rounded'}`

  const navItems = [
    {
      id: 'study',
      label: '学习',
      icon: StudyIcon,
      testId: 'briefing-source-study',
    },
    {
      id: 'writing',
      label: '写作',
      icon: () => <span>✍️</span>,
      testId: 'briefing-source-writing',
    },
    {
      id: 'anthropic',
      label: '博客',
      icon: AnthropicIcon,
      testId: 'briefing-source-anthropic',
    },
    {
      id: 'book',
      label: '书籍',
      icon: () => <span>📚</span>,
      testId: 'briefing-source-book',
    },
  ] as const

  return (
    <aside
      data-testid="briefing-source-sidebar"
      className={`h-full flex flex-col transition-[width] duration-200 ease-out ${collapsed ? 'w-14 overflow-hidden' : 'w-40'} ${themeClasses.bg} ${themeClasses.border} ${themeClasses.text} z-[5]`}
    >
      <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between'} px-3 py-4 ${themeClasses.headerBorder}`}>
        {!collapsed && <span className={`text-sm font-serif ${themeClasses.headerText}`}>来源</span>}
        <button
          data-testid="briefing-sidebar-toggle"
          onClick={onToggle}
          aria-label={collapsed ? '展开来源栏' : '折叠来源栏'}
          className={`w-7 h-7 min-w-[28px] min-h-[28px] rounded-full inline-flex items-center justify-center text-xs transition-colors ${themeClasses.toggle}`}
          title={collapsed ? '展开来源栏' : '折叠来源栏'}
        >
          {collapsed ? '▶' : '◀'}
        </button>
      </div>
      <nav className="flex-1 p-2 space-y-2">
        {navItems.map((item) => {
          const Icon = item.icon
          // picker 打开时来源未切换（仍是博客栏目），active 样式移到「写作」上提示挑选模式
          const currentSource = currentPage === 'study' ? 'study' : source
          const isCurrent = currentPage !== 'settings' && currentSource === item.id
          const isActive = currentPage !== 'settings' && (picker ? item.id === 'writing' : isCurrent)
          return (
            <button
              key={item.id}
              data-testid={item.testId}
              aria-current={isCurrent ? 'page' : undefined}
              aria-label={item.label}
              onClick={() => void handleNavClick(item.id)}
              className={`${base} ${isActive ? `${themeClasses.active} ${
                isAcademic
                  ? 'border-[#d97757] rounded-none border-l-[3px]'
                  : 'border-[#8a3a3a] rounded-none border-l-[3px]'
              }` : themeClasses.inactive}`}
              title={item.label}
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center leading-none"><Icon /></span>
              {!collapsed && <span>{item.label}</span>}
            </button>
          )
        })}
      </nav>
      <div
        data-testid="briefing-rail-controls"
        className={`flex flex-col items-center gap-2 p-2 ${themeClasses.railBorder}`}
      >
        <button type="button" data-testid="briefing-settings-button" aria-label="设置"
          disabled={currentPage === 'settings'}
          onClick={() => void withStudySaved(() => goto('settings'))}
          className={`w-8 h-8 min-w-[32px] min-h-[32px] rounded-full border flex items-center justify-center transition-colors ${isAcademic ? 'border-parchment/25 text-parchment/80 hover:text-parchment' : 'border-[#2a1f1a]/25 text-[#4a3f37] hover:text-[#1a1a1a]'}`}
          title="设置">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="w-4 h-4"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21h-4v-.08A1.7 1.7 0 0 0 8.94 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.57 15 1.7 1.7 0 0 0 3 14H3v-4h.08A1.7 1.7 0 0 0 4.6 8.94a1.7 1.7 0 0 0-.34-1.88L4.2 7l2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.57 1.7 1.7 0 0 0 10 3V3h4v.08A1.7 1.7 0 0 0 15.06 4.6a1.7 1.7 0 0 0 1.88-.34L17 4.2 19.83 7l-.06.06A1.7 1.7 0 0 0 19.43 9 1.7 1.7 0 0 0 21 10h.08v4H21a1.7 1.7 0 0 0-1.6 1Z"/></svg>
        </button>

        {/* Painting plate — academic only */}
        {isAcademic && painting && (
          <button type="button" data-testid="painting-plate-toggle" aria-pressed={plate}
            aria-label="并置画框"
            onClick={() => void togglePlate()}
            className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
              plate
                ? 'border-ember/60 text-ember bg-ember/10'
                : 'border-parchment/25 text-parchment/80'
            }`}
            title="并置画框">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
              <rect x="3" y="5" width="18" height="14" rx="1"/><rect x="6.5" y="8" width="11" height="8"/>
            </svg>
          </button>
        )}

        {/* Spacer — pushes navigation controls to bottom */}
        <div className="flex-1" />

        {/* Back to cover */}
        <button
          type="button"
          data-testid="briefing-back-to-cover"
          aria-label="返回封面"
          onClick={() => void withStudySaved(() => goto('cover'))}
          className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
            isAcademic ? 'border-parchment/25 text-parchment/80 hover:text-parchment hover:border-parchment/40' : 'border-[#2a1f1a]/25 text-[#4a3f37] hover:text-[#1a1a1a]'
          }`}
          title="返回封面"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
            <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
            <polyline points="9 22 9 12 15 12 15 22"/>
          </svg>
        </button>

        {/* Theme toggle */}
        <BriefingThemeToggle />
      </div>
    </aside>
  )
}

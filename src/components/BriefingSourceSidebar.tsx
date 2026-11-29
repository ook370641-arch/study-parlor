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

function AnthropicIcon() {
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

function StudyIcon() {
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
          <stop offset="0" stopColor="#fde68a" />
          <stop offset="0.32" stopColor="#fb923c" />
          <stop offset="0.68" stopColor="#f43f5e" />
          <stop offset="1" stopColor="#a855f7" />
        </linearGradient>
        <linearGradient id="study-flame-inner-gradient" x1="11" y1="12" x2="13" y2="17" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff7ae" />
          <stop offset="0.55" stopColor="#ffd166" />
          <stop offset="1" stopColor="#ff8a5c" />
        </linearGradient>
        <radialGradient id="study-flame-halo-gradient">
          <stop offset="0" stopColor="#fb923c" stopOpacity="0.42" />
          <stop offset="0.58" stopColor="#f43f5e" stopOpacity="0.13" />
          <stop offset="1" stopColor="#a855f7" stopOpacity="0" />
        </radialGradient>
        <filter id="study-flame-glow" x="-80%" y="-80%" width="260%" height="260%">
          <feDropShadow dx="0" dy="0" stdDeviation="0.65" floodColor="#ff8a5c" floodOpacity="0.75" />
        </filter>
      </defs>
      <circle cx="12" cy="12" r="10" fill="url(#study-flame-halo-gradient)" />
      <g filter="url(#study-flame-glow)">
        <path
          d="M12 3.2c.7 3.1-2.8 4.3-2.8 7.2a2.8 2.8 0 0 0 5.6 0c0-1.5-.8-2.7-1.5-3.8 2.3 1.1 4.2 3.2 4.2 6a5.5 5.5 0 1 1-11 0c0-4.2 3.5-6.4 5.5-9.4Z"
          fill="url(#study-flame-outer-gradient)"
          stroke="#ffe3a3"
          strokeOpacity="0.45"
          strokeWidth="0.35"
          strokeLinejoin="round"
        />
        <path d="M12 12.1c.5 1.2-1 1.8-1 3a1 1 0 0 0 2 0c0-1.2-.5-2.2-1-3Z" fill="url(#study-flame-inner-gradient)" />
        <path d="M10.7 5.7c-.5 1.5-1.8 2.5-2.1 3.8" stroke="white" strokeOpacity="0.48" strokeWidth="0.55" strokeLinecap="round" />
      </g>
      <path d="M18.6 2.8v2.4M17.4 4h2.4" stroke="#7dd3fc" strokeWidth="0.8" strokeLinecap="round" />
      <path d="M5.1 5.2v1.6M4.3 6h1.6" stroke="#fde68a" strokeWidth="0.7" strokeLinecap="round" />
      <circle cx="18.8" cy="17.7" r="0.6" fill="#c084fc" />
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
        toggle: 'text-parchment/60 hover:text-parchment',
        active: 'bg-ember/10 text-ember',
        inactive: 'text-parchment/70 hover:bg-[rgba(232,213,183,0.06)]',
        headerBorder: 'border-b border-[rgba(232,213,183,0.18)]',
        railBorder: 'border-t border-[rgba(232,213,183,0.18)]',
      }
    : {
        bg: 'bg-[#e8e4de]',
        border: 'border-r border-[#c9c3b8]',
        headerText: 'text-[#2a1f1a]',
        toggle: 'text-[#2a1f1a]/60 hover:text-[#2a1f1a]',
        active: 'bg-[#8a3a3a]/10 text-[#8a3a3a]',
        inactive: 'text-[#2a1f1a]/70 hover:bg-[rgba(0,0,0,0.04)]',
        headerBorder: 'border-b border-[#c9c3b8]',
        railBorder: 'border-t border-[#c9c3b8]',
      }

  const base = `w-full border-l-[3px] border-transparent text-left py-2 transition-colors flex items-center gap-3 focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:underline focus-visible:underline-offset-4 ${collapsed ? 'justify-center px-2' : 'px-3'} ${collapsed ? '' : 'rounded'}`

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
      className={`h-full flex flex-col transition-[width] duration-200 ease-out ${collapsed ? 'w-14 overflow-hidden' : 'w-40'} ${themeClasses.bg} ${themeClasses.border} z-[5]`}
    >
      <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between'} px-3 py-4 ${themeClasses.headerBorder}`}>
        {!collapsed && <span className={`text-sm font-serif ${themeClasses.headerText}`}>来源</span>}
        <button
          data-testid="briefing-sidebar-toggle"
          onClick={onToggle}
          className={themeClasses.toggle}
          title={collapsed ? '展开' : '折叠'}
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
          className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${isAcademic ? 'border-parchment/25 text-parchment/50 hover:text-parchment' : 'border-[#2a1f1a]/25 text-[#2a1f1a]/50'}`}
          title="设置">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="w-4 h-4"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21h-4v-.08A1.7 1.7 0 0 0 8.94 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.57 15 1.7 1.7 0 0 0 3 14H3v-4h.08A1.7 1.7 0 0 0 4.6 8.94a1.7 1.7 0 0 0-.34-1.88L4.2 7l2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.57 1.7 1.7 0 0 0 10 3V3h4v.08A1.7 1.7 0 0 0 15.06 4.6a1.7 1.7 0 0 0 1.88-.34L17 4.2 19.83 7l-.06.06A1.7 1.7 0 0 0 19.43 9 1.7 1.7 0 0 0 21 10h.08v4H21a1.7 1.7 0 0 0-1.6 1Z"/></svg>
        </button>

        {/* Painting plate — academic only */}
        {isAcademic && painting && (
          <button type="button" data-testid="painting-plate-toggle" aria-pressed={plate}
            onClick={() => void togglePlate()}
            className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
              plate
                ? 'border-ember/60 text-ember bg-ember/10'
                : 'border-parchment/25 text-parchment/50'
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
            isAcademic ? 'border-parchment/25 text-parchment/50 hover:text-parchment hover:border-parchment/40' : 'border-[#2a1f1a]/25 text-[#2a1f1a]/50 hover:text-[#2a1f1a]'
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

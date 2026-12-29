import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { BriefingTheme } from '@shared/index'
import { useStore } from '@/store'
import { companionPickerTarget } from '@/lib/companion-picker'
import { withStudySaved } from '@/lib/study-navigation'
import { BriefingThemeToggle } from './briefing/BriefingThemeToggle'
import { AnthropicIcon, StudyIcon } from './BriefingSourceSidebar'

interface BriefingIconDockProps {
  theme: BriefingTheme
  dirCollapsed: boolean
  onDirToggleClick: (event: React.MouseEvent<HTMLButtonElement>) => void
  hidden?: boolean
}

function WritingDockIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  )
}

function BookDockIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" />
    </svg>
  )
}

/** 夜航简报方案一：64px 常驻纯图标坞；◧ 开关共享 40px 顶栏左格（portal 进顶栏左槽，槽内 left:18 top:6 即全局 (18,6)）。 */
export function BriefingIconDock({ theme, dirCollapsed, onDirToggleClick, hidden = false }: BriefingIconDockProps) {
  const source = useStore((s) => s.briefingSource)
  const setSource = useStore((s) => s.setBriefingSource)
  const picker = useStore((s) => s.writingCompanionPicker)
  const goto = useStore((s) => s.goto)
  const currentPage = useStore((s) => s.currentPage)
  const settingsReturnTo = useStore((s) => s.settingsReturnTo)
  const isSettingsActive = currentPage === 'settings' && settingsReturnTo !== 'echo'
  const plate = useStore((s) => s.paintingPlateEnabled)
  const painting = useStore((s) => s.currentPaintings.briefing)
  const togglePlate = useStore((s) => s.togglePaintingPlate)
  const isAcademic = theme !== 'newspaper'
  const [titleBarSlot, setTitleBarSlot] = useState<HTMLElement | null>(null)
  useEffect(() => {
    setTitleBarSlot(document.getElementById('app-titlebar-left-slot'))
  }, [])

  // 对照挑选器语境下的来源点击拦截（与 BriefingSourceSidebar 同一契约）：
  const handleNavClick = async (id: string) => {
    if (useStore.getState().currentPage === 'settings') {
      await withStudySaved(async () => {
        await setSource(id as typeof source)
        await goto('briefing')
      })
      return
    }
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
        const p = useStore.getState().currentPage
        if (p === 'study' || p === 'settings') await goto('briefing')
    })
  }

  const navItems = [
    { id: 'study', label: '学习', subtitle: 'Bloom 导师', icon: StudyIcon },
    { id: 'writing', label: '写作', subtitle: '纸墨工坊', icon: WritingDockIcon },
    { id: 'anthropic', label: '博客', subtitle: 'Anthropic', icon: AnthropicIcon },
    { id: 'book', label: '书籍', subtitle: '深读书架', icon: BookDockIcon },
  ] as const

  const iconBtnStyle = isAcademic
    ? 'border-parchment/20 text-parchment/85 hover:text-parchment hover:border-parchment/40'
    : 'border-[#2a1f1a]/20 text-[#4a3f37] hover:text-[#1a1a1a]'

  const toggleSlot = (
      <div data-testid="briefing-dir-toggle-slot" className="app-drag-region relative h-10 w-16 shrink-0">
        <button
          type="button"
          data-testid="briefing-dir-toggle"
          aria-expanded={!dirCollapsed}
          aria-label={dirCollapsed ? '展开目录列' : '收起目录列'}
          title={dirCollapsed ? '展开目录列' : '收起目录列'}
          onClick={onDirToggleClick}
          className={`app-no-drag absolute flex items-center justify-center transition-colors ${
            dirCollapsed
              ? (isAcademic ? 'text-parchment/80 hover:bg-parchment/10 hover:text-parchment' : 'text-[#5c5046] hover:bg-black/5')
              : (isAcademic ? 'bg-ember/15 text-[#f2a487] hover:bg-ember/25' : 'bg-[#8a3a3a]/10 text-[#8a3a3a]')
          }`}
          style={{ left: 18, top: 6, width: 28, height: 28, borderRadius: 8 }}
        >
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/></svg>
        </button>
      </div>
  )

  return (
    <aside
      data-testid="briefing-icon-dock"
      aria-label="简报图标坞"
      style={{
        display: hidden ? 'none' : 'flex',
        width: 64,
        flexShrink: 0,
        ...(isAcademic
          ? { backgroundColor: 'rgba(19,14,10,0.42)', backdropFilter: 'blur(18px)', borderRight: '1px solid rgba(232,213,183,0.08)' }
          : { backgroundColor: '#e8e4de', borderRight: '1px solid #c9c3b8' }),
      }}
      className={`relative z-20 h-full flex-col items-center text-left ${isAcademic ? 'text-parchment' : 'text-[#1a1a1a]'}`}
    >
      {/* 固定开关槽位：AppTitleBar 存在时 portal 进顶栏左格共享同一 40px 高度带；独立渲染时原位回退 */}
      {titleBarSlot ? createPortal(toggleSlot, titleBarSlot) : toggleSlot}

      <nav aria-label="简报来源图标" className="mt-3.5 flex flex-col items-center gap-3">
        {navItems.map((item) => {
          const Icon = item.icon
          const currentSource = currentPage === 'study' ? 'study' : source
          const isCurrent = currentPage !== 'settings' && currentSource === item.id
          const isActive = currentPage !== 'settings' && (picker ? item.id === 'writing' : isCurrent)
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`briefing-dock-${item.id}`}
              data-source={item.id}
              aria-current={isCurrent ? 'page' : undefined}
              aria-label={item.label}
              onClick={() => void handleNavClick(item.id)}
              title={`${item.label} · ${item.subtitle}`}
              className={`flex h-[42px] w-[42px] items-center justify-center rounded-xl border-0 transition-colors ${
                isActive
                  ? (isAcademic ? 'bg-ember/20 text-[#f2a487]' : 'bg-[#8a3a3a]/10 text-[#8a3a3a]')
                  : (isAcademic ? 'bg-transparent text-parchment/70 hover:bg-parchment/10 hover:text-parchment' : 'bg-transparent text-[#5c5046] hover:bg-black/5 hover:text-[#2a1f1a]')
              }`}
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center leading-none"><Icon /></span>
            </button>
          )
        })}
      </nav>

      <div
        data-testid="briefing-rail-controls"
        className={`mt-auto flex w-full flex-col items-center gap-2 border-t px-2 pb-3 pt-2 ${isAcademic ? 'border-[rgba(232,213,183,0.10)]' : 'border-[#c9c3b8]'}`}
      >
        <button type="button" data-testid="briefing-settings-button" aria-label="设置"
          aria-current={isSettingsActive ? 'page' : undefined}
          onClick={() => { if (!isSettingsActive) void withStudySaved(() => goto('settings')) }}
          className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${isSettingsActive ? (isAcademic ? 'bg-ember/20 text-[#f2a487] border-ember/40' : 'bg-[#8a3a3a]/10 text-[#8a3a3a] border-[#8a3a3a]/30') : iconBtnStyle}`}
          title="设置">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-4 w-4"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21h-4v-.08A1.7 1.7 0 0 0 8.94 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.57 15 1.7 1.7 0 0 0 3 14H3v-4h.08A1.7 1.7 0 0 0 4.6 8.94a1.7 1.7 0 0 0-.34-1.88L4.2 7l2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.57 1.7 1.7 0 0 0 10 3V3h4v.08A1.7 1.7 0 0 0 15.06 4.6a1.7 1.7 0 0 0 1.88-.34L17 4.2 19.83 7l-.06.06A1.7 1.7 0 0 0 19.43 9 1.7 1.7 0 0 0 21 10h.08v4H21a1.7 1.7 0 0 0-1.6 1Z"/></svg>
        </button>

        {isAcademic && painting && (
          <button type="button" data-testid="painting-plate-toggle" aria-pressed={plate}
            aria-label="并置画框"
            onClick={() => void togglePlate()}
            className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
              plate
                ? 'border-ember/60 text-ember bg-ember/10'
                : 'border-parchment/25 text-parchment/80 hover:text-parchment'
            }`}
            title="并置画框">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
              <rect x="3" y="5" width="18" height="14" rx="1"/><rect x="6.5" y="8" width="11" height="8"/>
            </svg>
          </button>
        )}

        <button
          type="button"
          data-testid="briefing-back-to-cover"
          aria-label="返回封面"
          onClick={() => void withStudySaved(() => goto('cover'))}
          className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${iconBtnStyle}`}
          title="返回封面"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
            <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
            <polyline points="9 22 9 12 15 12 15 22"/>
          </svg>
        </button>

        <BriefingThemeToggle />
      </div>
    </aside>
  )
}

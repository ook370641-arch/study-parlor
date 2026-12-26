import { useEffect, useRef, useState } from 'react'
import { useStore } from '@/store'
import { GuideSidebar } from './GuideSidebar'
import { ChatWindow } from './ChatWindow'
import { ArticleDivider } from './ArticleDivider'
import { ArticleGuideTabs } from './ArticleGuideTabs'
import type { BookGuideContext, BriefingTheme } from '@shared/index'

interface Props {
  articleType: 'anthropic-article' | 'book-chapter'
  parentPath: string
  articleTitle?: string
  articleContent: string
  showGuide?: boolean
  theme?: BriefingTheme
  source?: 'anthropic' | 'book'
  bookContext?: BookGuideContext
}

export function ArticleAssistantPanel({ articleType, parentPath, articleTitle, articleContent, showGuide = true, theme = 'academic', source, bookContext }: Props) {
  const contextId = useStore((s) => s.assistantSession?.contextId ?? null)
  const isOpen = useStore((s) => s.assistantSession?.isOpen ?? false)
  const floating = useStore((s) => s.assistantPlacement === 'floating' || !source)
  const hasPendingSelection = useStore((s) => !!s.assistantSession?.pendingSelection)
  const openAssistantSession = useStore((s) => s.openAssistantSession)
  const persistAssistantState = useStore((s) => s.persistAssistantState)
  const setAssistantSelection = useStore((s) => s.setAssistantSelection)
  const toggleAssistantOpen = useStore((s) => s.toggleAssistantOpen)
  const guideWidth = useStore((s) => s.articleAssistantGuideWidth)
  const guideCollapsed = useStore((s) => s.articleAssistantGuideCollapsed)
  const setArticleAssistantGuideWidth = useStore((s) => s.setArticleAssistantGuideWidth)
  const setArticleAssistantGuideCollapsed = useStore((s) => s.setArticleAssistantGuideCollapsed)
  const immersive = useStore((s) => s.immersiveMode)
  const containerRef = useRef<HTMLDivElement>(null)
  const prevPath = useRef<string | null>(null)
  const [resizing, setResizing] = useState(false)

  // Open session when parentPath changes (or on first mount)
  useEffect(() => {
    if (prevPath.current !== parentPath) {
      const prev = prevPath.current
      prevPath.current = parentPath
      // Persist the previous session before switching, but keep it in memory/disk so it can be restored
      if (prev && useStore.getState().assistantSession) {
        persistAssistantState()
      }
      openAssistantSession({ contextId: parentPath, contextType: articleType, articleTitle, articleContent, bookContext })
    }
    return () => {
      // Persist but do NOT close/clear the session, so switching back restores it from memory + disk.
      persistAssistantState()
    }
  }, [parentPath]) // intentionally narrow deps — only remount on path change

  // Listen for text selection — 仅文章容器（.briefing-article-body）内的选区
  // 算「文章选段」；聊天窗/导读栏内的选字不触发 pendingSelection。
  useEffect(() => {
    const onMouseUp = (e: MouseEvent) => {
      if (!(e.target as HTMLElement | null)?.closest?.('.briefing-article-body')) return
      // Small delay to let the selection settle
      setTimeout(() => {
        const sel = window.getSelection()?.toString().trim()
        if (sel && sel.length > 0) {
          setAssistantSelection(sel)
        }
      }, 0)
    }
    document.addEventListener('mouseup', onMouseUp)
    return () => document.removeEventListener('mouseup', onMouseUp)
  }, [setAssistantSelection])

  // Don't render until session is ready for this parentPath
  if (!contextId || contextId !== parentPath) return null

  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1000
  const maxGuideWidth = (vw: number) => Math.min(vw * 0.45, vw < 1600 ? 280 : vw)
  const sidebarWidth = !showGuide || guideCollapsed ? 0 : Math.max(200, Math.min(guideWidth, maxGuideWidth(viewportWidth)))
  const sidebarAssistantVisible = showGuide && !guideCollapsed && !floating && isOpen
  const isAcademic = theme !== 'newspaper'

  return (
    <div ref={containerRef} data-testid="article-assistant-panel" className="relative z-[5] flex h-full shrink-0">
      {showGuide && (
        <>
          <ArticleDivider
            collapsed={guideCollapsed}
            onToggleCollapse={() => setArticleAssistantGuideCollapsed(!guideCollapsed)}
            onResize={(width) => {
              const maxWidth = maxGuideWidth(typeof window !== 'undefined' ? window.innerWidth : 1000)
              if (width < 40) {
                setArticleAssistantGuideCollapsed(true)
              } else {
                setArticleAssistantGuideCollapsed(false)
                setArticleAssistantGuideWidth(Math.min(width, maxWidth))
              }
            }}
            onResizeStart={() => setResizing(true)}
            onResizeEnd={() => setResizing(false)}
            theme={theme}
          />
          <div className={`h-full overflow-hidden ${resizing ? '' : guideCollapsed ? 'transition-[width] duration-200 ease-in' : 'transition-[width] duration-300 ease-out'}`} style={{ width: sidebarWidth }}>
            {source ? <ArticleGuideTabs source={source} theme={theme} /> : <GuideSidebar theme={theme} />}
          </div>
        </>
      )}
      {/* Vertical tab to toggle chat window */}
      {!sidebarAssistantVisible && (
        <button
          type="button"
          data-testid="article-assistant-tab"
          onClick={toggleAssistantOpen}
          aria-label={isOpen ? '关闭旁读' : '打开旁读'}
          className={`absolute top-24 z-40 flex h-28 w-7 items-center justify-center rounded-l border border-r-0 ${isAcademic ? 'border-parchment/20 bg-ink/80 hover:bg-ink/90' : 'border-[#d8d0c4] bg-white text-[#2a2420] hover:bg-[#f5f2ed]'} ${immersive ? 'opacity-0 hover:opacity-100 transition-opacity duration-200' : 'transition-colors'}`}
          style={{ right: sidebarWidth }}
          title={isOpen ? '关闭旁读' : '打开旁读'}
        >
          <span
            className={`select-none text-xs tracking-widest ${isAcademic ? 'text-parchment/85' : 'text-[#2a2420]'}`}
            style={{ writingMode: 'vertical-rl' }}
          >
            旁读
          </span>
          {hasPendingSelection && !isOpen && (
            <span className="absolute top-1 right-0.5 w-2 h-2 rounded-full bg-ember" />
          )}
        </button>
      )}
      {floating && <ChatWindow />}
    </div>
  )
}

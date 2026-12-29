import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '@/store'
import { AcademicStageBackdrop } from '@/components/AcademicStageBackdrop'
import { BriefingReaderControls } from '@/components/briefing/BriefingReaderControls'
import { BriefingIconDock } from '@/components/BriefingIconDock'
import { AnthropicBlogPanel } from '@/components/anthropic/AnthropicBlogPanel'
import { BookPanel } from '@/components/books/BookPanel'
import { WritingListColumn } from '@/components/writing/WritingListColumn'
import { WritingBoard } from '@/components/writing/WritingBoard'
import { WritingWall } from '@/components/writing/WritingWall'
import { NoteBoard } from '@/components/notes/NoteBoard'
import { NotesWall } from '@/components/notes/NotesWall'
import { WritingAssistantPanel } from '@/components/writing-assistant/WritingAssistantPanel'
import {
  ACADEMIC_BODY_STYLES,
  NEWSPAPER_BODY_STYLES,
  ACADEMIC_HEADING_STYLES,
  NEWSPAPER_HEADING_STYLES,
  BRIEFING_LIST_STYLES,
  BRIEFING_QUOTE_SIZES,
} from '@/lib/briefing-font-size'
import { writingRootOf } from '@/lib/writing-tree-utils'
import { StudySourcePanel } from '@/components/study/StudySourcePanel'
import { StudyWall } from '@/components/study/StudyWall'
import { StudyTopicBoard } from '@/components/study/StudyTopicBoard'
import { Settings } from '@/pages/Settings'
import { SettingsNav } from '@/components/settings/SettingsNav'

export const BRIEFING_DIR_COLLAPSED_STORAGE_KEY = 'briefing-dir-collapsed'
const PEEK_OPEN_DELAY_MS = 170
const PEEK_CLOSE_DELAY_MS = 340

function readInitialDirCollapsed(): boolean {
  try { return window.localStorage.getItem(BRIEFING_DIR_COLLAPSED_STORAGE_KEY) === '1' } catch { return false }
}

function persistDirCollapsed(collapsed: boolean) {
  try { window.localStorage.setItem(BRIEFING_DIR_COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0') } catch { /* 忽略隐私模式写入失败 */ }
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || typeof el.tagName !== 'string') return false
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || Boolean(el.isContentEditable) || el.getAttribute?.('contenteditable') === 'true' || Boolean(el.closest?.('[contenteditable="true"]'))
}

function isInPeekZone(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('[data-testid="briefing-dir-toggle"]') || target.closest('[data-testid="briefing-dir-peek"]'))
}

export function Briefing() {
  const theme = useStore((s) => s.briefingTheme)
  const fontSize = useStore((s) => s.briefingFontSize)
  const writingUISize = useStore((s) => s.writingUIFontSize)
  const increaseBriefingFontSize = useStore((s) => s.increaseBriefingFontSize)
  const decreaseBriefingFontSize = useStore((s) => s.decreaseBriefingFontSize)
  const htmlDeleteMode = useStore((s) => s.htmlDeleteMode)
  const source = useStore((s) => s.briefingSource)
  const writingTab = useStore((s) => s.writingListTab)
  const writingWallVisible = useStore((s) => s.writingWallVisible)
  const writingFilePath = useStore((s) => s.writingFile?.path)
  const immersive = useStore((s) => s.immersiveMode)
  const exitImmersiveMode = useStore((s) => s.exitImmersiveMode)
  const studySelectedDirName = useStore((s) => s.studySelectedDirName)
  const currentPage = useStore((s) => s.currentPage)
  const isBriefingSettings = currentPage === 'settings'

  const [dirCollapsed, setDirCollapsed] = useState(readInitialDirCollapsed)
  const [peekOpen, setPeekOpen] = useState(false)
  const [dirHostEl, setDirHostEl] = useState<HTMLDivElement | null>(null)
  const [peekHostEl, setPeekHostEl] = useState<HTMLDivElement | null>(null)
  const dirHostRef = useCallback((el: HTMLDivElement | null) => setDirHostEl(el), [])
  const peekHostRef = useCallback((el: HTMLDivElement | null) => setPeekHostEl(el), [])

  const dirCollapsedRef = useRef(dirCollapsed)
  dirCollapsedRef.current = dirCollapsed
  const peekOpenRef = useRef(peekOpen)
  peekOpenRef.current = peekOpen
  const pointerInZoneRef = useRef(false)
  const suppressPeekUntilLeaveRef = useRef(false)
  const openTimerRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)

  const clearOpenTimer = useCallback(() => {
    if (openTimerRef.current !== null) { window.clearTimeout(openTimerRef.current); openTimerRef.current = null }
  }, [])
  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) { window.clearTimeout(closeTimerRef.current); closeTimerRef.current = null }
  }, [])

  const changeDirCollapsed = useCallback((next: boolean) => {
    persistDirCollapsed(next)
    setDirCollapsed(next)
    if (!next) setPeekOpen(false)
  }, [])

  // 目录列展开态清理预展与计时器，防止残留浮层。
  useEffect(() => {
    if (!dirCollapsed) {
      clearOpenTimer()
      clearCloseTimer()
      setPeekOpen(false)
      suppressPeekUntilLeaveRef.current = false
    }
  }, [dirCollapsed, clearOpenTimer, clearCloseTimer])

  // 悬停预展热区跟踪：开关按钮 + 预展浮层为共同热区（与原型一致的防回弹语义）。
  useEffect(() => {
    const leaveZone = () => {
      pointerInZoneRef.current = false
      suppressPeekUntilLeaveRef.current = false
      clearOpenTimer()
      clearCloseTimer()
      closeTimerRef.current = window.setTimeout(() => {
        if (!pointerInZoneRef.current) setPeekOpen(false)
      }, PEEK_CLOSE_DELAY_MS)
    }
    const onMouseOver = (e: MouseEvent) => {
      if (isInPeekZone(e.target)) {
        pointerInZoneRef.current = true
        clearCloseTimer()
        if (!dirCollapsedRef.current || suppressPeekUntilLeaveRef.current || peekOpenRef.current) return
        clearOpenTimer()
        openTimerRef.current = window.setTimeout(() => {
          openTimerRef.current = null
          if (pointerInZoneRef.current && !suppressPeekUntilLeaveRef.current && dirCollapsedRef.current && !peekOpenRef.current) {
            setPeekOpen(true)
          }
        }, PEEK_OPEN_DELAY_MS)
      } else if (pointerInZoneRef.current || suppressPeekUntilLeaveRef.current) {
        leaveZone()
      }
    }
    const onMouseOut = (e: MouseEvent) => {
      if (isInPeekZone(e.target) && !isInPeekZone(e.relatedTarget)) leaveZone()
    }
    document.addEventListener('mouseover', onMouseOver)
    document.addEventListener('mouseout', onMouseOut)
    return () => {
      document.removeEventListener('mouseover', onMouseOver)
      document.removeEventListener('mouseout', onMouseOut)
      clearOpenTimer()
      clearCloseTimer()
    }
  }, [clearOpenTimer, clearCloseTimer])

  // Ctrl+B / [ 开合目录列（输入框与富文本聚焦不触发）；Escape 关闭预展。
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return
      const key = e.key.toLowerCase()
      if ((e.ctrlKey && !e.altKey && !e.metaKey && key === 'b') || (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === '[')) {
        e.preventDefault()
        clearOpenTimer()
        clearCloseTimer()
        setPeekOpen(false)
        suppressPeekUntilLeaveRef.current = false
        changeDirCollapsed(!dirCollapsedRef.current)
        return
      }
      if (e.key === 'Escape' && peekOpenRef.current && !e.defaultPrevented) {
        clearOpenTimer()
        clearCloseTimer()
        setPeekOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [changeDirCollapsed, clearOpenTimer, clearCloseTimer])

  // 切换来源 / 文章 / 章节 / 写作文件时退出沉浸（沉浸状态不跨阅读对象保留）
  const readingKey = useStore((s) => s.briefingSource === 'book'
    ? `book:${s.activeChapter?.path ?? ''}`
    : s.briefingSource === 'writing'
      ? `writing:${s.writingFile?.path ?? ''}`
      : `blog:${s.anthropicReaderFilePath ?? ''}`)
  useEffect(() => {
    if (useStore.getState().immersiveMode) useStore.getState().exitImmersiveMode()
  }, [readingKey])

  useEffect(() => {
    if (!immersive) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') exitImmersiveMode()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [immersive, exitImmersiveMode])

  const handleDirToggleClick = () => {
    clearOpenTimer()
    clearCloseTimer()
    setPeekOpen(false)
    if (!dirCollapsed) {
      // 鼠标点击收起后，直到指针真正离开开关前抑制预展，避免 DOM 变化补发 mouseover 回弹
      suppressPeekUntilLeaveRef.current = true
      pointerInZoneRef.current = true
    } else {
      suppressPeekUntilLeaveRef.current = false
    }
    changeDirCollapsed(!dirCollapsed)
  }

  const handleItemOpened = useCallback(() => {
    if (!dirCollapsedRef.current) return
    clearOpenTimer()
    clearCloseTimer()
    pointerInZoneRef.current = false
    suppressPeekUntilLeaveRef.current = false
    setPeekOpen(false)
  }, [clearOpenTimer, clearCloseTimer])

  const pinDirColumn = () => {
    clearOpenTimer()
    clearCloseTimer()
    suppressPeekUntilLeaveRef.current = false
    pointerInZoneRef.current = false
    changeDirCollapsed(false)
  }

  const closePeekManually = () => {
    clearOpenTimer()
    clearCloseTimer()
    setPeekOpen(false)
    suppressPeekUntilLeaveRef.current = false
    pointerInZoneRef.current = false
  }

  const activeListHost = dirCollapsed && peekOpen ? peekHostEl : dirHostEl
  const isAcademic = theme !== 'newspaper'
  const toolbarRowCls = `flex min-h-12 shrink-0 items-center justify-end gap-2 border-b px-4 ${isAcademic ? 'border-parchment/10 bg-[#1a1310]/35' : 'border-[#c9c3b8]/60 bg-[#efe9dd]/60'}`
  const bodyStyle = isAcademic
    ? ACADEMIC_BODY_STYLES[fontSize]
    : NEWSPAPER_BODY_STYLES[fontSize]
  const headingStyle = isAcademic
    ? ACADEMIC_HEADING_STYLES[fontSize]
    : NEWSPAPER_HEADING_STYLES[fontSize]

  // --briefing-* CSS 变量仍被保留来源消费（AnthropicArticleRow 列表标题、GuideSidebar 导读
  // 字号锚定、markdown.css 正文、Quote 语录），页面级 pageStyle 必须保留。
  const pageStyle = {
    '--briefing-body-size': bodyStyle.size,
    '--briefing-body-weight': String(bodyStyle.weight),
    '--briefing-heading-size': headingStyle.size,
    '--briefing-heading-weight': String(headingStyle.weight),
    '--briefing-list-title-size': BRIEFING_LIST_STYLES[writingUISize].title,
    '--briefing-list-meta-size': BRIEFING_LIST_STYLES[writingUISize].meta,
    '--briefing-quote-size': BRIEFING_QUOTE_SIZES[fontSize],
  } as React.CSSProperties

  const writingListTitle = writingTab === 'articles' ? '文章' : writingTab === 'repository' ? '仓库' : '笔记'
  const writingListNode = (
    <div
      data-testid="briefing-writing-dir-list"
      className={`flex h-full w-full flex-col ${isAcademic ? 'text-parchment' : 'text-[#1a1a1a]'}`}
      onClickCapture={(e) => {
        if (!dirCollapsedRef.current) return
        const el = e.target instanceof Element ? e.target : null
        if (el?.closest('[data-testid="writing-tree-node"], [data-testid^="note-card"]')) handleItemOpened()
      }}
    >
      <div className={`flex shrink-0 items-center justify-between border-b px-3 py-3 ${isAcademic ? 'border-parchment/15' : 'border-[#c9c3b8]'}`}>
        <span className={`text-sm font-serif ${isAcademic ? 'text-parchment' : 'text-[#2a1f1a]'}`}>{writingListTitle}</span>
      </div>
      <div className="flex-1 min-h-0 overflow-hidden">
        <WritingListColumn theme={theme} collapsed={false} />
      </div>
    </div>
  )

  return (
    <div
      data-testid="briefing-page"
      data-briefing-theme={theme}
      className={`relative z-[5] flex h-full w-full min-h-0 overflow-hidden ${isAcademic ? '' : 'bg-white'}`}
      style={pageStyle}
    >
      {isAcademic && <AcademicStageBackdrop surface="briefing" overlayTestId="briefing-dark-overlay" />}

      <BriefingIconDock
        theme={theme}
        dirCollapsed={dirCollapsed}
        onDirToggleClick={handleDirToggleClick}
        hidden={immersive}
      />

      <aside
        data-testid="briefing-dir-col"
        className={`relative z-10 h-full shrink-0 ${dirCollapsed ? 'w-0' : 'w-64'}`}
        style={{
          display: immersive ? 'none' : 'block',
          width: dirCollapsed ? 0 : 256,
          borderRightWidth: dirCollapsed ? 0 : 1,
          borderRightStyle: 'solid',
          borderRightColor: isAcademic ? 'rgba(232,213,183,0.10)' : '#c9c3b8',
          padding: 0,
          overflow: 'hidden',
          transition: 'width 240ms cubic-bezier(.2,.8,.2,1)',
          ...(isAcademic
            ? { backgroundColor: 'rgba(26,19,14,0.36)', backdropFilter: 'blur(16px)' }
            : { backgroundColor: '#efe9dd' }),
        }}
      >
        <div data-testid="briefing-dir-col-inner" style={{ width: 256 }} className="flex h-full flex-col">
          <div ref={dirHostRef} className="h-full w-full overflow-hidden" />
        </div>
      </aside>

      <div
        data-testid="briefing-content-shell"
        className="relative z-[5] flex flex-1 min-w-0 min-h-0 flex-col"
      >
        {isBriefingSettings ? (
          <div className="flex-1 min-w-0 min-h-0 flex"><Settings /></div>
        ) : source === 'study' ? (
          <main data-testid="study-source-workspace" className="relative z-[5] flex-1 min-h-0 min-w-0 flex flex-col">
            <StudySourcePanel embeddedInDirColumn listContainer={activeListHost} onItemOpened={handleItemOpened} />
            <div data-testid="study-reader-toolbar" className={toolbarRowCls}>
              <BriefingReaderControls
                theme={theme}
                fontSize={fontSize}
                onDecrease={() => void decreaseBriefingFontSize()}
                onIncrease={() => void increaseBriefingFontSize()}
                swapTestId="briefing-swap-painting-button"
                fontTestIdPrefix="briefing"
              />
            </div>
            <div className="relative flex-1 min-h-0 min-w-0">
              {studySelectedDirName ? <StudyTopicBoard /> : <StudyWall />}
            </div>
          </main>
        ) : source === 'writing' ? (
          <main className="relative z-[5] flex-1 min-h-0 min-w-0 flex flex-col">
            <div data-testid="writing-reader-toolbar" className={toolbarRowCls}>
              <BriefingReaderControls
                theme={theme}
                fontSize={fontSize}
                onDecrease={() => void decreaseBriefingFontSize()}
                onIncrease={() => void increaseBriefingFontSize()}
                swapTestId="briefing-swap-painting-button"
                fontTestIdPrefix="writing-ui"
                disabled={htmlDeleteMode}
                disabledTitle="删除模式下不可调整字号"
              />
            </div>
            <div className="relative flex-1 min-h-0 min-w-0 flex flex-col">
              {(() => {
                const openRoot = writingFilePath ? writingRootOf(writingFilePath) : null
                const tabRoot = writingTab === 'articles' ? 'writing' : writingTab === 'repository' ? 'repository' : 'notes'
                const hasMatchingDocument = openRoot === tabRoot
                if (tabRoot === 'notes') return hasMatchingDocument ? <NoteBoard /> : <NotesWall showFilters={false} />
                return hasMatchingDocument && !writingWallVisible[tabRoot]
                  ? <WritingBoard />
                  : <WritingWall root={tabRoot} theme={theme} />
              })()}
            </div>
          </main>
        ) : source === 'book' ? (
          <BookPanel theme={theme} dirListContainer={activeListHost} onItemOpened={handleItemOpened} />
        ) : source === 'anthropic' ? (
          <AnthropicBlogPanel theme={theme} dirListContainer={activeListHost} onItemOpened={handleItemOpened} />
        ) : null}
      </div>

      {!isBriefingSettings && source === 'writing' && activeListHost
        ? createPortal(writingListNode, activeListHost)
        : null}

      {/* 设置态目录通过 activeListHost 注入：展开态进 dirHostEl（256px），收起悬停预展时进 peekHostEl */}
      {isBriefingSettings && activeListHost
        ? createPortal(<SettingsNav variant="briefing" />, activeListHost)
        : null}

      {!isBriefingSettings && source === 'writing' && (
        <WritingAssistantPanel />
      )}

      {peekOpen && dirCollapsed && !immersive && (
        <div
          data-testid="briefing-dir-peek"
          data-peek="1"
          className="flex flex-col overflow-hidden"
          style={{
            position: 'absolute',
            left: 68,
            top: 48,
            bottom: 8,
            width: 272,
            zIndex: 40,
            borderRadius: 14,
            ...(isAcademic
              ? {
                  backgroundColor: 'rgba(26,19,14,0.88)',
                  backdropFilter: 'blur(20px)',
                  border: '1px solid rgba(232,213,183,0.12)',
                  boxShadow: '0 16px 40px rgba(0,0,0,0.36)',
                  color: '#e8d5b7',
                }
              : {
                  backgroundColor: '#efe9dd',
                  border: '1px solid #c9c3b8',
                  boxShadow: '0 12px 32px rgba(42,31,26,0.16)',
                  color: '#1a1a1a',
                }),
          }}
        >
          <div className={`flex shrink-0 items-center justify-between px-3 pt-2.5 pb-1.5 border-b ${isAcademic ? 'border-parchment/10' : 'border-[#c9c3b8]'}`}>
            <span className={`text-[11px] ${isAcademic ? 'text-parchment/70' : 'text-[#5c5046]'}`}>目录预展 · 移开自动收回</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid="briefing-dir-peek-pin"
                aria-label="钉住展开目录列"
                title="钉住展开目录列"
                onClick={pinDirColumn}
                className={`flex h-6 items-center gap-1 rounded px-1.5 text-[11px] transition-colors ${isAcademic ? 'text-[#f2a487] hover:bg-ember/20' : 'text-[#8a3a3a] hover:bg-[#8a3a3a]/10'}`}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1z"/></svg>
                <span>钉住</span>
              </button>
              <button
                type="button"
                data-testid="briefing-dir-peek-close"
                aria-label="关闭预展"
                title="关闭预展"
                onClick={closePeekManually}
                className={`flex h-6 w-6 items-center justify-center rounded text-xs transition-colors ${isAcademic ? 'text-parchment/75 hover:bg-parchment/10 hover:text-parchment' : 'text-[#4a3f37] hover:bg-black/5'}`}
              >
                ×
              </button>
            </div>
          </div>
          <div ref={peekHostRef} className="flex-1 min-h-0 w-full overflow-hidden" />
        </div>
      )}
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '@/store'
import { BriefingListColumn } from '@/components/BriefingListColumn'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { CompanionWritingPicker } from '@/components/article-assistant/CompanionWritingPicker'
import { DemoInfoButton, DemoNotePopover } from '@/components/demo/DemoNotePopover'
import type { DemoNote } from '@/lib/demo-notes'
import { BookListColumn } from './BookListColumn'
import { BookReader } from './BookReader'
import type { BriefingTheme } from '@shared/index'

/** 书籍来源面板：可展开书籍列 + 章节阅读器（右栏导读/对照由阅读器挂载）。 */
export function BookPanel({ theme, dirListContainer, onItemOpened }: { theme: BriefingTheme; dirListContainer?: HTMLElement | null; onItemOpened?: () => void }) {
  const loadBooks = useStore((s) => s.loadBooks)
  const increaseFontSize = useStore((s) => s.increaseBriefingFontSize)
  const decreaseFontSize = useStore((s) => s.decreaseBriefingFontSize)
  const removeBook = useStore((s) => s.removeBook)
  const pickerOpen = useStore((s) => s.writingCompanionPicker === 'book')
  const chapter = useStore((s) => s.activeChapter)
  const book = useStore((s) => s.booksList.find((b) => b.dir === s.activeBookDir))
  const notesList = useStore((s) => s.notesList)
  const loadNotes = useStore((s) => s.loadNotes)
  const immersive = useStore((s) => s.immersiveMode)
  const [listCollapsed, setListCollapsed] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<{ dir: string; title: string } | null>(null)
  const [openNote, setOpenNote] = useState<DemoNote['id'] | null>(null)
  const [guideViewBookDir, setGuideViewBookDir] = useState<string | null>(null)
  const bookInfoRef = useRef<HTMLSpanElement>(null)
  const isAcademic = theme !== 'newspaper'
  const guideBook = useStore(s => guideViewBookDir ? s.booksList.find(b => b.dir === guideViewBookDir) : undefined)
  const prevChapterPathRef = useRef(chapter?.path)

  useEffect(() => {
    if (prevChapterPathRef.current !== chapter?.path) {
      prevChapterPathRef.current = chapter?.path
      setGuideViewBookDir(null)
    }
  }, [chapter?.path])

  useEffect(() => {
    void loadBooks()
  }, [loadBooks])

  // 对照挑选器需要判断本章是否已有笔记；笔记列表未加载时补一次
  useEffect(() => {
    if (pickerOpen && notesList === null) void loadNotes()
  }, [pickerOpen, notesList, loadNotes])

  // 当前章节笔记与 BookReader 的「存为笔记」同规则：<书名> · <章节标题>
  const chapterLabel = chapter ? `${book?.title ?? '书籍'} · ${chapter.meta.title}` : null
  const hasChapterNote = !!(chapterLabel && notesList?.some((n) =>
    n.meta.source === 'book' && n.meta.book === book?.title && n.meta.title === chapterLabel))

  const createChapterNoteForCompanion = async (): Promise<string | null> => {
    if (!chapter || !chapterLabel) return null
    try {
      const r = await useStore.getState().findOrCreateArticleNote({
        title: chapterLabel,
        url: '',
        source: 'book',
        book: book?.title,
        chapter: chapter.meta.title,
      })
      await useStore.getState().selectArticleCompanion('book', chapter.path, r.path)
      return r.path
    } catch {
      useStore.getState().showToast('笔记创建失败')
      return null
    }
  }

  const pickCompanion = (filePath: string) => {
    const st = useStore.getState()
    const chapter = st.activeChapter
    if (!chapter) {
      st.showToast('请先选择一个章节')
      return
    }
    void st.selectArticleCompanion('book', chapter.path, filePath)
    onItemOpened?.()
  }

  const bookInfoExtra = pickerOpen ? undefined : (
    <span ref={bookInfoRef} className="book-source-info-wrap contents">
      <style>{`.book-source-info-wrap button[data-testid="demo-info-book-source"] { color: ${isAcademic ? '#e8d5b7' : '#4a4038'} !important; }`}</style>
      <DemoInfoButton
        noteId="book-source"
        testId="demo-info-book-source"
        label="为什么要把读书接进来，PDF 怎么变成章节"
        theme={theme}
        active={openNote === 'book-source'}
        onClick={() => setOpenNote((v) => (v === 'book-source' ? null : 'book-source'))}
      />
    </span>
  )
  const bookListBody = pickerOpen ? (
    <CompanionWritingPicker
      theme={theme}
      currentTarget={chapter && chapterLabel ? { key: chapter.path, label: chapterLabel, noteExists: hasChapterNote } : null}
      onCreateNote={chapter ? createChapterNoteForCompanion : undefined}
      emptyHint="先选择章节，才能为本章新建笔记"
      onPickFile={pickCompanion}
    />
  ) : (
    <BookListColumn
      theme={theme}
      onRequestDelete={(dir, title) => setPendingDelete({ dir, title })}
      onViewBookGuide={dir => { setGuideViewBookDir(cur => cur === dir ? null : dir); onItemOpened?.() }}
      viewingGuideDir={guideViewBookDir}
      onChapterSelect={() => { setGuideViewBookDir(null); onItemOpened?.() }}
    />
  )

  return (
    <div data-testid="book-panel" className="relative flex-1 flex min-w-0 overflow-hidden z-[5]">
      {dirListContainer !== undefined ? (
        dirListContainer ? createPortal(
          <div data-testid="book-dir-list" className={`flex h-full w-full flex-col ${isAcademic ? 'text-parchment' : 'text-[#1a1a1a]'}`}>
            <div className={`flex shrink-0 items-center justify-between border-b px-3 py-3 ${isAcademic ? 'border-parchment/15' : 'border-[#c9c3b8]'}`}>
              <span className={`text-sm font-serif ${isAcademic ? 'text-parchment' : 'text-[#2a1f1a]'}`}>{pickerOpen ? '选对照文' : '书籍'}</span>
              {bookInfoExtra}
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">{bookListBody}</div>
          </div>,
          dirListContainer,
        ) : null
      ) : !immersive && (
      <div data-testid="book-list-column-wrapper" className="contents">
        <BriefingListColumn
          collapsed={listCollapsed}
          onToggle={() => setListCollapsed((c) => !c)}
          theme={theme}
          width={64}
          title={pickerOpen ? '选对照文' : '书籍'}
          headerExtra={bookInfoExtra}
        >
          {bookListBody}
        </BriefingListColumn>
      </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        {guideBook?.bookGuide ? (
          <div data-testid="book-overview-guide" className={`relative flex h-full min-h-0 flex-col ${isAcademic ? 'text-parchment' : 'bg-[#faf8f4] text-[#2a2420]'}`}>
            <div className={`flex shrink-0 items-center gap-3 border-b pl-8 pr-[148px] py-3 ${isAcademic ? 'border-parchment/15' : 'border-[#1a1a1a]/10'}`}>
              <button
                type="button"
                data-testid="book-overview-back"
                onClick={() => setGuideViewBookDir(null)}
                className={`min-h-7 rounded border px-3 py-1 text-xs transition-colors ${
                  isAcademic ? 'border-parchment/25 text-parchment hover:border-ember/50 hover:text-ember' : 'border-[#1a1a1a]/20 bg-white text-[#2a2420] hover:border-[#8a3a3a]'
                }`}
              >
                返回阅读
              </button>
              <span className={`text-xs ${isAcademic ? 'text-parchment/75' : 'text-[#5c5046]'}`}>全书导读</span>
              <div className="ml-auto flex items-center gap-2">
                <button
                  type="button"
                  data-testid="book-overview-font-decrease"
                  aria-label="减小阅读字号"
                  onClick={() => void decreaseFontSize()}
                  className={`flex h-9 w-9 min-w-[36px] min-h-[36px] items-center justify-center rounded border text-sm transition-colors ${
                    isAcademic ? 'border-parchment/25 text-parchment hover:border-ember/50 hover:bg-ember/10' : 'border-[#1a1a1a]/20 bg-white text-[#2a2420] hover:border-[#8a3a3a]'
                  }`}
                >−</button>
                <button
                  type="button"
                  data-testid="book-overview-font-increase"
                  aria-label="增大阅读字号"
                  onClick={() => void increaseFontSize()}
                  className={`flex h-9 w-9 min-w-[36px] min-h-[36px] items-center justify-center rounded border text-sm transition-colors ${
                    isAcademic ? 'border-parchment/25 text-parchment hover:border-ember/50 hover:bg-ember/10' : 'border-[#1a1a1a]/20 bg-white text-[#2a2420] hover:border-[#8a3a3a]'
                  }`}
                >+</button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <div className="mx-auto max-w-3xl p-8">
                <h1
                  style={{ fontSize: 'max(var(--briefing-heading-size, 28px), calc(var(--briefing-body-size, 19px) + 6px))' }}
                  className={`font-serif font-bold ${isAcademic ? 'text-parchment' : 'text-[#2a2420]'}`}
                >{guideBook.title}</h1>
                <div
                  data-testid="book-overview-guide-content"
                  style={{ fontSize: 'var(--briefing-body-size, 19px)' }}
                  className={`mt-6 font-serif leading-relaxed whitespace-pre-wrap break-words ${isAcademic ? 'text-parchment/90' : 'text-[#2a2420]'}`}
                >
                  {guideBook.bookGuide}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <BookReader theme={theme} />
        )}
      </div>

      <DemoNotePopover
        noteId={openNote}
        anchorRef={bookInfoRef}
        onClose={() => setOpenNote(null)}
        theme={theme}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        title="从书架移除"
        icon="trash"
        confirmLabel="删除"
        confirmVariant="danger"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const target = pendingDelete
          setPendingDelete(null)
          if (target) void removeBook(target.dir)
        }}
      >
        <p>「{pendingDelete?.title}」的书籍目录（原件副本、章节与导读）将被删除。</p>
        <p className="mt-2">删除后无法恢复；桌面上的原始 PDF 不受影响。</p>
      </ConfirmDialog>
    </div>
  )
}

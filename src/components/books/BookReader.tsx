import { useRef, useState } from 'react'
import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'
import { MarkdownRenderer } from '@/components/md/MarkdownRenderer'
import { ArticleAnnotations } from '@/components/article-assistant/ArticleAnnotations'
import { AnnotationListButton } from '@/components/article-assistant/AnnotationListButton'
import { ArticleAssistantPanel } from '@/components/article-assistant/ArticleAssistantPanel'
import { PaintingPlate } from '@/components/briefing/PaintingPlate'
import { BriefingReaderControls } from '@/components/briefing/BriefingReaderControls'
import { Quote } from '@/components/Quote'
import { useScrollMemory } from '@/lib/use-scroll-memory'
import { bookScrollMemoryKey } from '@/lib/scroll-memory'
import { useImmersiveWidth } from '@/lib/use-immersive-width'
import type { ArticleAnnotation, BriefingTheme } from '@shared/index'
import { useTransientScrollbar } from '@/lib/use-transient-scrollbar'
import { BookOriginalPageDialog } from './BookOriginalPageDialog'
import { useBookChapterImages } from './use-book-chapter-images'

/** 章节阅读器：只读 md 渲染 + 旁注 + 右侧导读/对照。
 *
 *  这里没有「把整章存为笔记」的按钮：那个入口只会在笔记书架里建一条
 *  只有标题、没有正文的空笔记，用户看不出它存了什么（2026-10-28 走查删除）。
 *  真正的两个沉淀入口各自有内容：旁注列表里的「存」（带上原文摘录 + 备注），
 *  以及对照挑选器的「＋ 新建」（建好即放进对照槽，可以边读边写）。 */
export function BookReader({ theme }: { theme: BriefingTheme }) {
  const chapter = useStore((s) => s.activeChapter)
  const bookContext = useStore((s) => s.bookContext)
  const books = useStore((s) => s.booksList)
  const activeBookToc = useStore((s) => s.activeBookToc)
  const activeBookDir = useStore((s) => s.activeBookDir)
  const fontSize = useStore((s) => s.briefingFontSize)
  const increaseFontSize = useStore((s) => s.increaseBriefingFontSize)
  const decreaseFontSize = useStore((s) => s.decreaseBriefingFontSize)
  const { immersive, containerRef, immersiveStyle } = useImmersiveWidth<HTMLDivElement>()
  const transientScrollbar = useTransientScrollbar(immersive)
  const creatingNoteRef = useRef(false)
  const bodyRef = useRef<HTMLElement | null>(null)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const [originalOpen, setOriginalOpen] = useState(false)
  const isAcademic = theme !== 'newspaper'
  const displayContent = useBookChapterImages(chapter)

  const { onScroll: onReaderScroll } = useScrollMemory({
    memKey: chapter?.path ?? null,
    containerRef: scrollContainerRef,
    getBlocks: () => bodyRef.current?.querySelectorAll('.md-body > div > *') ?? null,
    readSaved: (key) => {
      const bookKey = bookScrollMemoryKey(key)
      const memory = bookKey ? useStore.getState().bookScrollMemory[bookKey] : undefined
      return memory && memory.filePath.replace(/\\/g, '/') === key.replace(/\\/g, '/')
        ? memory.blockIndex
        : undefined
    },
    flush: (key, blockIndex) => useStore.getState().flushBookScrollPosition(key, blockIndex),
    isCurrent: (key) => useStore.getState().activeChapter?.path === key,
  })

  const book = books.find((b) => b.dir === activeBookDir)
  const originalTocItem = chapter
    ? activeBookToc.find(item => chapter.path.endsWith(item.chapterFile))
    : undefined
  const originalPageRange: [number, number] | null = originalTocItem && originalTocItem.pageStart > 0
    ? [originalTocItem.pageStart, originalTocItem.pageEnd]
    : null

  if (!chapter) {
    return (
      <div data-testid="book-reader" className="h-full flex flex-col min-h-0">
        <div data-testid="book-reader-toolbar" className={`flex min-h-12 shrink-0 items-center justify-end border-b px-4 py-1.5 ${isAcademic ? 'border-parchment/10 bg-[#1a1310]/35' : 'border-[#c9c3b8]/60 bg-[#efe9dd]/60'}`}>
          <BriefingReaderControls
            theme={theme}
            fontSize={fontSize}
            onDecrease={() => void decreaseFontSize()}
            onIncrease={() => void increaseFontSize()}
            swapTestId="book-swap-painting-button"
            fontTestIdPrefix="book"
            immersiveDisabled
          />
        </div>
        <div className="flex flex-1 items-center justify-center">
          <div className="px-6 text-center">
            <p className={`text-base font-medium ${isAcademic ? 'text-parchment/80' : 'text-[#5c5046]'}`}>选择一个章节开始阅读</p>
            <p className={`mt-2 text-[13px] ${isAcademic ? 'text-parchment/75' : 'text-[#5c5046]'}`}>从左侧选择一本书的章节，或查看全书导读</p>
          </div>
        </div>
      </div>
    )
  }

  const createAnnotationNote = async (annotation: ArticleAnnotation) => {
    if (creatingNoteRef.current) return
    creatingNoteRef.current = true
    try {
      const title = `${book?.title ?? '书籍'} · ${chapter.meta.title} · 标注`
      const body = `> ${annotation.selectedText}\n\n${annotation.note ?? ''}`.trim()
      await ipc.notesCreate({
        title,
        url: '',
        source: 'book',
        ...(book?.title ? { book: book.title } : {}),
        chapter: chapter.meta.title,
        ...(body ? { body } : {}),
      })
      const st = useStore.getState()
      if (st.notesList !== null) await st.loadNotes()
      st.showToast('已存为笔记')
    } catch {
      useStore.getState().showToast('存为笔记失败')
    } finally {
      creatingNoteRef.current = false
    }
  }

  return (
    <div data-testid="book-reader" className="h-full flex min-h-0">
      <div className="relative flex-1 min-w-0 min-h-0 flex flex-col">
        <div data-testid="book-reader-toolbar" className={`flex min-h-12 shrink-0 items-center justify-end border-b px-4 py-1.5 ${isAcademic ? 'border-parchment/10 bg-[#1a1310]/35' : 'border-[#c9c3b8]/60 bg-[#efe9dd]/60'}`}>
          <BriefingReaderControls
            theme={theme}
            fontSize={fontSize}
            onDecrease={() => void decreaseFontSize()}
            onIncrease={() => void increaseFontSize()}
            swapTestId="book-swap-painting-button"
            fontTestIdPrefix="book"
            copyContent={chapter.content}
            copyTestId="book-copy-full-text"
          />
        </div>
        <div className="relative flex-1 min-w-0 min-h-0">
        <div
          ref={scrollContainerRef}
          data-testid="book-reader-scroll"
          onScroll={() => { onReaderScroll(); transientScrollbar.onScroll() }}
          className={`h-full overflow-y-auto overscroll-contain ${immersive ? 'immersive-reader-scroll' : ''} ${transientScrollbar.scrolling ? 'is-scrolling' : ''}`}
        >
          {/* 正文栏统一宽度：画作、标题、语录、工具行、正文、旁注共用一条阅读轴，
              否则画作会占满整个面板、正文却挤在左半边。 */}
          <div ref={containerRef} style={immersiveStyle} className={`relative px-8 py-6 ${immersive ? 'mx-auto' : 'w-full'}`}>
            {/* 画作 + 语录与文章/笔记阅读区同款：画作受左下角「并置画框」开关控制 */}
            {isAcademic && <PaintingPlate />}
            <div className="mb-1 flex items-start gap-3">
              <h1
                style={{
                  fontSize: 'max(var(--briefing-heading-size, 28px), calc(var(--briefing-body-size, 19px) * 1.35))',
                  fontWeight: 'var(--briefing-heading-weight, 700)',
                }}
                className={`min-w-0 flex-1 font-serif ${isAcademic ? 'text-parchment' : 'text-[#2a1f1a]'}`}
              >
                {chapter.meta.title}
              </h1>
            </div>
            <div className={`mb-3 text-[13px] ${isAcademic ? 'text-parchment/75' : 'text-[#5c5046]'}`}>
              第 {chapter.meta.chapterIndex} 章
              {chapter.meta.pageRange[0] > 0 && <> · 页 {chapter.meta.pageRange[0]}–{chapter.meta.pageRange[1]}</>}
              {activeBookDir && originalPageRange && (
                <button data-testid="book-original-open" type="button" onClick={() => setOriginalOpen(true)} className={`ml-3 inline-flex min-h-7 items-center rounded px-1.5 underline underline-offset-2 ${isAcademic ? 'text-parchment/85 hover:text-parchment' : 'text-[#8a3a3a] hover:text-[#6b2626]'}`}>查看 PDF 原文</button>
              )}
            </div>
            <div className="mb-3 flex justify-center">
              <Quote surface="briefing" />
            </div>
            {/* 只有存在旁注时这里才有内容（AnnotationListButton 空列表返回 null） */}
            <div className={`mb-5 flex flex-wrap items-center gap-2 empty:mb-0 ${immersive ? 'opacity-0 hover:opacity-100 transition-opacity duration-200' : ''}`}>
              <AnnotationListButton
                articlePath={chapter.path}
                theme={theme}
                briefingFontSize={fontSize}
                onCreateNote={(a) => void createAnnotationNote(a)}
              />
            </div>
            <style>{`
              [data-testid="book-chapter-body"] .md-body h1 { font-size: calc(var(--briefing-body-size, 19px) * 1.2) !important; }
              [data-testid="book-chapter-body"] .md-body h2 { font-size: calc(var(--briefing-body-size, 19px) * 1.1) !important; }
              [data-testid="book-chapter-body"] .md-body h3 { font-size: calc(var(--briefing-body-size, 19px) * 1.05) !important; }
            `}</style>
            <article
              ref={bodyRef}
              data-testid="book-chapter-body"
              className={`book-chapter-reader prose max-w-none briefing-article-body ${isAcademic ? 'prose-invert' : ''} briefing-body-${theme}`}
            >
              <MarkdownRenderer
                content={displayContent}
                fileName={`${chapter.meta.title}.md`}
                briefingStyle={isAcademic ? 'academic' : 'newspaper'}
                hideHeader
              />
            </article>
            <ArticleAnnotations
              articlePath={chapter.path}
              articleRef={bodyRef}
              theme={theme}
              briefingFontSize={fontSize}
            />
          </div>
        </div>
        </div>
      </div>
      <ArticleAssistantPanel
        articleType="book-chapter"
        parentPath={chapter.path}
        articleTitle={chapter.meta.title}
        articleContent={chapter.content}
        bookContext={bookContext ?? undefined}
        theme={theme}
        source="book"
      />
      {originalOpen && activeBookDir && originalPageRange && (
        <BookOriginalPageDialog key={chapter.path} bookDir={activeBookDir} pageRange={originalPageRange} onClose={() => setOriginalOpen(false)} />
      )}
    </div>
  )
}

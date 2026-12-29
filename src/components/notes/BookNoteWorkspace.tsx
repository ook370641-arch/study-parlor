import { useEffect, useMemo, useRef, useState } from 'react'
import { ArticleDivider } from '@/components/article-assistant/ArticleDivider'
import { MarkdownRenderer } from '@/components/md/MarkdownRenderer'
import { ACADEMIC_BODY_STYLES } from '@/lib/briefing-font-size'
import { ipc } from '@/lib/ipc'
import { noteChapter } from '@/lib/notes-list'
import { useStore } from '@/store'
import type { ArticleAssistantGuide, BookTocItem, NoteEntry } from '@shared/index'

const ANNOTATION_TITLE = / · 标注(?: \d+)?$/
const GUIDE_BODY_SIZE = 'clamp(14px, calc(var(--briefing-body-size, 19px) - 4px), 18px)'
const GUIDE_TERM_SIZE = 'clamp(13px, calc(var(--briefing-body-size, 19px) - 6px), 16px)'

export function cleanGuideText(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/\\n/g, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function chapterPath(bookDir: string, item: BookTocItem): string {
  return `${bookDir}/${item.chapterFile}`
}

export function GuidePreview({ guide }: { guide: ArticleAssistantGuide }) {
  const isAcademic = useStore(s => s.briefingTheme) !== 'newspaper'
  const bodyText = isAcademic ? 'text-parchment/80' : 'text-[#2a2420]'
  const sectionCls = `rounded border p-3 ${isAcademic ? 'border-parchment/10 bg-black/10' : 'border-[#1a1a1a]/10 bg-white/70'}`
  return (
    <div className="space-y-3" data-testid="book-material-guide-content">
      <section style={{ fontSize: GUIDE_BODY_SIZE }} className={sectionCls}>
        <strong className={`mr-2 ${isAcademic ? 'text-ember' : 'text-[#8a3a2b]'}`}>背景</strong>
        <span className={`whitespace-pre-wrap leading-relaxed ${bodyText}`}>{cleanGuideText(guide.background)}</span>
      </section>
      {guide.chunks.map((chunk, index) => (
        <section key={`${chunk.heading}-${index}`} style={{ fontSize: GUIDE_BODY_SIZE }} className={sectionCls}>
          <div className={`mb-1 font-medium ${isAcademic ? 'text-ember' : 'text-[#8a3a2b]'}`}>§{index + 1} {chunk.heading}</div>
          <div className={`whitespace-pre-wrap leading-relaxed ${bodyText}`}>{cleanGuideText(chunk.context ?? chunk.summary ?? '')}</div>
          {chunk.terms.length > 0 && (
            <div style={{ fontSize: GUIDE_TERM_SIZE }} className={`mt-2 space-y-1 border-t pt-2 ${isAcademic ? 'border-parchment/10 text-parchment/65' : 'border-[#1a1a1a]/10 text-[#5c5046]'}`}>
              {chunk.terms.map((term, termIndex) => <div key={`${term.term}-${termIndex}`}><span className={isAcademic ? 'text-ember' : 'text-[#8a3a2b]'}>{term.term}</span> · {term.translation}</div>)}
            </div>
          )}
        </section>
      ))}
    </div>
  )
}

export function BookNoteWorkspace({ entry, children }: { entry: NoteEntry; children: React.ReactNode }) {
  const booksList = useStore(s => s.booksList)
  const notesList = useStore(s => s.notesList)
  const writingFile = useStore(s => s.writingFile)
  const theme = useStore(s => s.briefingTheme)
  const briefingFontSize = useStore(s => s.briefingFontSize)
  const width = useStore(s => s.articleAssistantGuideWidth)
  const collapsed = useStore(s => s.articleAssistantGuideCollapsed)
  const setWidth = useStore(s => s.setArticleAssistantGuideWidth)
  const setCollapsed = useStore(s => s.setArticleAssistantGuideCollapsed)
  const selectWritingFile = useStore(s => s.selectWritingFile)
  const findOrCreateArticleNote = useStore(s => s.findOrCreateArticleNote)
  const loadBooks = useStore(s => s.loadBooks)
  const showToast = useStore(s => s.showToast)
  const book = booksList.find(item => item.title === entry.meta.book)
  const [toc, setToc] = useState<BookTocItem[]>([])
  const [selectedChapterPath, setSelectedChapterPath] = useState<string | null>(null)
  const [mode, setMode] = useState<'note' | 'guide'>('note')
  const [noteBody, setNoteBody] = useState<string | null>(null)
  const [guide, setGuide] = useState<ArticleAssistantGuide | null>(null)
  const topNavRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!book && booksList.length === 0) void loadBooks()
  }, [book, booksList.length, loadBooks])

  useEffect(() => {
    let active = true
    if (!book) return () => { active = false }
    void ipc.booksChapters({ bookDir: book.dir }).then(items => {
      if (active) setToc(items)
    }).catch(() => {
      if (active) setToc([])
    })
    return () => { active = false }
  }, [book?.dir])

  const chapterNotes = useMemo(() => (notesList ?? []).filter(note => note.meta.source === 'book'
    && note.meta.book === entry.meta.book && note.meta.bookScope !== 'whole' && !ANNOTATION_TITLE.test(note.meta.title)), [notesList, entry.meta.book])
  const selectedToc = toc.find(item => chapterPath(book?.dir ?? '', item) === selectedChapterPath)
  const selectedNote = selectedToc ? chapterNotes.find(note => noteChapter(note) === selectedToc.title) : undefined

  useEffect(() => {
    if (!book || toc.length === 0) return
    if (selectedChapterPath && toc.some(item => chapterPath(book.dir, item) === selectedChapterPath)) return
    const currentChapter = entry.meta.chapter
    const preferred = toc.find(item => item.title === currentChapter)
      ?? toc.find(item => chapterNotes.some(note => noteChapter(note) === item.title))
      ?? toc[0]
    setSelectedChapterPath(chapterPath(book.dir, preferred))
  }, [book, toc, selectedChapterPath, entry.meta.chapter, chapterNotes])

  useEffect(() => {
    let active = true
    setNoteBody(null)
    if (mode !== 'note' || !selectedNote) return () => { active = false }
    if (writingFile?.path === selectedNote.path) {
      setNoteBody(writingFile.body)
      return () => { active = false }
    }
    void ipc.writingRead({ path: selectedNote.path }).then(result => {
      if (active) setNoteBody(result.ok ? result.value.body : '')
    }).catch(() => {
      if (active) setNoteBody('')
    })
    return () => { active = false }
  }, [mode, selectedNote?.path, writingFile?.path, writingFile?.body])

  useEffect(() => {
    let active = true
    setGuide(null)
    if (mode !== 'guide' || !selectedChapterPath) return () => { active = false }
    void ipc.articleAssistantReadGuide({ parentPath: selectedChapterPath, parentType: 'book-chapter' }).then(file => {
      if (active) setGuide(file?.guide ?? null)
    }).catch(() => {
      if (active) setGuide(null)
    })
    return () => { active = false }
  }, [mode, selectedChapterPath])

  const selectedIndex = selectedToc ? toc.indexOf(selectedToc) : -1
  const openWhole = async () => {
    if (!entry.meta.book) return
    try {
      const result = await findOrCreateArticleNote({ title: `${entry.meta.book} · 整书笔记`, url: '', source: 'book', book: entry.meta.book, bookScope: 'whole' })
      await selectWritingFile(result.path)
    } catch {
      showToast('整书笔记创建失败')
    }
  }
  const moveMaterialChapter = (offset: number) => {
    const next = toc[selectedIndex + offset]
    if (book && next) setSelectedChapterPath(chapterPath(book.dir, next))
  }
  const openChapter = async (item: BookTocItem) => {
    const existing = chapterNotes.find(note => noteChapter(note) === item.title)
    if (existing) {
      await selectWritingFile(existing.path)
      return
    }
    if (!entry.meta.book) return
    try {
      const result = await findOrCreateArticleNote({ title: `${entry.meta.book} · ${item.title}`, url: '', source: 'book', book: entry.meta.book, chapter: item.title })
      await selectWritingFile(result.path)
    } catch {
      showToast('章节笔记创建失败')
    }
  }

  const isAcademic = theme !== 'newspaper'
  const bodyStyle = ACADEMIC_BODY_STYLES[briefingFontSize]
  const mutedClass = isAcademic ? 'text-parchment/55' : 'text-[#5c5046]'
  const tabClass = (active: boolean) => `px-3 py-1.5 text-xs rounded transition-colors ${active ? (isAcademic ? 'bg-ember/15 text-ember' : 'bg-ember/15 text-[#8a3a2b] font-medium') : isAcademic ? 'text-parchment/75 hover:text-parchment' : 'text-[#4a3f37] hover:text-[#1a1a1a]'}`
  return (
    <div data-testid="book-note-workspace" className="flex h-full min-h-0 flex-col" style={{
      '--briefing-body-size': bodyStyle.size,
      '--writing-body-size': bodyStyle.size,
      '--writing-body-weight': String(bodyStyle.weight),
      '--writing-tone-color': isAcademic ? '#e8d5b7' : '#1a1a1a',
    } as React.CSSProperties}>
      <div className={`relative h-[68px] shrink-0 border-b ${isAcademic ? 'border-parchment/10 bg-[#211915]' : 'border-[#1a1a1a]/10 bg-white/40'}`}>
        <nav ref={topNavRef} className="flex h-full items-stretch overflow-x-auto pr-[240px]" aria-label="书籍笔记章节">
          <button data-testid="book-note-top-whole" onClick={() => { void openWhole() }} aria-current={entry.meta.bookScope === 'whole' ? 'page' : undefined}
            className={`flex min-w-32 shrink-0 items-center whitespace-nowrap border-r px-4 py-3 text-left text-xs font-medium ${entry.meta.bookScope === 'whole' ? 'bg-ember/10 text-ember shadow-[inset_0_-2px_#d97757]' : isAcademic ? 'border-parchment/10 text-parchment/80' : 'border-[#1a1a1a]/10 text-[#4a3f37]'}`}>
            ✦ 整书笔记
          </button>
          {toc.map((item, chapterIndex) => {
            const note = chapterNotes.find(note => noteChapter(note) === item.title)
            const active = note?.path === entry.path || entry.meta.chapter === item.title
            return (
              <button key={item.chapterFile} data-testid={note ? `book-note-top-${note.path}` : `book-note-top-new-${item.chapterFile}`} onClick={() => { void openChapter(item) }} aria-current={active ? 'page' : undefined}
                title={`第 ${chapterIndex + 1} 章 · ${item.title}`}
                className={`flex min-w-32 max-w-48 shrink-0 items-center whitespace-nowrap border-r px-4 py-3 text-left text-xs ${active ? (isAcademic ? 'bg-ember/10 text-ember shadow-[inset_0_-2px_#d97757]' : 'bg-ember/10 text-[#8a3a2b] shadow-[inset_0_-2px_#b45309]') : isAcademic ? 'border-parchment/10 text-parchment/80' : 'border-[#1a1a1a]/10 text-[#4a3f37]'}`}>
                <span className={`block truncate text-xs leading-5 ${active ? 'font-medium' : ''}`}>{item.title}</span>
              </button>
            )
          })}
        </nav>
        <div className={`absolute inset-y-0 right-[148px] flex items-center gap-1 border-l px-2 ${isAcademic ? 'border-parchment/10 bg-[#211915]' : 'border-[#1a1a1a]/10 bg-[#f5efe5]'}`}>
          <button type="button" aria-label="向左滑动章节" onClick={() => topNavRef.current?.scrollBy({ left: -240, behavior: 'smooth' })}
            className={`h-8 w-7 rounded border text-sm ${isAcademic ? 'border-parchment/15 text-parchment/60 hover:bg-parchment/10 hover:text-parchment' : 'border-[#1a1a1a]/15 text-[#6b5d52] hover:bg-[#1a1a1a]/5'}`}>←</button>
          <button type="button" aria-label="向右滑动章节" onClick={() => topNavRef.current?.scrollBy({ left: 240, behavior: 'smooth' })}
            className={`h-8 w-7 rounded border text-sm ${isAcademic ? 'border-parchment/15 text-parchment/60 hover:bg-parchment/10 hover:text-parchment' : 'border-[#1a1a1a]/15 text-[#6b5d52] hover:bg-[#1a1a1a]/5'}`}>→</button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">{children}</div>
        <ArticleDivider collapsed={collapsed} onToggleCollapse={() => setCollapsed(!collapsed)} theme={theme}
          onResize={next => setWidth(Math.max(240, Math.min(next, window.innerWidth * 0.5)))} />
        {!collapsed && (
          <aside data-testid="book-note-materials" style={{ width: Math.max(240, Math.min(width, window.innerWidth * 0.5)) }}
            className={`flex min-h-0 shrink-0 flex-col border-l text-[12px] ${isAcademic ? 'border-parchment/10 bg-[#211915] text-parchment' : 'border-[#1a1a1a]/10 bg-[#f5efe5] text-[#1a1a1a]'}`}>
            {/* 预留右上阅读控制区：controls 位于 main top-[84px]、宽 ~200px、底约 128px；aside 起于 68px，故空出 72px 让页签行从 140px 起，不依赖水平宽度避让。 */}
            <div data-testid="book-material-controls-clearance" aria-hidden="true" className="h-[72px] shrink-0" />
            <div data-testid="book-material-tabs" className={`flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b px-3 py-1.5 ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`}>
              <strong className={`mr-1 text-xs font-medium ${isAcademic ? 'text-parchment/85' : 'text-[#4a3f37]'}`}>章节资料</strong>
              <button data-testid="book-material-tab-note" className={tabClass(mode === 'note')} onClick={() => setMode('note')}>笔记</button>
              <button data-testid="book-material-tab-guide" className={tabClass(mode === 'guide')} onClick={() => setMode('guide')}>导读</button>
            </div>
            <div className="shrink-0 p-3">
              <select data-testid="book-material-chapter-select" aria-label="选择资料章节" value={selectedChapterPath ?? ''}
                onChange={event => setSelectedChapterPath(event.target.value)}
                className={`w-full rounded border px-2 py-2 text-xs outline-none ${isAcademic ? 'border-parchment/15 bg-[#292019] text-parchment/80' : 'border-[#1a1a1a]/15 bg-white text-[#1a1a1a]'}`}>
                {toc.map(item => <option key={item.chapterFile} value={chapterPath(book?.dir ?? '', item)}>{item.title}</option>)}
              </select>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
              <style>{`
                [data-testid="book-material-note-content"], [data-testid="book-material-note-content"] .md-body { font-size: 15px !important; line-height: 1.65 !important; color: ${isAcademic ? '#e8d5b7' : '#1a1a1a'} !important; }
                [data-testid="book-material-note-content"] p, [data-testid="book-material-note-content"] li, [data-testid="book-material-note-content"] span { font-size: 15px !important; line-height: 1.65 !important; color: ${isAcademic ? '#e8d5b7' : '#1a1a1a'} !important; }
                [data-testid="book-material-note-content"] h1 { font-size: 19px !important; font-weight: 700; line-height: 1.35; }
                [data-testid="book-material-note-content"] h2 { font-size: 17px !important; font-weight: 700; line-height: 1.4; }
                [data-testid="book-material-note-content"] h3 { font-size: 16px !important; font-weight: 600; line-height: 1.45; }
                [data-testid="book-material-note-content"] blockquote p { font-size: 15px !important; color: ${isAcademic ? '#d8c3a5' : '#4a3f37'} !important; }
              `}</style>
              {mode === 'note' && (!selectedNote ? (
                <div className={`py-12 text-center ${mutedClass}`}>这一章还没有主笔记</div>
              ) : noteBody === null ? <div className={`py-12 text-center ${mutedClass}`}>读取中…</div> : (
                <div data-testid="book-material-note-content"
                  className={`prose max-w-none briefing-article-body rounded border border-parchment/10 bg-black/10 p-3 ${isAcademic ? 'prose-invert' : ''} briefing-body-${theme}`}
                  style={{ fontSize: 'clamp(14px, calc(var(--briefing-body-size, 19px) * 0.55), 17px)', lineHeight: 1.65, fontWeight: 'var(--writing-body-weight)', color: 'var(--writing-tone-color)' }}>
                  <MarkdownRenderer content={noteBody} fileName={selectedNote.path} hideHeader briefingStyle={isAcademic ? 'academic' : 'newspaper'} />
                </div>
              ))}
              {mode === 'guide' && (guide ? <GuidePreview guide={guide} /> : <div className={`py-12 text-center ${mutedClass}`}>这一章还没有导读</div>)}
            </div>
            <div className={`flex h-10 shrink-0 items-center justify-between border-t px-3 text-[11px] ${isAcademic ? 'border-parchment/10 text-parchment/65' : 'border-[#1a1a1a]/10 text-[#5c5046]'}`}>
              <button disabled={selectedIndex <= 0} onClick={() => moveMaterialChapter(-1)} className="disabled:opacity-25">← 上一章</button>
              <span>{selectedIndex >= 0 ? `${selectedIndex + 1} / ${toc.length}` : ''}</span>
              <button disabled={selectedIndex < 0 || selectedIndex >= toc.length - 1} onClick={() => moveMaterialChapter(1)} className="disabled:opacity-25">下一章 →</button>
            </div>
          </aside>
        )}
      </div>
    </div>
  )
}

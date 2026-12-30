import { useEffect, useRef, useState, useCallback, Suspense } from 'react'
import { useStore } from '@/store'
import { LazyWritingEditor, WritingEditorFallback } from '@/components/writing/LazyWritingEditor'
import { HtmlPreview } from '@/components/writing/HtmlPreview'
import { MarkdownRenderer } from '@/components/md/MarkdownRenderer'
import { ACADEMIC_BODY_STYLES, NEWSPAPER_BODY_STYLES } from '@/lib/briefing-font-size'
import { useScrollMemory } from '@/lib/use-scroll-memory'
import { HrIcon } from '@/lib/writing-toolbar-icons'
import { AiNoteGenerationProgress, AiNoteGenerator } from '@/components/notes/AiNoteGenerator'
import { canGenerateCompanionAiNote, type AiNoteSourceTarget } from '@/lib/note-ai'
import type { BriefingTheme } from '@shared/index'

export function ArticleCompanionBoard({ theme = 'academic' }: { theme?: BriefingTheme }) {
  const file = useStore((s) => s.articleCompanion)
  const updateBody = useStore((s) => s.updateArticleCompanionBody)
  const save = useStore((s) => s.saveArticleCompanion)
  const notesList = useStore((s) => s.notesList)
  const loadNotes = useStore((s) => s.loadNotes)
  const readerFilePath = useStore((s) => s.anthropicReaderFilePath)
  const currentArticle = useStore((s) => s.anthropicBlogCache.articles.find((article) => article.filePath === s.anthropicReaderFilePath))
  const activeChapter = useStore((s) => s.activeChapter)
  const currentBook = useStore((s) => s.booksList.find((book) => book.dir === s.activeBookDir))
  const aiGeneration = useStore((s) => s.articleCompanion ? s.aiNoteGenerations[s.articleCompanion.filePath] ?? null : null)
  // 本实例编辑器 action(registerLocalAction 通道):供头部「分割线」按钮调命令。
  // 必须包 () => a:裸传 setHrAction 会让 React 把 action 当 updater 用 prevState
  // 调用 → milkdown .action(null) 抛「action is not a function」(2026-10-02 崩溃)
  const [hrAction, setHrAction] = useState<((fn: (ctx: any) => void) => void) | null>(null)
  const registerHrAction = useCallback((a: ((fn: (ctx: any) => void) => void) | null) => {
    setHrAction(() => a)
  }, [])
  // 对照编辑器字号跟随主区正文（briefingFontSize），避免左右两栏字号不一
  const briefingFontSize = useStore((s) => s.briefingFontSize)
  const isAcademic = theme !== 'newspaper'
  const bodyStyle = isAcademic ? ACADEMIC_BODY_STYLES[briefingFontSize] : NEWSPAPER_BODY_STYLES[briefingFontSize]
  // 报纸版式为浅底，面板配色照抄 GuideSidebar 的 newspaper 分支（墨黑正文 + 暖褐次要）
  const cls = isAcademic
    ? { hint: 'text-parchment/40', border: 'border-parchment/10', filename: 'text-parchment/80', muted: 'text-parchment/50', body: 'text-parchment/90' }
    : { hint: 'text-[#6b5d52]/60', border: 'border-[#1a1a1a]/10', filename: 'text-[#1a1a1a]', muted: 'text-[#6b5d52]', body: 'text-[#1a1a1a]' }

  useEffect(() => {
    if (!file?.dirty) return
    const t = setTimeout(() => void save(), 1500)
    return () => clearTimeout(t)
  }, [file?.body, file?.dirty])

  // 直接恢复已有对照映射时，笔记列表可能尚未进入过书架而仍为 null。
  useEffect(() => {
    if (file && notesList === null) void loadNotes()
  }, [file?.filePath, notesList, loadNotes])

  // 对照滚动位置记忆(2026-09-29 spec,退出时落盘):仅 md 可编辑态;html/只读预览不记。
  // 块容器 = 编辑器 .ProseMirror 直接子元素(与 WritingBoard 同层,无博客正文的嵌套坑)。
  const companionScrollRef = useRef<HTMLDivElement | null>(null)
  const { onScroll: onCompanionScroll } = useScrollMemory({
    memKey: file && file.kind === 'md' && !file.readonly ? file.filePath : null,
    containerRef: companionScrollRef,
    getBlocks: () => (companionScrollRef.current?.querySelector('.ProseMirror') as HTMLElement | null)?.children ?? null,
    readSaved: (k) => { const m = useStore.getState().articleCompanionScrollMemory; return m?.filePath === k ? m.blockIndex : undefined },
    flush: (k, i) => useStore.getState().flushArticleCompanionScrollPosition(k, i),
    isCurrent: (k) => useStore.getState().articleCompanion?.filePath === k,
  })

  if (!file) {
    return (
      <div className="flex h-full items-center justify-center px-6">
        <p data-testid="article-companion-empty" className={`text-center ${cls.hint} text-xs leading-relaxed`}>
          在对照模式下点击左侧文章，在此展开对照
        </p>
      </div>
    )
  }

  const base = file.filePath.split(/[\\/]/).pop() || file.filePath
  const noteEntry = notesList?.find((entry) => entry.path === file.filePath)
  let sourceTarget: AiNoteSourceTarget | null = null
  if (currentArticle && file.key === readerFilePath) {
    sourceTarget = { type: 'blog', url: currentArticle.url }
  } else if (activeChapter && currentBook && file.key === activeChapter.path) {
    sourceTarget = { type: 'book', book: currentBook.title, chapter: activeChapter.meta.title }
  }
  const showAiGenerator = !!noteEntry && canGenerateCompanionAiNote(noteEntry, sourceTarget, file)
  const showAiProgress = showAiGenerator && !!aiGeneration && !aiGeneration.candidate
  const showAiApplying = !!aiGeneration?.applying

  return (
    <div data-testid="article-companion-board" className="flex flex-col h-full min-h-0">
      <div className={`flex items-center gap-2 px-3 pr-14 h-12 border-b ${cls.border} shrink-0`}>
        <span title={base} className={`truncate text-base min-w-0 font-serif ${cls.filename}`}>{base}</span>
        <span data-testid="article-companion-save-status" className="shrink-0 text-xs">
          {file.saving === 'saving' ? <span className={cls.muted}>保存中…</span>
           : file.saving === 'saved' ? <span className="text-emerald-400/70">已保存 ✓</span>
           : file.saving === 'error' ? <span className="text-red-400/70">保存失败</span> : null}
        </span>
        <div data-testid="article-companion-actions" className="ml-auto flex items-center gap-2">
          {showAiGenerator && noteEntry && (
            <span data-testid="article-companion-ai-entry" className="shrink-0">
              <AiNoteGenerator entry={noteEntry} theme={theme} />
            </span>
          )}
          {file.kind === 'md' && !file.readonly && (
            <button
              type="button"
              data-testid="article-companion-insert-hr"
              onMouseDown={(e) => e.preventDefault()}
            onClick={() => hrAction?.((ctx: any) => { void import('@/lib/milkdown-insert-hr').then(({ insertHrBelow }) => { const ok = insertHrBelow(ctx); if (ok === false) useStore.getState().showToast('当前位置不支持该操作') }) })}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded ${isAcademic ? 'text-parchment/60 hover:text-parchment hover:bg-parchment/10' : 'text-[#6b5d52] hover:text-[#1a1a1a] hover:bg-[#1a1a1a]/10'}`}
              title="分割线"
            >
              <HrIcon size={22} />
            </button>
          )}
        </div>
      </div>
      {showAiProgress && noteEntry ? (
        <AiNoteGenerationProgress entry={noteEntry} originalBody={file.body} theme={theme} />
      ) : showAiApplying ? (
        <div data-testid="article-companion-applying" role="status" className={`flex flex-1 items-center justify-center text-sm ${cls.body}`}>
          正在写入 AI 笔记…
        </div>
      ) : file.kind === 'md' && !file.readonly ? (
        <div className={`flex-1 min-h-0 overflow-y-auto px-4 py-4 ${cls.body}`}
          ref={companionScrollRef}
          onScroll={onCompanionScroll}
          data-testid="article-companion-editor-scroll"
          // 不设 fontFamily——继承全局默认（Source Han Sans SC），与写作页原生编辑器同一条
          // 继承路径；字号字重仍跟随主区正文（2026-09-16 用户定锚：字体跟写作页，字号跟正文）
          style={{ fontSize: bodyStyle.size, fontWeight: bodyStyle.weight }}>
          <Suspense fallback={<WritingEditorFallback />}>
            <LazyWritingEditor key={`${file.filePath}:${noteEntry?.meta.ai_generated_at ?? 'original'}`} initial={file.body} onChange={(md) => updateBody(md)} registerToolbarAction={false} registerLocalAction={registerHrAction} theme={theme} filePath={file.filePath} gutterRequireFocus />
          </Suspense>
        </div>
      ) : file.kind === 'html' ? (
        <div className="flex-1 min-h-0"><HtmlPreview file={{ path: file.filePath, body: file.body }} /></div>
      ) : (
        <div className={`flex-1 min-h-0 overflow-y-auto px-4 py-4 ${cls.body}`}
          style={{ fontSize: bodyStyle.size, fontWeight: bodyStyle.weight }}>
          <MarkdownRenderer content={file.body} fileName={base} hideHeader briefingStyle={isAcademic ? 'academic' : 'newspaper'} />
        </div>
      )}
    </div>
  )
}

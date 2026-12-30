import { useEffect, Suspense } from 'react'
import { useStore } from '@/store'
import { LazyWritingEditor, WritingEditorFallback } from '@/components/writing/LazyWritingEditor'
import { NoteMetaHeader } from './NoteMetaHeader'
import { PaintingPlate } from '@/components/briefing/PaintingPlate'
import { Quote } from '@/components/Quote'
import { ACADEMIC_BODY_STYLES, WRITING_UI_QUOTE_SIZES } from '@/lib/briefing-font-size'
import { BookNoteWorkspace } from './BookNoteWorkspace'
import { CopyFullTextButton } from '@/components/CopyFullTextButton'

export function NoteBoard() {
  const file = useStore(s => s.writingFile)
  const aiApplying = useStore(s => s.writingFile ? s.aiNoteGenerations[s.writingFile.path]?.applying ?? false : false)
  const notesList = useStore(s => s.notesList)
  const briefingTheme = useStore(s => s.briefingTheme)
  const writingUISize = useStore(s => s.writingUIFontSize)
  const briefingFontSize = useStore(s => s.briefingFontSize)
  const updateWritingBody = useStore(s => s.updateWritingBody)
  const saveWritingFile = useStore(s => s.saveWritingFile)
  const closeNoteToWall = useStore(s => s.closeNoteToWall)

  const entry = notesList?.find(e => e.path === file?.path)

  // Autosave: debounce 1.5s after body change（照抄 WritingBoard）
  useEffect(() => {
    if (!file?.dirty) return
    const t = setTimeout(() => saveWritingFile(), 1500)
    return () => clearTimeout(t)
  }, [file?.body, file?.dirty])

  if (!file || !entry) {
    return (
      <div data-testid="note-empty-state" className="flex items-center justify-center h-full text-parchment/40 text-sm">
        从左侧书架选一篇笔记，或点「＋ 新笔记」
      </div>
    )
  }

  const isAcademic = briefingTheme !== 'newspaper'
  const body = ACADEMIC_BODY_STYLES[briefingFontSize]
  const color = isAcademic ? '#e8d5b7' : '#1a1a1a'

  const board = (
    <div
      data-testid="note-board"
      className="flex flex-col h-full"
      style={{
        ['--writing-body-size' as string]: body.size,
        ['--writing-body-weight' as string]: body.weight,
        ['--writing-tone-color' as string]: color,
        ['--writing-ui-quote-size' as string]: WRITING_UI_QUOTE_SIZES[writingUISize],
      }}
    >
      <div data-testid="note-header-row" className={`flex min-h-10 flex-wrap items-center gap-2 px-3 py-1 border-b shrink-0 ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`}>
        <button
          data-testid="note-back-to-wall"
          className={`min-h-[28px] px-1.5 text-[12px] rounded ${isAcademic ? 'text-ember hover:text-ember/80' : 'text-[#8a3a2b] hover:bg-ember/10'}`}
          onClick={() => { void closeNoteToWall() }}
        >
          ← 笔记墙
        </button>
        <span className={`min-w-0 flex-1 text-xs truncate ${isAcademic ? 'text-parchment/65' : 'text-[#5c5046]'}`} title={`笔记 / ${entry.meta.title}`}>笔记 / {entry.meta.title}</span>
        <span className="ml-auto"><CopyFullTextButton content={file.body} theme={briefingTheme} testId="note-copy-full-text" /></span>
        <span data-testid="note-save-status" role="status" aria-live="polite" className="text-xs">
          {file.saving === 'saving' ? <span className={isAcademic ? 'text-parchment/75' : 'text-[#5c5046]'}>保存中…</span>
           : file.saving === 'saved' ? <span className={isAcademic ? 'text-emerald-300' : 'text-emerald-700'}>已保存 ✓</span>
           : file.saving === 'error' ? (
             <button
               type="button"
               data-testid="note-save-retry"
               title={file.previewError ? `保存失败：${file.previewError}（点击重试）` : '保存失败，点击重试'}
               onClick={() => { void saveWritingFile() }}
               className={`min-h-[28px] rounded px-2 py-0.5 text-xs font-medium ${isAcademic ? 'text-red-300 hover:bg-red-400/10' : 'text-[#b42318] hover:bg-[#b42318]/10'}`}
             >保存失败，点击重试</button>
           )
           : null}
        </span>
      </div>
      <div
        data-testid="note-editor"
        className="flex-1 min-h-0 overflow-y-auto px-8 py-6"
        style={{ fontSize: 'var(--writing-body-size)', fontWeight: 'var(--writing-body-weight)', color: 'var(--writing-tone-color)' }}
      >
        {briefingTheme !== 'newspaper' && <PaintingPlate />}
        <div className="flex justify-center mb-4">
          <Quote surface="writing" />
        </div>
        <NoteMetaHeader key={`meta-${entry.path}`} entry={entry} />
        {aiApplying ? (
          <div data-testid="note-ai-applying" role="status" className="flex min-h-40 items-center justify-center text-sm opacity-60">
            正在写入 AI 笔记…
          </div>
        ) : (
          <Suspense fallback={<WritingEditorFallback />}>
            <LazyWritingEditor
              key={`${file.path}:${entry.meta.ai_generated_at ?? 'original'}`}
              initial={file.body}
              onChange={md => updateWritingBody(md)}
              theme="academic"
              filePath={file.path}
            />
          </Suspense>
        )}
      </div>
    </div>
  )
  if (entry.meta.source === 'book' && entry.meta.book) {
    return <BookNoteWorkspace entry={entry}>{board}</BookNoteWorkspace>
  }
  return board
}

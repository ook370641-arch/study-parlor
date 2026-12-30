import { useEffect, useRef, Suspense } from 'react'
import { useStore } from '@/store'
import { LazyWritingEditor, LazyWritingToolbar, WritingEditorFallback, WritingToolbarFallback } from './LazyWritingEditor'
import { ReadonlyPreview } from './ReadonlyPreview'
import { HtmlPreview } from './HtmlPreview'
import { ACADEMIC_BODY_STYLES, NEWSPAPER_BODY_STYLES, WRITING_UI_QUOTE_SIZES } from '@/lib/briefing-font-size'
import { useScrollMemory } from '@/lib/use-scroll-memory'
import { Quote } from '@/components/Quote'
import { PaintingPlate } from '@/components/briefing/PaintingPlate'
import { writingRootOf } from '@/lib/writing-tree-utils'
import { CopyFullTextButton } from '@/components/CopyFullTextButton'

export function WritingBoard() {
  const file = useStore(s => s.writingFile)
  const writingUISize = useStore(s => s.writingUIFontSize)
  const briefingFontSize = useStore(s => s.briefingFontSize)
  const briefingTheme = useStore(s => s.briefingTheme)
  const updateWritingBody = useStore(s => s.updateWritingBody)
  const saveWritingFile = useStore(s => s.saveWritingFile)
  const saveAllDirtyWriting = useStore(s => s.saveAllDirtyWriting)
  const showWritingWall = useStore(s => s.showWritingWall)
  const editorScrollRef = useRef<HTMLDivElement | null>(null)

  // Autosave: debounce 1.5s after body change
  useEffect(() => {
    if (!file?.dirty) return
    const t = setTimeout(() => saveWritingFile(), 1500)
    return () => clearTimeout(t)
  }, [file?.body, file?.dirty])

  // 浏览位置记忆(2026-09-29 改退出时落盘):滚动只写 ref;切文件/离开页面/关窗口
  // 三个退出点才 flush。恢复读 getState() 快照,不订阅 positions(防滚动回跳)。
  const { onScroll: onEditorScroll } = useScrollMemory({
    memKey: file?.kind === 'md' ? file.path : null,
    containerRef: editorScrollRef,
    getBlocks: () => (editorScrollRef.current?.querySelector('.ProseMirror') as HTMLElement | null)?.children ?? null,
    readSaved: (k) => { const m = useStore.getState().writingScrollMemory; return m?.filePath === k ? m.blockIndex : undefined },
    flush: (k, i) => useStore.getState().flushWritingScrollPosition(k, i),
    isCurrent: (k) => useStore.getState().writingFile?.path === k,
  })

  // Ctrl+S immediate save（主文 + 对照文中 dirty 者一并保存）
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault()
        saveAllDirtyWriting()
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  if (!file) {
    return (
      <div data-testid="writing-board-empty" className="flex items-center justify-center h-full text-parchment/40 text-sm">
        选择一篇文章开始写作，或点击 ＋ 新建
      </div>
    )
  }

  // 正文跟随全局「阅读字号」briefingFontSize；工具栏等界面文字继续用 writingUIFontSize。
  const body = briefingTheme === 'newspaper' ? NEWSPAPER_BODY_STYLES[briefingFontSize] : ACADEMIC_BODY_STYLES[briefingFontSize]
  const root = writingRootOf(file.path)
  const rawFileName = file.path.split('/').pop() || file.path
  const documentTitle = (
    <div className="shrink-0 min-w-0">
      <h1
        data-testid="writing-document-title"
        className={`truncate px-3 pt-2 font-serif ${briefingTheme === 'newspaper' ? 'text-[#1a1a1a]' : 'text-parchment'}`}
        style={{
          fontSize: 'max(var(--briefing-heading-size, 24px), calc(var(--briefing-body-size, 19px) + 4px))',
          fontWeight: 'var(--briefing-heading-weight, 700)',
        }}
        title={file.path}
      >
        {rawFileName.replace(/\.(md|html)$/i, '')}
      </h1>
    </div>
  )
  const backToWall = root === 'writing' || root === 'repository' ? (
    <button
      type="button"
      data-testid="writing-back-to-wall"
      onClick={() => { void showWritingWall(root) }}
      className={`self-start px-3 pt-2 text-xs ${briefingTheme === 'newspaper' ? 'text-[#6b5d52] hover:text-[#8a3a3a]' : 'text-parchment/55 hover:text-ember'}`}
    >← 专辑墙</button>
  ) : null
  // 默认色跟主题走:报纸黑、学术暖米(spec A3)
  const color = briefingTheme === 'newspaper' ? '#1a1a1a' : '#e8d5b7'

  // 非 md 文件（xlsx/pdf/docx）：只读预览，不渲染 Milkdown 工具栏与保存状态栏
  if (file.kind !== 'md') {
    return (
      <div className="flex flex-col h-full arrive-item"
        style={{
          ['--writing-body-size' as string]: body.size,
          ['--writing-body-weight' as string]: body.weight,
          ['--writing-tone-color' as string]: color,
          ['--writing-ui-quote-size' as string]: WRITING_UI_QUOTE_SIZES[writingUISize],
        }}>
        {backToWall}
        {documentTitle}
        {file.kind === 'html' ? (
          <HtmlPreview deletable file={{ path: file.path, body: file.body, previewError: file.previewError }} />
        ) : (
          <ReadonlyPreview file={{
            path: file.path,
            body: file.body,
            kind: file.kind,
            truncated: file.truncated,
            previewError: file.previewError,
          }} />
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full arrive-item"
      style={{
        ['--writing-body-size' as string]: body.size,
        ['--writing-body-weight' as string]: body.weight,
        ['--writing-tone-color' as string]: color,
        ['--writing-ui-quote-size' as string]: WRITING_UI_QUOTE_SIZES[writingUISize],
      }}>
      {backToWall}
      {documentTitle}
      <Suspense fallback={<WritingToolbarFallback />}>
        <LazyWritingToolbar />
      </Suspense>
      {/* Save status indicator */}
      <div data-testid="writing-save-status" role="status" aria-live="polite" className="flex items-center justify-end gap-2 px-3 py-0.5 shrink-0 text-[10px]">
        <CopyFullTextButton content={file.body} theme={briefingTheme} testId="writing-copy-full-text" />
        {file.saving === 'saving' ? <span className={briefingTheme === 'newspaper' ? 'text-[#5c4f44]' : 'text-parchment/80'}>保存中…</span>
         : file.saving === 'saved' ? <span className={briefingTheme === 'newspaper' ? 'text-[#166534]' : 'text-emerald-300'}>已保存 ✓</span>
         : file.saving === 'error' ? (
           <button
             type="button"
             data-testid="writing-save-retry"
             title={file.previewError ? `保存失败：${file.previewError}（点击重试）` : '保存失败，点击重试'}
             onClick={() => { void saveWritingFile() }}
             className={`min-h-[28px] rounded px-2 py-0.5 font-medium ${briefingTheme === 'newspaper' ? 'text-[#b42318] hover:bg-[#b42318]/10' : 'text-red-300 hover:bg-red-400/10'}`}
           >保存失败，点击重试</button>
         )
         : null}
      </div>
      {/* Editor area */}
      <div data-testid="writing-editor" className="flex-1 min-h-0 overflow-y-auto px-8 py-6"
        ref={editorScrollRef}
        onScroll={onEditorScroll}
        style={{ fontSize: 'var(--writing-body-size)', fontWeight: 'var(--writing-body-weight)', color: 'var(--writing-tone-color)' }}>
        {briefingTheme !== 'newspaper' && <PaintingPlate />}
        <div className="flex justify-center mb-4">
          <Quote surface="writing" />
        </div>
        <Suspense fallback={<WritingEditorFallback />}>
          <LazyWritingEditor
            key={file.path}
            initial={file.body}
            onChange={(md) => updateWritingBody(md)}
            theme={briefingTheme}
            filePath={file.path}
          />
        </Suspense>
      </div>
    </div>
  )
}

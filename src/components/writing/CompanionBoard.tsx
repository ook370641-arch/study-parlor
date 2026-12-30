import { useEffect, useState, useCallback, useRef, Suspense } from 'react'
import { useStore } from '@/store'
import { LazyWritingEditor, WritingEditorFallback } from './LazyWritingEditor'
import { ReadonlyPreview } from './ReadonlyPreview'
import { HtmlPreview } from './HtmlPreview'
import { displayWritingName } from '@/lib/writing-tree-utils'
import { WRITING_BODY_FROM_UI, WRITING_UI_QUOTE_SIZES } from '@/lib/briefing-font-size'
import { HrIcon } from '@/lib/writing-toolbar-icons'
import { useScrollMemory } from '@/lib/use-scroll-memory'

// 对照文宿主：右栏槽位的「对照」模式内容区。
// md → 可编辑 Milkdown（registerToolbarAction={false}，不注册全局 toolbar 单槽）；
// html → iframe 只读预览；其余非 md → 只读预览（分派结构照抄 WritingBoard）。
export function CompanionBoard() {
  const file = useStore(s => s.companionFile)
  const writingUISize = useStore(s => s.writingUIFontSize)
  const updateCompanionBody = useStore(s => s.updateCompanionBody)
  const saveCompanionFile = useStore(s => s.saveCompanionFile)
  const closeCompanion = useStore(s => s.closeCompanion)
  // 本实例编辑器 action(registerLocalAction 通道):供头部「分割线」按钮调命令,
  // 与全局 toolbar 单槽正交(对照实例 registerToolbarAction={false} 不抢主编辑器)。
  // 必须包 () => a:裸传 setHrAction 会让 React 把 action 当 updater 调用(2026-10-02 崩溃)
  const [hrAction, setHrAction] = useState<((fn: (ctx: any) => void) => void) | null>(null)
  const registerHrAction = useCallback((a: ((fn: (ctx: any) => void) => void) | null) => {
    setHrAction(() => a)
  }, [])

  // Autosave: debounce 1.5s after body change（复刻 WritingBoard 主文模式）
  useEffect(() => {
    if (!file?.dirty) return
    const t = setTimeout(() => saveCompanionFile(), 1500)
    return () => clearTimeout(t)
  }, [file?.body, file?.dirty])

  // 对照滚动位置记忆(2026-10-03:写作对照此前从未接线,位置必丢):仅 md 可编辑态。
  // 语义同 WritingBoard——滚动只写 ref,切文档/卸载/beforeunload 三个退出点 flush。
  const editorScrollRef = useRef<HTMLDivElement | null>(null)
  const { onScroll: onEditorScroll } = useScrollMemory({
    memKey: file?.kind === 'md' ? file.path : null,
    containerRef: editorScrollRef,
    getBlocks: () => (editorScrollRef.current?.querySelector('.ProseMirror') as HTMLElement | null)?.children ?? null,
    readSaved: (k) => { const m = useStore.getState().writingCompanionScrollMemory; return m?.filePath === k ? m.blockIndex : undefined },
    flush: (k, i) => useStore.getState().flushWritingCompanionScrollPosition(k, i),
    isCurrent: (k) => useStore.getState().companionFile?.path === k,
  })

  // 样式变量块照抄 WritingBoard：对照栏与主区排版一致
  const body = WRITING_BODY_FROM_UI[writingUISize]
  // 对照槽位于右栏固定深色面板(bg-[#1a1512],不随主题变),正文色不能跟
  // 报纸主题走 #1a1a1a(深底深字不可读)——恒用学术暖米,编辑器主题同步固定 academic
  const color = '#e8d5b7'
  const styleVars = {
    ['--writing-body-size' as string]: body.size,
    ['--writing-body-weight' as string]: body.weight,
    ['--writing-tone-color' as string]: color,
    ['--writing-ui-quote-size' as string]: WRITING_UI_QUOTE_SIZES[writingUISize],
  }

  if (!file) {
    return (
      <div className="flex h-full items-center justify-center px-6" style={styleVars}>
        <p data-testid="companion-empty" className="text-center text-parchment/40 text-xs leading-relaxed">
          点击左侧文件树中的一篇文章，在此展开对照
        </p>
      </div>
    )
  }

  // 头部显示名：取路径末段并去 .md 后缀（兼容 / 与 \）
  const base = file.path.split(/[\\/]/).pop() || file.path
  const display = displayWritingName({ name: base, kind: 'file' })

  return (
    <div data-testid="companion-board" className="flex flex-col h-full min-h-0" style={styleVars}>
      {/* 头部信息行：对照文文件名 + 保存状态（文案复刻主文）+ ✕ 关闭 */}
      <div className="flex items-center gap-2 px-3 h-9 border-b border-parchment/10 shrink-0">
        <span
          data-testid="companion-filename"
          title={display}
          className="truncate text-[11px] min-w-0 font-serif"
          style={{ color: 'var(--writing-tone-color)' }}>
          {display}
        </span>
        <span data-testid="companion-save-status" className="shrink-0 text-[10px]">
          {file.saving === 'saving' ? <span className="text-parchment/50">保存中…</span>
           : file.saving === 'saved' ? <span className="text-emerald-400/70">已保存 ✓</span>
           : file.saving === 'error' ? <span className="text-red-400/70">保存失败</span>
           : null}
        </span>
        {file.kind === 'md' && (
          <button
            type="button"
            data-testid="companion-insert-hr"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => hrAction?.((ctx: any) => { void import('@/lib/milkdown-insert-hr').then(({ insertHrBelow }) => { const ok = insertHrBelow(ctx); if (ok === false) useStore.getState().showToast('当前位置不支持该操作') }) })}
            className="shrink-0 px-1 text-parchment/60 hover:text-parchment rounded hover:bg-parchment/10"
            title="分割线"
          >
            <HrIcon />
          </button>
        )}
        <div className="flex-1" />
        <button
          data-testid="companion-close"
          className="text-parchment/60 hover:text-ember text-sm leading-none px-1"
          onClick={() => closeCompanion()}
          aria-label="关闭对照"
        >
          ✕
        </button>
      </div>
      {file.kind === 'md' ? (
        <div
          data-testid="companion-editor"
          ref={editorScrollRef}
          onScroll={onEditorScroll}
          className="flex-1 min-h-0 overflow-y-auto px-4 py-4"
          style={{ fontSize: 'var(--writing-body-size)', fontWeight: 'var(--writing-body-weight)', color: 'var(--writing-tone-color)' }}>
          <Suspense fallback={<WritingEditorFallback />}>
            <LazyWritingEditor
              key={file.path}
              initial={file.body}
              onChange={(md) => updateCompanionBody(md)}
              registerToolbarAction={false}
              registerLocalAction={registerHrAction}
              theme="academic"
              filePath={file.path}
            />
          </Suspense>
        </div>
      ) : file.kind === 'html' ? (
        <div className="flex-1 min-h-0">
          <HtmlPreview file={{ path: file.path, body: file.body, previewError: file.previewError }} />
        </div>
      ) : (
        <div className="flex-1 min-h-0">
          <ReadonlyPreview file={{
            path: file.path,
            body: file.body,
            kind: file.kind,
            truncated: file.truncated,
            previewError: file.previewError,
          }} />
        </div>
      )}
    </div>
  )
}

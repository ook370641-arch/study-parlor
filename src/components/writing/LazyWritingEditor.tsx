import { lazy } from 'react'

export const LazyWritingEditor = lazy(() => import('./WritingEditor').then(m => ({ default: m.WritingEditor })))
export const LazyWritingToolbar = lazy(() => import('./WritingToolbar').then(m => ({ default: m.WritingToolbar })))

/** 编辑器/工具栏 chunk 加载期的局部骨架：只占位、不阻塞外层标题与保存状态栏。 */
export function WritingEditorFallback() {
  return (
    <div data-testid="writing-editor-chunk-fallback" aria-busy="true" className="max-w-[760px] mx-auto space-y-3 py-6">
      <div className="h-5 w-2/3 rounded bg-current opacity-10" />
      <div className="h-5 w-full rounded bg-current opacity-10" />
      <div className="h-5 w-4/5 rounded bg-current opacity-10" />
      <div className="h-5 w-1/2 rounded bg-current opacity-10" />
    </div>
  )
}

export function WritingToolbarFallback() {
  return (
    <div
      data-testid="writing-toolbar-chunk-fallback"
      aria-busy="true"
      className="flex items-center gap-1 px-3 py-1 shrink-0 select-none"
      style={{ height: 40 }}
    >
      <div className="h-6 w-44 rounded bg-current opacity-10" />
    </div>
  )
}

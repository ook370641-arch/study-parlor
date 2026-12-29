import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.mock('@/lib/ipc', () => ({ ipc: { notesCreate: vi.fn(), booksReadOriginalPage: vi.fn(), patchState: vi.fn() } }))
vi.mock('@/lib/use-scroll-memory', () => ({ useScrollMemory: () => ({ onScroll: vi.fn() }) }))
vi.mock('@/components/md/MarkdownRenderer', () => ({ MarkdownRenderer: () => <div className="md-body"><p>正文</p></div> }))
vi.mock('@/components/article-assistant/ArticleAnnotations', () => ({ ArticleAnnotations: () => null }))
vi.mock('@/components/article-assistant/AnnotationListButton', () => ({ AnnotationListButton: () => null }))
vi.mock('@/components/article-assistant/ArticleAssistantPanel', () => ({ ArticleAssistantPanel: () => null }))
vi.mock('@/components/briefing/PaintingPlate', () => ({ PaintingPlate: () => null }))
vi.mock('@/components/briefing/BriefingReaderControls', () => ({ BriefingReaderControls: () => null }))
vi.mock('@/components/Quote', () => ({ Quote: () => null }))

import { ConfirmDialog } from '@/components/ConfirmDialog'
import { BookReader } from '@/components/books/BookReader'
import { NotesWall } from '@/components/notes/NotesWall'
import { useStore } from '@/store'
import { createEmptyContentPins } from '@/lib/content-pins'

beforeEach(() => {
  cleanup()
  useStore.setState({
    briefingTheme: 'academic', notesList: [], contentPins: createEmptyContentPins(),
    activeChapter: { path: 'b/1.md', content: '正文', meta: { title: 'Chapter 1 – Introduction', chapterIndex: 1, pageRange: [1, 5] } },
    booksList: [], activeBookToc: [], activeBookDir: 'b', bookScrollMemory: {}, briefingFontSize: '6xl',
  } as never)
})

describe('B3 补出的确定性小修回归测试', () => {
  it('ConfirmDialog 全局 Enter 在非按钮焦点上绝不触发确认，Tab/Shift+Tab 困在弹窗按钮内', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(<ConfirmDialog open title="解散分组" icon="warning" confirmLabel="确认" confirmVariant="danger" onConfirm={onConfirm} onCancel={onCancel}>正文</ConfirmDialog>)

    // 焦点放在弹窗正文 div 上按 Enter 不能误触确认
    const bodyDiv = screen.getByText('正文') as HTMLElement
    bodyDiv.tabIndex = -1
    bodyDiv.focus()
    fireEvent.keyDown(bodyDiv, { key: 'Enter' })
    expect(onConfirm).not.toHaveBeenCalled()

    const cancel = screen.getByTestId('confirm-dialog-cancel')
    const buttons = screen.getByTestId('confirm-dialog-panel').querySelectorAll('button')
    const lastBtn = buttons[buttons.length - 1] as HTMLButtonElement

    lastBtn.focus()
    fireEvent.keyDown(screen.getByTestId('confirm-dialog-panel'), { key: 'Tab' })
    expect(document.activeElement).toBe(cancel)

    cancel.focus()
    fireEvent.keyDown(screen.getByTestId('confirm-dialog-panel'), { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(lastBtn)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('BookReader 控件移入顶部文档流工具行，标题行不再需要 pr-[310px] 避让', () => {
    render(<BookReader theme="academic" />)
    const h1 = screen.getByRole('heading', { level: 1 })
    expect(h1.parentElement?.className).not.toContain('pr-[310px]')
    const toolbar = screen.getByTestId('book-reader-toolbar')
    expect(toolbar.className).not.toContain('absolute')
    expect(toolbar.contains(h1)).toBe(false)
    expect(toolbar.compareDocumentPosition(h1) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('NotesWall 底部遮罩在 meta 区达到 ≥0.94 深色不透明度', () => {
    const note = { path: 'notes/a.md', meta: { title: 'A', url: '', source: 'anthropic', rating: 0, summary: '', highlight: '', collected_at: '2026-01-01' } }
    useStore.setState({ notesList: [note] as never })
    const { container } = render(<NotesWall />)
    const styled = Array.from(container.querySelectorAll('[style*="linear-gradient"]')).map(e => e.getAttribute('style') || '')
    expect(styled.some(s => s.includes('.94') && s.includes('.97'))).toBe(true)
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useStore } from '@/store'
import { createEmptyContentPins } from '@/lib/content-pins'
import { NotesShelf } from '@/components/notes/NotesShelf'
import { NoteRow } from '@/components/notes/NoteRow'
import { NoteMetaHeader } from '@/components/notes/NoteMetaHeader'
import { NoteBoard } from '@/components/notes/NoteBoard'
import { NotesWall } from '@/components/notes/NotesWall'
import { BookNoteWorkspace, GuidePreview, cleanGuideText } from '@/components/notes/BookNoteWorkspace'
import { AlbumGroupSection } from '@/components/album-wall/AlbumGroupSection'
import type { NoteEntry } from '@shared/index'

vi.mock('@/components/writing/WritingEditor', () => ({
  WritingEditor: () => <div data-testid="mock-writing-editor" />,
}))

const webNote: NoteEntry = {
  path: 'notes/a.md',
  meta: { title: '文章标题', url: 'https://x.com/a', source: 'web', rating: 3, summary: '摘要', highlight: '亮点', collected_at: '2026-09-01' },
}

const bookChapter = (chapter: string, date: string): NoteEntry => ({
  path: `notes/${chapter}.md`,
  meta: { title: `深度工作 · ${chapter}`, url: `https://x.com/${chapter}`, source: 'book', book: '深度工作', chapter, rating: 4, summary: '', highlight: '', collected_at: date },
})

beforeEach(() => {
  cleanup()
  useStore.setState({
    briefingTheme: 'academic',
    briefingFontSize: 'base',
    writingUIFontSize: 'base',
    notesList: [webNote],
    notesCategory: 'all',
    notesSortBy: 'time',
    writingAssistantOpen: false,
    writingPanelMode: 'assistant',
    writingFile: null,
    contentPins: createEmptyContentPins(),
    loadNotes: vi.fn(),
    selectWritingFile: vi.fn(),
    selectCompanionFile: vi.fn(),
    updateNoteMetaAction: vi.fn().mockResolvedValue(undefined),
    deleteNoteAction: vi.fn(),
    articleAssistantGuideCollapsed: false,
    articleAssistantGuideWidth: 320,
    setArticleAssistantGuideCollapsed: vi.fn(),
    setArticleAssistantGuideWidth: vi.fn(),
  })
})

afterEach(() => cleanup())

describe('F2 newspaper 笔记对比度', () => {
  it('NotesShelf 与 NoteRow 在 newspaper 下使用浅底深字，不产生 parchment 标题/按钮', () => {
    useStore.setState({ briefingTheme: 'newspaper' })
    const { getByTestId } = render(<NotesShelf theme="newspaper" />)

    expect(getByTestId('notes-category-select')).toHaveClass('bg-white', 'text-[#2a2420]')
    expect(getByTestId('notes-sort-select')).toHaveClass('bg-white', 'text-[#2a2420]')
    expect(getByTestId('notes-category-select').querySelector('option')).toHaveClass('bg-white', 'text-[#2a2420]')
    expect(getByTestId('notes-sort-select').querySelector('option')).toHaveClass('bg-white', 'text-[#2a2420]')

    const newBtn = getByTestId('notes-new-button')
    expect(newBtn).toHaveClass('text-[#2a1f1a]')
    expect(newBtn.className).not.toContain('text-parchment')
    const importBtn = getByTestId('notes-import-button')
    expect(importBtn).toHaveClass('text-[#2a2420]', 'min-w-[32px]', 'min-h-[30px]')

    const row = getByTestId('note-card-a')
    const title = row.querySelector('.truncate') as HTMLElement
    expect(title).toHaveClass('text-[#2a1f1a]')
    expect(title.className).not.toContain('text-parchment')
    expect(row.querySelector('.text-\\[0\\.75em\\]')).toHaveClass('text-[#5c5046]')
  })

  it('NoteRow 自身读取 store 主题，选中态标题仍为深色，book 字段优先显示书籍来源', () => {
    useStore.setState({
      briefingTheme: 'newspaper',
      writingFile: { path: webNote.path, body: '', kind: 'md', dirty: false, saving: 'idle' },
      notesList: [{ ...webNote, meta: { ...webNote.meta, source: 'anthropic', book: '深度工作' } }],
    })
    const { getByTestId } = render(<NoteRow entry={useStore.getState().notesList![0]} onOpen={vi.fn()} />)
    const row = getByTestId('note-card-a')
    expect(row.style.background).toBeTruthy()
    expect(row.querySelector('.truncate')).toHaveClass('text-[#2a1f1a]')
    expect(row).toHaveTextContent('书籍')
    expect(row).not.toHaveTextContent('Anthropic')
  })
})

describe('F4 / F25 NoteRow 键盘与可见操作菜单', () => {
  it('Enter/Space 打开笔记，嵌套按钮按键不冒泡触发行打开', () => {
    const onOpen = vi.fn()
    const { getByTestId } = render(<NoteRow entry={webNote} onOpen={onOpen} />)
    const row = getByTestId('note-card-a')
    expect(row).toHaveAttribute('role', 'button')
    expect(row).toHaveAttribute('tabindex', '0')

    fireEvent.keyDown(row, { key: 'Enter' })
    expect(onOpen).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(row, { key: ' ' })
    expect(onOpen).toHaveBeenCalledTimes(2)
    expect(onOpen).toHaveBeenLastCalledWith('notes/a.md')

    const trigger = getByTestId('note-more-a')
    expect(trigger.tagName).toBe('BUTTON')
    expect(trigger).not.toHaveClass('opacity-0')
    fireEvent.keyDown(trigger, { key: 'Enter' })
    expect(onOpen).toHaveBeenCalledTimes(2)
  })

  it('⋯ 按钮可聚焦并通过点击打开包含归档/删除的菜单', () => {
    const onOpen = vi.fn()
    const { getByTestId } = render(<NoteRow entry={webNote} onOpen={onOpen} />)
    fireEvent.click(getByTestId('note-more-a'))
    expect(onOpen).not.toHaveBeenCalled()
    expect(getByTestId('item-action-menu')).toBeInTheDocument()
    expect(getByTestId('note-context-archive')).toHaveTextContent('归档笔记')
    expect(getByTestId('note-context-delete')).toHaveTextContent('删除笔记')
  })
})

describe('F2 / F9 NoteMetaHeader', () => {
  it('newspaper 标题、摘要、占位符均为深色高对比度，星标与信息按钮有 28px 命中区', () => {
    useStore.setState({ briefingTheme: 'newspaper', briefingFontSize: 'base' })
    const { getByTestId } = render(<NoteMetaHeader entry={webNote} />)

    const title = getByTestId('note-meta-title')
    expect(title).toHaveClass('text-[#1f1a17]')
    expect(title.className).not.toContain('text-parchment')
    expect(title.className).toContain('placeholder:text-[#6b5d52]')
    expect(title.style.fontSize).toBe('24px')

    const summary = getByTestId('note-meta-summary')
    expect(summary).toHaveClass('text-[#4a3f37]')
    expect(summary.className).not.toContain('text-parchment')
    expect(summary.className).toContain('placeholder:text-[#6b5d52]')
    expect(Number.parseInt(summary.style.fontSize, 10)).toBeLessThanOrEqual(16)

    const star = getByTestId('star-5')
    expect(star.tagName).toBe('BUTTON')
    expect(star).toHaveClass('h-7', 'w-7')
    expect(star.style.color).toBe('rgb(122, 108, 94)')
    expect(getByTestId('note-meta-info-toggle')).toHaveClass('h-7', 'w-7')
  })

  it('大字号档位下标题严格大于正文至少 4px', () => {
    useStore.setState({ briefingTheme: 'newspaper', briefingFontSize: '7xl' })
    const { getByTestId } = render(<NoteMetaHeader entry={webNote} />)
    expect(Number.parseInt(getByTestId('note-meta-title').style.fontSize, 10)).toBeGreaterThanOrEqual(35 + 4)
  })
})

describe('F45 NoteBoard 保存失败重试', () => {
  it('保存失败显示可点击重试按钮，点击重新调用 saveWritingFile', () => {
    const saveWritingFile = vi.fn()
    useStore.setState({
      briefingTheme: 'newspaper',
      notesList: [webNote],
      writingFile: { path: webNote.path, body: 'dirty body', kind: 'md', dirty: true, saving: 'error' },
      saveWritingFile,
    })
    const { getByTestId } = render(<NoteBoard />)
    expect(getByTestId('note-save-status')).toHaveAttribute('role', 'status')
    const retry = getByTestId('note-save-retry')
    expect(retry.tagName).toBe('BUTTON')
    expect(retry).toHaveTextContent('保存失败，点击重试')
    expect(retry).toHaveClass('text-xs', 'text-[#b42318]')
    fireEvent.click(retry)
    expect(saveWritingFile).toHaveBeenCalledTimes(1)
  })
})

describe('F46 / F48 笔记专辑墙卡片布局与无障碍', () => {
  it('BookChapterSelect 移出顶部覆盖层，生成封面按钮为实心高对比样式', () => {
    useStore.setState({
      notesList: [bookChapter('ch1', '2026-09-01'), bookChapter('ch2', '2026-09-02')],
      selectWritingFile: vi.fn(),
    })
    const { getByTestId, container } = render(<NotesWall />)
    const card = container.querySelector('[data-testid^="wall-album-"]') as HTMLElement
    expect(card).not.toBeNull()
    const select = getByTestId('book-chapter-select-深度工作')
    expect(select.closest('.top-2')).toBeNull()

    const generate = getByTestId('note-cover-generate')
    expect(generate.closest('.top-2')).not.toBeNull()
    expect(generate.className).toContain('!bg-[#1a1512]')
    expect(generate.className).toContain('!min-h-[28px]')
  })

  it('AlbumCard 外层无 button 角色，内部按钮不嵌套且键盘/点击均可打开', () => {
    const selectWritingFile = vi.fn()
    useStore.setState({ notesList: [webNote], selectWritingFile })
    const { getByTestId } = render(<NotesWall />)
    const card = getByTestId('wall-album-a')
    expect(card.getAttribute('role')).toBeNull()
    expect(card.querySelectorAll('[role="button"] button')).toHaveLength(0)
    expect(card.querySelectorAll('button button')).toHaveLength(0)

    const primary = card.querySelector(':scope > button') as HTMLButtonElement
    expect(primary?.tagName).toBe('BUTTON')
    fireEvent.click(primary)
    expect(selectWritingFile).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(card, { key: 'Enter' })
    expect(selectWritingFile).toHaveBeenCalledTimes(2)
  })
})

describe('F47 AlbumGroupSection 与 F10/F50 导读及章节条', () => {
  it('AlbumGroupSection 无 headerClassName 时也有主题对比色与不透明过小计数', () => {
    useStore.setState({ briefingTheme: 'newspaper' })
    render(<AlbumGroupSection groupKey="g1" testIdPrefix="test" label="分组" count={3} collapsed={false} onToggle={vi.fn()}>内容</AlbumGroupSection>)
    const header = screen.getByTestId('test-group-header-g1')
    expect(header).toHaveClass('text-[#2a2420]')
    const count = header.querySelector('h3 + span') as HTMLElement
    expect(count).toHaveClass('text-xs')
    expect(count).not.toHaveClass('opacity-50')
  })

  it('cleanGuideText 清理 br/标签/换行符，GuidePreview 用 pre-wrap 与受限字号渲染', () => {
    expect(cleanGuideText('abc<br />def<br>ghi\\nJ\n\n\n尾')).toBe('abc\ndef\nghi\nJ\n\n尾')
    expect(cleanGuideText('前<b>中</b>后')).toBe('前中后')
    render(
      <GuidePreview
        guide={{
          background: '第一行<br />第二行',
          chunks: [{ heading: '概念', context: '甲<br>乙', summary: '备用', terms: [] }],
        } as never}
      />,
    )
    const root = screen.getByTestId('book-material-guide-content')
    const bgSpan = root.querySelector('span.whitespace-pre-wrap') as HTMLElement
    expect(bgSpan.textContent).toBe('第一行\n第二行')
    expect((root.firstElementChild as HTMLElement).style.fontSize).toBe('clamp(14px, calc(var(--briefing-body-size, 19px) - 4px), 18px)')
  })

  it('F10 右栏页签位于预留控制区高度的下方，不与右上圆形控件争位', () => {
    const wholeEntry: NoteEntry = {
      ...bookChapter('ch1', '2026-09-01'),
      meta: { ...bookChapter('ch1', '2026-09-01').meta, bookScope: 'whole' },
    }
    const { getByTestId } = render(<BookNoteWorkspace entry={wholeEntry}><div /></BookNoteWorkspace>)
    const tabs = getByTestId('book-material-tabs')
    expect(getByTestId('book-material-controls-clearance')).toHaveClass('h-[72px]')
    expect(tabs.previousElementSibling).toBe(getByTestId('book-material-controls-clearance'))
    expect(getByTestId('book-material-tab-note')).toHaveTextContent('笔记')
    expect(getByTestId('book-material-tab-guide')).toHaveTextContent('导读')
  })
})

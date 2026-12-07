import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent, cleanup } from '@testing-library/react'
import { useStore } from '@/store'
import { NotesShelf } from '@/components/notes/NotesShelf'
import type { NoteEntry } from '@shared/index'
import { createEmptyContentPins, toggleContentPin } from '@/lib/content-pins'

const entry: NoteEntry = {
  path: 'notes/a.md',
  meta: { title: 'A', url: 'https://x.com/a', source: 'web', rating: 3, summary: '', highlight: '', collected_at: '2026-09-01' },
}

const bookChapter = (chapter: string, date: string): NoteEntry => ({
  path: `notes/${chapter}.md`,
  meta: { title: `深度工作 · ${chapter}`, url: `https://x.com/${chapter}`, source: 'book', book: '深度工作', chapter, rating: 4, summary: '', highlight: '', collected_at: date },
})

beforeEach(() => {
  cleanup()
  useStore.setState({
    notesList: [entry], notesCategory: 'all', notesSortBy: 'time',
    writingAssistantOpen: false, writingPanelMode: 'assistant', writingFile: null,
    loadNotes: vi.fn(),
    contentPins: createEmptyContentPins(),
  })
})

describe('NotesShelf 点击分派', () => {
  it('uses a global pinned section and opens note deletion from the context menu', () => {
    useStore.setState({ contentPins: toggleContentPin(createEmptyContentPins(), 'notes', 'single:notes/a.md') })
    const { getByTestId, queryByTestId } = render(<NotesShelf />)
    expect(getByTestId('pinned-section-notes')).toBeVisible()
    expect(getByTestId('pin-note-row-a')).toBeInTheDocument()
    expect(queryByTestId('note-delete-a')).not.toBeInTheDocument()
    fireEvent.contextMenu(getByTestId('note-card-a'))
    fireEvent.click(getByTestId('note-context-delete'))
    expect(getByTestId('confirm-dialog')).toBeInTheDocument()
  })

  it('右键可归档笔记，筛选下拉使用深色选项', () => {
    const updateNoteMetaAction = vi.fn().mockResolvedValue(undefined)
    useStore.setState({ updateNoteMetaAction })
    const { getByTestId } = render(<NotesShelf />)
    fireEvent.contextMenu(getByTestId('note-card-a'))
    fireEvent.click(getByTestId('note-context-archive'))
    expect(updateNoteMetaAction).toHaveBeenCalledWith('notes/a.md', { archived_at: expect.any(String) })
    expect(getByTestId('notes-category-select').querySelector('option')).toHaveClass('bg-[#2a1f1a]', 'text-[#e8d5b7]')
    expect(getByTestId('notes-sort-select').querySelector('option')).toHaveClass('bg-[#2a1f1a]', 'text-[#e8d5b7]')
  })

  it('来源筛选按全部、博客、书籍、网页、未知、已归档排列', () => {
    const { getByTestId } = render(<NotesShelf />)
    const options = Array.from(getByTestId('notes-category-select').querySelectorAll('option'), option => option.getAttribute('value'))
    expect(options).toEqual(['all', 'anthropic', 'book', 'web', 'unknown', 'archived'])
  })

  it('常态点击打开主文', () => {
    const spy = vi.fn()
    useStore.setState({ selectWritingFile: spy })
    const { getByTestId } = render(<NotesShelf />)
    fireEvent.click(getByTestId('note-card-a'))
    expect(spy).toHaveBeenCalledWith('notes/a.md')
  })
  it('笔记列文字和封面随界面字号缩放', () => {
    useStore.setState({ writingUIFontSize: 'xl' })
    const { getByTestId } = render(<NotesShelf />)
    expect(getByTestId('notes-shelf').style.fontSize).toBe('14px')
    const row = getByTestId('note-card-a')
    expect(row.querySelector('.truncate')).toHaveClass('text-[1em]')
    expect(row.firstElementChild).toHaveClass('w-[2.5em]', 'h-[3.5em]')
  })
  it('隐藏未评和日期，只保留有内容的分值与来源', () => {
    useStore.setState({ notesList: [{ ...entry, meta: { ...entry.meta, rating: 0 } }] })
    const { getByTestId } = render(<NotesShelf />)
    const row = getByTestId('note-card-a')
    expect(row).toHaveTextContent('网页')
    expect(row).not.toHaveTextContent('未评')
    expect(row).not.toHaveTextContent('2026-09-01')
  })
  it('对照 armed 点击放入对照槽', () => {
    const spy = vi.fn()
    useStore.setState({ writingAssistantOpen: true, writingPanelMode: 'companion', selectCompanionFile: spy })
    const { getByTestId } = render(<NotesShelf />)
    fireEvent.click(getByTestId('note-card-a'))
    expect(spy).toHaveBeenCalledWith('notes/a.md')
  })
  it('同书聚合成一行，章节下拉打开所选主文', () => {
    const spy = vi.fn()
    useStore.setState({ notesList: [bookChapter('ch1', '2026-09-01'), bookChapter('ch2', '2026-09-02')], selectWritingFile: spy })
    const { container, getByTestId } = render(<NotesShelf />)
    expect(container.querySelectorAll('[data-testid^="note-card-"]')).toHaveLength(1)
    expect(getByTestId('book-chapter-select-深度工作')).toHaveClass('w-full', 'max-w-none', 'mt-1.5')
    fireEvent.change(getByTestId('book-chapter-select-深度工作'), { target: { value: 'notes/ch1.md' } })
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith('notes/ch1.md')
  })
  it('对照模式的章节下拉只选择对应笔记', () => {
    const spy = vi.fn()
    useStore.setState({
      notesList: [bookChapter('ch1', '2026-09-01'), bookChapter('ch2', '2026-09-02')],
      writingAssistantOpen: true, writingPanelMode: 'companion', selectCompanionFile: spy,
    })
    const { getByTestId } = render(<NotesShelf />)
    fireEvent.change(getByTestId('book-chapter-select-深度工作'), { target: { value: 'notes/ch2.md' } })
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith('notes/ch2.md')
  })
  it('书组复用任意章节已有的生成封面', () => {
    const covered = { ...bookChapter('ch1', '2026-09-01'), coverUrl: 'data:image/svg+xml;base64,book-cover' }
    useStore.setState({ notesList: [covered, bookChapter('ch2', '2026-09-02')] })
    const { getByTestId } = render(<NotesShelf />)
    expect(getByTestId('note-card-ch2').querySelector('img')).toHaveAttribute('src', covered.coverUrl)
  })
})

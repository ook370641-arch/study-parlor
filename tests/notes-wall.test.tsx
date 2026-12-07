import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { useStore } from '@/store'
import { NotesWall } from '@/components/notes/NotesWall'
import type { NoteEntry } from '@shared/index'
import { createEmptyContentPins, toggleContentPin } from '@/lib/content-pins'

const mk = (slug: string, source: NoteEntry['meta']['source']): NoteEntry => ({
  path: `notes/${slug}.md`,
  meta: { title: `标题${slug}`, url: `https://x.com/${slug}`, source, rating: 4, summary: '', highlight: '', collected_at: '2026-09-01' },
})

const bookChapter = (chapter: string, date: string): NoteEntry => ({
  path: `notes/${chapter}.md`,
  meta: { title: `深度工作 · ${chapter}`, url: `https://x.com/${chapter}`, source: 'book', book: '深度工作', chapter, rating: 4, summary: '', highlight: '', collected_at: date },
})

beforeEach(() => {
  cleanup()
  useStore.setState({ notesList: [mk('a', 'web'), mk('b', 'book')], notesCategory: 'all', notesSortBy: 'time', writingFile: null, contentPins: createEmptyContentPins() })
})

describe('NotesWall', () => {
  it('lifts pinned notes into a global section and reveals card actions only on hover/focus', () => {
    useStore.setState({ contentPins: toggleContentPin(createEmptyContentPins(), 'notes', 'single:notes/a.md') })
    const { getByTestId, getAllByTestId } = render(<NotesWall />)
    expect(getByTestId('pinned-section-notes')).toBeVisible()
    expect(getAllByTestId('wall-album-a')).toHaveLength(1)
    expect(getByTestId('pin-note-wall-a')).toHaveClass('opacity-0', 'group-hover:opacity-100', 'group-focus-within:opacity-100')
    expect(getByTestId('note-wall-delete-a')).toHaveClass('opacity-0', 'group-hover:opacity-100', 'group-focus-within:opacity-100')
  })

  it('第一行提供来源筛选和排序，并更新共享状态', () => {
    const setNotesCategory = vi.fn()
    const setNotesSortBy = vi.fn()
    useStore.setState({ setNotesCategory, setNotesSortBy })
    const { getByTestId } = render(<NotesWall />)
    fireEvent.change(getByTestId('notes-wall-category-select'), { target: { value: 'web' } })
    fireEvent.change(getByTestId('notes-wall-sort-select'), { target: { value: 'source' } })
    expect(setNotesCategory).toHaveBeenCalledWith('web')
    expect(setNotesSortBy).toHaveBeenCalledWith('source')
    expect(getByTestId('notes-wall-category-select').querySelector('option')).toHaveClass('bg-[#2a1f1a]', 'text-[#e8d5b7]')
    expect(getByTestId('notes-wall-sort-select').querySelector('option')).toHaveClass('bg-[#2a1f1a]', 'text-[#e8d5b7]')
  })
  it('来源筛选按全部、博客、书籍、网页、未知、已归档排列', () => {
    const { getByTestId } = render(<NotesWall />)
    const options = Array.from(getByTestId('notes-wall-category-select').querySelectorAll('option'), option => option.getAttribute('value'))
    expect(options).toEqual(['all', 'anthropic', 'book', 'web', 'unknown', 'archived'])
  })
  it('渲染全部专辑卡', () => {
    const { getByTestId } = render(<NotesWall />)
    expect(getByTestId('notes-wall')).toHaveAttribute('data-album-wall', 'notes')
    expect(getByTestId('wall-album-a')).toBeTruthy()
    expect(getByTestId('wall-album-b')).toBeTruthy()
  })
  it('点专辑打开正文', () => {
    const spy = vi.fn()
    useStore.setState({ selectWritingFile: spy })
    const { getByTestId } = render(<NotesWall />)
    fireEvent.click(getByTestId('wall-album-a'))
    expect(spy).toHaveBeenCalledWith('notes/a.md')
  })
  it('hover 信息显示笔记正文字数', () => {
    useStore.setState({ notesList: [{ ...mk('a', 'web'), wordCount: 123 }] })
    const { getByTestId } = render(<NotesWall />)
    expect(getByTestId('note-wall-word-count-a')).toHaveTextContent('123 字')
    expect(getByTestId('note-wall-word-count-a').parentElement).toHaveClass('opacity-0', 'group-hover:opacity-100')
  })
  it('专辑墙文字和封面随界面字号缩放', () => {
    useStore.setState({ writingUIFontSize: 'xl' })
    const { container, getByTestId } = render(<NotesWall />)
    expect(getByTestId('notes-wall').style.fontSize).toBe('14px')
    expect(getByTestId('wall-album-a').querySelector('.line-clamp-2')).toHaveClass('text-[1em]')
    expect((container.querySelector('.grid') as HTMLElement).style.gridTemplateColumns).toBe('repeat(auto-fill, minmax(175px, 1fr))')
  })
  it('同书只显示一张卡，切换章节只打开所选笔记', () => {
    const spy = vi.fn()
    useStore.setState({ notesList: [bookChapter('ch1', '2026-09-01'), bookChapter('ch2', '2026-09-02')], selectWritingFile: spy })
    const { container, getByTestId } = render(<NotesWall />)
    expect(container.querySelectorAll('[data-testid^="wall-album-"]')).toHaveLength(1)
    const select = getByTestId('book-chapter-select-深度工作')
    expect(select).toHaveValue('notes/ch2.md')
    fireEvent.change(select, { target: { value: 'notes/ch1.md' } })
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith('notes/ch1.md')
  })
  it('空列表显示空态', () => {
    useStore.setState({ notesList: [] })
    const { getByTestId } = render(<NotesWall />)
    expect(getByTestId('notes-wall-empty')).toBeTruthy()
    expect(getByTestId('notes-wall-category-select')).toBeTruthy()
    expect(getByTestId('notes-wall-sort-select')).toBeTruthy()
  })
  it('只为没有原图和生成封面的卡片显示生成入口', () => {
    const generated = { ...mk('generated', 'web'), coverUrl: 'data:image/svg+xml;base64,generated' }
    const original = mk('a', 'anthropic')
    original.meta.url = 'https://www.anthropic.com/engineering/foo'
    useStore.setState({
      notesList: [mk('plain', 'web'), generated, original],
      anthropicBlogCache: { articleMetaCache: { [original.meta.url]: { imageUrl: 'https://cdn.example.com/foo.png' } } },
    } as any)
    const { getAllByTestId } = render(<NotesWall />)
    expect(getAllByTestId('note-cover-generate')).toHaveLength(1)
  })

  it('本地原文配图也算已有封面，不再显示生成入口', () => {
    useStore.setState({ notesList: [{ ...mk('local', 'anthropic'), sourceCoverUrl: 'data:image/png;base64,local' }] })
    const { getByTestId, queryByTestId } = render(<NotesWall />)
    expect(getByTestId('wall-album-local').querySelector('img')).toHaveAttribute('src', 'data:image/png;base64,local')
    expect(queryByTestId('note-cover-generate')).not.toBeInTheDocument()
  })

  it('归档按钮写入归档时间，已归档视图提供恢复', async () => {
    const updateNoteMetaAction = vi.fn().mockResolvedValue(undefined)
    useStore.setState({ updateNoteMetaAction })
    const { getByTestId, rerender } = render(<NotesWall />)
    fireEvent.click(getByTestId('note-wall-archive-a'))
    expect(updateNoteMetaAction).toHaveBeenCalledWith('notes/a.md', { archived_at: expect.any(String) })
    await waitFor(() => expect(getByTestId('note-wall-archive-a')).not.toBeDisabled())

    const archived = { ...mk('a', 'web'), meta: { ...mk('a', 'web').meta, archived_at: '2026-12-08T00:00:00.000Z' } }
    useStore.setState({ notesList: [archived], notesCategory: 'archived' })
    rerender(<NotesWall />)
    fireEvent.click(getByTestId('note-wall-archive-a'))
    expect(updateNoteMetaAction).toHaveBeenCalledWith('notes/a.md', { archived_at: undefined })
  })

  it('书组任一笔记归档失败时提示并重新读取磁盘状态', async () => {
    const updateNoteMetaAction = vi.fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('disk full'))
    const loadNotes = vi.fn().mockResolvedValue(undefined)
    const showToast = vi.fn()
    useStore.setState({ notesList: [bookChapter('ch1', '2026-09-01'), bookChapter('ch2', '2026-09-02')], updateNoteMetaAction, loadNotes, showToast })
    const { getByTestId } = render(<NotesWall />)

    fireEvent.click(getByTestId('note-wall-archive-ch2'))

    await waitFor(() => expect(showToast).toHaveBeenCalledWith('部分笔记未能更新，已刷新列表'))
    expect(updateNoteMetaAction).toHaveBeenCalledTimes(2)
    expect(loadNotes).toHaveBeenCalled()
  })
})

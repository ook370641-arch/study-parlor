import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const patchState = vi.fn()
vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: (...a: unknown[]) => patchState(...a),
    getState: vi.fn(),
    scanLibrary: vi.fn(),
    loadGroups: vi.fn(),
    loadSessions: vi.fn(),
    llmWildcardInspiration: vi.fn(),
    searchPrepare: vi.fn(),
    writingScanTree: vi.fn().mockResolvedValue({ ok: true, value: [] }),
    writingRefreshCatalog: vi.fn(),
    writingCreateFile: vi.fn(),
    writingCreateFolder: vi.fn(),
    writingImportFiles: vi.fn(),
    articleAssistantReadSession: vi.fn().mockResolvedValue(null),
    annotationsRead: vi.fn().mockResolvedValue([]),
    anthropicCollectionRead: vi.fn().mockResolvedValue({ ok: true, collection: { version: 1, entries: [], dismissed: [], history: [] } }),
  },
}))
vi.mock('@/lib/paintings', () => ({ manifest: [], pickRandom: vi.fn(() => null) }))
vi.mock('@/components/notes/NoteBoard', () => ({ NoteBoard: () => <div data-testid="note-board" /> }))

import { useStore } from '@/store'
import { Briefing } from '@/pages/Briefing'
import { WritingListColumn } from '@/components/writing/WritingListColumn'

describe('writing UI font size', () => {
  beforeEach(() => {
    cleanup()
    patchState.mockReset()
    useStore.setState({
      briefing: { result: null, loading: false, error: null },
      briefingSource: 'writing',
      briefingTheme: 'academic',
      briefingHistory: { list: [], loading: false, error: null },
      currentPaintings: { briefing: null, cover: null, home: null, study: null },
      writingUIFontSize: 'base',
      writingListTab: 'articles',
      writingTree: { writing: [{ kind: 'file', name: 'a.md', path: 'writing/a.md' }], repository: [] },
      writingFile: null,
      notesList: [],
      lastWritingFile: null,
      writingAssistantOpen: false,
      writingPanelMode: 'assistant',
      loadWritingTree: vi.fn(),
      loadNotes: vi.fn(),
      selectWritingFile: vi.fn(),
    } as any)
  })

  it('writing source separates reading font and UI font controls and persists both UI scales', async () => {
    render(<Briefing />)
    expect(screen.queryByTestId('briefing-font-size-increase')).not.toBeInTheDocument()
    const controls = screen.getByTestId('reader-controls')
    expect(screen.getByTestId('writing-reader-toolbar').contains(controls)).toBe(true)
    expect(controls.parentElement).not.toHaveClass('absolute')
    fireEvent.click(screen.getByTestId('writing-ui-ui-font-increase'))
    await waitFor(() => {
      expect(useStore.getState().writingUIFontSize).toBe('lg')
    })
    expect(patchState).toHaveBeenCalledWith(expect.objectContaining({ writingUIFontSize: 'lg', studyFontSize: expect.any(String) }))
  })

  it('book note workspace keeps reader controls in the top flow toolbar above the chapter navigation', () => {
    useStore.setState({
      writingListTab: 'notes',
      writingFile: { path: 'notes/whole.md', body: '# 整书', kind: 'md', dirty: false, saving: 'idle' },
      notesList: [{
        path: 'notes/whole.md',
        meta: { title: '书 · 整书笔记', url: '', source: 'book', book: '书', bookScope: 'whole', rating: 0, summary: '', highlight: '', collected_at: '2026-11-22' },
      }],
    } as any)

    render(<Briefing />)

    const toolbar = screen.getByTestId('writing-reader-toolbar')
    expect(toolbar.contains(screen.getByTestId('reader-controls'))).toBe(true)
    expect(toolbar.className).not.toContain('absolute')
    expect(toolbar.compareDocumentPosition(screen.getByTestId('note-board')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('writing list column tabs and tree nodes consume --writing-ui-size', () => {
    useStore.setState({
      writingOrder: {},
    } as any)
    render(<WritingListColumn theme="academic" />)
    expect(screen.getByTestId('writing-list-tab-articles').style.fontSize).toBe('var(--writing-ui-size)')
    expect(screen.getByTestId('writing-tree-node').style.fontSize).toBe('var(--writing-ui-size)')
  })

  it('notes tab restores the remembered note outside companion mode', async () => {
    const selectWritingFile = vi.fn()
    useStore.setState({
      lastWritingFile: 'notes/a.md',
      writingFile: { path: 'writing/a.md', body: '# a', kind: 'md', dirty: false, saving: 'idle' },
      selectWritingFile,
    } as any)
    render(<WritingListColumn theme="academic" />)
    fireEvent.click(screen.getByTestId('writing-list-tab-notes'))
    await waitFor(() => expect(selectWritingFile).toHaveBeenCalledWith('notes/a.md'))
  })

  it('notes tab opens the wall when there is no remembered note', async () => {
    const selectWritingFile = vi.fn()
    useStore.setState({
      writingFile: { path: 'writing/a.md', body: '# a', kind: 'md', dirty: false, saving: 'idle' },
      selectWritingFile,
    } as any)
    render(<WritingListColumn theme="academic" />)
    fireEvent.click(screen.getByTestId('writing-list-tab-notes'))
    await waitFor(() => expect(selectWritingFile).toHaveBeenCalledWith(null))
  })

  it('notes tab does not replace the main file while companion mode is armed', async () => {
    const selectWritingFile = vi.fn()
    useStore.setState({
      lastWritingFile: 'notes/a.md',
      writingFile: { path: 'writing/a.md', body: '# a', kind: 'md', dirty: false, saving: 'idle' },
      writingAssistantOpen: true,
      writingPanelMode: 'companion',
      selectWritingFile,
    } as any)
    render(<WritingListColumn theme="academic" />)
    fireEvent.click(screen.getByTestId('writing-list-tab-notes'))
    await waitFor(() => expect(useStore.getState().writingListTab).toBe('notes'))
    expect(selectWritingFile).not.toHaveBeenCalled()
  })
})

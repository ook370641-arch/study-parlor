import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import type { WritingRoot } from '@shared/index'

const patchState = vi.fn().mockResolvedValue(undefined)
vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: (...args: unknown[]) => patchState(...args),
    getState: vi.fn(),
    writingRefreshCatalog: vi.fn(),
    writingScanTree: vi.fn().mockResolvedValue({ ok: true, value: [] }),
    writingCreateFile: vi.fn(),
    writingCreateFolder: vi.fn(),
    writingImportFiles: vi.fn(),
    writingImportPaths: vi.fn(),
    writingRename: vi.fn(),
    writingDelete: vi.fn(),
    writingMove: vi.fn(),
    getPathForFile: vi.fn(() => ''),
  },
}))
vi.mock('@/lib/paintings', () => ({ manifest: [], pickRandom: vi.fn(() => null), paintingPool: [], preloadPaintings: vi.fn() }))
vi.mock('@/components/writing/WritingEditor', () => ({ WritingEditor: () => <div data-testid="mock-writing-editor" /> }))
vi.mock('@/components/writing/WritingWall', () => ({ WritingWall: () => <div data-testid="mock-writing-wall" /> }))
vi.mock('@/components/notes/NoteBoard', () => ({ NoteBoard: () => <div data-testid="mock-note-board" /> }))
vi.mock('@/components/notes/NotesWall', () => ({ NotesWall: () => <div data-testid="mock-notes-wall" /> }))
vi.mock('@/components/notes/NotesShelf', () => ({ NotesShelf: () => <div data-testid="mock-notes-shelf" /> }))
vi.mock('@/components/writing-assistant/WritingAssistantPanel', () => ({ WritingAssistantPanel: () => null }))

import { useStore } from '@/store'
import { Briefing } from '@/pages/Briefing'
import { BriefingReaderControls } from '@/components/briefing/BriefingReaderControls'
import { BriefingListColumn } from '@/components/BriefingListColumn'
import { WritingTree } from '@/components/writing/WritingTree'
import { WritingToolbar } from '@/components/writing/WritingToolbar'
import { WritingListColumn } from '@/components/writing/WritingListColumn'
import { WritingBoard } from '@/components/writing/WritingBoard'
import { BRIEFING_FONT_SIZES, BRIEFING_LIST_STYLES, WRITING_UI_STYLES } from '@/lib/briefing-font-size'
import { STUDY_FONT_SIZES, studyFontSizeForUi } from '@/lib/study-font-size'

const treeCallbacks = {
  onStartInlineNew: vi.fn(),
  onInlineNewChange: vi.fn(),
  onInlineNewSubmit: vi.fn(),
  onInlineNewCancel: vi.fn(),
}

// Node 22+ 内置 localStorage 在未传 --localstorage-file 时 getter 返回 undefined，测试内换成内存存储。
let memoryStore: Record<string, string> = {}
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => (key in memoryStore ? memoryStore[key] : null),
    setItem: (key: string, value: string) => { memoryStore[key] = String(value) },
    removeItem: (key: string) => { delete memoryStore[key] },
    clear: () => { memoryStore = {} },
  },
})

function renderWritingTree() {
  const props = { root: 'writing' as WritingRoot, theme: 'academic' as const, inlineNew: null, ...treeCallbacks }
  return render(<WritingTree {...props} />)
}

describe('foundation: two-knob typography & contrast/keyboard fixes', () => {
  beforeEach(() => {
    cleanup()
    window.localStorage.clear()
    patchState.mockClear()
    useStore.setState({
      currentPage: 'briefing',
      briefingTheme: 'academic',
      briefingFontSize: 'base',
      writingUIFontSize: 'base',
      studyFontSize: 'lg',
      briefingSource: 'writing',
      briefingSidebarCollapsed: false,
      writingListTab: 'articles',
      writingWallVisible: { writing: false, repository: false },
      writingFile: null,
      writingTree: { writing: [{ kind: 'file', name: 'a.md', path: 'writing/a.md' }], repository: [] },
      writingExpandedGroups: {},
      writingOrder: {},
      writingAssistantOpen: false,
      writingPanelMode: 'assistant',
      immersiveMode: false,
      htmlDeleteMode: false,
      notesList: [],
      lastWritingFile: null,
      currentPaintings: { briefing: null, cover: null, home: null, study: null },
      loadWritingTree: vi.fn(),
      loadNotes: vi.fn(),
      selectWritingFile: vi.fn(),
      selectCompanionFile: vi.fn(),
      saveWritingFile: vi.fn(),
      saveAllDirtyWriting: vi.fn(),
    } as any)
  })

  afterEach(() => cleanup())

  it('BRIEFING_LIST_STYLES and WRITING_UI_STYLES stay above readable floors and monotonic', () => {
    let prevTitle = 0
    let prevMeta = 0
    let prevUi = 0
    for (const size of BRIEFING_FONT_SIZES) {
      const title = parseInt(BRIEFING_LIST_STYLES[size].title, 10)
      const meta = parseInt(BRIEFING_LIST_STYLES[size].meta, 10)
      const ui = parseInt(WRITING_UI_STYLES[size], 10)
      expect(title).toBeGreaterThanOrEqual(13)
      expect(meta).toBeGreaterThanOrEqual(12)
      expect(ui).toBeGreaterThanOrEqual(12)
      expect(title).toBeGreaterThanOrEqual(prevTitle)
      expect(meta).toBeGreaterThanOrEqual(prevMeta)
      expect(ui).toBeGreaterThanOrEqual(prevUi)
      prevTitle = title
      prevMeta = meta
      prevUi = ui
    }
  })

  it('studyFontSizeForUi maps UI tiers monotonically into the six study tiers', () => {
    const expected = ['sm', 'base', 'lg', 'lg', 'xl', 'xl', '2xl', '2xl', '3xl', '3xl']
    const mapped = BRIEFING_FONT_SIZES.map(studyFontSizeForUi)
    expect(mapped).toEqual(expected)
    expect(mapped.every(s => (STUDY_FONT_SIZES as readonly string[]).includes(s))).toBe(true)
  })

  it('Briefing list title follows writingListTab and list CSS vars follow UI knob while body follows reading knob', async () => {
    useStore.setState({ writingUIFontSize: '4xl', briefingFontSize: 'base' } as any)
    render(<Briefing />)
    const page = screen.getByTestId('briefing-page')
    expect(page.style.getPropertyValue('--briefing-list-title-size')).toBe('17px')
    expect(page.style.getPropertyValue('--briefing-list-meta-size')).toBe('15px')
    expect(page.style.getPropertyValue('--briefing-body-size')).toBe('19px')

    const aside = screen.getByTestId('briefing-dir-col')
    expect(aside).toHaveTextContent('文章')
    useStore.setState({ writingListTab: 'repository' } as any)
    await waitFor(() => expect(aside).toHaveTextContent('仓库'))
    useStore.setState({ writingListTab: 'notes' } as any)
    await waitFor(() => expect(aside).toHaveTextContent('笔记'))
  })

  it('Briefing dir column collapse persists to localStorage across remounts (0px zero-residue)', () => {
    const first = render(<Briefing />)
    const toggle = screen.getByTestId('briefing-dir-toggle')
    expect(toggle).toHaveAttribute('aria-label', '收起目录列')
    fireEvent.click(toggle)
    expect(window.localStorage.getItem('briefing-dir-collapsed')).toBe('1')
    expect(screen.getByTestId('briefing-dir-col')).toHaveStyle({ width: '0px' })
    expect(screen.queryByTestId('briefing-list-collapsed-label')).toBeNull()
    first.unmount()
    render(<Briefing />)
    expect(screen.getByTestId('briefing-dir-col')).toHaveStyle({ width: '0px' })
    expect(screen.getByTestId('briefing-dir-toggle')).toHaveAttribute('aria-label', '展开目录列')
    expect(screen.getByTestId('briefing-dir-toggle')).toHaveAttribute('aria-expanded', 'false')
  })

  it('BriefingListColumn newspaper aside sets explicit dark base text color', () => {
    render(
      <BriefingListColumn collapsed={false} onToggle={() => {}} theme="newspaper" title="文章">
        <div>内容</div>
      </BriefingListColumn>,
    )
    const aside = screen.getByTestId('briefing-list-column')
    expect(aside).toHaveClass('bg-[#e8e4de]', 'text-[#1a1a1a]')
  })

  it('BriefingReaderControls renders reading and UI steppers; reading buttons have explicit aria-labels; UI step syncs studyFontSize once', async () => {
    useStore.setState({ writingUIFontSize: 'xl', studyFontSize: 'lg' } as any)
    const onDecrease = vi.fn()
    const onIncrease = vi.fn()
    render(
      <BriefingReaderControls
        theme="newspaper"
        fontSize="base"
        onDecrease={onDecrease}
        onIncrease={onIncrease}
        swapTestId="swap"
        fontTestIdPrefix="test-reader"
      />,
    )
    const readDec = screen.getByTestId('test-reader-font-size-decrease')
    const readInc = screen.getByTestId('test-reader-font-size-increase')
    expect(readDec).toHaveAttribute('aria-label', '减小阅读字号')
    expect(readInc).toHaveAttribute('aria-label', '增大阅读字号')
    expect(readDec.className).not.toContain('swap-btn-newspaper')
    expect(screen.getByTestId('test-reader-immersive-toggle')).toHaveAttribute('aria-label')
    fireEvent.click(readInc)
    expect(onIncrease).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByTestId('test-reader-ui-font-increase'))
    await waitFor(() => expect(useStore.getState().writingUIFontSize).toBe('2xl'))
    expect(useStore.getState().studyFontSize).toBe('xl')
    expect(patchState).toHaveBeenCalledTimes(1)
    expect(patchState).toHaveBeenCalledWith({ writingUIFontSize: '2xl', studyFontSize: 'xl' })
  })

  it('Briefing writing source reading pair adjusts briefingFontSize (not writingUIFontSize)', async () => {
    render(<Briefing />)
    fireEvent.click(screen.getByTestId('writing-ui-font-size-increase'))
    await waitFor(() => expect(useStore.getState().briefingFontSize).toBe('lg'))
    expect(useStore.getState().writingUIFontSize).toBe('base')
  })

  it('WritingTree row supports Enter/Space/Arrow keys and action container is focus-within visible with aria-labels', () => {
    const selectWritingFile = vi.fn()
    const setWritingGroupExpanded = vi.fn()
    useStore.setState({
      selectWritingFile,
      setWritingGroupExpanded,
      writingTree: {
        writing: [
          { kind: 'file', name: 'a.md', path: 'writing/a.md' },
          { kind: 'dir', name: '组', path: 'writing/组', children: [] },
        ],
        repository: [],
      },
      writingExpandedGroups: { 'writing/组': false },
    } as any)
    renderWritingTree()
    const rows = screen.getAllByTestId('writing-tree-node')
    const fileRow = rows.find(r => r.getAttribute('data-kind') === 'file')!
    expect(rows.filter(r => r.getAttribute('tabindex') === '0')).toHaveLength(1)
    fireEvent.focus(fileRow)
    expect(fileRow).toHaveAttribute('tabindex', '0')
    fireEvent.keyDown(fileRow, { key: 'Enter' })
    expect(selectWritingFile).toHaveBeenCalledWith('writing/a.md')
    fireEvent.keyDown(fileRow, { key: ' ' })
    expect(selectWritingFile).toHaveBeenCalledTimes(2)

    const dirRow = rows.find(r => r.getAttribute('data-kind') === 'dir')!
    fireEvent.keyDown(dirRow, { key: 'Enter' })
    expect(setWritingGroupExpanded).toHaveBeenCalledWith('writing/组', true)
    fireEvent.keyDown(dirRow, { key: 'ArrowRight' })
    expect(setWritingGroupExpanded).toHaveBeenCalledWith('writing/组', true)

    const createBtn = screen.getByTestId('writing-node-create')
    expect(createBtn.parentElement?.className).toContain('focus-within:opacity-100')
    expect(createBtn).toHaveAttribute('aria-label')
    expect(screen.getByTestId('writing-node-create-folder')).toHaveAttribute('aria-label')
  })

  it('WritingToolbar newspaper uses dark controls and 32px minimum targets without text-parchment', () => {
    useStore.setState({ briefingTheme: 'newspaper' } as any)
    render(<WritingToolbar />)
    for (const id of ['writing-toolbar-blockquote', 'writing-toolbar-hr', 'writing-toolbar-heading']) {
      const btn = screen.getByTestId(id)
      expect(btn.className).not.toContain('text-parchment')
      expect(btn).toHaveClass('h-8', 'min-w-8')
      expect(btn).toHaveAttribute('aria-label')
    }
  })

  it('WritingListColumn tabs use aria-selected, roving tabindex and ArrowLeft/Right selection', () => {
    render(<WritingListColumn theme="academic" />)
    const articles = screen.getByTestId('writing-list-tab-articles')
    expect(articles).toHaveAttribute('role', 'tab')
    expect(articles).toHaveAttribute('aria-selected', 'true')
    expect(articles).not.toHaveAttribute('aria-pressed')
    expect(articles).toHaveAttribute('tabindex', '0')
    expect(articles).toHaveClass('bg-ember/20', 'text-[#f2a487]')
    expect(articles).not.toHaveClass('bg-[#f6e3d3]')
    expect(screen.getByTestId('writing-list-tab-repository')).toHaveAttribute('tabindex', '-1')

    fireEvent.keyDown(articles, { key: 'ArrowRight' })
    const repo = screen.getByTestId('writing-list-tab-repository')
    expect(useStore.getState().writingListTab).toBe('repository')
    expect(repo).toHaveAttribute('aria-selected', 'true')
    expect(repo).toHaveAttribute('tabindex', '0')
  })

  it('WritingBoard body follows briefingFontSize and shows a document title', () => {
    useStore.setState({
      briefingFontSize: '2xl',
      writingUIFontSize: 'sm',
      writingFile: { path: 'writing/随笔/我的文章.md', body: '正文', kind: 'md', dirty: false, saving: 'idle' },
    } as any)
    render(<WritingBoard />)
    expect(screen.getByTestId('writing-document-title')).toHaveTextContent('我的文章')
    const board = screen.getByTestId('writing-editor').parentElement as HTMLElement
    expect(board.style.getPropertyValue('--writing-body-size')).toBe('25px')
  })

  it('dir toggle control has accessible name and 28px hit box at fixed (18, 6)', () => {
    render(<Briefing />)
    const sidebarToggle = screen.getByTestId('briefing-dir-toggle')
    expect(sidebarToggle).toHaveAttribute('aria-label', '收起目录列')
    expect(sidebarToggle).toHaveStyle({ width: '28px', height: '28px', left: '18px', top: '6px' })
    const navButtons = ['study', 'writing', 'anthropic', 'book'].map(id => screen.getByTestId(`briefing-dock-${id}`))
    for (const btn of navButtons) expect(btn.getAttribute('aria-label')).toBeTruthy()
  })
})

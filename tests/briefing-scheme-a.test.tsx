import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createEmptyContentPins } from '@/lib/content-pins'
import { wcagContrastRatio } from '@/lib/briefing-ui-contract'

const mockIpc = vi.hoisted(() => ({
  patchState: vi.fn().mockResolvedValue(undefined),
  getState: vi.fn().mockResolvedValue({}),
  booksList: vi.fn().mockResolvedValue([]),
  booksChapters: vi.fn().mockResolvedValue([]),
  writingRefreshCatalog: vi.fn().mockResolvedValue({ ok: true }),
  writingScanTree: vi.fn().mockResolvedValue({ ok: true, value: { writing: [], repository: [] } }),
  articleAssistantReadGuide: vi.fn().mockResolvedValue({ guide: null }),
  articleAssistantReadSession: vi.fn().mockResolvedValue({ messages: [] }),
  articleAssistantWriteSession: vi.fn().mockResolvedValue(undefined),
  articleAssistantWriteGuide: vi.fn().mockResolvedValue(undefined),
  readMd: vi.fn().mockResolvedValue({ frontmatter: { title: '测试' }, body: '正文' }),
  readAssetAsDataUrl: vi.fn().mockRejectedValue(new Error('no asset')),
  annotationsRead: vi.fn().mockResolvedValue([]),
  annotationsWrite: vi.fn().mockResolvedValue(undefined),
  anthropicDiscover: vi.fn().mockResolvedValue({ ok: true, lastFetchedAt: null, articles: [] }),
  anthropicCollectionRead: vi.fn().mockResolvedValue({ ok: true, collection: { version: 1, entries: [], dismissed: [], history: [], read: [] } }),
}))

vi.mock('@/lib/ipc', () => ({
  ipc: new Proxy(mockIpc as Record<string | symbol, unknown>, {
    get(target, key) {
      if (key in target) return target[key]
      return (..._args: unknown[]) => Promise.resolve(undefined)
    },
  }),
}))
vi.mock('@/lib/paintings', () => ({ manifest: [], pickRandom: vi.fn(() => null), paintingPool: [], preloadPaintings: vi.fn(), formatAttribution: vi.fn(() => '') }))

// 主阅读区重型组件打桩，本文件聚焦简报外层骨架、目录列承载与配色契约；内嵌列表组件保持真实渲染。
vi.mock('@/components/study/StudyWall', () => ({ StudyWall: () => <div data-testid="mock-study-wall" /> }))
vi.mock('@/components/study/StudyTopicBoard', () => ({ StudyTopicBoard: () => <div data-testid="mock-study-topic-board" /> }))
vi.mock('@/components/writing/WritingBoard', () => ({ WritingBoard: () => <div data-testid="mock-writing-board" /> }))
vi.mock('@/components/writing/WritingWall', () => ({ WritingWall: () => <div data-testid="mock-writing-wall" /> }))
vi.mock('@/components/notes/NoteBoard', () => ({ NoteBoard: () => <div data-testid="mock-note-board" /> }))
vi.mock('@/components/notes/NotesWall', () => ({ NotesWall: () => <div data-testid="mock-notes-wall" /> }))
vi.mock('@/components/writing-assistant/WritingAssistantPanel', () => ({ WritingAssistantPanel: () => <div data-testid="mock-writing-assistant-panel" /> }))
vi.mock('@/components/anthropic/AnthropicArticleReader', () => ({ AnthropicArticleReader: () => <div data-testid="mock-article-reader" /> }))
vi.mock('@/components/anthropic/BlogWall', () => ({ BlogWall: () => <div data-testid="mock-blog-wall" /> }))
vi.mock('@/components/books/BookReader', () => ({ BookReader: () => <div data-testid="mock-book-reader" /> }))
vi.mock('@/components/article-assistant', () => ({ ArticleAssistantPanel: () => <div data-testid="mock-article-assistant-panel" /> }))

import { useStore } from '@/store'
import { Briefing } from '@/pages/Briefing'

function seedStore(overrides: Record<string, unknown> = {}) {
  useStore.setState({
    currentPage: 'briefing',
    briefingSource: 'study',
    briefingTheme: 'academic',
    briefingFontSize: 'base',
    writingUIFontSize: 'base',
    studyFontSize: 'base',
    immersiveMode: false,
    htmlDeleteMode: false,
    writingListTab: 'articles',
    writingWallVisible: { writing: false, repository: false },
    writingFile: null,
    lastWritingFile: null,
    notesList: [],
    writingTree: {
      writing: [{ kind: 'file', name: '文一.md', path: 'writing/a.md' }],
      repository: [],
    },
    writingExpandedGroups: {},
    writingOrder: {},
    library: [],
    groups: [],
    activeGroupId: null,
    studySelectedDirName: null,
    unsavedSessions: [],
    pendingArchives: [],
    pendingReports: {},
    contentPins: createEmptyContentPins(),
    anthropicBlogCache: {
      articles: [
        { url: 'https://a/1', title: 'Saved Blog', publishedAt: null, summary: '', imageUrl: null, isSaved: true, filePath: '/x.md' },
      ],
      loading: false,
      error: null,
      lastFetchedAt: null,
    },
    anthropicReaderFilePath: null,
    anthropicReaderBody: null,
    constitutionReportOpen: false,
    articleAssistantGuideCollapsed: false,
    articlePanelMode: { anthropic: 'guide' },
    writingAssistantOpen: false,
    writingPanelMode: 'assistant',
    booksList: [],
    activeBookDir: null,
    activeChapter: null,
    currentPaintings: { briefing: { id: 'p1', url: 'p1.jpg' }, cover: null, home: null, study: null },
    demoNotesHidden: ['study-source', 'book-source'],
    selectWritingFile: vi.fn().mockResolvedValue(undefined),
    loadWritingTree: vi.fn().mockResolvedValue(undefined),
    loadNotes: vi.fn().mockResolvedValue(undefined),
    loadBooks: vi.fn().mockResolvedValue(undefined),
    discoverAnthropicArticles: vi.fn().mockResolvedValue({ ok: true, articles: [], lastFetchedAt: null }),
    loadBlogCollection: vi.fn().mockResolvedValue(undefined),
    exitImmersiveMode: vi.fn(() => useStore.setState({ immersiveMode: false })),
    ...overrides,
  } as never)
}

function dirCol() {
  return screen.getByTestId('briefing-dir-col')
}

beforeEach(() => {
  cleanup()
  window.localStorage.clear()
  vi.clearAllMocks()
  seedStore()
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe('方案一：64px 常驻纯图标坞与三段式外壳', () => {
  it('三段骨架贴边无浮岛缝、0.72 暗纱与 CSS 变量保留、64px 图标坞纯图标与底部功能齐全', () => {
    render(<Briefing />)
    const page = screen.getByTestId('briefing-page')
    expect(page.className).toContain('relative')
    expect(page.className).toContain('z-[5]')
    expect(page.className).toContain('min-h-0')
    expect(page.className).not.toContain('gap-2')
    expect(page.className).not.toContain('p-2')
    expect(page).toHaveAttribute('data-briefing-theme', 'academic')
    expect(screen.getByTestId('briefing-dark-overlay').className).toContain('bg-[#0c0806]/[0.72]')
    expect(page.style.getPropertyValue('--briefing-body-size')).toBeTruthy()
    expect(page.style.getPropertyValue('--briefing-list-title-size')).toBeTruthy()
    expect(page.style.getPropertyValue('--briefing-quote-size')).toBeTruthy()

    const dock = screen.getByTestId('briefing-icon-dock')
    expect(dock.style.width).toBe('64px')
    expect(dock.style.flexShrink).toBe('0')
    expect(dock.style.backgroundColor).toBe('rgba(19, 14, 10, 0.42)')
    expect(dock.className).not.toContain('rounded')
    expect(screen.queryByTestId('briefing-source-sidebar')).toBeNull()
    expect(screen.queryByTestId('briefing-sidebar-toggle')).toBeNull()

    for (const id of ['study', 'writing', 'anthropic', 'book'] as const) {
      const btn = screen.getByTestId(`briefing-dock-${id}`)
      expect(btn.textContent).toBe('')
      expect(btn.className).not.toContain('vertical')
      expect(btn.className).toContain('w-[42px]')
      expect(btn.className).toContain('h-[42px]')
      expect(btn.title).toContain('·')
      expect(btn.className).not.toContain('border-l-[3px]')
    }
    const active = screen.getByTestId('briefing-dock-study')
    expect(active.className).toContain('bg-ember/20')
    expect(active.className).toContain('text-[#f2a487]')

    const cluster = screen.getByTestId('briefing-rail-controls')
    expect(within(cluster).getByTestId('briefing-settings-button')).toBeInTheDocument()
    expect(within(cluster).getByTestId('painting-plate-toggle')).toBeInTheDocument()
    expect(within(cluster).getByTestId('briefing-back-to-cover')).toBeInTheDocument()
    expect(within(cluster).getByTestId('briefing-theme-toggle')).toBeInTheDocument()

    const shell = screen.getByTestId('briefing-content-shell')
    expect(shell.className).toContain('flex-1')
    expect(shell.className).toContain('min-w-0')
  })

  it('目录开关 briefing-dir-toggle 全页唯一、全程同一 DOM 引用与固定 (18,6) 坐标', async () => {
    render(<Briefing />)
    const btn = screen.getByTestId('briefing-dir-toggle')
    expect(screen.getAllByTestId('briefing-dir-toggle')).toHaveLength(1)
    expect(btn.style.left).toBe('18px')
    expect(btn.style.top).toBe('6px')
    expect(btn.style.width).toBe('28px')
    expect(btn.style.height).toBe('28px')
    expect(btn.style.borderRadius).toBe('8px')
    const fixedParent = btn.parentElement
    expect(fixedParent).toHaveAttribute('data-testid', 'briefing-dir-toggle-slot')

    // 展开/收起往返
    fireEvent.click(btn)
    expect(screen.getByTestId('briefing-dir-toggle')).toBe(btn)
    fireEvent.click(btn)
    expect(screen.getByTestId('briefing-dir-toggle')).toBe(btn)

    // 切四个来源
    for (const id of ['writing', 'anthropic', 'book', 'study'] as const) {
      await act(async () => { fireEvent.click(screen.getByTestId(`briefing-dock-${id}`)) })
      await waitFor(() => expect(useStore.getState().briefingSource).toBe(id))
      expect(screen.getAllByTestId('briefing-dir-toggle')).toHaveLength(1)
      expect(screen.getByTestId('briefing-dir-toggle')).toBe(btn)
      expect(screen.getByTestId('briefing-dir-toggle').parentElement).toBe(fixedParent)
      expect(btn.style.left).toBe('18px')
      expect(btn.style.top).toBe('6px')
      // 第二栏内没有任何内嵌 BriefingListColumn 二次外壳
      expect(dirCol().querySelector('[data-testid="briefing-list-column"]')).toBeNull()
    }

    // 沉浸隐藏也不替换节点
    act(() => { useStore.setState({ immersiveMode: true } as never) })
    expect(screen.getByTestId('briefing-icon-dock').style.display).toBe('none')
    expect(dirCol().style.display).toBe('none')
    expect(screen.getByTestId('briefing-dir-toggle')).toBe(btn)
    act(() => { useStore.setState({ immersiveMode: false } as never) })
    expect(screen.getByTestId('briefing-dir-toggle')).toBe(btn)
  })

  it('第二栏 256px ↔ 0px 零残留（无边线、无内边距、无竖排文字/缩略轨）', () => {
    render(<Briefing />)
    const col = dirCol()
    expect(col.style.width).toBe('256px')
    expect(col.style.borderRightWidth).toBe('1px')
    expect(screen.getByTestId('briefing-dir-col-inner').style.width).toBe('256px')

    fireEvent.click(screen.getByTestId('briefing-dir-toggle'))
    expect(col.style.width).toBe('0px')
    expect(col.style.borderRightWidth).toBe('0px')
    expect(col.style.padding).toBe('0px')
    expect(col.style.overflow).toBe('hidden')
    expect(window.getComputedStyle(col).width).toBe('0px')
    expect(screen.queryByTestId('briefing-list-collapsed-label')).toBeNull()
    expect(screen.queryByTestId('anthropic-list-rail-thumb')).toBeNull()
    expect(col.querySelector('[class*="vertical-rl"]')).toBeNull()

    fireEvent.click(screen.getByTestId('briefing-dir-toggle'))
    expect(col.style.width).toBe('256px')
    expect(col.style.borderRightWidth).toBe('1px')
  })

  it('Ctrl+B 与 [ 快捷键开合、输入框/contentEditable 豁免、localStorage 持久化记忆', () => {
    const first = render(<Briefing />)
    expect(dirCol().style.width).toBe('256px')
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true })
    expect(dirCol().style.width).toBe('0px')
    expect(window.localStorage.getItem('briefing-dir-collapsed')).toBe('1')
    fireEvent.keyDown(window, { key: '[' })
    expect(dirCol().style.width).toBe('256px')
    expect(window.localStorage.getItem('briefing-dir-collapsed')).toBe('0')

    const input = document.createElement('input')
    document.body.appendChild(input)
    fireEvent.keyDown(input, { key: 'b', ctrlKey: true })
    expect(dirCol().style.width).toBe('256px')

    const ce = document.createElement('div')
    ce.setAttribute('contenteditable', 'true')
    document.body.appendChild(ce)
    fireEvent.keyDown(ce, { key: '[' })
    expect(dirCol().style.width).toBe('256px')

    fireEvent.keyDown(window, { key: 'b', ctrlKey: true })
    expect(dirCol().style.width).toBe('0px')
    input.remove()
    ce.remove()
    first.unmount()
    render(<Briefing />)
    expect(dirCol().style.width).toBe('0px')
  })
})

describe('方案一：目录悬停预展 Peek 与防回弹', () => {
  it('悬停 ≥170ms 打开浮层（浮在主区之上不改主区宽度），移出热区 ≥340ms 自动收回，进入浮层取消关闭', () => {
    vi.useFakeTimers()
    window.localStorage.setItem('briefing-dir-collapsed', '1')
    render(<Briefing />)
    const toggle = screen.getByTestId('briefing-dir-toggle')
    expect(dirCol().style.width).toBe('0px')
    expect(screen.queryByTestId('briefing-dir-peek')).toBeNull()

    act(() => {
      fireEvent.mouseOver(toggle)
      vi.advanceTimersByTime(169)
    })
    expect(screen.queryByTestId('briefing-dir-peek')).toBeNull()
    act(() => { vi.advanceTimersByTime(1) })

    const peek = screen.getByTestId('briefing-dir-peek')
    expect(peek.style.left).toBe('68px')
    expect(peek.style.top).toBe('48px')
    expect(peek.style.bottom).toBe('8px')
    expect(peek.style.width).toBe('272px')
    expect(peek.style.zIndex).toBe('40')
    expect(peek.style.borderRadius).toBe('14px')
    // 主区外壳与目录列宽度均未被预展撑开
    expect(dirCol().style.width).toBe('0px')
    expect(screen.getByTestId('briefing-content-shell').className).toContain('flex-1')

    // 移入浮层取消关闭，停留 1s 仍打开
    act(() => {
      fireEvent.mouseOver(peek)
      vi.advanceTimersByTime(1000)
    })
    expect(screen.getByTestId('briefing-dir-peek')).toBe(peek)

    // 移出「开关+浮层」共同热区 340ms 后关闭
    act(() => {
      fireEvent.mouseOut(peek, { relatedTarget: document.body })
      fireEvent.mouseOver(document.body, { relatedTarget: peek })
      vi.advanceTimersByTime(339)
    })
    expect(screen.getByTestId('briefing-dir-peek')).toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(1) })
    expect(screen.queryByTestId('briefing-dir-peek')).toBeNull()
  })

  it('点击收起后鼠标未真正离开按钮不重开，移开后再悬停可正常打开', () => {
    vi.useFakeTimers()
    render(<Briefing />)
    const toggle = screen.getByTestId('briefing-dir-toggle')
    fireEvent.mouseOver(toggle)
    fireEvent.click(toggle)
    expect(dirCol().style.width).toBe('0px')

    // 浏览器因 DOM 变化补发 mouseover
    act(() => {
      fireEvent.mouseOver(toggle)
      vi.advanceTimersByTime(1000)
    })
    expect(screen.queryByTestId('briefing-dir-peek')).toBeNull()

    // 真正移开按钮
    act(() => {
      fireEvent.mouseOut(toggle, { relatedTarget: document.body })
      fireEvent.mouseOver(document.body, { relatedTarget: toggle })
      vi.advanceTimersByTime(500)
    })
    expect(screen.queryByTestId('briefing-dir-peek')).toBeNull()

    // 再次移入正常 170ms 打开
    act(() => {
      fireEvent.mouseOver(toggle)
      vi.advanceTimersByTime(170)
    })
    expect(screen.getByTestId('briefing-dir-peek')).toBeInTheDocument()
  })

  it('预展态点选文章直接打开并收回预展（常驻列保持 0px），钉住按钮展开常驻列，Escape 关闭预展', () => {
    vi.useFakeTimers()
    window.localStorage.setItem('briefing-dir-collapsed', '1')
    seedStore({ briefingSource: 'writing' })
    render(<Briefing />)
    const toggle = screen.getByTestId('briefing-dir-toggle')

    const openPeek = () => {
      act(() => {
        fireEvent.mouseOver(screen.getByTestId('briefing-dir-toggle'))
        vi.advanceTimersByTime(170)
      })
    }

    openPeek()
    let peek = screen.getByTestId('briefing-dir-peek')
    const row = within(peek).getAllByTestId('writing-tree-node')[0]
    fireEvent.click(row)
    expect(useStore.getState().selectWritingFile).toHaveBeenCalledWith('writing/a.md')
    expect(screen.queryByTestId('briefing-dir-peek')).toBeNull()
    expect(dirCol().style.width).toBe('0px')

    // 钉住展开
    act(() => {
      fireEvent.mouseOut(toggle, { relatedTarget: document.body })
      fireEvent.mouseOver(document.body, { relatedTarget: toggle })
    })
    openPeek()
    fireEvent.click(screen.getByTestId('briefing-dir-peek-pin'))
    expect(screen.queryByTestId('briefing-dir-peek')).toBeNull()
    expect(dirCol().style.width).toBe('256px')
    expect(screen.getByTestId('briefing-dir-toggle')).toHaveAttribute('aria-expanded', 'true')
    expect(window.localStorage.getItem('briefing-dir-collapsed')).toBe('0')

    // Escape 关闭预展
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true })
    expect(dirCol().style.width).toBe('0px')
    act(() => {
      fireEvent.mouseOut(toggle, { relatedTarget: document.body })
      fireEvent.mouseOver(document.body, { relatedTarget: toggle })
    })
    openPeek()
    peek = screen.getByTestId('briefing-dir-peek')
    expect(peek).toBeInTheDocument()
    act(() => { fireEvent.keyDown(window, { key: 'Escape' }) })
    expect(screen.queryByTestId('briefing-dir-peek')).toBeNull()
  })

  it('博客预展点文章打开并收回预展，且 256px 第二栏内不出现内部 320px 固定宽列表', async () => {
    seedStore({ briefingSource: 'anthropic' })
    render(<Briefing />)
    expect(dirCol().querySelector('[data-testid="briefing-list-column"]')).toBeNull()
    // 切到「全部」让文章行直接渲染在列表中
    fireEvent.click(screen.getByTestId('list-view-all'))
    expect(within(dirCol()).getAllByTestId('anthropic-article-row').length).toBeGreaterThan(0)

    // 快捷键收起（等价于 localStorage 初始收起），再悬停开关触发预展
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true })
    expect(dirCol().style.width).toBe('0px')

    vi.useFakeTimers()
    act(() => {
      fireEvent.mouseOver(screen.getByTestId('briefing-dir-toggle'))
      vi.advanceTimersByTime(170)
    })
    const peek = screen.getByTestId('briefing-dir-peek')
    const rows = within(peek).getAllByTestId('anthropic-article-row')
    expect(rows.length).toBeGreaterThan(0)
    // 末行是 Saved Blog 普通文章（首行可能是本地置顶的宪法报告条目）
    await act(async () => { fireEvent.click(rows[rows.length - 1]) })
    expect(screen.queryByTestId('briefing-dir-peek')).toBeNull()
    expect(dirCol().style.width).toBe('0px')
    expect(mockIpc.readMd).toHaveBeenCalled()
  })
})

describe('方案一：沉浸与既有功能保留', () => {
  it('沉浸态隐藏图标坞与第二栏、Esc 退出；写作旁读面板与阅读控制（含 WCO 避让）保留', () => {
    seedStore({ briefingSource: 'writing', immersiveMode: false })
    render(<Briefing />)
    act(() => { useStore.setState({ immersiveMode: true } as never) })
    expect(screen.getByTestId('briefing-icon-dock').style.display).toBe('none')
    expect(dirCol().style.display).toBe('none')
    expect(screen.queryByTestId('briefing-dir-peek')).toBeNull()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(useStore.getState().exitImmersiveMode).toHaveBeenCalled()
    expect(screen.getByTestId('briefing-icon-dock').style.display).not.toBe('none')

    expect(screen.getByTestId('mock-writing-assistant-panel')).toBeInTheDocument()
    const rc = screen.getByTestId('reader-controls')
    expect(rc.parentElement?.className).not.toContain('right-[148px]')
    expect(rc.parentElement?.className).not.toContain('absolute')
    expect(screen.getByTestId('writing-reader-toolbar').contains(rc)).toBe(true)
  })

  it('学习/博客/书籍目录功能入口在新第二栏内完整保留（Guide、新学习、筛选、书源信息）', async () => {
    seedStore({ demoNotesHidden: [] })
    render(<Briefing />)
    expect(dirCol().querySelector('[data-testid="new-topic-button"]')).not.toBeNull()
    expect(dirCol().querySelector('[data-testid="group-guide-button"]')).not.toBeNull()
    expect(dirCol().querySelector('[data-testid="create-group-button"]')).not.toBeNull()

    await act(async () => { useStore.getState().setBriefingSource('anthropic') })
    expect(dirCol().querySelector('[data-testid="anthropic-article-list"]')).not.toBeNull()
    expect(dirCol().querySelector('[data-testid="anthropic-section-filter"]')).not.toBeNull()
    expect(dirCol().querySelector('input[aria-label="搜索博客文章"]')).not.toBeNull()

    await act(async () => { useStore.getState().setBriefingSource('book') })
    expect(dirCol().querySelector('[data-testid="book-dir-list"]')).not.toBeNull()
    expect(dirCol().querySelector('[data-testid="demo-info-book-source"]')).not.toBeNull()
    expect(screen.getByTestId('mock-book-reader')).toBeInTheDocument()
  })
})

describe('任务 B：学术版配色统一暖墨/暖陶橙，报纸版不被污染', () => {
  it('学术版「新学习」定为主操作标准色 bg-ember + text-ink，对比度 ≥ 4.5', () => {
    render(<Briefing />)
    const newTopic = screen.getByTestId('new-topic-button')
    expect(newTopic).toHaveClass('bg-ember', 'text-ink')
    expect(wcagContrastRatio('#2a1f1a', '#d97757')).toBeGreaterThanOrEqual(4.5)
    expect(wcagContrastRatio('#f2a487', '#2b2018')).toBeGreaterThanOrEqual(4.5)

    const allTab = screen.getByTestId('group-tab-all')
    expect(allTab).toHaveClass('bg-ember/20', 'text-[#f2a487]')
    expect(allTab).not.toHaveClass('bg-ember/10')
  })

  it('学术版写作 tab、+ 新笔记、来源/排序下拉统一暖陶橙软底与深褐暖墨控件', () => {
    seedStore({ briefingSource: 'writing', writingListTab: 'notes' })
    render(<Briefing />)
    const noteTab = screen.getByTestId('writing-list-tab-notes')
    expect(noteTab).toHaveClass('bg-ember/20', 'text-[#f2a487]')
    expect(noteTab.className).not.toContain('bg-[#f6e3d3]')

    const newNoteBtn = screen.getByTestId('notes-new-button')
    expect(newNoteBtn).toHaveClass('bg-ember', 'text-ink', 'font-medium')
    expect(newNoteBtn.className).not.toContain('bg-ember/15')
    for (const id of ['notes-category-select', 'notes-sort-select']) {
      const el = screen.getByTestId(id)
      expect(el).toHaveClass('bg-[#2b2018]', 'border-parchment/15', 'text-parchment')
      expect(el.className).not.toContain('bg-white')
    }
  })

  it('学术版博客「我的/全部」与来源下拉统一，报纸版各控件保持纸白墨色体系', () => {
    seedStore({ briefingSource: 'anthropic' })
    const { unmount } = render(<Briefing />)
    const mineTab = screen.getByTestId('list-view-mine')
    expect(mineTab).toHaveClass('bg-ember/20', 'text-[#f2a487]')
    expect(mineTab.className).not.toContain('bg-[#8a3a22]')
    const blogSelect = screen.getByTestId('list-source-select')
    expect(blogSelect).toHaveClass('bg-[#2b2018]', 'border-parchment/15', 'text-parchment')
    unmount()

    seedStore({ briefingSource: 'writing', writingListTab: 'notes', briefingTheme: 'newspaper' })
    const np = render(<Briefing />)
    expect(screen.getByTestId('notes-new-button')).toHaveClass('bg-ember/15', 'text-[#2a1f1a]')
    expect(screen.getByTestId('notes-category-select')).toHaveClass('bg-white', 'text-[#2a2420]')
    expect(screen.getByTestId('writing-list-tab-notes')).toHaveClass('bg-[#1a1a1a]', 'text-white')
    expect(screen.getByTestId('briefing-dock-writing').className).not.toContain('bg-ember/20')
    np.unmount()

    seedStore({ briefingSource: 'anthropic', briefingTheme: 'newspaper' })
    render(<Briefing />)
    expect(screen.getByTestId('list-view-mine')).toHaveClass('bg-[#1a1a1a]/10', 'text-[#1a1a1a]')
    expect(screen.getByTestId('list-source-select')).toHaveClass('bg-[#f5f2ed]')
  })
})

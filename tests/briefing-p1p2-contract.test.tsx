import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined),
    getState: vi.fn().mockResolvedValue({}),
    booksChapters: vi.fn().mockResolvedValue([]),
    writingRead: vi.fn().mockResolvedValue({ ok: true, value: { frontmatter: {}, body: '正文' } }),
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
  },
}))
vi.mock('@/components/writing/WritingEditor', () => ({
  WritingEditor: ({ initial }: { initial: string }) => <div data-testid="mock-editor">{initial}</div>,
}))
vi.mock('@/components/anthropic/AnthropicArticleReader', () => ({
  AnthropicArticleReader: () => <div data-testid="mock-article-reader" />,
}))
vi.mock('@/components/article-assistant/BrowserPanel', () => ({
  BrowserPanel: () => <div data-testid="mock-browser" />,
}))
vi.mock('@/components/writing/CompanionBoard', () => ({
  CompanionBoard: () => <div data-testid="mock-companion" />,
}))
vi.mock('@/components/article-assistant/ArticleDivider', () => ({
  ArticleDivider: ({ theme }: { theme?: string }) => <div data-testid="mock-divider" data-theme={theme} />,
}))

import { useStore } from '@/store'
import { BRIEFING_FONT_SIZES, ACADEMIC_BODY_STYLES, ACADEMIC_HEADING_STYLES, BRIEFING_LIST_STYLES } from '@/lib/briefing-font-size'
import {
  BRIEFING_CONTRAST_TOKENS as T,
  isNarrowBriefingViewport,
  resolveEffectiveListCollapsed,
  wcagContrastRatio,
} from '@/lib/briefing-ui-contract'
import { BlogWall } from '@/components/anthropic/BlogWall'
import { AnthropicBlogPanel } from '@/components/anthropic/AnthropicBlogPanel'
import { WritingAssistantPanel } from '@/components/writing-assistant/WritingAssistantPanel'
import { WritingAssistantInput } from '@/components/writing-assistant/WritingAssistantInput'
import { NotesWall } from '@/components/notes/NotesWall'
import { BriefingReaderControls } from '@/components/briefing/BriefingReaderControls'
import { BookNoteWorkspace } from '@/components/notes/BookNoteWorkspace'
import type { AnthropicArticleMeta, BlogOrder, NoteEntry } from '@shared/index'

const origInnerWidth = window.innerWidth

// Node 内置 localStorage 在未传 --localstorage-file 时 getter 返回 undefined，替换为内存存储。
const memoryStore = new Map<string, string>()
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: {
    get length() { return memoryStore.size },
    key: (index: number) => Array.from(memoryStore.keys())[index] ?? null,
    getItem: (key: string) => memoryStore.get(key) ?? null,
    setItem: (key: string, value: string) => { memoryStore.set(key, String(value)) },
    removeItem: (key: string) => { memoryStore.delete(key) },
    clear: () => { memoryStore.clear() },
  },
})

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { value: width, writable: true, configurable: true })
  window.dispatchEvent(new Event('resize'))
}

const recArticle: AnthropicArticleMeta = {
  url: 'saved-p2', title: '我的已保存文章', summary: null, publishedAt: '2026-12-01',
  imageUrl: null, isSaved: true, filePath: 'a.md', section: 'engineering',
}

const wallBaseProps = {
  articles: [recArticle],
  loading: false,
  filter: { view: 'mine', source: 'all' } as const,
  sortBy: 'newest' as const,
  groups: { saved: [recArticle], read: [], favorite: [] },
  order: { groups: ['saved', 'read', 'favorite'], saved: ['saved-p2'], read: [], favorite: [] } as BlogOrder,
  collapsedGroups: { saved: false, read: false, favorite: false } as Record<'saved' | 'read' | 'favorite', boolean>,
  onToggleGroup: vi.fn(),
  onReorder: vi.fn(),
  onFilterChange: vi.fn(),
  onSortByChange: vi.fn(),
  onOpenArticle: vi.fn(),
  onClearFilters: vi.fn(),
}

beforeEach(() => {
  cleanup()
  window.localStorage.clear()
  Object.defineProperty(window, 'innerWidth', { value: 2560, writable: true, configurable: true })
  useStore.setState({
    briefingTheme: 'academic',
    briefingFontSize: '6xl',
    writingUIFontSize: '3xl',
    studyFontSize: 'xl',
    immersiveMode: false,
    writingAssistantOpen: true,
    writingPanelMode: 'assistant',
    writingAssistant: { messages: [], streaming: false, error: null } as never,
    anthropicReaderFilePath: null,
    articleAssistantGuideCollapsed: false,
    constitutionReportOpen: false,
    notesList: [] as NoteEntry[],
    writingFile: null,
  })
})

afterEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: origInnerWidth, writable: true, configurable: true })
})

describe('防回退契约：对比度与字号阶梯', () => {
  it('所有对比度安全色 token 在其真实背景上 WCAG 对比度 ≥ 4.5:1', () => {
    const pairs: Array<[string, string, string]> = [
      ['mutedAcademic on card dark', T.mutedAcademic, '#2a1f1a'],
      ['mutedAcademic on study list dark', T.mutedAcademic, '#261d18'],
      ['mutedNewspaper on rail light', T.mutedNewspaper, '#e8e4de'],
      ['mutedNewspaper on white', T.mutedNewspaper, '#ffffff'],
      ['placeholderAcademic on dark input', T.placeholderAcademic, '#2a1f1a'],
      ['placeholderNewspaper on light input', T.placeholderNewspaper, '#e8e4de'],
      ['assistant ink on assistant newspaper surface', T.inkNewspaper, T.assistantSurfaceNewspaper],
      ['accentNewspaper on white', T.accentNewspaper, '#ffffff'],
      ['academic active capsule warm orange on control dark', T.activeCapsuleTextAcademic, T.controlSurfaceAcademic],
      ['academic active capsule warm orange on study list dark', T.activeCapsuleTextAcademic, '#261d18'],
      ['academic primary CTA ink on ember', T.primaryTextAcademic, T.primarySurfaceAcademic],
    ]
    for (const [label, fg, bg] of pairs) {
      expect(wcagContrastRatio(fg, bg), label).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('全部字号档位满足 heading > body 与列表下限（防三字号混杂回退）', () => {
    for (const size of BRIEFING_FONT_SIZES) {
      const body = parseFloat(ACADEMIC_BODY_STYLES[size].size)
      const heading = parseFloat(ACADEMIC_HEADING_STYLES[size].size)
      expect(heading, size).toBeGreaterThan(body)
      expect(parseFloat(BRIEFING_LIST_STYLES[size].title)).toBeGreaterThanOrEqual(13)
      expect(parseFloat(BRIEFING_LIST_STYLES[size].meta)).toBeGreaterThanOrEqual(12)
    }
  })
})

describe('N13 窄屏临时收起契约（不污染持久偏好）', () => {
  it('纯函数阈值与推导正确', () => {
    expect(isNarrowBriefingViewport(1440)).toBe(true)
    expect(isNarrowBriefingViewport(1599)).toBe(true)
    expect(isNarrowBriefingViewport(1600)).toBe(false)
    expect(isNarrowBriefingViewport(2560)).toBe(false)
    expect(resolveEffectiveListCollapsed(false, true)).toBe(true)
    expect(resolveEffectiveListCollapsed(false, false)).toBe(false)
    expect(resolveEffectiveListCollapsed(true, false)).toBe(true)
  })

  it('右栏打开且窄屏时博客列表临时收起，右栏关闭后自动恢复且不写 localStorage', async () => {
    setViewportWidth(1440)
    useStore.setState({ anthropicReaderFilePath: '/temp/reader.md', articleAssistantGuideCollapsed: false })
    render(<AnthropicBlogPanel theme="academic" />)

    await waitFor(() => expect(screen.getByTestId('briefing-list-column').className).toContain('w-14'))
    expect(window.localStorage.length).toBe(0)

    act(() => { useStore.setState({ anthropicReaderFilePath: null }) })
    await waitFor(() => expect(screen.getByTestId('briefing-list-column').className).toContain('w-80'))
    expect(window.localStorage.length).toBe(0)
  })

  it('用户在临时收起期间手动点展开立即生效且不被自动逻辑拽回', async () => {
    setViewportWidth(1440)
    useStore.setState({ anthropicReaderFilePath: '/temp/reader.md', articleAssistantGuideCollapsed: false })
    render(<AnthropicBlogPanel theme="academic" />)
    await waitFor(() => expect(screen.getByTestId('briefing-list-column').className).toContain('w-14'))

    fireEvent.click(screen.getByTestId('briefing-list-column-toggle'))
    await waitFor(() => expect(screen.getByTestId('briefing-list-column').className).toContain('w-80'))

    // 窗口微调仍保持用户刚刚的手动选择，直到右栏关闭再重开
    act(() => { window.dispatchEvent(new Event('resize')) })
    await new Promise(r => setTimeout(r, 20))
    expect(screen.getByTestId('briefing-list-column').className).toContain('w-80')
  })
})

describe('N25 / N5 博客墙默认与封面几何契约', () => {
  it('「推荐记录」默认收起成单行摘要，手动展开与新推荐版本号自动展开可用', () => {
    useStore.setState({ blogCollection: { version: 1, entries: [], dismissed: [], history: [], read: [], favorite: [], groups: {}, archived: [], order: {} } as never, recommendViewVersion: 0 })
    render(<BlogWall {...wallBaseProps} />)

    expect(screen.getByLabelText('展开推荐记录')).toBeInTheDocument()
    expect(screen.queryByTestId('wall-group-content-recommendation')).toBeNull()

    fireEvent.click(screen.getByLabelText('展开推荐记录'))
    expect(screen.getByTestId('wall-group-content-recommendation')).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('收起推荐记录'))
    expect(screen.queryByTestId('wall-group-content-recommendation')).toBeNull()

    act(() => { useStore.setState({ recommendViewVersion: 1 }) })
    expect(screen.getByTestId('wall-group-content-recommendation')).toBeInTheDocument()
  })

  it('无封面兜底标签严格限制在顶部 38% 封面区且拥有独立哑光底，不与底部标题区同区叠放', () => {
    render(<BlogWall {...wallBaseProps} filter={{ view: 'all', source: 'all' }} />)
    const fallback = screen.getByTestId('blog-wall-cover-fallback-saved-p2')
    const label = screen.getByTestId('blog-wall-cover-fallback-label-saved-p2')
    expect(fallback).toHaveClass('bg-[#241b16]')
    expect(label).toHaveClass('top-0', 'h-[38%]')
    expect(label.className).not.toContain('inset-0')
  })
})

describe('F32 / F35 写作助手报纸版与墙面标题契约', () => {
  it('写作助手面板、消息与输入框在报纸版使用浅色高对比分支，分隔线拿真实主题，输入区避开记事本', () => {
    useStore.setState({ briefingTheme: 'newspaper' })
    render(<WritingAssistantPanel />)

    expect(screen.getByTestId('mock-divider').getAttribute('data-theme')).toBe('newspaper')
    const content = screen.getByTestId('writing-assistant-panel-content').firstElementChild as HTMLElement
    expect(content.className).not.toContain('bg-[#1a1512]')
    expect(content.className).toContain('border-[#d8d0c4]')
    expect(screen.getByText('发送消息开始对话').className).not.toContain('text-parchment/40')

    cleanup()
    render(<WritingAssistantInput />)
    const input = screen.getByTestId('writing-assistant-input')
    expect(input.className).toContain('text-[#1a1a1a]')
    expect(input.className).not.toContain('outline-none')
    expect(input.parentElement?.parentElement?.className).toContain('pb-16')
  })

  it('笔记墙与写作阅读控件满足大纲与不拦截点击契约', () => {
    const { container } = render(<NotesWall />)
    expect(container.querySelector('h1')).not.toBeNull()
    expect(container.querySelector('h2')).not.toBeNull()

    cleanup()
    render(<BriefingReaderControls theme="academic" fontSize="base" onDecrease={vi.fn()} onIncrease={vi.fn()} swapTestId="swap" fontTestIdPrefix="t" />)
    const rc = screen.getByTestId('reader-controls')
    expect(rc.parentElement?.className).toContain('pointer-events-none')
  })

  it('书籍笔记预览样式锁定内部直接 p 为 15px（防 N3 回退）', async () => {
    const entry: NoteEntry = {
      path: 'notes/w.md',
      meta: { title: '整书', url: '', source: 'book', book: 'B', bookScope: 'whole', rating: 0, summary: '', highlight: '', collected_at: '2026-12-01' },
    }
    useStore.setState({ booksList: [], notesList: [entry], writingFile: { path: entry.path, body: '', kind: 'md', dirty: false, saving: 'idle' } as never })
    const { container } = render(<BookNoteWorkspace entry={entry}><div /></BookNoteWorkspace>)
    await screen.findByTestId('book-material-tabs')
    await waitFor(() => {
      const styleText = Array.from(container.querySelectorAll('style')).map(s => s.textContent).join('\n')
      expect(styleText).toContain('[data-testid="book-material-note-content"] p')
      expect(styleText).toContain('font-size: 15px !important')
    })
  })
})

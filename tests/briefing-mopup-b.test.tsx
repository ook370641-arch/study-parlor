import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

const mockIpc = vi.hoisted(() => ({
  readMd: vi.fn(),
  openExternal: vi.fn(),
  readAssetAsDataUrl: vi.fn().mockRejectedValue(new Error('no asset')),
}))
vi.mock('@/lib/ipc', () => ({ ipc: mockIpc }))
vi.mock('@/components/demo/DemoNotePopover', () => ({
  DemoInfoButton: () => null,
  DemoNotePopover: () => null,
}))

import { useStore } from '@/store'
import { createEmptyContentPins } from '@/lib/content-pins'
import { DEFAULT_BLOG_FILTER } from '@/lib/section-filter'
import { CHAT_RAIL_FONT_SCALE, createAssistantMdComponents } from '@/lib/assistant-md-components'
import { BlogFilterTabs } from '@/components/anthropic/BlogFilterTabs'
import { AnthropicArticleRow } from '@/components/anthropic/AnthropicArticleRow'
import { BlogCollectionSection, isMissingFileError } from '@/components/anthropic/BlogCollectionSection'
import { ArticleBodyChunks } from '@/components/article-assistant/ArticleBodyChunks'
import { ChatWindow } from '@/components/article-assistant/ChatWindow'
import type { AnthropicArticleMeta, BlogCollectionFile } from '@shared/index'

const collection: BlogCollectionFile = {
  version: 1,
  entries: [],
  dismissed: [],
  history: [],
  read: [{ sourceUrl: 'read', filePath: 'read.md', title: 'Read', readAt: '2026-01-02' }],
  order: { groups: ['saved', 'read', 'favorite'], saved: [], read: ['read'], favorite: [] },
}

const readArticle: AnthropicArticleMeta = {
  url: 'read', title: 'Read', summary: null, publishedAt: '2026-01-01', imageUrl: null, isSaved: true, filePath: 'read.md',
}

function sessionState() {
  return {
    contextId: 'ctx', contextType: 'anthropic-article' as const, articleTitle: 't', articleContent: 'c',
    guide: null, guideLoading: false, guideProgress: null, guideError: null,
    messages: [], streaming: false, abortId: 'a1', searchLoading: false, searchError: null, chatError: null,
    retryContext: null, pendingSelection: undefined, isOpen: true, activeChunkIndex: null,
  }
}

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  mockIpc.readMd.mockResolvedValue({ frontmatter: {}, body: '正文' })
  useStore.setState({
    blogCollection: collection,
    recommendRunning: false,
    briefingFontSize: 'base',
    briefingTheme: 'academic',
    assistantPlacement: 'sidebar',
    assistantThinkingEffort: 'off',
    assistantFloatingFrame: { width: 340, height: 260 },
    assistantSession: sessionState() as never,
    removeBlogRead: vi.fn(),
    removeBlogCollection: vi.fn(),
    toggleBlogCollection: vi.fn(),
    toggleBlogRead: vi.fn(),
    archiveBlogArticle: vi.fn(),
    restoreBlogArticle: vi.fn(),
    openRecommendView: vi.fn(),
    showToast: vi.fn(),
    sendAssistantMessage: vi.fn(),
    retryAssistantMessage: vi.fn(),
    abortAssistantStream: vi.fn(),
    toggleAssistantOpen: vi.fn(),
    cycleAssistantThinkingEffort: vi.fn(),
    setAssistantPlacement: vi.fn(),
    setAssistantFloatingFrame: vi.fn(),
    setAssistantSelection: vi.fn(),
    contentPins: createEmptyContentPins(),
  } as never)
})

afterEach(cleanup)

describe('B3/N6 BlogFilterTabs narrow list wrapping', () => {
  it('keeps view tabs on one line, tablist shrink-0, and select outside tablist with max-w-full', () => {
    render(<BlogFilterTabs area="list" value={DEFAULT_BLOG_FILTER} onChange={() => {}} />)
    expect(screen.getByTestId('list-view-mine')).toHaveClass('whitespace-nowrap', 'shrink-0')
    expect(screen.getByTestId('list-view-all')).toHaveClass('whitespace-nowrap', 'shrink-0')
    const tablist = screen.getByTestId('list-view-filter-row')
    expect(tablist).toHaveClass('shrink-0')
    expect(within(tablist).queryByRole('combobox')).toBeNull()
    expect(screen.getByTestId('list-source-select')).toHaveClass('max-w-full', 'min-w-0')
    expect(screen.getByTestId('list-blog-filter-tabs')).toHaveClass('flex-wrap')
  })

  it('wall area view tabs also use whitespace-nowrap', () => {
    render(<BlogFilterTabs area="wall" value={DEFAULT_BLOG_FILTER} onChange={() => {}} />)
    expect(screen.getByTestId('wall-view-mine')).toHaveClass('whitespace-nowrap', 'shrink-0')
  })
})

describe('N23/N24/N26 ChatWindow rail typography and composer', () => {
  it('sidebar composer clears FAB via bottom padding (no pr-[68px]) and input stays wide', () => {
    render(<ChatWindow />)
    const composer = screen.getByTestId('article-assistant-composer')
    expect(composer).toHaveClass('pb-16')
    expect(composer.className).not.toContain('pr-[68px]')
    const input = screen.getByTestId('article-assistant-input')
    expect(input).toHaveClass('flex-1', 'min-w-0', 'w-full')
    expect(input.style.fontSize).toBe('15px')
    expect(screen.getByTestId('assistant-chat-title')).toHaveClass('sr-only')
  })

  it('floating header keeps visible title and renders chat headings strictly above body size', () => {
    useStore.setState({
      assistantPlacement: 'floating',
      assistantSession: {
        ...sessionState(),
        messages: [{ role: 'assistant', content: '# 标题一\n\n## 标题二\n\n### 标题三\n\n正文段落' }],
      } as never,
    } as never)
    render(<ChatWindow />)
    expect(screen.getByTestId('assistant-chat-title')).not.toHaveClass('sr-only')
    const h1 = parseFloat(screen.getByText('标题一').style.fontSize)
    const h2 = parseFloat(screen.getByText('标题二').style.fontSize)
    const h3 = parseFloat(screen.getByText('标题三').style.fontSize)
    const p = parseFloat(screen.getByText('正文段落').style.fontSize)
    expect(h1).toBeGreaterThan(h2)
    expect(h2).toBeGreaterThan(h3)
    expect(h3).toBeGreaterThan(p)
    expect(p).toBe(15)
  })

  it('createAssistantMdComponents default behavior unchanged while rail scale descends', () => {
    const defaultP = (createAssistantMdComponents('base').p as (props: { children: string }) => React.ReactElement)({ children: 'x' })
    expect(defaultP.props.style?.fontSize).toBe('19px')
    const { container } = render(
      <Markdown remarkPlugins={[remarkGfm]} components={createAssistantMdComponents('6xl', { fontScale: CHAT_RAIL_FONT_SCALE })}>
        {'# A\n\n## B\n\n### C\n\n正文'}
      </Markdown>,
    )
    const size = (tag: string) => parseFloat(container.querySelector(tag)!.style.fontSize)
    expect(size('h1')).toBeGreaterThan(size('h2'))
    expect(size('h2')).toBeGreaterThan(size('h3'))
    expect(size('h3')).toBeGreaterThan(size('p'))
    expect(size('p')).toBe(15)
  })
})

describe('N22 openMarkedFile distinguishes missing file from transient read errors', () => {
  it('isMissingFileError matches ENOENT and missing-file messages only', () => {
    expect(isMissingFileError(Object.assign(new Error('x'), { code: 'ENOENT' }))).toBe(true)
    expect(isMissingFileError(new Error("Error invoking remote method 'files:read': Error: ENOENT: no such file or directory"))).toBe(true)
    expect(isMissingFileError(new Error('File not found: /a/b.md'))).toBe(true)
    expect(isMissingFileError(new Error('EACCES: permission denied'))).toBe(false)
    expect(isMissingFileError({ code: 'EBUSY', message: 'resource busy' })).toBe(false)
  })

  function renderReadList() {
    return render(<BlogCollectionSection
      theme="academic"
      groups={{ saved: [], read: [readArticle], favorite: [] }}
      order={collection.order!}
      collapsedGroups={{ saved: false, read: false, favorite: false }}
      onToggleGroup={vi.fn()}
      onReorder={vi.fn()}
      onOpenArticle={vi.fn()}
      onRequestDelete={vi.fn()}
    />)
  }

  it('non-ENOENT read failure keeps entry and shows retry toast', async () => {
    mockIpc.readMd.mockRejectedValueOnce(new Error('EACCES: permission denied'))
    renderReadList()
    fireEvent.click(screen.getByTestId('blog-read-open-read'))
    await waitFor(() => expect(useStore.getState().showToast).toHaveBeenCalledWith('无法读取本地文件（可能正被占用或暂无权限），请重试'))
    expect(useStore.getState().removeBlogRead).not.toHaveBeenCalled()
  })

  it('returned failure object without ENOENT also keeps entry', async () => {
    mockIpc.readMd.mockResolvedValueOnce({ ok: false, code: 'EBUSY', message: 'busy' } as never)
    renderReadList()
    fireEvent.click(screen.getByTestId('blog-read-open-read'))
    await waitFor(() => expect(useStore.getState().showToast).toHaveBeenCalled())
    expect(useStore.getState().removeBlogRead).not.toHaveBeenCalled()
  })

  it('ENOENT failure removes read entry and shows removed toast', async () => {
    mockIpc.readMd.mockRejectedValueOnce(new Error("ENOENT: no such file or directory, open 'read.md'"))
    renderReadList()
    fireEvent.click(screen.getByTestId('blog-read-open-read'))
    await waitFor(() => expect(useStore.getState().removeBlogRead).toHaveBeenCalledWith('read'))
    expect(useStore.getState().showToast).toHaveBeenCalledWith('该文件已被删除，已从已读移除')
  })
})

describe('N8/B4/N9 section tag and newspaper contrast', () => {
  it('anthropic section tag uses high-contrast text with section hue border, shrink-0', () => {
    render(<AnthropicArticleRow article={{ ...readArticle, section: 'product' }} theme="academic" />)
    const tag = screen.getByTestId('anthropic-section-tag')
    expect(tag).toHaveClass('shrink-0')
    expect(tag).toHaveStyle({ color: '#f0bfa8' })
    expect(tag.style.borderColor).not.toBe('')
  })

  it('newspaper section tag uses #5c4f44 text', () => {
    render(<AnthropicArticleRow article={{ ...readArticle, section: 'product' }} theme="newspaper" />)
    expect(screen.getByTestId('anthropic-section-tag')).toHaveStyle({ color: '#5c4f44' })
  })

  it('ArticleBodyChunks label avoids text-ember in newspaper theme', () => {
    useStore.setState({ briefingTheme: 'newspaper' } as never)
    render(<ArticleBodyChunks content={'## 第一节\n\n内容'} chunks={[{ heading: '第一节', summary: '', terms: [] }]} fileName="x.md" theme="newspaper" />)
    const plaque = screen.getByTestId('article-chunk-plaque')
    const label = Array.from(plaque.querySelectorAll('span')).find(el => el.textContent === '第一节')!
    expect(label).toHaveClass('text-[#8a3a22]')
    expect(label).not.toHaveClass('text-ember')
  })

  it('markdown.css defines newspaper link and editor link overrides to #9a3b24', () => {
    const css = readFileSync(path.resolve(__dirname, '../src/components/md/markdown.css'), 'utf8')
    expect(css).toContain('.briefing-body-newspaper .md-body a')
    expect(css).toContain('[data-briefing-theme="newspaper"] .writing-editor-root .ProseMirror a')
    expect(css).toContain('#9a3b24')
  })
})

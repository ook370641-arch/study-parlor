import { useState } from 'react'
import { useStore } from '@/store'
import { GuideSidebar } from './GuideSidebar'
import { ArticleCompanionBoard } from './ArticleCompanionBoard'
import { BrowserPanel } from './BrowserPanel'
import { ChatWindow } from './ChatWindow'
import { findLinkedArticleNote } from '@/lib/notes-list'
import type { BriefingTheme, ArticlePanelMode } from '@shared/index'

export type ArticleSideSource = 'anthropic' | 'book'

export function ArticleGuideTabs({ source, theme = 'academic' }: { source: ArticleSideSource; theme?: BriefingTheme }) {
  const mode = useStore((s) => s.articlePanelMode[source])
  const setMode = useStore((s) => s.setArticlePanelMode)
  const assistantVisible = useStore((s) => s.assistantPlacement === 'sidebar' && (s.assistantSession?.isOpen ?? false))
  const setAssistantPlacement = useStore((s) => s.setAssistantPlacement)
  const toggleAssistantOpen = useStore((s) => s.toggleAssistantOpen)
  const [openingNote, setOpeningNote] = useState(false)
  const companion = useStore((s) => s.articleCompanion)
  const currentNotePath = useStore((s) => {
    if (source === 'anthropic') {
      const article = s.anthropicBlogCache.articles.find((a) => a.filePath === s.anthropicReaderFilePath)
      // 远程发现列表未覆盖的本地文章（老文章掉出索引/单源抓取失败）用 reader 上报的 sourceUrl 兜底
      const url = article?.url ?? s.anthropicReaderSourceUrl
      if (!url) return null
      return findLinkedArticleNote(s.notesList ?? [], { source: 'anthropic', url })?.path ?? null
    }
    const book = s.booksList.find((item) => item.dir === s.activeBookDir)
    const chapter = s.activeChapter
    if (!chapter) return null
    return findLinkedArticleNote(s.notesList ?? [], { source: 'book', book: book?.title, chapter: chapter.meta.title })?.path ?? null
  })
  const noteTargetReady = useStore((s) => source === 'anthropic'
    ? !!s.anthropicReaderFilePath && (s.anthropicBlogCache.articles.some((a) => a.filePath === s.anthropicReaderFilePath) || !!s.anthropicReaderSourceUrl)
    : !!s.activeChapter)
  const isAcademic = theme !== 'newspaper'
  const tabOrder: Array<ArticlePanelMode | 'assistant'> = ['guide', 'companion', 'assistant', 'browser']
  const noteLabel = source === 'anthropic'
    ? currentNotePath ? '打开已有文章笔记' : '新建当前文章笔记'
    : currentNotePath ? '打开已有章节笔记' : '新建当前章节笔记'

  const openNote = async () => {
    const state = useStore.getState()
    let mainKey: string
    let input: { title: string; url: string; source: 'anthropic' | 'book'; book?: string }
    if (source === 'anthropic') {
      const filePath = state.anthropicReaderFilePath
      if (!filePath) return
      const article = state.anthropicBlogCache.articles.find((a) => a.filePath === filePath)
      const title = article?.title ?? state.anthropicReaderTitle
      const url = article?.url ?? state.anthropicReaderSourceUrl
      if (!title || !url) return
      mainKey = filePath
      input = { title, url, source: 'anthropic' }
    } else {
      const chapter = state.activeChapter
      if (!chapter) return
      const book = state.booksList.find((b) => b.dir === state.activeBookDir)
      mainKey = chapter.path
      input = { title: `${book?.title ?? '书籍'} · ${chapter.meta.title}`, url: '', source: 'book', book: book?.title }
    }
    setOpeningNote(true)
    try {
      const note = await state.findOrCreateArticleNote(input)
      await state.selectArticleCompanion(source, mainKey, note.path)
    } catch {
      state.showToast('笔记打开失败')
    } finally {
      setOpeningNote(false)
    }
  }

  const tabCls = (m: ArticlePanelMode | 'assistant') =>
    `min-w-0 w-full text-xs font-serif px-1 py-1.5 rounded transition-colors ${(m === 'assistant' ? assistantVisible : !assistantVisible && mode === m)
      ? isAcademic ? 'text-[#fbeadd] bg-[#8a3a22]' : 'text-[#8a3a3a] bg-[#8a3a3a]/10'
      : isAcademic ? 'text-parchment/80 hover:text-parchment' : 'text-[#5c5046] hover:text-[#2a1f1a]'}`

  const selectMode = (next: ArticlePanelMode) => {
    if (assistantVisible) toggleAssistantOpen()
    setMode(source, next)
  }
  const tabActive = (m: ArticlePanelMode | 'assistant') => m === 'assistant' ? assistantVisible : !assistantVisible && mode === m
  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, current: ArticlePanelMode | 'assistant') => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const index = tabOrder.indexOf(current)
    const next = tabOrder[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabOrder.length) % tabOrder.length]
    const button = event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-testid="article-panel-tab-${next}-${source}"]`)
    button?.focus()
    button?.click()
  }
  const tabProps = (m: ArticlePanelMode | 'assistant') => ({
    role: 'tab' as const,
    'aria-selected': tabActive(m),
    tabIndex: tabActive(m) ? 0 : -1,
    onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => onTabKeyDown(event, m),
  })

  return (
    <div className="flex flex-col h-full min-h-0">
      <div data-testid="article-panel-tabs" role="tablist" aria-label="阅读辅助面板" className={`relative grid h-11 shrink-0 grid-cols-4 items-center gap-1 border-b px-2 ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`}>
        <button data-testid={`article-panel-tab-guide-${source}`} {...tabProps('guide')} className={tabCls('guide')} onClick={() => selectMode('guide')}>导读</button>
        <button data-testid={`article-panel-tab-companion-${source}`} {...tabProps('companion')} className={tabCls('companion')} onClick={() => selectMode('companion')}>对照</button>
        <button data-testid={`article-panel-tab-assistant-${source}`} {...tabProps('assistant')} className={tabCls('assistant')} onClick={() => setAssistantPlacement('sidebar')}>旁读</button>
        <button data-testid={`article-panel-tab-browser-${source}`} {...tabProps('browser')} className={tabCls('browser')} onClick={() => selectMode('browser')}>浏览器</button>
        {['25%', '50%', '75%'].map((left) => (
          <span
            key={left}
            data-testid="article-panel-tab-divider"
            aria-hidden="true"
            style={{ left }}
            className={`pointer-events-none absolute top-1/2 h-4 w-px -translate-y-1/2 ${isAcademic ? 'bg-parchment/15' : 'bg-[#1a1a1a]/15'}`}
          />
        ))}
      </div>
      {assistantVisible ? (
        <div className="flex-1 min-h-0"><ChatWindow /></div>
      ) : mode === 'guide' ? (
        <div className="flex-1 min-h-0 overflow-hidden"><GuideSidebar theme={theme} contextType={source} embeddedInTabs /></div>
      ) : mode === 'companion' ? (
        <div className="relative flex-1 min-h-0">
          <span title={noteLabel} className="absolute right-2 top-2 z-10 h-9 w-9">
            <button
              data-testid={`article-note-shortcut-${source}`}
              aria-label={noteLabel}
              className={`flex h-9 w-9 items-center justify-center rounded border transition-colors disabled:cursor-default disabled:opacity-40 ${isAcademic
                ? 'border-parchment/15 bg-ink/80 text-parchment/80 hover:border-ember/40 hover:bg-ember/10 hover:text-ember disabled:hover:border-parchment/15 disabled:hover:text-parchment/80'
                : 'border-[#1a1a1a]/15 bg-[#faf8f4] text-[#5c4f44] hover:border-[#8a3a3a]/40 hover:bg-[#f3e8e4] hover:text-[#8a3a3a] disabled:hover:border-[#1a1a1a]/15 disabled:hover:text-[#5c4f44]'}`}
              onClick={() => void openNote()}
              disabled={!noteTargetReady || openingNote || companion?.filePath === currentNotePath}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7">
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 3.5h11a2 2 0 0 1 2 2v15H7a2 2 0 0 1-2-2v-15Z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M8 3.5v17M11 8h4M11 11.5h4" />
              </svg>
            </button>
          </span>
          <ArticleCompanionBoard theme={theme} />
        </div>
      ) : (
        <BrowserPanel theme={theme} />
      )}
    </div>
  )
}

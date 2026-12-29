import { useEffect, useMemo, useRef, useState } from 'react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { AnthropicErrorMessage } from './AnthropicErrorMessage'
import { ArticleBodyChunks } from '@/components/article-assistant/ArticleBodyChunks'
import { ArticleAnnotations } from '@/components/article-assistant/ArticleAnnotations'
import { useTransientScrollbar } from '@/lib/use-transient-scrollbar'
import { Quote } from '@/components/Quote'
import { PaintingPlate } from '@/components/briefing/PaintingPlate'
import { BriefingReaderControls } from '@/components/briefing/BriefingReaderControls'
import { TransferToWritingButton } from '@/components/briefing/TransferToWritingButton'
import { AnnotationListButton } from '@/components/article-assistant/AnnotationListButton'
import { ANTHROPIC_SOURCES, LEGACY_SECTION_META, sectionOf } from '@/lib/anthropic-sections'
import { EMPTY_GUIDE_CHUNKS } from '@/lib/article-chunks'
import { useScrollMemory } from '@/lib/use-scroll-memory'
import { useImmersiveWidth } from '@/lib/use-immersive-width'
import { BookIcon, BookmarkIcon } from './blog-icons'
import type { AnthropicSectionKey, Frontmatter, BriefingTheme } from '@shared/index'

interface Props {
  filePath: string
  theme?: BriefingTheme
  /** 传入即启用浏览位置记忆(按 filePath 记录/恢复首可见块索引);仅博客面板传,其他阅读场景不传 */
  scrollMemoryKey?: string
}

async function inlineLocalImages(body: string, filePath: string): Promise<string> {
  const matches = Array.from(body.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g))
  const replacements = await Promise.all(
    matches.map(async (match) => {
      const [, alt, src] = match
      if (!src || /^https?:\/\//i.test(src) || /^data:/i.test(src)) return null
      if (!src.startsWith('./') && !src.startsWith('../')) return null
      try {
        const dataUrl = await ipc.readAssetAsDataUrl(filePath, src)
        return { full: match[0], replacement: `![${alt}](${dataUrl})` }
      } catch (err) {
        console.error(`[anthropic-reader] failed to inline image ${src}:`, err)
        return null
      }
    })
  )

  let result = body
  for (const r of replacements) {
    if (r) result = result.split(r.full).join(r.replacement)
  }
  return result
}

function formatDate(iso: string | undefined): string {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    })
  } catch {
    return iso
  }
}

// 头部 source pill 的栏目身份：仅 anthropic-article 显示栏目 label+色（与列表行同构），
// 其他类型保持旧行为（硬编码 Anthropic Engineering），不扩大范围。
function resolveSection(fm: Frontmatter) {
  if (fm.type !== 'anthropic-article') return null
  const key = sectionOf({
    url: fm.source_url ?? '',
    section: fm.section as AnthropicSectionKey | undefined,
  })
  // 五源查 ANTHROPIC_SOURCES，institute（遗留）查 LEGACY_SECTION_META
  return ANTHROPIC_SOURCES.find((s) => s.key === key) ?? LEGACY_SECTION_META[key] ?? null
}

export function AnthropicArticleReader({ filePath, theme = 'academic', scrollMemoryKey }: Props) {
  const isAcademic = theme !== 'newspaper'
  const { immersive, containerRef, immersiveStyle } = useImmersiveWidth<HTMLDivElement>()
  const transientScrollbar = useTransientScrollbar(immersive)
  const guideChunks = useStore((s) => s.assistantSession?.guide?.chunks ?? EMPTY_GUIDE_CHUNKS)
  const terms = useMemo(() => guideChunks.flatMap((c) => c.terms), [guideChunks])
  const [frontmatter, setFrontmatter] = useState<Frontmatter | null>(null)
  const [body, setBody] = useState<string>('')
  const [sourceBody, setSourceBody] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<{ code: string; message: string } | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [creatingNote, setCreatingNote] = useState(false)
  const articleBodyRef = useRef<HTMLElement | null>(null)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const setAnthropicReaderContent = useStore((s) => s.setAnthropicReaderContent)
  const fontSize = useStore((s) => s.briefingFontSize)
  const increaseFontSize = useStore((s) => s.increaseBriefingFontSize)
  const decreaseFontSize = useStore((s) => s.decreaseBriefingFontSize)
  const blogCollection = useStore((s) => s.blogCollection)
  const toggleBlogCollection = useStore((s) => s.toggleBlogCollection)
  const toggleBlogRead = useStore((s) => s.toggleBlogRead)
  const closeAnthropicReader = useStore((s) => s.closeAnthropicReader)
  const closeArticleCompanion = useStore((s) => s.closeArticleCompanion)
  const findOrCreateArticleNote = useStore((s) => s.findOrCreateArticleNote)
  const setBriefingSource = useStore((s) => s.setBriefingSource)
  const setWritingListTab = useStore((s) => s.setWritingListTab)
  const selectWritingFile = useStore((s) => s.selectWritingFile)
  const showToast = useStore((s) => s.showToast)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    setFrontmatter(null)

    ipc
      .readMd(filePath)
      .then(async ({ frontmatter: fm, body: rawBody }) => {
        if (cancelled) return
        setFrontmatter(fm)
        setSourceBody(rawBody)
        setBody(await inlineLocalImages(rawBody, filePath))
      })
      .catch((err) => {
        if (cancelled) return
        setError({
          code: 'read-error',
          message: err instanceof Error ? err.message : String(err),
        })
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [filePath, reloadKey])

  // 浏览位置记忆(2026-09-29 修 bug + 改退出时落盘):块集合取 .md-body 内
  // MarkdownContent 包裹 div 的直接子元素(跨章节全局索引)。两层坑都踩过:
  // ①曾取 <article> 直接子元素——只有 1 个 ArticleBodyChunks 包裹 div;
  // ②曾取 .md-body > *——只有 1 个 MarkdownContent 包裹 div(probe3 实测)。
  // 两者都使首可见块恒为 0 → 存 0 → 恢复跳过/无效 → 回顶部。
  // 滚动只写 ref;切文章/离开页面/关窗口三个退出点才 flush(读 getState 快照防回跳)。
  const { onScroll: onReaderScroll } = useScrollMemory({
    memKey: scrollMemoryKey ?? null,
    containerRef: scrollContainerRef,
    getBlocks: () => articleBodyRef.current?.querySelectorAll('.md-body > div > *') ?? null,
    readSaved: (k) => useStore.getState().anthropicScrollPositions[k],
    flush: (k, i) => useStore.getState().flushAnthropicScrollPosition(k, i),
    isCurrent: (k) => useStore.getState().anthropicReaderFilePath === k,
  })

  // Report body/title to store so the parent blog panel can mount ArticleAssistantPanel
  useEffect(() => {
    if (!loading && frontmatter && sourceBody) {
      setAnthropicReaderContent({
        filePath,
        body: sourceBody,
        title: frontmatter.title ?? null,
        sourceUrl: frontmatter.type === 'anthropic-article' ? frontmatter.source_url ?? null : null,
      })
    }
  }, [filePath, loading, frontmatter, sourceBody, setAnthropicReaderContent])

  const themeClasses = isAcademic
    ? {
        bg: 'bg-transparent',
        text: 'text-parchment',
        headerBorder: 'border-[#3d2f27]',
        title: 'text-parchment',
        meta: 'text-parchment/60',
        summaryBox: 'bg-ink/50 border-l-4 border-l-ember',
        summaryText: 'text-parchment/90',
        link: 'text-ember',
        pillBorder: 'border-ember/30',
        pillBg: 'bg-ember/10',
        pillHover: 'hover:bg-ember/20',
        skeleton: 'bg-[#3d2f27]',
      }
    : {
        bg: 'bg-white',
        text: 'text-[#1a1a1a]',
        headerBorder: 'border-[#c9c3b8]',
        title: 'text-[#1a1a1a]',
        meta: 'text-[#6b5d52]',
        summaryBox: 'bg-[#f5f2ed] border-l-4 border-l-ember',
        summaryText: 'text-[#555]',
        link: 'text-[#9a3b24]',
        pillBorder: 'border-[#1a1a1a]/20',
        pillBg: 'bg-[#f5f2ed]',
        pillHover: 'hover:bg-[#e8e4de]',
        skeleton: 'bg-[#e8e4de]',
      }

  const articleStyles = `
    .briefing-body-academic.prose { --tw-prose-body: #e8d5b7; --tw-prose-bold: #f5e6cc; --tw-prose-headings: #f5e6cc; }
    .briefing-body-academic blockquote {
      border-left: 4px solid #d97757;
      background: rgba(42, 31, 26, 0.5);
      padding: 1rem 1.25rem;
      margin: 1.25rem 0;
      border-radius: 0.5rem;
      font-style: italic;
      color: rgba(232, 213, 183, 0.9);
    }
    .briefing-body-newspaper blockquote {
      border-left: 4px solid #d97757;
      background: #f5f2ed;
      padding: 1rem 1.25rem;
      margin: 1.25rem 0;
      border-radius: 0.5rem;
      font-style: italic;
      color: #555;
    }
    .briefing-body-newspaper p {
      text-indent: 2em;
    }
    .briefing-body-newspaper p:first-of-type {
      text-indent: 0;
    }
    .briefing-body-newspaper a,
    .briefing-body-newspaper .prose a {
      color: #9a3b24 !important;
    }
    .briefing-body-newspaper a:hover {
      color: #7c2d18 !important;
    }
    .briefing-body-newspaper .text-ember {
      color: #9a3b24 !important;
    }
    .briefing-body-academic.prose h1, .briefing-body-academic.prose h2, .briefing-body-academic.prose h3 {
      color: #f5e6cc; line-height: 1.35; font-weight: 700;
    }
    .briefing-body-newspaper.prose h1, .briefing-body-newspaper.prose h2, .briefing-body-newspaper.prose h3 {
      color: #1a1a1a; line-height: 1.35; font-weight: 700;
    }
    .briefing-body-academic.prose h4, .briefing-body-academic.prose h5,
    .briefing-body-newspaper.prose h4, .briefing-body-newspaper.prose h5 { line-height: 1.4; font-weight: 600; }
    .briefing-body-academic.prose h1, .briefing-body-newspaper.prose h1 { font-size: calc(var(--briefing-body-size, 19px) * 1.4); }
    .briefing-body-academic.prose h2, .briefing-body-newspaper.prose h2 { font-size: calc(var(--briefing-body-size, 19px) * 1.25); }
    .briefing-body-academic.prose h3, .briefing-body-newspaper.prose h3 { font-size: calc(var(--briefing-body-size, 19px) * 1.12); }
    .briefing-body-academic.prose h4, .briefing-body-academic.prose h5,
    .briefing-body-newspaper.prose h4, .briefing-body-newspaper.prose h5 { font-size: calc(var(--briefing-body-size, 19px) * 1.05); }
  `

  const section = frontmatter ? resolveSection(frontmatter) : null
  const articleSourceUrl = frontmatter?.type === 'anthropic-article' ? frontmatter.source_url : undefined
  const inCollection = articleSourceUrl != null && blogCollection.entries.some(e => e.sourceUrl === articleSourceUrl)
  const isRead = articleSourceUrl != null && blogCollection.read.some(r => r.sourceUrl === articleSourceUrl)
  const createArticleNote = async () => {
    if (!articleSourceUrl || !frontmatter?.title || creatingNote) return
    setCreatingNote(true)
    try {
      const result = await findOrCreateArticleNote({ title: frontmatter.title, url: articleSourceUrl })
      await setBriefingSource('writing')
      setWritingListTab('notes')
      await selectWritingFile(result.path)
      showToast(result.created ? '已创建对应笔记' : '已打开对应笔记')
    } catch {
      showToast('笔记创建失败')
    } finally {
      setCreatingNote(false)
    }
  }

  return (
    <div
      data-testid="anthropic-article-reader"
      className={`relative flex h-full ${themeClasses.bg} ${themeClasses.text}`}
    >
      <div className="relative flex-1 min-w-0 flex flex-col">
        {/* 统一外观工具行 — 固定中间主区顶部文档流内右端，不压正文卡片；沉浸态顶部细带内 hover 浮现 */}
        <div
          data-testid="blog-reader-toolbar"
          className={`flex min-h-12 shrink-0 items-center justify-between gap-3 border-b px-3 py-1.5 ${isAcademic ? 'border-parchment/10 bg-[#1a1310]/35' : 'border-[#c9c3b8]/60 bg-[#efe9dd]/60'}`}
        >
          <button
            type="button"
            data-testid="blog-back-to-wall"
            onClick={() => { closeAnthropicReader(); void closeArticleCompanion() }}
            className={`inline-flex min-h-[28px] min-w-[48px] items-center rounded px-2 py-1 text-xs ${isAcademic ? 'text-ember hover:text-ember/80' : 'text-[#8a3a3a] hover:text-[#6a2a2a]'} ${immersive ? 'opacity-0 hover:opacity-100 transition-opacity duration-200' : ''}`}
          >
            ← 博客墙
          </button>
          <BriefingReaderControls
            theme={theme}
            fontSize={fontSize}
            onDecrease={() => void decreaseFontSize()}
            onIncrease={() => void increaseFontSize()}
            swapTestId="anthropic-swap-painting-button"
            fontTestIdPrefix="briefing"
            copyContent={sourceBody}
            copyTestId="blog-copy-full-text"
          />
        </div>
        <div className={`flex-1 flex flex-col overflow-y-auto min-w-0 ${immersive ? 'immersive-reader-scroll' : ''} ${transientScrollbar.scrolling ? 'is-scrolling' : ''}`} ref={scrollContainerRef} onScroll={() => { onReaderScroll(); transientScrollbar.onScroll() }} data-testid="anthropic-reader-scroll">
          <style dangerouslySetInnerHTML={{ __html: articleStyles }} />
          <div ref={containerRef} style={immersiveStyle} className={`relative ${immersive ? '' : 'w-[95%] max-w-[1200px] min-w-0'} mx-auto px-6 py-10 pb-24 briefing-article-body arrive-item`}>
            {loading && (
              <div className="space-y-4">
                <div className={`h-8 w-3/4 rounded animate-pulse ${themeClasses.skeleton}`} />
                <div className={`h-4 w-1/2 rounded animate-pulse ${themeClasses.skeleton}`} />
                <div className={`h-32 rounded animate-pulse mt-6 ${themeClasses.skeleton}`} />
              </div>
            )}

            {!loading && error && (
              <AnthropicErrorMessage
                error={{ code: 'unknown', message: `${filePath.split(/[\\/]/).pop() ?? filePath}：${error.message}` }}
                onRetry={() => {
                  setLoading(true)
                  setError(null)
                  setReloadKey((key) => key + 1)
                }}
                theme={theme}
              />
            )}

            {!loading && frontmatter && (
              <>
                <header className={`mb-8 pb-8 border-b ${themeClasses.headerBorder}`}>
                  {theme !== 'newspaper' && <PaintingPlate />}
                  <h1
                    data-testid="anthropic-reader-title"
                    className={`font-serif leading-tight mb-4 ${themeClasses.title}`}
                    style={{
                      fontSize: 'max(var(--briefing-heading-size, 28px), calc(var(--briefing-body-size, 19px) + 4px))',
                      fontWeight: 'var(--briefing-heading-weight, 700)',
                    }}
                  >
                    {frontmatter.title}
                  </h1>
                  <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 text-sm ${themeClasses.meta}`}>
                    {frontmatter.source_url && (
                      <button
                        type="button"
                        data-testid="anthropic-reader-source-pill"
                        onClick={() => ipc.openExternal(frontmatter.source_url!)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs border transition-colors ${themeClasses.pillBorder} ${themeClasses.pillBg} ${themeClasses.link} ${themeClasses.pillHover}`}
                        style={section
                          ? isAcademic
                            ? { borderColor: `${section.color}80`, backgroundColor: `${section.color}24`, color: '#f0bfa8' }
                            : { borderColor: `${section.color}66`, backgroundColor: `${section.color}14`, color: '#5c4f44' }
                          : isAcademic ? undefined : { color: '#9a3b24' }}
                      >
                        <span>{section ? section.label : 'Anthropic Engineering'}</span>
                        <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M7 17L17 7M17 7H9M17 7V15" />
                        </svg>
                      </button>
                    )}
                    {frontmatter.published_at && (
                      <span>发布：{formatDate(frontmatter.published_at)}</span>
                    )}
                    {frontmatter.imported_at && (
                      <span>导入：{formatDate(frontmatter.imported_at)}</span>
                    )}
                    {frontmatter.authors && frontmatter.authors.length > 0 && (
                      <span>作者：{frontmatter.authors.join(', ')}</span>
                    )}
                  </div>
                  <div className={`mt-4 flex items-center gap-2 ${immersive ? 'opacity-0 hover:opacity-100 transition-opacity duration-200' : ''}`}>
                    <TransferToWritingButton
                      name={frontmatter.title ?? 'article'}
                      content={body}
                      sourceType="anthropic"
                      sourcePath={filePath}
                      theme={theme}
                    />
                    <AnnotationListButton articlePath={filePath} theme={theme} briefingFontSize={fontSize} />
                    {articleSourceUrl && (
                      <button
                        type="button"
                        data-testid="article-note-create"
                        disabled={creatingNote}
                        onClick={() => { void createArticleNote() }}
                        className={`rounded border px-2.5 py-1 text-xs disabled:opacity-40 ${isAcademic ? 'border-parchment/20 text-parchment/70 hover:text-parchment' : 'border-[#c9c3b8] text-[#6b5d52] hover:text-[#1a1a1a]'}`}
                      >
                        {creatingNote ? '创建中…' : '生成对应笔记'}
                      </button>
                    )}
                    {articleSourceUrl && (
                      <>
                        <button
                          type="button"
                          data-testid="blog-reader-fav"
                          aria-pressed={inCollection}
                        aria-label={inCollection ? '取消收藏' : '收藏'}
                          title={inCollection ? '取消收藏' : '收藏'}
                          onClick={() => void toggleBlogCollection({ sourceUrl: articleSourceUrl, filePath, title: frontmatter.title ?? '' })}
                        className={`inline-flex h-8 w-8 items-center justify-center rounded text-sm leading-none transition-colors ${inCollection ? 'text-ember' : `${themeClasses.meta} hover:text-ember`}`}
                        >
                          <BookmarkIcon active={inCollection} />
                        </button>
                        <button
                          type="button"
                          data-testid="blog-reader-read"
                          aria-pressed={isRead}
                        aria-label={isRead ? '取消已读' : '标为已读'}
                          title={isRead ? '已读（点击取消）' : '标为已读'}
                          onClick={() => void toggleBlogRead({ sourceUrl: articleSourceUrl, filePath, title: frontmatter.title ?? '' })}
                        className={`inline-flex h-8 w-8 items-center justify-center rounded text-sm leading-none transition-colors ${isRead ? 'text-ember' : `${themeClasses.meta} hover:text-ember`}`}
                        >
                          <BookIcon active={isRead} />
                        </button>
                      </>
                    )}
                  </div>
                  {frontmatter.summary && (
                    <div data-testid="anthropic-reader-summary" className={`mt-6 p-5 rounded-lg italic leading-relaxed ${themeClasses.summaryBox} ${themeClasses.summaryText}`} style={{ fontSize: 'max(17px, calc(var(--briefing-body-size, 19px) * 0.8))', maxWidth: '65ch' }}>
                      {frontmatter.summary}
                    </div>
                  )}
                  {isAcademic && (
                    <div className="mt-6 flex justify-center">
                      <Quote surface="briefing" />
                    </div>
                  )}
                </header>

                <article
                  ref={articleBodyRef}
                  data-testid="anthropic-reader-article"
                  className={`prose max-w-none ${isAcademic ? 'prose-invert' : ''} briefing-body-${theme}`}
                >
                  <ArticleBodyChunks
                    content={body}
                    chunks={guideChunks}
                    fileName={frontmatter.title ?? 'article.md'}
                    theme={theme}
                    terms={terms}
                  />
                </article>
                {body && (
                  <ArticleAnnotations
                    articlePath={filePath}
                    articleRef={articleBodyRef}
                    theme={theme}
                    briefingFontSize={fontSize}
                  />
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

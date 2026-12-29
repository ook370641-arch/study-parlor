import { useEffect, useState } from 'react'
import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'
import { BRIEFING_LIST_STYLES } from '@/lib/briefing-font-size'
import { coverImageUrl } from '@/lib/anthropic-articles'
import { ANTHROPIC_SOURCES, LEGACY_SECTION_META, sectionOf } from '@/lib/anthropic-sections'
import type { BlogRecommendPick, BriefingTheme } from '@shared/index'
import { BlogRecommendationTools } from './BlogRecommendationTools'
import { BlogRecommendationProgress } from './BlogRecommendationStatus'
import { TrashIcon } from './blog-icons'

export function BlogRecommendView({ theme = 'academic' }: { theme?: BriefingTheme }) {
  const isAcademic = theme !== 'newspaper'
  const collection = useStore((s) => s.blogCollection)
  const viewBatch = useStore((s) => s.recommendViewBatch)
  const running = useStore((s) => s.recommendRunning)
  const articles = useStore((s) => s.anthropicBlogCache.articles)
  const articleMetaCache = useStore((s) => s.anthropicBlogCache.articleMetaCache)
  const fontSize = useStore((s) => s.briefingFontSize)
  const selectRecommendBatch = useStore((s) => s.selectRecommendBatch)
  const closeRecommendView = useStore((s) => s.closeRecommendView)
  const removeBlogBatch = useStore((s) => s.removeBlogBatch)
  const toggleBlogCollection = useStore((s) => s.toggleBlogCollection)
  const toggleBlogRead = useStore((s) => s.toggleBlogRead)
  const openAnthropicReader = useStore((s) => s.openAnthropicReader)
  const showToast = useStore((s) => s.showToast)
  const [reasonOpen, setReasonOpen] = useState(false)
  const [noteExpanded, setNoteExpanded] = useState(false)

  const listStyles = BRIEFING_LIST_STYLES[fontSize]
  const muted = isAcademic ? 'text-parchment/80' : 'text-[#5c4f44]'
  const text = isAcademic ? 'text-parchment' : 'text-[#1a1a1a]'
  const history = collection.history
  const selectedBatch = viewBatch ?? history[0]?.batch ?? null
  const idx = history.findIndex(b => b.batch === selectedBatch)
  useEffect(() => { setNoteExpanded(false) }, [selectedBatch])

  if (running) {
    return <div data-testid="blog-rec-view" className="pt-2"><BlogRecommendationProgress theme={theme} /></div>
  }

  if (idx < 0) {
    return (
      <div data-testid="blog-rec-empty" className={`flex flex-col items-center justify-center px-4 py-7 text-center ${muted}`} style={{ fontSize: listStyles.meta }}>
        <p>还没有推荐记录</p>
        <p className="mt-1 text-[0.9em] opacity-75">根据你的收藏、阅读和写作上下文，生成一组值得读的文章。</p>
        <div className="mt-3"><BlogRecommendationTools theme={theme} showStart /></div>
      </div>
    )
  }

  const b = history[idx]
  const hasPicks = (b.picks?.length ?? 0) > 0

  const openPick = async (p: BlogRecommendPick) => {
    try {
      await ipc.readMd(p.filePath)
      await openAnthropicReader(p.filePath)
    } catch {
      showToast('该文件已被删除，无法打开')
    }
  }

  const onDelete = () => {
    const hasPrev = idx < history.length - 1
    const hasNext = idx > 0
    const neighbor = hasNext ? history[idx - 1].batch : hasPrev ? history[idx + 1].batch : null
    void removeBlogBatch(b.batch)
    if (neighbor != null) selectRecommendBatch(neighbor)
    else closeRecommendView()
  }

  return (
    <div data-testid="blog-rec-view" className="pt-1">
      <div data-testid="blog-rec-batch-list" className={`flex gap-1 overflow-x-auto border-b ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`}>
        {history.map((item) => (
          <button
            key={item.batch}
            type="button"
            data-testid={`blog-rec-batch-${item.batch}`}
            aria-pressed={item.batch === b.batch}
            onClick={() => {
              setReasonOpen(false)
      selectRecommendBatch(item.batch)
            }}
            title={`${new Date(item.generatedAt).toLocaleString('zh-CN')} · ${item.picks?.length ?? 0} 篇推荐`}
            className={`min-w-28 flex-1 shrink-0 border-b-2 px-2 py-1.5 text-left ${item.batch === b.batch ? `border-ember bg-ember/5 ${text}` : `border-transparent ${muted} hover:bg-parchment/5`}`}
            style={{ fontSize: listStyles.meta }}
          >
            <span className="block">第 {item.batch} 批 · {new Date(item.generatedAt).toLocaleDateString('zh-CN')}</span>
            <span className="mt-0.5 block truncate opacity-70" title={item.focus ?? '推荐记录'}>{item.focus ?? '推荐记录'}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-start gap-3 px-1 py-2">
        <div className="min-w-56 flex-1">
          <p className={`text-xs ${isAcademic ? 'text-ember' : 'text-[#9a3b24]'}`}>本批方向</p>
          <h3 className={`mt-1 font-serif leading-relaxed ${text}`} style={{ fontSize: listStyles.title }}>{b.focus ?? `第 ${b.batch} 批推荐`}</h3>
          <p className={`mt-1 ${muted}`} style={{ fontSize: listStyles.meta }}>
            {new Date(b.generatedAt).toLocaleString('zh-CN')} · {b.picks?.length ?? 0} 篇推荐{b.searchUsed ? ' · 使用网络搜索' : ' · 未使用网络搜索'}
          </p>
          {b.note && (
            <div data-testid="blog-rec-batch-note" className={`mt-1.5 flex items-start gap-2 leading-relaxed ${muted}`} style={{ fontSize: listStyles.meta }}>
              <span data-testid="blog-rec-note" className={noteExpanded ? '' : 'line-clamp-2'} title={`本批备注：${b.note}`}>本批备注：{b.note}</span>
              <button type="button" data-testid="blog-rec-note-toggle" aria-expanded={noteExpanded}
                onClick={() => setNoteExpanded(current => !current)}
                className={`shrink-0 underline ${isAcademic ? 'text-parchment/85' : 'text-[#4f443b]'}`}>{noteExpanded ? '收起' : '展开'}</button>
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {hasPicks && (
            <button type="button" data-testid="blog-rec-reason-toggle" aria-expanded={reasonOpen}
              onClick={() => setReasonOpen(current => !current)}
              className={`rounded border px-2 py-1 ${muted} hover:text-ember ${isAcademic ? 'border-parchment/15' : 'border-[#1a1a1a]/15'}`}
              style={{ fontSize: listStyles.meta }}>ⓘ 推荐依据</button>
          )}
          <button type="button" data-testid="blog-rec-delete-batch" onClick={onDelete}
            className={`flex items-center gap-1 rounded border px-2 py-1 ${muted} hover:text-red-400 ${isAcademic ? 'border-parchment/15' : 'border-[#1a1a1a]/15'}`}
            style={{ fontSize: listStyles.meta }} title="删除本批推荐历史">
            <TrashIcon size={12} />删除本批
          </button>
        </div>
      </div>

      {(reasonOpen || !hasPicks) && (
        <div data-testid="blog-rec-reason-panel" className={`mb-3 grid gap-3 border-y py-3 md:grid-cols-3 ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`}>
          <ReasonBlock title="画像分析" body={b.profile} muted={muted} text={text} size={listStyles.meta} />
          <ReasonBlock title="知识缺口" body={b.gaps.join('；')} muted={muted} text={text} size={listStyles.meta} />
          <ReasonBlock title="检索方向" body={b.queries.join('、')} muted={muted} text={text} size={listStyles.meta} />
        </div>
      )}

      {!hasPicks ? (
        <p data-testid="blog-rec-legacy" className={`rounded border border-dashed px-3 py-4 text-center ${muted} ${isAcademic ? 'border-parchment/15' : 'border-[#1a1a1a]/15'}`} style={{ fontSize: listStyles.meta }}>
          旧批次未保存单篇推荐详情，仅保留上方推荐依据。
        </p>
      ) : (
        <div className="grid gap-3 xl:grid-cols-2">
          {(b.picks ?? []).map((p) => {
            const article = articles.find(item => item.url === p.sourceUrl)
            const imageUrl = article?.imageUrl ?? articleMetaCache?.[p.sourceUrl]?.imageUrl
            const section = article
              ? ANTHROPIC_SOURCES.find(item => item.key === sectionOf(article)) ?? LEGACY_SECTION_META[sectionOf(article)]
              : null
            const inCol = collection.entries.some(e => e.sourceUrl === p.sourceUrl)
            const isRead = collection.read.some(r => r.sourceUrl === p.sourceUrl)
            return (
              <article key={p.sourceUrl} className={`group relative flex min-w-0 gap-3 rounded-md border p-3 ${isAcademic ? 'border-parchment/10 bg-ink/35' : 'border-[#1a1a1a]/10 bg-white'}`}>
                <button type="button" data-testid={`blog-rec-cover-button-${p.sourceUrl}`} aria-label={`打开 ${p.title}`} onClick={() => void openPick(p)}
                  className={`aspect-[4/3] h-auto w-24 shrink-0 self-start overflow-hidden rounded text-left ${isAcademic ? 'bg-parchment/5' : 'bg-[#e8e4de]'}`}>
                  {imageUrl ? (
                    <img data-testid={`blog-rec-cover-${p.sourceUrl}`} src={coverImageUrl(imageUrl)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" style={{ objectPosition: 'center 20%' }} />
                  ) : (
                    <div data-testid={`blog-rec-cover-${p.sourceUrl}`} className={`flex h-full w-full items-center justify-center p-2 text-center text-xs ${muted}`}>{section?.label ?? 'Anthropic'}</div>
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="pr-12">
                    <button type="button" data-testid={`blog-rec-pick-${p.sourceUrl}`} onClick={() => void openPick(p)}
                      className={`text-left font-serif leading-snug ${isAcademic ? 'text-parchment hover:text-ember' : 'text-[#1a1a1a] hover:text-ember'}`}
                      style={{ fontSize: listStyles.title }}>{p.title}</button>
                    <div className={`mt-1 flex flex-wrap items-center gap-2 ${muted}`} style={{ fontSize: listStyles.meta }}>
                      <span>{section?.label ?? 'Anthropic'}</span>
                      {article?.publishedAt && <span>{article.publishedAt.slice(0, 10)}</span>}
                      {article?.isSaved && <span>已导入</span>}
                    </div>
                  </div>
                  {p.guide && <p data-testid={`blog-rec-guide-${p.sourceUrl}`} className={`mt-2 leading-relaxed ${muted}`} style={{ fontSize: listStyles.meta }}>{p.guide}</p>}
                  <div className={`mt-2 border-l-2 border-ember/60 px-2 py-1.5 ${isAcademic ? 'bg-ember/5' : 'bg-[#8a3a3a]/5'}`}>
                    <span className={`text-xs ${isAcademic ? 'text-ember' : 'text-[#9a3b24]'}`}>推荐理由</span>
                    <p data-testid={`blog-rec-reason-${p.sourceUrl}`} className={`mt-0.5 leading-relaxed ${text}`} style={{ fontSize: listStyles.meta }}>{p.reason}</p>
                  </div>
                  {p.gap && <p data-testid={`blog-rec-gap-${p.sourceUrl}`} className={`mt-1.5 text-xs leading-relaxed ${isAcademic ? 'text-parchment/80' : 'text-[#7a321d]'}`}>对应缺口：{p.gap}</p>}
                </div>
                <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                  <button type="button" data-testid={`blog-rec-fav-${p.sourceUrl}`} title={inCol ? '已收藏' : '收藏'}
                    aria-label={inCol ? '取消收藏' : '收藏'}
                    onClick={() => void toggleBlogCollection({ sourceUrl: p.sourceUrl, filePath: p.filePath, title: p.title })}
                    className={`inline-flex h-7 w-7 items-center justify-center rounded ${inCol ? 'text-ember' : `${muted} hover:text-ember`}`} style={{ fontSize: listStyles.title }}>
                    {inCol ? '★' : '☆'}
                  </button>
                  <button type="button" data-testid={`blog-rec-read-${p.sourceUrl}`} title={isRead ? '已读（点击取消）' : '标为已读'}
                    aria-label={isRead ? '取消已读' : '标为已读'}
                    onClick={() => void toggleBlogRead({ sourceUrl: p.sourceUrl, filePath: p.filePath, title: p.title })}
                    className={`inline-flex h-7 w-7 items-center justify-center rounded ${isRead ? 'text-ember' : `${muted} hover:text-ember`}`} style={{ fontSize: listStyles.title }}>
                    {isRead ? '✓' : '○'}
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}

function ReasonBlock({ title, body, muted, text, size }: { title: string; body: string; muted: string; text: string; size: string }) {
  return (
    <div className="px-1">
      <h4 className={`text-xs ${muted}`}>{title}</h4>
      <p className={`mt-1 leading-relaxed ${text}`} style={{ fontSize: size }}>{body || '无记录'}</p>
    </div>
  )
}

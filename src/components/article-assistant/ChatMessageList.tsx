import { memo, useMemo } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { ArticleAssistantBlogCard, ArticleAssistantMessage, ArticleAssistantToolActivity, BriefingFontSize } from '@shared/index'
import { createAssistantMdComponents, type AssistantFontScale } from '@/lib/assistant-md-components'
import { ANNOTATION_UI_SIZES } from '@/lib/briefing-font-size'
import { useStore } from '@/store'

interface Props {
  messages: ArticleAssistantMessage[]
  streaming: boolean
  briefingFontSize: BriefingFontSize
  fontScale?: AssistantFontScale
}

// CommonMark 不会把「全角标点 + ** + 中文」识别为闭合粗体；仅在渲染时补分隔空格。
function normalizeStrongBeforeCjk(content: string): string {
  return content.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\r\n]*`)/g)
    .map((segment, index) => index % 2 === 1
      ? segment
      : segment.replace(/(\*\*[^*\r\n]+?\p{P})\*\*(?=\p{Script=Han})/gu, '$1** '))
    .join('')
}

const TOOL_LABELS: Record<ArticleAssistantToolActivity['tool'], string> = {
  socratic_guide: '苏格拉底引导',
  web_search: '联网搜索',
  find_related_blogs: '相关博客',
}

function ToolTrace({ activity, fontSize }: { activity: ArticleAssistantToolActivity[]; fontSize: string }) {
  if (activity.length === 0) return null
  const names = [...new Set(activity.map(item => TOOL_LABELS[item.tool]))]
  const active = activity.some(item => item.phase === 'start')
  return (
    <details data-testid="assistant-tool-trace" className="mb-1 text-parchment/40" style={{ fontSize }}>
      <summary className="cursor-pointer select-none list-none hover:text-parchment/60">
        {active ? '正在调用：' : '用过：'}{names.join('、')}
      </summary>
      <div className="mt-1 space-y-1 border-l border-parchment/10 pl-2">
        {activity.map(item => (
          <div key={item.callId} data-testid={`assistant-tool-${item.callId}`}>
            <span>{TOOL_LABELS[item.tool]}</span>
            {item.detail && <span className="text-parchment/35"> · {item.detail}</span>}
            {(item.result || item.error) && <div className="text-parchment/35">{item.error ?? item.result}</div>}
          </div>
        ))}
      </div>
    </details>
  )
}

function RelatedBlogCards({ cards, fontSize }: { cards: ArticleAssistantBlogCard[]; fontSize: string }) {
  const importArticle = useStore(s => s.importAnthropicArticle)
  const articles = useStore(s => s.anthropicBlogCache.articles)
  return (
    <div data-testid="related-blog-cards" className="mt-2 space-y-2">
      {cards.map(card => {
        const current = articles.find(article => article.url === card.url)
        const saved = current?.isSaved ?? card.isSaved
        const importing = current?.importing ?? false
        return (
          <article key={card.url} data-testid="related-blog-card" className="flex gap-2 rounded border border-parchment/10 bg-parchment/[0.025] p-2">
            {card.imageUrl && <img src={card.imageUrl} alt="" className="h-14 w-11 shrink-0 rounded-sm object-cover" />}
            <div className="min-w-0 flex-1">
              <div className="font-medium text-parchment/75" style={{ fontSize }}>{card.title}</div>
              {card.section && <div className="text-parchment/35" style={{ fontSize }}>{card.section}</div>}
              <p className="mt-0.5 text-parchment/45" style={{ fontSize }}>{card.reason}</p>
              <button
                type="button"
                className="mt-1 text-parchment/50 hover:text-ember disabled:opacity-50"
                style={{ fontSize }}
                disabled={saved || importing}
                onClick={() => void importArticle(card.url, { open: false })}
              >
                {saved ? '已在博客列表' : importing ? '保存中…' : '保存到博客'}
              </button>
            </div>
          </article>
        )
      })}
    </div>
  )
}

export const ChatMessageList = memo(function ChatMessageList({ messages, streaming, briefingFontSize, fontScale }: Props) {
  const mdComponents = useMemo(() => createAssistantMdComponents(briefingFontSize, fontScale ? { fontScale } : undefined), [briefingFontSize, fontScale])
  const uiSmall = ANNOTATION_UI_SIZES[briefingFontSize].small
  return (
    <>
      {messages.map((m, i) => (
        <div
          key={i}
          data-testid="chat-message"
          data-role={m.role}
          className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
        >
          <div
            className={`max-w-[85%] leading-relaxed rounded px-2 py-1 ${
              m.role === 'user' ? 'bg-ember/10 text-parchment/80 whitespace-pre-wrap' : 'text-parchment/90'
            }`}
          >
            {m.role === 'user' && m.selection && (
              <div
                data-testid="chat-message-selection"
                className="border-l-2 border-parchment/40 bg-parchment/5 p-1.5 mb-1 text-parchment/60 rounded-r"
                style={{ fontSize: uiSmall }}
              >
                "{m.selection}"
              </div>
            )}
            {m.role === 'assistant' && m.reasoning && (
              <details
                data-testid="reasoning-block"
                open={streaming && i === messages.length - 1}
                className="mb-1"
              >
                <summary className="text-parchment/40 cursor-pointer select-none" style={{ fontSize: uiSmall }}>思考过程</summary>
                <div className="text-parchment/50 whitespace-pre-wrap mt-1" style={{ fontSize: uiSmall }}>{m.reasoning}</div>
              </details>
            )}
            {m.role === 'assistant' && m.toolActivity && (
              <ToolTrace activity={m.toolActivity} fontSize={uiSmall} />
            )}
            {m.role === 'assistant' ? (
              m.content ? (
                <Markdown remarkPlugins={[remarkGfm]} components={mdComponents}>
                  {normalizeStrongBeforeCjk(m.content)}
                </Markdown>
              ) : (
                streaming ? '…' : ''
              )
            ) : (
              m.content
            )}
            {m.searchSources && m.searchSources.length > 0 && (
              <div className="text-parchment/50 mt-1" style={{ fontSize: uiSmall }}>已搜索 {m.searchSources.length} 个来源</div>
            )}
            {m.role === 'assistant' && m.blogCards && m.blogCards.length > 0 && (
              <RelatedBlogCards cards={m.blogCards} fontSize={uiSmall} />
            )}
          </div>
        </div>
      ))}
    </>
  )
})

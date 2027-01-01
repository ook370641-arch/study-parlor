import { useEffect, useMemo, useRef, useState } from 'react'
import type { EchoEventCard, EchoTodo, EchoTopic, EchoTopicStatus } from '@shared/echo'
import type { QuoteRef } from '@/lib/echo-digest-helpers'
import { formatTopicRange, formatTopicSec, isEchoTopicStatus } from '@/lib/echo-topic-labels'
import { buildSegmentQuoteText, buildTodoQuoteText, buildTopicQuoteText, type PlainTopicAction } from '@/lib/echo-asset-helpers'
import { getEchoAssetColors, getEchoAssetMdComponents } from './echo-asset-theme'
import { EchoMarkdown } from '../EchoMarkdown'
import { EchoTodoRow } from './EchoTodoRow'
import { EchoQuoteRefButton } from './EchoQuoteRefButton'

export function EchoTopicBlock({
  topic, originalIndex, displayIndex, card, isAcademic, todos = [], uncoveredTexts = [], quotes = [],
  materialTitle, sourceMaterialId, onOpenMaterial, highlight, testIdPrefix = 'echo-digest-topic',
}: {
  topic: EchoTopic
  originalIndex: number
  displayIndex?: number
  card?: EchoEventCard
  isAcademic: boolean
  todos?: EchoTodo[]
  uncoveredTexts?: PlainTopicAction[]
  quotes?: QuoteRef[]
  materialTitle?: string
  sourceMaterialId?: string
  onOpenMaterial?: (materialId: string, seekSec?: number) => void
  highlight?: boolean
  testIdPrefix?: string
}) {
  const colors = getEchoAssetColors(isAcademic)
  const mdComponents = getEchoAssetMdComponents(isAcademic)
  const [hl, setHl] = useState(Boolean(highlight))
  const [quotesOpen, setQuotesOpen] = useState(false)
  const localRef = useRef<HTMLElement | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!highlight) return
    setHl(true)
    try { localRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }) } catch { /* jsdom */ }
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setHl(false), 1800)
    return () => { if (timerRef.current) clearTimeout(timerRef.current) }
  }, [highlight])

  const st: EchoTopicStatus = isEchoTopicStatus(topic.status) ? topic.status : 'in_progress'
  const isNeedsUser = st === 'needs_user'
  const range = formatTopicRange(topic.startSec, topic.endSec)
  const secIndex = displayIndex ?? originalIndex
  const topicQuoteText = useMemo(() => buildTopicQuoteText(topic, {
    card, materialTitle, quotes, todos,
  }), [topic, card, materialTitle, quotes, todos])

  return (
    <section
      ref={localRef}
      data-testid={`${testIdPrefix}-${secIndex}`}
      data-topic-status={st}
      data-original-index={originalIndex}
      className={`rounded-[10px] px-2.5 py-2.5 transition-colors -mx-1 ${hl ? 'ring-1 ring-[#e07c58]/40 bg-[#e07c58]/[0.06]' : (isNeedsUser ? (isAcademic ? 'bg-[#e07c58]/[0.05]' : 'bg-[#c96445]/[0.04]') : '')}`}
    >
      <div className="flex items-start gap-2">
        {isNeedsUser && <span className="w-1.5 h-1.5 rounded-full bg-[#e07c58] shrink-0 mt-[7px]" aria-hidden="true" />}
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className={`text-[13.5px] font-semibold leading-[1.45] break-words ${colors.titleCls}`}>{topic.title || '未命名话题'}</span>
            {isNeedsUser && <span className={`text-[11px] font-medium ${colors.accentText}`}>待拍板</span>}
            {st === 'daily_echo' && <span className={`text-[11px] ${colors.mutedCls}`}>日常沉淀</span>}
          </div>
          {range && (
            sourceMaterialId && onOpenMaterial ? (
              <button
                type="button"
                onClick={() => onOpenMaterial(sourceMaterialId, topic.startSec)}
                title="在逐字稿中查看此时间段"
                className={`mt-0.5 bg-transparent border-none p-0 cursor-pointer font-mono text-[11px] hover:underline text-left ${colors.subText}`}
              >[{range}]</button>
            ) : (
              <span className={`mt-0.5 block font-mono text-[11px] ${colors.subText}`}>[{range}]</span>
            )
          )}
        </div>
        <EchoQuoteRefButton text={topicQuoteText} isAcademic={isAcademic} compact testId={`echo-topic-quote-${originalIndex}`} />
      </div>

      {(topic.conclusions || []).length > 0 && (
        <ul className="mt-2 mb-0 pl-4 space-y-1 list-disc">
          {(topic.conclusions || []).map((c, ci) => (
            <li key={`c-${ci}`} className={`text-[12.5px] ${colors.bodyCls}`}>
              <EchoMarkdown content={c} components={mdComponents} />
            </li>
          ))}
        </ul>
      )}

      {(topic.pending || []).length > 0 && (
        <div className="mt-2 space-y-1.5">
          {(topic.pending || []).map((p, pi) => (
            <div key={`p-${pi}`} className={`flex items-start gap-1.5 border-l-2 pl-2 ${isAcademic ? 'border-[#e07c58]/50' : 'border-[#c96445]/45'}`}>
              <span className={`text-[11px] shrink-0 leading-[1.7] ${colors.accentText}`}>待确认：</span>
              <div className={`flex-1 min-w-0 text-[12px] ${colors.bodyCls}`}>
                <EchoMarkdown content={p} components={mdComponents} />
              </div>
            </div>
          ))}
        </div>
      )}

      {(todos.length > 0 || uncoveredTexts.length > 0) && (
        <div className="mt-2">
          <ul className="m-0 p-0 list-none space-y-0.5">
            {todos.map(t => (
              <EchoTodoRow
                key={t.id}
                todo={t}
                isAcademic={isAcademic}
                card={card}
                materialTitle={materialTitle}
                toggleTestId={`echo-digest-todo-${t.id}`}
                quoteTestId={`echo-topic-todo-quote-${t.id}`}
                containerClassName="px-1.5 py-1.5"
              />
            ))}
            {uncoveredTexts.map((td, ti) => {
              return (
                <li
                  key={`plain-${ti}`}
                  data-testid={`echo-topic-plain-todo-${originalIndex}-${ti}`}
                  className="flex items-start gap-2 px-1.5 py-1.5"
                >
                  <span className={`mt-[7px] w-1 h-1 rounded-full shrink-0 ${colors.subText}`} aria-hidden="true" />
                  <div className={`flex-1 min-w-0 text-[12.5px] leading-[1.55] break-words ${colors.bodyCls}`}>
                    {td.text}
                    {(td.due || td.owner) && (
                      <span className={`block mt-0.5 text-[11px] ${colors.subText}`}>
                        {[td.due ? `截止：${td.due}` : '', td.owner ? `负责人：${td.owner}` : ''].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </div>
                  <EchoQuoteRefButton
                    text={buildTopicPlainActionQuote(td, card, topic, materialTitle)}
                    isAcademic={isAcademic}
                    compact
                  />
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {quotes.length > 0 && (
        <div className="mt-1.5">
          <button
            type="button"
            data-testid={`echo-topic-quotes-toggle-${secIndex}`}
            aria-expanded={quotesOpen}
            onClick={() => setQuotesOpen(v => !v)}
            className={`w-fit flex items-center gap-1 bg-transparent border-none p-0 cursor-pointer text-[11.5px] ${colors.subText} hover:underline`}
          >
            <span aria-hidden="true">{quotesOpen ? '▾' : '▸'}</span>
            <span>原话 {quotes.length} 条</span>
          </button>
          {quotesOpen && (
            <ul className="mt-1.5 mb-0 pl-0 list-none space-y-1.5">
              {quotes.map((q, qi) => {
                const sec = formatTopicSec(q.startSec)
                return (
                  <li key={`${q.quote}-${qi}`} className="flex items-start gap-1.5 text-[12px] leading-[1.6]">
                    <div className={`flex-1 min-w-0 break-words ${isAcademic ? 'text-parchment/75' : 'text-[#4b433a]'}`}>
                      {sec && (
                        sourceMaterialId && onOpenMaterial ? (
                          <button
                            type="button"
                            onClick={() => onOpenMaterial(sourceMaterialId, q.startSec)}
                            title="在逐字稿中定位此句"
                            className={`mr-1.5 bg-transparent border-none p-0 cursor-pointer font-mono text-[10.5px] hover:underline ${colors.accentText}`}
                          >[{sec}]</button>
                        ) : (
                          <span className={`mr-1.5 font-mono text-[10.5px] ${colors.mutedCls}`}>[{sec}]</span>
                        )
                      )}
                      「{q.quote}」
                    </div>
                    <EchoQuoteRefButton
                      text={buildSegmentQuoteText(q.quote, materialTitle || card?.title || '来源录音', q.startSec)}
                      isAcademic={isAcademic}
                      compact
                    />
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

function buildTopicPlainActionQuote(td: PlainTopicAction, card?: EchoEventCard, topic?: EchoTopic, materialTitle?: string): string {
  return buildTodoQuoteText({ id: '', text: td.text, done: false, created_at: '', ...(td.due ? { due: td.due } : {}), ...(td.owner ? { owner: td.owner } : {}) }, { card, topic, materialTitle })
}

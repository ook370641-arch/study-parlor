import { useMemo, useState } from 'react'
import type { EchoEventCard, EchoTopic } from '@shared/echo'
import { useEchoStore } from '@/store/echo'
import { getCardBrief, partitionQuoteRefs, type QuoteRef } from '@/lib/echo-digest-helpers'
import { formatTopicSec } from '@/lib/echo-topic-labels'
import { buildSegmentQuoteText, partitionCardTodos } from '@/lib/echo-asset-helpers'
import {getEchoAssetColors, getEchoAssetMdComponents, asArray } from './echo-asset-theme'
import { EchoMarkdown } from '../EchoMarkdown'
import { EchoTopicBlock } from './EchoTopicBlock'
import { EchoTodoRow } from './EchoTodoRow'
import { EchoQuoteRefButton } from './EchoQuoteRefButton'

export function CardTopicsContent({
  card, isAcademic, focusTopicIndex, onOpenMaterial, materialTitle, sourceMaterialId, showBrief = true, testIdPrefix = 'echo-digest-topic',
}: {
  card: EchoEventCard
  isAcademic: boolean
  focusTopicIndex?: number
  onOpenMaterial?: (materialId: string, seekSec?: number) => void
  materialTitle?: string
  sourceMaterialId?: string
  showBrief?: boolean
  testIdPrefix?: string
}) {
  const todos = asArray(useEchoStore(s => s.todos))
  const colors = getEchoAssetColors(isAcademic)
  const mdComponents = getEchoAssetMdComponents(isAcademic)
  const [restOpen, setRestOpen] = useState(false)
  const [ignoredOpen, setIgnoredOpen] = useState(false)

  const brief = getCardBrief(card)
  const partition = useMemo(() => partitionCardTodos(card, todos), [card, todos])
  const { byTopicTitle, rest } = useMemo(() => partitionQuoteRefs(card), [card])

  const indexedTopics = useMemo(() => {
    const list = (card.topics || []).map((t, originalIndex) => ({ t, originalIndex }))
    return [...list].sort((a, b) => {
      const ra = a.t.status === 'needs_user' ? 0 : 1
      const rb = b.t.status === 'needs_user' ? 0 : 1
      return ra !== rb ? ra - rb : a.originalIndex - b.originalIndex
    })
  }, [card.topics])

  return (
    <div className="space-y-4">
      {showBrief && (brief ? (
        <section data-testid="echo-digest-brief" className="space-y-2">
          {brief.oneLiner && (
            <div className={`text-[13.5px] font-medium leading-[1.65] break-words ${colors.titleCls}`}>{brief.oneLiner}</div>
          )}
          {brief.keyPoints.length > 0 && (
            <ul className="m-0 pl-4 space-y-1 list-disc">
              {brief.keyPoints.map((k, i) => (
                <li key={i} className={`text-[12.5px] leading-[1.65] break-words ${colors.bodyCls}`}>
                  <EchoMarkdown content={k} components={mdComponents} />
                </li>
              ))}
            </ul>
          )}
          {brief.decisionsNeeded && brief.decisionsNeeded.length > 0 && (
            <div data-testid="echo-digest-decisions" className={`border-l-2 border-[#e07c58] pl-2.5 py-1 rounded-r-md ${isAcademic ? 'bg-[#e07c58]/[0.07]' : 'bg-[#c96445]/[0.05]'}`}>
              <div className={`text-[11.5px] font-semibold ${colors.accentText}`}>需要你拍板（{brief.decisionsNeeded.length}）</div>
              <ul className="mt-1 mb-0 pl-4 space-y-0.5 list-disc">
                {brief.decisionsNeeded.map((d, i) => (
                  <li key={i} className={`text-[12.5px] leading-[1.6] break-words ${colors.titleCls}`}>
                    <EchoMarkdown content={d} components={mdComponents} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {brief.suggestedNextStep && (
            <div className={`text-[12px] leading-[1.6] break-words ${colors.subText}`}>
              <span>建议：</span>{brief.suggestedNextStep}
            </div>
          )}
        </section>
      ) : (
        card.summary && (
          <div data-testid="echo-digest-fallback-summary" className={`text-[12.5px] leading-[1.7] break-words ${colors.bodyCls}`}>
            <EchoMarkdown content={card.summary} components={mdComponents} />
          </div>
        )
      ))}

      {partition.unmatched.length > 0 && (
        <section data-testid="echo-digest-unmatched-todos">
          <div className={`px-1 pb-1 text-[11.5px] font-medium ${colors.subText}`}>其他待办（{partition.unmatched.length}）</div>
          <ul className="m-0 p-0 list-none space-y-0.5">
            {partition.unmatched.map(t => (
              <EchoTodoRow
                key={t.id}
                todo={t}
                isAcademic={isAcademic}
                card={card}
                materialTitle={materialTitle}
                toggleTestId={`echo-digest-todo-${t.id}`}
                containerClassName="px-1.5 py-1.5"
              />
            ))}
          </ul>
        </section>
      )}

      {indexedTopics.length > 0 && (
        <section data-testid="echo-digest-topics">
          <div className={`flex items-center justify-between px-1 pb-1.5 text-[11.5px] font-medium ${colors.subText}`}>
            <span>话题（{indexedTopics.length}）</span>
          </div>
          <div className="space-y-1">
            {indexedTopics.map(({ t, originalIndex }, displayIdx) => {
              const topicObj: EchoTopic = t
              return (
                <EchoTopicBlock
                  key={`${topicObj.title}-${originalIndex}`}
                  topic={topicObj}
                  originalIndex={originalIndex}
                  displayIndex={displayIdx}
                  card={card}
                  isAcademic={isAcademic}
                  todos={partition.byTopicIndex.get(originalIndex) || []}
                  uncoveredTexts={partition.uncoveredTopicTexts.get(originalIndex) || []}
                  quotes={byTopicTitle.get(topicObj.title) || []}
                  materialTitle={materialTitle}
                  sourceMaterialId={sourceMaterialId}
                  onOpenMaterial={onOpenMaterial}
                  highlight={focusTopicIndex !== undefined && originalIndex === focusTopicIndex}
                  testIdPrefix={testIdPrefix}
                />
              )
            })}
          </div>
        </section>
      )}

      {rest.length > 0 && (
        <div data-testid="echo-digest-more-quotes" className={`border-t pt-2 ${colors.dividerCls}`}>
          <button
            type="button"
            aria-expanded={restOpen}
            onClick={() => setRestOpen(v => !v)}
            className={`w-fit flex items-center gap-1.5 bg-transparent border-none p-0 cursor-pointer text-[11.5px] ${colors.subText}`}
          >
            <span aria-hidden="true">{restOpen ? '▾' : '▸'}</span>
            <span>其他原话 ({rest.length})</span>
          </button>
          {restOpen && <QuoteList items={rest} isAcademic={isAcademic} materialTitle={materialTitle} sourceMaterialId={sourceMaterialId} onOpenMaterial={onOpenMaterial} />}
        </div>
      )}

      {card.ignoredSummary && (
        <div data-testid="echo-digest-ignored" className={`border-t pt-2 ${colors.dividerCls}`}>
          <button
            type="button"
            aria-expanded={ignoredOpen}
            onClick={() => setIgnoredOpen(v => !v)}
            className={`w-fit flex items-center gap-1.5 bg-transparent border-none p-0 cursor-pointer text-[11.5px] ${colors.mutedCls}`}
          >
            <span aria-hidden="true">{ignoredOpen ? '▾' : '▸'}</span>
            <span>过滤掉的闲聊</span>
          </button>
          {ignoredOpen && (
            <p className={`mt-1.5 mb-0 text-[12px] leading-[1.65] break-words ${colors.subText}`}>{card.ignoredSummary}</p>
          )}
        </div>
      )}
    </div>
  )
}

function QuoteList({ items, isAcademic, materialTitle, sourceMaterialId, onOpenMaterial }: {
  items: QuoteRef[]
  isAcademic: boolean
  materialTitle?: string
  sourceMaterialId?: string
  onOpenMaterial?: (materialId: string, seekSec?: number) => void
}) {
  const colors = getEchoAssetColors(isAcademic)
  return (
    <ul className="mt-1.5 mb-0 pl-0 list-none space-y-1.5">
      {items.map((q, qi) => {
        const sec = formatTopicSec(q.startSec)
        return (
          <li key={`${q.quote}-${qi}`} className="flex items-start gap-1.5 text-[12px] leading-[1.6]">
            <div className={`flex-1 min-w-0 break-words ${isAcademic ? 'text-parchment/75' : 'text-[#4b433a]'}`}>
              {sec && (
                sourceMaterialId && onOpenMaterial ? (
                  <button
                    type="button"
                    onClick={() => onOpenMaterial(sourceMaterialId, q.startSec)}
                    className={`mr-1.5 bg-transparent border-none p-0 cursor-pointer font-mono text-[10.5px] hover:underline ${colors.accentText}`}
                  >[{sec}]</button>
                ) : (
                  <span className={`mr-1.5 font-mono text-[10.5px] ${colors.mutedCls}`}>[{sec}]</span>
                )
              )}
              「{q.quote}」
            </div>
            <EchoQuoteRefButton
              text={buildSegmentQuoteText(q.quote, materialTitle || '来源录音', q.startSec)}
              isAcademic={isAcademic}
              compact
            />
          </li>
        )
      })}
    </ul>
  )
}

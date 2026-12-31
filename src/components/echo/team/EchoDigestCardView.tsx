import { useEffect, useMemo, useState } from 'react'
import type { EchoTopic, EchoTopicStatus } from '@shared/echo'
import type { EchoSideTabKind } from '@/lib/echo-side-tabs'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { subscribeOrganizedChanged } from '@/lib/echo-owner-facts'
import { formatCardTimestamp, getCardBrief, getCardTimeIso, getTodoDueLabel, partitionQuoteRefs, sortTopicsNeedsUserFirst, todoMatchesCard } from '@/lib/echo-digest-helpers'
import { TOPIC_STATUS_LABELS, formatTopicRange, formatTopicSec, isEchoTopicStatus } from '@/lib/echo-topic-labels'
import { STATUS_BADGE_CLASS } from './TopicCardsView'
import { EchoAvatar } from '../EchoAvatar'
import { TodoCheckbox } from './EchoTodoCheckbox'

export function EchoDigestCardView({ cardId, isAcademic, openSpecial }: {
  cardId?: string
  isAcademic: boolean
  openSpecial: (kind: EchoSideTabKind, title?: string, refId?: string, meta?: Record<string, unknown>) => void
}) {
  const cards = useEchoStore(s => s.cards) || []
  const todos = useEchoStore(s => s.todos) || []
  const materials = useEchoStore(s => s.materials)
  const toggleTodo = useEchoStore(s => s.toggleTodo)
  const agents = useEchoTeamStore(s => s.agents)
  const [initialLoaded, setInitialLoaded] = useState(false)

  useEffect(() => {
    let alive = true
    void Promise.resolve(useEchoStore.getState().refreshOrganized?.()).finally(() => { if (alive) setInitialLoaded(true) })
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsub = subscribeOrganizedChanged(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => { timer = null; void useEchoStore.getState().refreshOrganized?.() }, 200)
    })
    return () => { alive = false; unsub(); if (timer) clearTimeout(timer) }
  }, [cardId])

  const card = useMemo(() => cards.find(c => c.id === cardId), [cards, cardId])
  const titleCls = isAcademic ? 'text-parchment' : 'text-[#2d261f]'
  const bodyCls = isAcademic ? 'text-parchment/85' : 'text-[#3f3932]'
  const mutedCls = isAcademic ? 'text-parchment/55' : 'text-[#7a6f63]'
  const surfaceCls = isAcademic ? 'bg-white/[0.04] border-white/[0.08]' : 'bg-white border-black/[0.08]'

  if (!card) {
    return (
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center px-6 text-center" data-testid={!cardId || !initialLoaded ? 'echo-digest-loading' : 'echo-digest-card-missing'}>
        {!cardId || !initialLoaded ? (
          <div className={`text-[12.5px] ${mutedCls}`}>整理卡加载中…</div>
        ) : (
          <>
            <div className={`text-[14px] font-medium mb-2 ${titleCls}`}>这张整理卡不存在或已被更新</div>
            <div className={`text-[12px] leading-relaxed mb-5 ${mutedCls}`}>卡片可能已被重新整理替换，可回任务与事项查看最新列表。</div>
            <button
              type="button"
              data-testid="echo-digest-back-home"
              onClick={() => openSpecial('home')}
              className={`px-3.5 py-1.5 rounded-lg border text-[12px] cursor-pointer ${isAcademic ? 'bg-white/[0.06] border-parchment/15 text-parchment hover:bg-white/10' : 'bg-[#f3ede3] border-black/10 text-[#3f3932] hover:bg-[#ebe3d6]'}`}
            >返回任务与事项</button>
          </>
        )}
      </div>
    )
  }

  const brief = getCardBrief(card)
  const topics = sortTopicsNeedsUserFirst(card.topics)
  const { byTopicTitle, rest } = partitionQuoteRefs(card)
  const relatedTodos = todos.filter(t => todoMatchesCard(t, card))
  const openRelatedCount = relatedTodos.filter(t => !t.done).length
  const sourceMaterial = card.recordingId ? materials.find(m => m.id === card.recordingId) : undefined
  const needUserTotal = (card.topics || []).filter(t => t.status === 'needs_user').length

  const renderQuoteList = (items: { quote: string; startSec?: number }[]) => (
    <ul className="mt-1.5 mb-0 pl-0 list-none space-y-1.5">
      {items.map((q, qi) => {
        const sec = formatTopicSec(q.startSec)
        return (
          <li key={`${q.quote}-${qi}`} className={`text-[12px] leading-[1.65] break-words pl-2.5 border-l-2 ${isAcademic ? 'border-[#e07c58]/30 text-parchment/80' : 'border-[#c96445]/30 text-[#4b433a]'}`}>
            {sec && (
              sourceMaterial ? (
                <button
                  type="button"
                  onClick={() => openSpecial('material', sourceMaterial.title, sourceMaterial.id)}
                  title="打开来源录音查看逐字稿"
                  className={`mr-1.5 bg-transparent border-none p-0 cursor-pointer font-mono text-[10.5px] hover:underline ${isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}`}
                >[{sec}]</button>
              ) : (
                <span className={`mr-1.5 font-mono text-[10.5px] ${mutedCls}`}>[{sec}]</span>
              )
            )}
            「{q.quote}」
          </li>
        )
      })}
    </ul>
  )

  const renderTopic = (t: EchoTopic, idx: number) => {
    const st: EchoTopicStatus = isEchoTopicStatus(t.status) ? t.status : 'in_progress'
    const isNeedsUser = st === 'needs_user'
    const range = formatTopicRange(t.startSec, t.endSec)
    const ownerAvatar = (t.ownerAgentId && agents.find(a => a.id === t.ownerAgentId)?.avatarId)
      || (t.ownerName && agents.find(a => a.name === t.ownerName)?.avatarId)
      || undefined
    const quotes = byTopicTitle.get(t.title) || []
    return (
      <section
        key={`${t.title}-${idx}`}
        data-testid={`echo-digest-topic-${idx}`}
        data-topic-status={st}
        className={`rounded-[13px] border px-3 py-3 ${isNeedsUser
          ? (isAcademic ? 'bg-[#e07c58]/[0.09] border-[#e07c58]/35' : 'bg-[#fdf4ef] border-[#c96445]/35')
          : surfaceCls}`}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10.5px] font-medium leading-4 whitespace-nowrap ${isAcademic ? STATUS_BADGE_CLASS[st].dark : STATUS_BADGE_CLASS[st].light}`}>
            {TOPIC_STATUS_LABELS[st]}
          </span>
          <span className={`flex-1 min-w-0 text-[13px] font-semibold leading-5 break-words ${titleCls}`}>{t.title || '未命名话题'}</span>
          {range && <span className={`text-[11px] font-mono shrink-0 ${mutedCls}`}>{range}</span>}
        </div>

        {(t.ownerName || t.ownerAgentId || t.collaboratorNames?.length || t.collaboratorIds?.length) ? (
          <div className={`mt-2 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11.5px] leading-4 ${mutedCls}`}>
            {(t.ownerName || t.ownerAgentId) && (
              <span className={`inline-flex items-center gap-1.5 ${isAcademic ? 'text-parchment/80' : 'text-[#4b433a]'}`}>
                <EchoAvatar id={ownerAvatar || 'dengdeng'} size={18} animated={false} />
                <span>跟进助理：@{t.ownerName || t.ownerAgentId}</span>
              </span>
            )}
            {(t.collaboratorNames?.length || t.collaboratorIds?.length) ? (
              <span>协作：{(t.collaboratorNames?.length ? t.collaboratorNames : t.collaboratorIds || []).map(n => `@${n}`).join('、')}</span>
            ) : null}
          </div>
        ) : null}

        <div className="mt-2.5 space-y-2.5">
          {(t.conclusions || []).length > 0 && (
            <div>
              <div className={`text-[11px] font-medium ${mutedCls}`}>结论</div>
              <ul className="mt-1 mb-0 pl-4 space-y-1 list-disc">
                {(t.conclusions || []).map((c, ci) => <li key={`c-${ci}`} className={`text-[12px] leading-[1.65] pl-0.5 break-words ${bodyCls}`}>{c}</li>)}
              </ul>
            </div>
          )}
          {(t.pending || []).length > 0 && (
            <div>
              <div className={`text-[11px] font-medium ${isAcademic ? 'text-[#f2a487]' : 'text-[#a43f22]'}`}>待确认</div>
              <ul className="mt-1 mb-0 pl-4 space-y-1 list-disc">
                {(t.pending || []).map((p, pi) => <li key={`p-${pi}`} className={`text-[12px] leading-[1.65] pl-0.5 break-words ${bodyCls}`}>{p}</li>)}
              </ul>
            </div>
          )}
          {(t.todos || []).length > 0 && (
            <div>
              <div className={`text-[11px] font-medium ${mutedCls}`}>行动项</div>
              <ul className="mt-1 mb-0 pl-4 space-y-1 list-disc">
                {(t.todos || []).map((td, ti) => (
                  <li key={`t-${ti}`} className={`text-[12px] leading-[1.65] pl-0.5 break-words ${bodyCls}`}>
                    {td.text}
                    {td.due ? <span className={mutedCls}>（截止：{td.due}）</span> : null}
                    {td.owner ? <span className={mutedCls}>（@{td.owner}）</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {quotes.length > 0 && (
            <div>
              <div className={`text-[11px] font-medium ${mutedCls}`}>原话引用</div>
              {renderQuoteList(quotes)}
            </div>
          )}
        </div>
      </section>
    )
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pb-6 font-sans" data-testid="echo-digest-card-view" data-card-id={card.id}>
      <div className="flex items-center justify-between gap-2 pt-3 pb-2">
        <span className={`text-[11.5px] font-medium ${isAcademic ? 'text-[#e8a68c]' : 'text-[#9c3f1e]'}`}>{card.category === 'inspiration' ? '灵感整理卡' : '整理事件卡'}</span>
        <button
          type="button"
          data-testid="echo-digest-top-back-home"
          onClick={() => openSpecial('home')}
          className={`bg-transparent border-none p-0 cursor-pointer text-[11.5px] hover:underline ${isAcademic ? 'text-parchment/65' : 'text-[#6f6458]'}`}
        >‹ 任务与事项</button>
      </div>

      <h3 className={`m-0 text-[15px] font-semibold leading-[1.5] break-words ${titleCls}`}>{card.title || '未命名整理卡'}</h3>
      <div className={`mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] leading-4 ${mutedCls}`}>
        <span>整理于 {formatCardTimestamp(getCardTimeIso(card))}</span>
        {needUserTotal > 0 && <span className={isAcademic ? 'text-[#f2a487]' : 'text-[#b04a27]'}>{needUserTotal} 项待拍板</span>}
      </div>

      {card.recordingId && (
        <div className="mt-2.5">
          {sourceMaterial ? (
            <button
              type="button"
              data-testid="echo-digest-source-material"
              onClick={() => openSpecial('material', sourceMaterial.title, sourceMaterial.id)}
              className={`w-full flex items-center justify-between gap-2 rounded-[10px] border px-2.5 py-2 text-left cursor-pointer text-[12px] ${isAcademic ? 'bg-white/[0.04] border-white/[0.08] text-parchment/85 hover:bg-white/[0.07]' : 'bg-[#f5efe5] border-black/[0.06] text-[#3f3932] hover:bg-[#efe7d9]'}`}
            >
              <span className="min-w-0 truncate">来源录音：{sourceMaterial.title || sourceMaterial.fileName}</span>
              <span className={`shrink-0 text-[11px] ${isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}`}>查看逐字稿 ›</span>
            </button>
          ) : (
            <div className={`text-[11.5px] ${mutedCls}`}>来源录音 ID：{card.recordingId}</div>
          )}
        </div>
      )}

      {brief ? (
        <section className={`mt-3.5 rounded-[13px] border p-3 space-y-2.5 ${surfaceCls}`} data-testid="echo-digest-brief">
          {brief.oneLiner && (
            <div>
              <div className={`text-[11px] font-medium ${mutedCls}`}>一句话研判</div>
              <div className={`mt-1 text-[13px] font-medium leading-[1.65] ${titleCls}`}>{brief.oneLiner}</div>
            </div>
          )}
          {brief.keyPoints.length > 0 && (
            <div>
              <div className={`text-[11px] font-medium ${mutedCls}`}>核心要点</div>
              <ul className="mt-1 mb-0 pl-4 space-y-1 list-disc">
                {brief.keyPoints.map((k, i) => <li key={i} className={`text-[12px] leading-[1.65] pl-0.5 break-words ${bodyCls}`}>{k}</li>)}
              </ul>
            </div>
          )}
          {brief.decisionsNeeded && brief.decisionsNeeded.length > 0 && (
            <div data-testid="echo-digest-decisions" className={`rounded-[10px] px-2.5 py-2 border ${isAcademic ? 'bg-[#e07c58]/[0.13] border-[#e07c58]/30' : 'bg-[#fdf0e8] border-[#c96445]/30'}`}>
              <div className={`text-[11.5px] font-semibold ${isAcademic ? 'text-[#f2a487]' : 'text-[#a43f22]'}`}>需要你拍板（{brief.decisionsNeeded.length}）</div>
              <ul className="mt-1 mb-0 pl-4 space-y-1 list-disc">
                {brief.decisionsNeeded.map((d, i) => <li key={i} className={`text-[12px] leading-[1.6] pl-0.5 break-words ${titleCls}`}>{d}</li>)}
              </ul>
            </div>
          )}
          {brief.suggestedNextStep && (
            <div className={`text-[12px] leading-[1.6] ${bodyCls}`}>
              <span className={`font-medium ${isAcademic ? 'text-[#e8a68c]' : 'text-[#9c3f1e]'}`}>建议下一步：</span>{brief.suggestedNextStep}
            </div>
          )}
        </section>
      ) : (
        card.summary && <p className={`mt-3.5 mb-0 text-[12.5px] leading-[1.7] break-words ${bodyCls}`} data-testid="echo-digest-fallback-summary">{card.summary}</p>
      )}

      {topics.length > 0 && (
        <section className="mt-4" data-testid="echo-digest-topics">
          <div className={`flex items-center justify-between px-0.5 pb-2 text-[11.5px] font-medium ${mutedCls}`}>
            <span>话题详情</span>
            <span className="tabular-nums">{topics.length} 个话题</span>
          </div>
          <div className="space-y-2">{topics.map(renderTopic)}</div>
        </section>
      )}

      {rest.length > 0 && (
        <details open={byTopicTitle.size === 0} className={`mt-3.5 rounded-[12px] border px-3 py-2 ${surfaceCls}`} data-testid="echo-digest-more-quotes">
          <summary className={`cursor-pointer text-[12px] select-none font-medium ${isAcademic ? 'text-[#e8a68c]' : 'text-[#a84627]'}`}>逐字原话引用（{rest.length} 条）</summary>
          {renderQuoteList(rest)}
        </details>
      )}

      {relatedTodos.length > 0 && (
        <section className={`mt-4 rounded-[13px] border p-3 ${surfaceCls}`} data-testid="echo-digest-todos">
          <div className="flex items-center justify-between mb-2 text-[12px]">
            <span className={`font-semibold ${titleCls}`}>关联待办</span>
            <span className={`text-[11px] tabular-nums ${mutedCls}`}>{openRelatedCount} 项未完成</span>
          </div>
          <ul className="m-0 p-0 list-none space-y-2">
            {relatedTodos.map(t => (
              <li key={t.id}>
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <TodoCheckbox
                    checked={t.done}
                    testId={`echo-digest-todo-${t.id}`}
                    label={`勾选待办 ${t.text}`}
                    isAcademic={isAcademic}
                    onChange={() => { void toggleTodo(t.id, !t.done) }}
                  />
                  <span className="flex-1 min-w-0">
                    <span className={`block text-[12.5px] leading-[1.55] break-words ${t.done ? `line-through opacity-60 ${mutedCls}` : bodyCls}`}>{t.text}</span>
                    {(getTodoDueLabel(t) || t.source_recording_id) && (
                      <span className={`block mt-0.5 text-[11px] ${mutedCls}`}>
                        {[getTodoDueLabel(t) ? `截止：${getTodoDueLabel(t)}` : '', t.source_recording_id === card.recordingId && sourceMaterial ? `来自：${sourceMaterial.title}` : ''].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      )}

      {card.ignoredSummary && (
        <details className={`mt-3.5 rounded-[12px] px-3 py-2 ${isAcademic ? 'bg-white/[0.03]' : 'bg-black/[0.03]'}`} data-testid="echo-digest-ignored">
          <summary className={`cursor-pointer text-[11.5px] select-none ${mutedCls}`}>被过滤的日常闲聊</summary>
          <p className={`mt-1.5 mb-0.5 text-[12px] leading-[1.65] ${mutedCls}`}>{card.ignoredSummary}</p>
        </details>
      )}
    </div>
  )
}

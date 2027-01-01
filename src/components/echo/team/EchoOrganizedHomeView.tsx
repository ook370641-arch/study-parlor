import { useEffect, useState } from 'react'
import type { EchoSideTabKind } from '@/lib/echo-side-tabs'
import type { EchoTopic } from '@shared/echo'
import { useEchoStore } from '@/store/echo'
import { subscribeOrganizedChanged } from '@/lib/echo-owner-facts'
import { formatCardTimestamp, getCardTimeIso } from '@/lib/echo-digest-helpers'
import { findTopicIndexForTodo } from '@/lib/echo-asset-helpers'
import { useEchoTeamStore } from '@/store/echo-team'
import { getEchoAssetColors } from './echo-asset-theme'
import { EchoTodoRow } from './EchoTodoRow'

export function EchoOrganizedHomeView({
  isAcademic,
  onOpenCard,
  onOpenTodo,
}: {
  target?: string
  isAcademic: boolean
  openSpecial: (kind: EchoSideTabKind, title?: string, refId?: string, meta?: Record<string, unknown>) => void
  onOpenCard?: (cardId: string, focusTopicIndex?: number) => void
  onOpenTodo?: (todoId: string) => void
}) {
  const rawCards = useEchoStore(s => s.cards)
  const rawTodos = useEchoStore(s => s.todos)
  const rawMaterials = useEchoStore(s => s.materials)
  const cards = Array.isArray(rawCards) ? rawCards : []
  const todos = Array.isArray(rawTodos) ? rawTodos : []
  const materials = Array.isArray(rawMaterials) ? rawMaterials : []
  const assetModal = useEchoTeamStore(s => s.assetModal)
  const [completedOpen, setCompletedOpen] = useState(false)
  const [todosOpen, setTodosOpen] = useState(true)
  const [cardsOpen, setCardsOpen] = useState(true)
  const [allCardsShown, setAllCardsShown] = useState(false)

  useEffect(() => {
    void useEchoStore.getState().refreshOrganized?.()
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsub = subscribeOrganizedChanged(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => { timer = null; void useEchoStore.getState().refreshOrganized?.() }, 200)
    })
    return () => { unsub(); if (timer) clearTimeout(timer) }
  }, [])

  const colors = getEchoAssetColors(isAcademic)
  const sortedCards = [...cards].sort((a, b) => (Date.parse(getCardTimeIso(b)) || 0) - (Date.parse(getCardTimeIso(a)) || 0))
  const openTodos = todos.filter(t => !t.done)
  const doneTodos = todos.filter(t => t.done)
  const empty = sortedCards.length === 0 && todos.length === 0
  const doneRatio = todos.length ? Math.round((doneTodos.length / todos.length) * 100) : 0

  const openTodoDetail = (id: string) => {
    if (onOpenTodo) { onOpenTodo(id); return }
    useEchoTeamStore.getState().openAssetModal({ kind: 'todo', id })
  }
  const openCardDetail = (cardId: string, focusTopicIndex?: number) => {
    if (onOpenCard) { onOpenCard(cardId, focusTopicIndex); return }
    useEchoTeamStore.getState().openAssetModal({ kind: 'card', id: cardId, ...(focusTopicIndex !== undefined ? { focusTopicIndex } : {}) })
  }

  const renderTodo = (t: (typeof todos)[number]) => {
    const linkedCard = t ? cards.find(c => c.id === (t.card_id || (t as { cardId?: string }).cardId || '')) : undefined
    const topicIdx = linkedCard ? findTopicIndexForTodo(t, linkedCard) : undefined
    const topic: EchoTopic | undefined = linkedCard && topicIdx !== undefined ? linkedCard.topics?.[topicIdx] : undefined
    const srcMaterial = t.source_recording_id ? materials.find(m => m.id === t.source_recording_id) : undefined
    return (
      <EchoTodoRow
        key={t.id}
        todo={t}
        isAcademic={isAcademic}
        topic={topic}
        card={linkedCard}
        materialTitle={srcMaterial?.title}
        onOpen={() => openTodoDetail(t.id)}
        selected={assetModal?.kind === 'todo' && assetModal.id === t.id}
        rowTestId={`echo-home-todo-${t.id}`}
        toggleTestId={`echo-home-todo-toggle-${t.id}`}
        openTestId={`echo-home-todo-open-card-${t.id}`}
        quoteTestId={`echo-home-todo-quote-${t.id}`}
      />
    )
  }

  const visibleCards = allCardsShown ? sortedCards : sortedCards.slice(0, 6)

  return (
    <div className="flex-1 min-h-0 flex flex-col font-sans" data-testid="echo-side-session-tasks">
      <div className="flex-1 min-h-0 overflow-y-auto px-3 pt-3 pb-5 space-y-4" data-testid="echo-organized-home">
        {empty ? (
          <div className="flex flex-col items-center justify-center px-3 pt-10 pb-6 text-center" data-testid="echo-home-organized-empty">
            <div
              className={`w-[68px] h-[68px] rounded-[20px] mb-3.5 flex items-center justify-center border ${isAcademic ? 'border-[#e07c58]/15' : 'border-[#c96445]/15'}`}
              style={{
                background: isAcademic ? 'radial-gradient(circle at 50% 38%, rgba(224,124,88,0.15), rgba(224,124,88,0.03) 70%)' : 'radial-gradient(circle at 50% 38%, rgba(201,100,69,0.12), rgba(201,100,69,0.03) 70%)',
                color: isAcademic ? '#cbbba4' : '#7a6d5e',
              }}
              aria-hidden="true"
            >
              <svg width="34" height="34" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="10" y="9" width="28" height="32" rx="6" fill={isAcademic ? 'rgba(224,124,88,0.06)' : 'rgba(201,100,69,0.05)'} />
                <rect x="18" y="5.5" width="12" height="6" rx="2.5" fill={isAcademic ? '#2a2018' : '#fbf8f2'} stroke="currentColor" />
                <path d="m17 24 3.5 3.5 6.5-6.5" stroke={isAcademic ? '#e07c58' : '#c96445'} strokeWidth="2" />
                <path d="M17 34h14" strokeOpacity="0.55" />
              </svg>
            </div>
            <div className={`text-[14px] font-medium leading-normal mb-1.5 ${colors.titleCls}`}>暂无整理事件与待办</div>
            <div className={`text-[12px] leading-[1.7] max-w-[240px] ${colors.subText}`}>录音解析完成后，整理卡与待办会自动出现在这里。</div>
          </div>
        ) : (
          <>
            {todos.length > 0 && (
              <section data-testid="echo-home-todos-section">
                <button
                  type="button"
                  aria-expanded={todosOpen}
                  data-testid="echo-home-todos-group-toggle"
                  onClick={() => setTodosOpen(v => !v)}
                  className={`w-full flex items-center justify-between gap-2 bg-transparent border-none px-1 pb-2 cursor-pointer text-left ${isAcademic ? 'hover:text-[#f1e7d7]' : 'hover:text-[#2d261f]'}`}
                >
                  <span className={`flex items-center gap-1.5 text-[12.5px] font-semibold ${colors.titleCls}`}>
                    <span className={`text-[11px] font-normal transition-transform ${colors.subText} ${todosOpen ? 'rotate-90' : ''}`} aria-hidden="true">›</span>
                    待办事项 <span className={`font-normal tabular-nums ${colors.subText}`}>{openTodos.length}</span>
                  </span>
                  <span data-testid="echo-side-task-count" className={`inline-flex items-center gap-2 text-[11px] tabular-nums font-normal ${colors.subText}`}>
                    {todos.length > 0 && (
                      <span className={`w-10 h-1 rounded-sm overflow-hidden block ${isAcademic ? 'bg-[#e8d5b7]/15' : 'bg-black/10'}`} aria-hidden="true">
                        <span className="block h-full rounded-sm bg-[#d97757]" style={{ width: `${doneRatio}%` }} />
                      </span>
                    )}
                    <span>{openTodos.length} 项待办</span>
                  </span>
                </button>
                {todosOpen && (
                  <ul className={`m-0 p-0 list-none divide-y ${isAcademic ? 'divide-white/[0.05]' : 'divide-black/[0.05]'}`}>
                    {openTodos.map(renderTodo)}
                  </ul>
                )}
                {doneTodos.length > 0 && (
                  <div className={`mt-1 border-t pt-1 ${colors.dividerCls}`}>
                    <button
                      type="button"
                      data-testid="echo-home-completed-todos-toggle"
                      aria-expanded={completedOpen}
                      onClick={() => setCompletedOpen(v => !v)}
                      className={`w-full flex items-center justify-between px-2 py-1.5 bg-transparent border-none cursor-pointer text-[11.5px] ${colors.subText}`}
                    >
                      <span>已完成 ({doneTodos.length})</span>
                      <span className={`transition-transform ${completedOpen ? 'rotate-90' : ''}`} aria-hidden="true">›</span>
                    </button>
                    {completedOpen && (
                      <ul className="m-0 p-0 list-none" data-testid="echo-home-completed-todos">
                        {doneTodos.map(renderTodo)}
                      </ul>
                    )}
                  </div>
                )}
              </section>
            )}

            {sortedCards.length > 0 && (
              <section data-testid="echo-home-cards-section" className={`pt-3 border-t ${colors.dividerCls}`}>
                <button
                  type="button"
                  aria-expanded={cardsOpen}
                  data-testid="echo-home-cards-group-toggle"
                  onClick={() => setCardsOpen(v => !v)}
                  className="w-full flex items-center justify-between bg-transparent border-none px-1 pb-2 cursor-pointer text-left"
                >
                  <span className={`flex items-center gap-1.5 text-[12.5px] font-semibold ${colors.titleCls}`}>
                    <span className={`text-[11px] font-normal transition-transform ${colors.subText} ${cardsOpen ? 'rotate-90' : ''}`} aria-hidden="true">›</span>
                    事件卡 <span className={`font-normal tabular-nums ${colors.subText}`}>{sortedCards.length} 张</span>
                  </span>
                </button>
                {cardsOpen && (
                  <>
                    <ul className={`m-0 p-0 list-none divide-y ${isAcademic ? 'divide-white/[0.05]' : 'divide-black/[0.05]'}`}>
                      {visibleCards.map(card => {
                        const needsUserCount = (card.topics || []).filter(t => t.status === 'needs_user').length
                        const topicCount = card.topics?.length || 0
                        const iso = getCardTimeIso(card)
                        const d = iso ? new Date(iso) : null
                        const dateLabel = d && Number.isFinite(d.getTime()) ? `${d.getMonth() + 1}月${d.getDate()}日` : (iso ? formatCardTimestamp(iso).slice(5, 10) : '')
                        const selected = assetModal?.kind === 'card' && assetModal.id === card.id
                        return (
                          <li key={card.id} className="list-none">
                            <button
                              type="button"
                              data-testid={`echo-home-card-${card.id}`}
                              onClick={() => openCardDetail(card.id)}
                              className={`w-full text-left bg-transparent border-none px-2 py-2.5 rounded-[10px] cursor-pointer transition-colors flex items-start gap-2.5 ${selected ? colors.selectedRow : colors.hoverRow}`}
                            >
                              <span className="relative shrink-0 mt-0.5 inline-flex">
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={isAcademic ? 'text-parchment/65' : 'text-[#8a7b6b]'}>
                                  <rect x="5" y="3.5" width="14" height="17" rx="2.5" /><path d="M9 8.5h6M9 12.5h6M9 16h3.5" />
                                </svg>
                                {needsUserCount > 0 && (
                                  <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-[#e07c58]" aria-hidden="true" />
                                )}
                              </span>
                              <span className="flex-1 min-w-0 block">
                                <span title={card.title || '未命名整理卡'} className={`w-full text-[13.5px] font-semibold leading-[1.45] line-clamp-2 break-words ${colors.titleCls}`}>{card.title || '未命名整理卡'}</span>
                                {(card.brief?.oneLiner || card.summary) && (
                                  <span title={card.brief?.oneLiner || card.summary} className={`mt-0.5 w-full text-[12px] leading-[1.55] line-clamp-2 break-words ${colors.subText}`}>{card.brief?.oneLiner || card.summary}</span>
                                )}
                                <span className={`mt-1 block text-[11px] leading-4 ${colors.mutedCls}`}>
                                  {dateLabel}{dateLabel ? ' · ' : ''}{topicCount} 个话题
                                  {needsUserCount > 0 && (
                                    <span data-testid={`echo-home-card-needs-user-${card.id}`} className={`ml-1.5 ${colors.accentText}`}>· {needsUserCount} 项待拍板</span>
                                  )}
                                </span>
                              </span>
                              <span className={`shrink-0 text-[15px] leading-5 mt-1 ${colors.mutedCls}`} aria-hidden="true">›</span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                    {sortedCards.length > 6 && (
                      <div className="pt-2 flex justify-center">
                        <button
                          type="button"
                          data-testid="echo-home-cards-show-more"
                          onClick={() => setAllCardsShown(v => !v)}
                          className={`bg-transparent border-none cursor-pointer text-[11.5px] py-1 px-2 ${colors.subText} hover:underline`}
                        >{allCardsShown ? '收起 ›' : `展开其余 ${sortedCards.length - 6} 张 ›`}</button>
                      </div>
                    )}
                  </>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}

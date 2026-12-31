import { useEffect, useMemo, useState } from 'react'
import type { EchoEventCard, EchoTodo } from '@shared/echo'
import type { EchoSideTabKind } from '@/lib/echo-side-tabs'
import { useEchoStore } from '@/store/echo'
import { subscribeOrganizedChanged } from '@/lib/echo-owner-facts'
import { formatCardTimestamp, getCardOneLiner, getCardTimeIso, getTodoCardId, getTodoDueLabel, todoMatchesCard } from '@/lib/echo-digest-helpers'
import { EchoOwnerFactsSection } from './EchoOwnerFactsSection'
import { TodoCheckbox } from './EchoTodoCheckbox'

type OpenSpecial = (kind: EchoSideTabKind, title?: string, refId?: string, meta?: Record<string, unknown>) => void

const EMPTY_LIST: never[] = []

function openCardDigest(openSpecial: OpenSpecial, card: EchoEventCard) {
  openSpecial('digest', card.title || '整理卡详情', card.id)
}

export function EchoOrganizedHomeView({ isAcademic, openSpecial }: {
  target?: string
  isAcademic: boolean
  openSpecial: OpenSpecial
}) {
  const cards = useEchoStore(s => s.cards) || (EMPTY_LIST as EchoEventCard[])
  const todos = useEchoStore(s => s.todos) || (EMPTY_LIST as EchoTodo[])
  const materials = useEchoStore(s => s.materials)
  const toggleTodo = useEchoStore(s => s.toggleTodo)
  const [completedOpen, setCompletedOpen] = useState(false)

  useEffect(() => {
    void useEchoStore.getState().refreshOrganized?.()
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsub = subscribeOrganizedChanged(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => { timer = null; void useEchoStore.getState().refreshOrganized?.() }, 200)
    })
    return () => { unsub(); if (timer) clearTimeout(timer) }
  }, [])

  const sortedCards = useMemo(
    () => [...cards].sort((a, b) => (Date.parse(getCardTimeIso(b)) || 0) - (Date.parse(getCardTimeIso(a)) || 0)),
    [cards],
  )
  const openTodos = useMemo(() => todos.filter(t => !t.done), [todos])
  const doneTodos = useMemo(() => todos.filter(t => t.done), [todos])
  const empty = sortedCards.length === 0 && todos.length === 0
  const doneRatio = todos.length ? Math.round((doneTodos.length / todos.length) * 100) : 0

  const titleCls = isAcademic ? 'text-[#f1e7d7]' : 'text-[#2d261f]'
  const subText = isAcademic ? 'text-[#9c8c77]' : 'text-[#857768]'
  const trackBg = isAcademic ? 'bg-[#fff5e6]/[0.05]' : 'bg-[#2a1f1a]/[0.045]'
  const cardSurface = isAcademic ? 'bg-[#271e17] border-parchment/[0.08] hover:bg-[#2e241b]' : 'bg-white border-black/[0.08] hover:bg-[#faf6ef]'
  const pillNeutral = isAcademic ? 'bg-white/[0.06] text-parchment/75' : 'bg-black/[0.045] text-[#6f6458]'
  const pillAccent = isAcademic ? 'bg-[#e07c58]/[0.18] text-[#f2a487]' : 'bg-[#c96445]/[0.12] text-[#b04a27]'

  const renderTodo = (t: EchoTodo) => {
    const due = getTodoDueLabel(t)
    const srcTitle = t.source_recording_id ? materials.find(m => m.id === t.source_recording_id)?.title : ''
    const linkedCardId = getTodoCardId(t)
    const linkedCard = linkedCardId ? cards.find(c => c.id === linkedCardId) : undefined
    return (
      <li key={t.id} data-testid={`echo-home-todo-${t.id}`} className={`flex items-start gap-2.5 px-2.5 py-2 rounded-[10px] ${isAcademic ? 'hover:bg-white/[0.04]' : 'hover:bg-black/[0.03]'}`}>
        <TodoCheckbox
          checked={t.done}
          testId={`echo-home-todo-toggle-${t.id}`}
          label={`勾选待办 ${t.text}`}
          isAcademic={isAcademic}
          onChange={() => { void toggleTodo(t.id, !t.done) }}
        />
        <div className="flex-1 min-w-0">
          {linkedCardId ? (
            <button
              type="button"
              data-testid={`echo-home-todo-open-card-${t.id}`}
              onClick={() => openSpecial('digest', linkedCard?.title || '整理卡详情', linkedCardId)}
              title="查看关联整理卡"
              className={`bg-transparent border-none p-0 text-left cursor-pointer text-[12.5px] leading-[1.55] break-words hover:underline ${t.done ? `line-through ${subText}` : titleCls}`}
            >{t.text}</button>
          ) : (
            <div className={`text-[12.5px] leading-[1.55] break-words ${t.done ? `line-through ${subText}` : titleCls}`}>{t.text}</div>
          )}
          {(due || srcTitle) && (
            <div className={`mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] ${subText}`}>
              {due && <span>截止：{due}</span>}
              {srcTitle && t.source_recording_id && (
                <button
                  type="button"
                  data-testid={`echo-home-todo-source-${t.id}`}
                  onClick={() => openSpecial('material', srcTitle, t.source_recording_id)}
                  className={`bg-transparent border-none p-0 text-[11px] cursor-pointer truncate max-w-full text-left hover:underline ${subText}`}
                >来源：{srcTitle}</button>
              )}
            </div>
          )}
        </div>
      </li>
    )
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col" data-testid="echo-side-session-tasks">
      <div className="h-[54px] shrink-0 flex items-center justify-between px-[18px] gap-2.5">
        <div className="min-w-0 flex items-center gap-2">
          <span className={`text-[15px] font-semibold shrink-0 ${titleCls}`}>任务与事项</span>
          <span className={`text-[11.5px] px-2 py-0.5 rounded-md whitespace-nowrap ${trackBg} ${subText}`}>事件与待办</span>
        </div>
        <span data-testid="echo-side-task-count" className={`inline-flex items-center gap-[7px] text-[12px] shrink-0 px-2.5 py-1 rounded-full font-normal tabular-nums ${trackBg} ${isAcademic ? 'text-[#cbbba4]' : 'text-[#5d5145]'}`}>
          {todos.length > 0 && (
            <span className={`w-8 h-1 rounded-sm overflow-hidden block ${isAcademic ? 'bg-[#e8d5b7]/15' : 'bg-black/10'}`} aria-hidden="true">
              <span className="block h-full rounded-sm bg-[#8ec29c]" style={{ width: `${doneRatio}%` }} />
            </span>
          )}
          <span>{openTodos.length} 项待办</span>
        </span>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pb-5 space-y-5" data-testid="echo-organized-home">
        {empty ? (
          <div className="flex flex-col items-center justify-center px-3 pt-10 pb-6 text-center" data-testid="echo-home-organized-empty">
            <div
              className={`w-[76px] h-[76px] rounded-[22px] mb-4 flex items-center justify-center border ${isAcademic ? 'border-[#e07c58]/15' : 'border-[#c96445]/15'}`}
              style={{
                background: isAcademic ? 'radial-gradient(circle at 50% 38%, rgba(224,124,88,0.15), rgba(224,124,88,0.03) 70%)' : 'radial-gradient(circle at 50% 38%, rgba(201,100,69,0.12), rgba(201,100,69,0.03) 70%)',
                color: isAcademic ? '#cbbba4' : '#7a6d5e',
              }}
              aria-hidden="true"
            >
              <svg width="38" height="38" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="10" y="9" width="28" height="32" rx="6" fill={isAcademic ? 'rgba(224,124,88,0.06)' : 'rgba(201,100,69,0.05)'} />
                <rect x="18" y="5.5" width="12" height="6" rx="2.5" fill={isAcademic ? '#2a2018' : '#fbf8f2'} stroke="currentColor" />
                <path d="m17 24 3.5 3.5 6.5-6.5" stroke={isAcademic ? '#e07c58' : '#c96445'} strokeWidth="2" />
                <path d="M17 34h14" strokeOpacity="0.55" />
              </svg>
            </div>
            <div className={`text-[14.5px] font-medium leading-normal mb-2 ${titleCls}`}>暂无整理事件与待办</div>
            <div className={`text-[12.5px] leading-[1.7] max-w-[250px] ${subText}`}>录音解析完成后，整理卡与待办会自动出现在这里。</div>
            <div className="flex flex-wrap items-center justify-center gap-2 mt-5">
              <button type="button" data-testid="echo-side-empty-open-events" onClick={() => openSpecial('events')} className={`h-8 px-3 rounded-lg border text-[12px] cursor-pointer ${isAcademic ? 'bg-white/[0.05] border-parchment/10 text-[#cbbba4] hover:bg-white/10' : 'bg-black/[0.04] border-black/10 text-[#5d5145] hover:bg-black/[0.07]'}`}>录音与事件</button>
              <button type="button" data-testid="echo-side-empty-open-workspace" onClick={() => openSpecial('workspace')} className={`h-8 px-3 rounded-lg border text-[12px] cursor-pointer ${isAcademic ? 'bg-white/[0.05] border-parchment/10 text-[#cbbba4] hover:bg-white/10' : 'bg-black/[0.04] border-black/10 text-[#5d5145] hover:bg-black/[0.07]'}`}>工作区</button>
            </div>
          </div>
        ) : (
          <>
            {sortedCards.length > 0 && (
              <section data-testid="echo-home-cards-section">
                <div className="flex items-center justify-between px-1 pb-2.5 text-[11.5px] font-medium tracking-[0.03em]">
                  <span className={subText}>整理事件卡</span>
                  <span className={`tabular-nums font-normal ${subText}`}>{sortedCards.length} 张</span>
                </div>
                <div className="space-y-2">
                  {sortedCards.map(card => {
                    const needsUserCount = (card.topics || []).filter(t => t.status === 'needs_user').length
                    const topicCount = card.topics?.length || 0
                    const relatedTodos = todos.filter(t => todoMatchesCard(t, card))
                    const todoCount = relatedTodos.length || card.todos?.length || 0
                    const recTitle = card.recordingId ? materials.find(m => m.id === card.recordingId)?.title || '' : ''
                    return (
                      <button
                        key={card.id}
                        type="button"
                        data-testid={`echo-home-card-${card.id}`}
                        onClick={() => openCardDigest(openSpecial, card)}
                        className={`w-full text-left rounded-[13px] border px-3 py-2.5 cursor-pointer transition-colors ${cardSurface}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className={`flex-1 min-w-0 text-[13.5px] font-semibold leading-[1.45] break-words ${titleCls}`}>{card.title || '未命名整理卡'}</span>
                          <span className={`shrink-0 text-[15px] leading-[20px] ${subText}`} aria-hidden="true">›</span>
                        </div>
                        {getCardOneLiner(card) && (
                          <div className={`mt-1 text-[12px] leading-[1.6] line-clamp-2 break-words ${isAcademic ? 'text-parchment/70' : 'text-[#6f6458]'}`}>{getCardOneLiner(card)}</div>
                        )}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10.5px] leading-none">
                          {needsUserCount > 0 && (
                            <span data-testid={`echo-home-card-needs-user-${card.id}`} className={`px-2 py-1 rounded-md font-medium ${pillAccent}`}>{needsUserCount} 项待拍板</span>
                          )}
                          {topicCount > 0 && <span className={`px-2 py-1 rounded-md tabular-nums ${pillNeutral}`}>{topicCount} 话题</span>}
                          {todoCount > 0 && <span className={`px-2 py-1 rounded-md tabular-nums ${pillNeutral}`}>{todoCount} 待办</span>}
                          {card.category === 'inspiration' && <span className={`px-1.5 py-1 rounded-md ${pillNeutral}`}>灵感</span>}
                          {(recTitle || getCardTimeIso(card)) && (
                            <span className={`ml-auto flex items-center justify-end gap-1.5 min-w-0 text-[10.5px] ${subText}`}>
                              {recTitle && <span className="truncate max-w-[120px]" title={recTitle}>{recTitle}</span>}
                              {getCardTimeIso(card) && <span className="shrink-0 tabular-nums">{formatCardTimestamp(getCardTimeIso(card)).slice(5)}</span>}
                            </span>
                          )}
                        </div>
                      </button>
                    )
                  })}
                </div>
              </section>
            )}

            {todos.length > 0 && (
              <section data-testid="echo-home-todos-section">
                <div className="flex items-center justify-between px-1 pb-2 text-[11.5px] font-medium tracking-[0.03em]">
                  <span className={subText}>待办事项</span>
                  <span className={`tabular-nums font-normal ${subText}`}>{openTodos.length} 项未完成</span>
                </div>
                <ul className={`m-0 p-0 list-none rounded-[13px] border divide-y ${isAcademic ? 'bg-white/[0.025] border-parchment/[0.07] divide-white/[0.05]' : 'bg-white/70 border-black/[0.06] divide-black/[0.05]'}`}>
                  {openTodos.map(renderTodo)}
                </ul>
                {doneTodos.length > 0 && (
                  <div className="mt-1.5">
                    <button
                      type="button"
                      data-testid="echo-home-completed-todos-toggle"
                      aria-expanded={completedOpen}
                      onClick={() => setCompletedOpen(v => !v)}
                      className={`w-full flex items-center justify-between px-2 py-1.5 bg-transparent border-none cursor-pointer text-[11.5px] ${subText}`}
                    >
                      <span>已完成 ({doneTodos.length})</span>
                      <span className={`transition-transform ${completedOpen ? 'rotate-90' : ''}`} aria-hidden="true">›</span>
                    </button>
                    {completedOpen && (
                      <ul className={`m-0 p-0 list-none rounded-[12px] ${trackBg}`} data-testid="echo-home-completed-todos">
                        {doneTodos.map(renderTodo)}
                      </ul>
                    )}
                  </div>
                )}
              </section>
            )}
          </>
        )}

        <EchoOwnerFactsSection isAcademic={isAcademic} />
      </div>
    </div>
  )
}

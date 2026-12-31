import { useCallback, useEffect, useMemo, useState } from 'react'
import type { EchoEventCard, EchoTodo, EchoTopic, EchoTopicStatus } from '@shared/echo'
import { ipc } from '@/lib/ipc'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { TOPIC_STATUS_LABELS, formatTopicRange, formatTopicSec, isEchoTopicStatus } from '@/lib/echo-topic-labels'
import { EchoAvatar } from '../EchoAvatar'

export const STATUS_BADGE_CLASS: Record<EchoTopicStatus, { dark: string; light: string }> = {
  needs_user: { dark: 'bg-[rgba(217,119,87,0.2)] text-[#f2a487]', light: 'bg-[rgba(180,78,45,0.11)] text-[#a43f22]' },
  in_progress: { dark: 'bg-[rgba(217,169,65,0.16)] text-[#e3be6b]', light: 'bg-[rgba(181,131,28,0.12)] text-[#8a5f0b]' },
  done: { dark: 'bg-[rgba(126,182,140,0.15)] text-[#9ad1a7]', light: 'bg-[rgba(63,125,82,0.11)] text-[#356346]' },
  daily_echo: { dark: 'bg-[rgba(165,146,220,0.16)] text-[#c2b4ee]', light: 'bg-[rgba(110,89,175,0.11)] text-[#5d4aa0]' },
}

export function MaterialTopicSection({ materialId, isAcademic }: { materialId: string; isAcademic: boolean }) {
  const [cards, setCards] = useState<EchoEventCard[]>([])
  const [todos, setTodos] = useState<EchoTodo[]>([])
  const [tick, setTick] = useState(0)
  const roomItems = useEchoTeamStore(s => s.roomItems)
  const agents = useEchoTeamStore(s => s.agents)
  const material = useEchoStore(s => s.materials.find(m => m.id === materialId))

  const lastRoom = roomItems.length ? roomItems[roomItems.length - 1] : undefined
  const roomKey = lastRoom ? `${lastRoom.id}:${lastRoom.status || ''}:${lastRoom.eventStatus || ''}` : ''
  const matKey = material ? `${material.status}:${material.agentEventStatus || ''}` : ''

  const load = useCallback(async () => {
    try {
      const [allCards, allTodos] = await Promise.all([
        Promise.resolve(typeof ipc.echoListCards === 'function' ? ipc.echoListCards() : []).catch(() => []),
        Promise.resolve(typeof ipc.echoListTodos === 'function' ? ipc.echoListTodos() : []).catch(() => []),
      ])
      setCards((allCards || []).filter(c => c && c.recordingId === materialId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)))
      setTodos((allTodos || []).filter(t => t && t.source_recording_id === materialId))
    } catch {
      setCards([])
      setTodos([])
    }
  }, [materialId])

  useEffect(() => {
    void load()
  }, [load, roomKey, matKey, tick])

  const topicCount = useMemo(() => cards.reduce((n, c) => n + (c.topics?.length || 0), 0), [cards])
  const empty = cards.length === 0 && todos.length === 0

  const onToggleTodo = async (t: EchoTodo) => {
    if (typeof ipc.echoToggleTodo !== 'function') return
    const prev = todos
    setTodos(prev.map(x => x.id === t.id ? { ...x, done: !t.done } : x))
    try {
      await ipc.echoToggleTodo(t.id, !t.done)
      if (typeof ipc.echoListTodos === 'function') {
        const fresh = await Promise.resolve(ipc.echoListTodos()).catch(() => null)
        if (fresh) setTodos(fresh.filter(x => x && x.source_recording_id === materialId))
      }
    } catch {
      setTodos(prev)
    }
  }

  const mutedCls = isAcademic ? 'text-parchment/60' : 'text-[#6f6a62]'
  const bodyTextCls = isAcademic ? 'text-parchment/85' : 'text-[#3f3932]'

  const renderTopic = (t: EchoTopic, i: number) => {
    const st: EchoTopicStatus = isEchoTopicStatus(t.status) ? t.status : 'in_progress'
    const range = formatTopicRange(t.startSec, t.endSec)
    const ownerAvatar = (t.ownerAgentId && agents.find(a => a.id === t.ownerAgentId)?.avatarId) || (t.ownerName && agents.find(a => a.name === t.ownerName)?.avatarId) || undefined
    return (
      <div key={`${t.title}-${i}`} className={`py-2.5 first:pt-1 last:pb-1 ${i > 0 ? (isAcademic ? 'border-t border-white/[0.06]' : 'border-t border-black/[0.06]') : ''}`}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10.5px] font-medium leading-4 whitespace-nowrap ${isAcademic ? STATUS_BADGE_CLASS[st].dark : STATUS_BADGE_CLASS[st].light}`}>
            {TOPIC_STATUS_LABELS[st]}
          </span>
          <span className={`text-[12.5px] font-semibold leading-5 ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>{t.title || '未命名话题'}</span>
          {range && <span className={`text-[11px] leading-4 font-mono ${mutedCls}`}>{range}</span>}
        </div>

        {(t.ownerName || t.ownerAgentId || t.collaboratorNames?.length || t.collaboratorIds?.length) && (
          <div className={`mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] leading-4 ${mutedCls}`}>
            {(t.ownerName || t.ownerAgentId) && (
              <span className={`inline-flex items-center gap-1 ${isAcademic ? 'text-parchment/80' : 'text-[#4b433a]'}`}>
                <EchoAvatar id={ownerAvatar || 'dengdeng'} size={18} animated={false} />
                <span>跟进助理：@{t.ownerName || t.ownerAgentId}</span>
              </span>
            )}
            {(t.collaboratorNames?.length || t.collaboratorIds?.length) ? (
              <span>协作：{(t.collaboratorNames?.length ? t.collaboratorNames : t.collaboratorIds || []).map(n => `@${n}`).join('、')}</span>
            ) : null}
          </div>
        )}

        <div className="mt-2 space-y-2">
          {(t.conclusions || []).length > 0 && (
            <div>
              <div className={`text-[11px] font-medium ${mutedCls}`}>结论</div>
              <ul className="mt-0.5 mb-0 pl-4 space-y-0.5 list-disc">
                {(t.conclusions || []).map((c, ci) => (
                  <li key={`c-${ci}`} className={`text-[12px] leading-relaxed pl-0.5 ${bodyTextCls}`}>{c}</li>
                ))}
              </ul>
            </div>
          )}
          {(t.pending || []).length > 0 && (
            <div>
              <div className={`text-[11px] font-medium ${isAcademic ? 'text-[#f2a487]' : 'text-[#a43f22]'}`}>待确认</div>
              <ul className="mt-0.5 mb-0 pl-4 space-y-0.5 list-disc">
                {(t.pending || []).map((p, pi) => (
                  <li key={`p-${pi}`} className={`text-[12px] leading-relaxed pl-0.5 ${bodyTextCls}`}>{p}</li>
                ))}
              </ul>
            </div>
          )}
          {(t.todos || []).length > 0 && (
            <div>
              <div className={`text-[11px] font-medium ${mutedCls}`}>行动项</div>
              <ul className="mt-0.5 mb-0 pl-4 space-y-0.5 list-disc">
                {(t.todos || []).map((td, ti) => (
                  <li key={`t-${ti}`} className={`text-[12px] leading-relaxed pl-0.5 ${bodyTextCls}`}>
                    {td.text}{td.due ? <span className={mutedCls}>（截止：{td.due}）</span> : null}{td.owner ? <span className={mutedCls}>（@{td.owner}）</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div data-testid="echo-material-topic-section" className={`px-3.5 pt-3 pb-4 font-sans ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <h4 className={`text-[13px] font-semibold m-0 ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>话题整理与分流</h4>
          {topicCount > 0 && <span className={`text-[11px] ${mutedCls}`}>{topicCount} 个话题</span>}
        </div>
        <button
          type="button"
          data-testid="echo-topic-section-refresh"
          onClick={() => setTick(t => t + 1)}
          className={`text-[11.5px] bg-transparent border-none cursor-pointer px-1.5 py-0.5 rounded hover:underline ${isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}`}
        >刷新</button>
      </div>

      {empty && (
        <div className={`text-[12px] leading-relaxed py-2 ${mutedCls}`}>主助理整理后的话题卡与待办会显示在这里</div>
      )}

      <div className="space-y-2.5">
        {cards.map(card => (
          <section
            key={card.id}
            data-testid={`echo-material-card-${card.id}`}
            className={`rounded-xl px-3 py-2.5 border ${isAcademic ? 'bg-white/[0.04] border-white/[0.08]' : 'bg-white border-[rgba(74,52,32,0.09)] shadow-[0_2px_8px_rgba(64,45,25,0.03)]'}`}
          >
            <div className="flex items-start justify-between gap-2 mb-1.5">
              <span className={`flex-1 min-w-0 text-[12.5px] font-semibold leading-5 break-words ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>{card.title}</span>
              <span className={`text-[10.5px] shrink-0 leading-5 ${mutedCls}`}>{(card.createdAt || '').slice(0, 16).replace('T', ' ')}</span>
            </div>

            {(card.topics || []).map(renderTopic)}
            {!(card.topics || []).length && card.summary && (
              <p className={`text-[12px] leading-relaxed m-0 py-1 ${bodyTextCls}`}>{card.summary}</p>
            )}

            {(card.quoteRefs || []).length > 0 && (
              <details className={`mt-2 rounded-lg px-2 py-1.5 ${isAcademic ? 'bg-white/[0.03]' : 'bg-[#faf7f2]'}`}>
                <summary className={`cursor-pointer text-[11.5px] select-none ${isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}`}>逐字原话引用（{card.quoteRefs!.length} 条）</summary>
                <ul className="mt-1.5 mb-0.5 pl-3 space-y-1.5 list-none">
                  {card.quoteRefs!.map((q, qi) => (
                    <li key={qi} className={`text-[11.5px] leading-relaxed ${bodyTextCls}`}>
                      {formatTopicSec(q.startSec) && <span className={`mr-1.5 font-mono text-[10.5px] ${mutedCls}`}>[{formatTopicSec(q.startSec)}]</span>}
                      「{q.quote}」
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {card.ignoredSummary && (
              <div className={`mt-2 text-[11px] leading-4 ${isAcademic ? 'text-parchment/50' : 'text-[#8a8178]'}`}>过滤掉的闲聊：{card.ignoredSummary}</div>
            )}
          </section>
        ))}
      </div>

      {todos.length > 0 && (
        <div className={`mt-3 rounded-xl px-3 py-2.5 border ${isAcademic ? 'bg-white/[0.04] border-white/[0.08]' : 'bg-white border-[rgba(74,52,32,0.09)]'}`}>
          <div className={`text-[12px] font-semibold mb-1.5 ${isAcademic ? 'text-parchment/90' : 'text-[#3f3932]'}`}>跟进待办（{todos.filter(t => !t.done).length} 项未完成）</div>
          <ul className="list-none p-0 m-0 space-y-1.5">
            {todos.map(t => (
              <li key={t.id}>
                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    data-testid={`echo-material-todo-${t.id}`}
                    checked={t.done}
                    onChange={() => { void onToggleTodo(t) }}
                    className="mt-0.5 shrink-0 accent-[#d97757]"
                  />
                  <span className={`text-[12px] leading-relaxed ${t.done ? `line-through opacity-55 ${mutedCls}` : bodyTextCls}`}>{t.text}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

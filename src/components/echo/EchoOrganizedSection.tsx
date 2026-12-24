import { useState } from 'react'
import { useEchoStore } from '@/store/echo'
import { useStore } from '@/store'
import type { EchoEventCard } from '@shared/echo'

const fmtClock = (sec?: number) => {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) return ''
  const s = Math.max(0, Math.round(sec))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

function CardDetail({ card }: { card: EchoEventCard }) {
  return (
    <div className="mt-2 space-y-3 text-xs leading-relaxed text-[#5f5952]" data-testid={`echo-card-detail-${card.id}`}>
      {card.topics && card.topics.length > 0 && (
        <div className="space-y-2.5">
          {card.topics.map((t, i) => (
            <div key={`${card.id}-topic-${i}`}>
              <div className="font-medium text-[#262421] mb-1">{t.title}</div>
              {t.conclusions && t.conclusions.length > 0 && (
                <ul className="m-0 pl-4 space-y-0.5">
                  {t.conclusions.map((x, j) => <li key={`c-${j}`}>已定结论：{x}</li>)}
                </ul>
              )}
              {t.pending && t.pending.length > 0 && (
                <ul className="m-0 pl-4 space-y-0.5 text-[#8b6a3d]">
                  {t.pending.map((x, j) => <li key={`p-${j}`}>待确认：{x}</li>)}
                </ul>
              )}
              {t.insights && t.insights.length > 0 && (
                <ul className="m-0 pl-4 space-y-0.5 text-[#6f6a62]">
                  {t.insights.map((x, j) => <li key={`i-${j}`}>关联灵感：{x}</li>)}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
      {card.todos && card.todos.length > 0 && (
        <div>
          <div className="font-medium text-[#262421] mb-1">卡片内记录的行动项</div>
          <ul className="m-0 pl-4 space-y-0.5">
            {card.todos.map((x, i) => <li key={`ct-${i}`}>{x.text}{x.owner ? `（负责人：${x.owner}）` : ''}{x.due ? `（截止：${x.due}）` : ''}</li>)}
          </ul>
        </div>
      )}
      {card.quoteRefs && card.quoteRefs.length > 0 && (
        <div>
          <div className="font-medium text-[#262421] mb-1">原话引用</div>
          <div className="space-y-1.5">
            {card.quoteRefs.map((q, i) => (
              <div key={`q-${i}`} className="flex items-start justify-between gap-3">
                <blockquote className="m-0 pl-3 border-l-2 border-black/10 text-[#4b4741] flex-1">
                  “{q.quote}”{typeof q.startSec === 'number' ? <span className="text-[11px] text-[#8b857c] ml-2">{fmtClock(q.startSec)}</span> : null}
                </blockquote>
                {card.recordingId && (
                  <button
                    type="button"
                    data-testid={`echo-quote-context-${card.id}-${i}`}
                    onClick={() => void useEchoStore.getState().openTranscriptSource(card.recordingId!, q.startSec)}
                    className="shrink-0 text-[11px] text-[#b44e2d] hover:underline bg-transparent border-none cursor-pointer p-0"
                  >查看上下文 ↗</button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {card.ignoredSummary && (
        <div className="text-[#8b857c]">忽略说明：{card.ignoredSummary}</div>
      )}
      {card.draftMarkdown && (
        <div className="whitespace-pre-wrap rounded-lg bg-[#f3f0ea] p-3 text-[#4b4741]">{card.draftMarkdown}</div>
      )}
    </div>
  )
}

export function EchoOrganizedSection() {
  const cards = useEchoStore(s => s.cards)
  const todos = useEchoStore(s => s.todos)
  const materials = useEchoStore(s => s.materials)
  const toggleTodo = useEchoStore(s => s.toggleTodo)
  const openMaterialChat = useEchoStore(s => s.openMaterialChat)
  const refreshOrganized = useEchoStore(s => s.refreshOrganized)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const [openCardId, setOpenCardId] = useState<string | null>(null)

  const matTitle = (id?: string) => (id ? materials.find(m => m.id === id)?.title || '' : '')
  const pendingCount = todos.filter(t => !t.done).length

  return (
    <section className="mt-8" data-testid="echo-organized-section">
      <div className="flex items-center justify-between px-1 mb-3">
        <div className={`text-xs font-medium ${isAcademic ? 'text-parchment/90' : 'text-[#6f6a62]'}`}>整理产出（卡片与待办）</div>
        <button type="button" data-testid="echo-organized-refresh" onClick={() => void refreshOrganized()} className={`text-xs bg-transparent border-none cursor-pointer ${isAcademic ? 'text-parchment/80 hover:text-parchment' : 'text-[#8b857c] hover:text-[#262421]'}`}>刷新</button>
      </div>

      {cards.length === 0 && todos.length === 0 ? (
        <div className={`px-1 py-3 text-xs leading-relaxed ${isAcademic ? 'text-parchment/70' : 'text-[#8b857c]'}`} data-testid="echo-organized-empty">
          还没有整理产出。在素材行点「整理成卡」，或在对话里让 Echo 整理录音，生成的待办与事件卡会出现在这里。
        </div>
      ) : (
        <>
          {todos.length > 0 && (
            <div className="mb-6" data-testid="echo-todos-group">
              <div className={`mb-2 px-1 text-xs font-medium ${isAcademic ? 'text-parchment/85' : 'text-[#6f6a62]'}`}>录音待办（剩余 {pendingCount} 条）</div>
              <div className="rounded-xl bg-[#faf8f4] border border-black/5 px-4 shadow-sm">
                {todos.map(t => {
                  const src = matTitle(t.source_recording_id)
                  return (
                    <div key={t.id} className="flex items-start gap-3 py-3 border-b border-black/5 last:border-b-0" data-testid={`echo-todo-row-${t.id}`}>
                      <input
                        type="checkbox"
                        checked={t.done}
                        data-testid={`echo-todo-toggle-${t.id}`}
                        onChange={e => void toggleTodo(t.id, e.target.checked)}
                        className="mt-1 accent-[#c96445] cursor-pointer"
                        aria-label={`勾选待办 ${t.text}`}
                      />
                      <div className="flex-1 min-w-0">
                        <div className={`text-[13px] leading-relaxed ${t.done ? 'line-through text-[#9a948b]' : 'text-[#262421]'}`} data-testid={`echo-todo-text-${t.id}`}>{t.text}</div>
                        {(src || t.remind_at) && (
                          <div className="flex items-center gap-3 mt-1 text-[11px] text-[#8b857c]">
                            {src && t.source_recording_id && (
                              <button type="button" data-testid={`echo-todo-source-${t.id}`} onClick={() => void openMaterialChat(t.source_recording_id!)} className="bg-transparent border-none p-0 text-[#8b857c] hover:text-[#c96445] cursor-pointer truncate">
                                来源：{src}
                              </button>
                            )}
                            {t.remind_at && <span>提醒：{t.remind_at}</span>}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {cards.length > 0 && (
            <div data-testid="echo-cards-group">
              <div className={`mb-2 px-1 text-xs font-medium ${isAcademic ? 'text-parchment/85' : 'text-[#6f6a62]'}`}>事件与灵感卡片（{cards.length}）</div>
              <div className="rounded-xl bg-[#faf8f4] border border-black/5 px-4 shadow-sm">
                {cards.map(c => {
                  const open = openCardId === c.id
                  const src = matTitle(c.recordingId)
                  return (
                    <div key={c.id} className="py-3 border-b border-black/5 last:border-b-0" data-testid={`echo-card-row-${c.id}`}>
                      <button
                        type="button"
                        data-testid={`echo-card-open-${c.id}`}
                        onClick={() => setOpenCardId(open ? null : c.id)}
                        className="w-full text-left bg-transparent border-none p-0 cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[13px] font-medium text-[#262421]">
                            <span className="text-[11px] font-normal text-[#8b857c] mr-2">{c.category === 'event' ? '事件卡' : '灵感卡'}</span>
                            {c.title}
                          </span>
                          <span className="text-xs text-[#9a948b] shrink-0">{open ? '▾' : '›'}</span>
                        </div>
                        {c.summary && <div className="text-xs text-[#6f6a62] mt-1 leading-relaxed">{c.summary}</div>}
                      </button>
                      {open && (
                        <>
                          <CardDetail card={c} />
                          {src && c.recordingId && (
                            <button type="button" data-testid={`echo-card-source-${c.id}`} onClick={() => void openMaterialChat(c.recordingId!)} className="mt-2 text-[11px] text-[#c96445] hover:underline bg-transparent border-none p-0 cursor-pointer">
                              去来源录音聊聊：{src} →
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}

import { useCallback, useEffect, useState } from 'react'
import type { EchoOwnerFact } from '@/lib/echo-owner-facts'
import { deleteOwnerFact, listOwnerFacts, setOwnerFactStatus, subscribeOrganizedChanged } from '@/lib/echo-owner-facts'
import { formatTopicSec } from '@/lib/echo-topic-labels'
import { useEchoStore } from '@/store/echo'
import {getEchoAssetColors, asArray } from './echo-asset-theme'

const CATEGORY_LABELS: Record<string, string> = {
  identity: '身份',
  preference: '偏好',
  role: '角色职责',
  relationship: '人物关系',
  goal: '目标',
  habit: '习惯',
}

export const OWNER_FACTS_CHANGED_EVENT = 'studyparlor:echo-owner-facts-changed'

export function EchoAboutMeView({ isAcademic }: { isAcademic: boolean }) {
  const [facts, setFacts] = useState<EchoOwnerFact[]>([])
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set())
  const [confirmedOpen, setConfirmedOpen] = useState(false)
  const [pendingOpen, setPendingOpen] = useState(true)
  const materials = asArray(useEchoStore(s => s.materials))
  const colors = getEchoAssetColors(isAcademic)

  const reload = useCallback(async () => {
    const list = await listOwnerFacts()
    setFacts(list)
  }, [])

  useEffect(() => {
    let alive = true
    void listOwnerFacts().then(list => { if (alive) setFacts(list) })
    const unsub = subscribeOrganizedChanged(() => {
      void listOwnerFacts().then(list => { if (alive) setFacts(list) })
    })
    return () => { alive = false; unsub() }
  }, [])

  const runFactAction = async (id: string, fn: () => Promise<EchoOwnerFact[]>) => {
    if (busyIds.has(id)) return
    setBusyIds(prev => new Set(prev).add(id))
    try {
      await fn()
      await reload()
      try { window.dispatchEvent(new CustomEvent(OWNER_FACTS_CHANGED_EVENT)) } catch { /* ignore */ }
    } finally {
      setBusyIds(prev => { const next = new Set(prev); next.delete(id); return next })
    }
  }

  const pending = facts.filter(f => f.status === 'pending')
  const confirmed = facts.filter(f => f.status === 'confirmed')

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pt-3 pb-6 font-sans" data-testid="echo-about-me-view">
      <p className={`m-0 text-[12px] leading-[1.65] ${colors.subText}`}>
        从录音中整理出的关于你的长期事实。确认后助理会在后续对话中记住并参考。
      </p>

      {pending.length === 0 && confirmed.length === 0 && (
        <div className="py-10 text-center" data-testid="echo-about-me-empty">
          <div className={`text-[13px] font-medium ${colors.titleCls}`}>暂无待确认的事实</div>
          <div className={`mt-1.5 text-[11.5px] leading-relaxed ${colors.subText}`}>录音整理出稳定的偏好、目标或习惯后，会先在这里等你确认。</div>
        </div>
      )}

      {pending.length > 0 && (
        <section className="mt-4" data-testid="echo-owner-facts-pending">
          <button
            type="button"
            aria-expanded={pendingOpen}
            onClick={() => setPendingOpen(v => !v)}
            className={`w-full flex items-center justify-between bg-transparent border-none p-0 pb-2 cursor-pointer text-left text-[12.5px] font-semibold ${colors.titleCls}`}
          >
            <span>待你确认 <span data-testid="echo-owner-facts-pending-count" className={`ml-1 font-normal tabular-nums ${colors.subText}`}>({pending.length})</span></span>
            <span className={`text-[11px] font-normal transition-transform ${colors.subText} ${pendingOpen ? 'rotate-90' : ''}`} aria-hidden="true">›</span>
          </button>
          {pendingOpen && (
            <div className="space-y-2">
              {pending.map(f => {
                const recTitle = f.evidence?.recordingId ? materials.find(m => m.id === f.evidence.recordingId)?.title : ''
                const timeStr = formatTopicSec(f.evidence?.startSec)
                const sourceLine = [recTitle || '', timeStr].filter(Boolean).join(' · ') || (CATEGORY_LABELS[f.category] || f.category)
                return (
                  <div
                    key={f.id}
                    data-testid={`echo-owner-fact-${f.id}`}
                    className={`rounded-[10px] border px-3 py-2.5 ${isAcademic ? 'bg-white/[0.025] border-parchment/[0.08]' : 'bg-white/70 border-black/[0.07]'}`}
                  >
                    <div className={`text-[11px] leading-4 ${colors.mutedCls}`}>{CATEGORY_LABELS[f.category] || f.category}</div>
                    <div className={`mt-1 text-[13px] leading-[1.55] font-medium break-words ${colors.titleCls}`}>{f.fact}</div>
                    {f.evidence?.quote && (
                      <div className={`mt-1 text-[11.5px] leading-[1.55] break-words line-clamp-2 ${colors.subText}`}>「{f.evidence.quote}」</div>
                    )}
                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <span className={`min-w-0 truncate text-[11px] ${colors.subText}`} title={sourceLine}>{sourceLine}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          data-testid={`echo-owner-fact-confirm-${f.id}`}
                          disabled={busyIds.has(f.id)}
                          onClick={() => { void runFactAction(f.id, () => setOwnerFactStatus(f.id, 'confirmed')) }}
                          className={`h-7 px-2.5 rounded-md border-none text-[11.5px] font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap ${isAcademic ? 'bg-[#d97757] text-[#1e140e] hover:brightness-105' : 'bg-[#c96445] text-white hover:brightness-105'}`}
                        >确认</button>
                        <button
                          type="button"
                          data-testid={`echo-owner-fact-reject-${f.id}`}
                          disabled={busyIds.has(f.id)}
                          onClick={() => { void runFactAction(f.id, () => setOwnerFactStatus(f.id, 'rejected')) }}
                          className={`h-7 px-2.5 rounded-md border-none text-[11.5px] cursor-pointer disabled:opacity-50 whitespace-nowrap ${isAcademic ? 'bg-white/[0.06] text-[#d99a86] hover:bg-white/[0.1]' : 'bg-black/[0.05] text-[#a85a44] hover:bg-black/[0.09]'}`}
                        >忽略</button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      )}

      {confirmed.length > 0 && (
        <section className={`mt-4 border-t pt-3 ${colors.dividerCls}`} data-testid="echo-owner-facts-confirmed">
          <button
            type="button"
            data-testid="echo-owner-facts-confirmed-toggle"
            aria-expanded={confirmedOpen}
            onClick={() => setConfirmedOpen(v => !v)}
            className={`w-full flex items-center justify-between bg-transparent border-none p-0 cursor-pointer text-left text-[12.5px] font-semibold ${colors.titleCls}`}
          >
            <span>已记住 ({confirmed.length})</span>
            <span className={`text-[11px] font-normal transition-transform ${colors.subText} ${confirmedOpen ? 'rotate-90' : ''}`} aria-hidden="true">›</span>
          </button>
          {confirmedOpen && (
            <ul className="m-0 mt-2 p-0 list-none space-y-1">
              {confirmed.map(f => (
                <li
                  key={f.id}
                  data-testid={`echo-owner-fact-confirmed-${f.id}`}
                  className={`flex items-start justify-between gap-3 px-2.5 py-2 rounded-[8px] ${isAcademic ? 'bg-white/[0.02]' : 'bg-black/[0.02]'}`}
                >
                  <div className="flex-1 min-w-0">
                    <div className={`text-[12px] leading-[1.55] break-words ${colors.bodyCls}`}>{f.fact}</div>
                    <div className={`mt-0.5 text-[11px] ${colors.mutedCls}`}>{CATEGORY_LABELS[f.category] || f.category}</div>
                  </div>
                  <button
                    type="button"
                    data-testid={`echo-owner-fact-delete-${f.id}`}
                    disabled={busyIds.has(f.id)}
                    onClick={() => { void runFactAction(f.id, () => deleteOwnerFact(f.id)) }}
                    className={`shrink-0 bg-transparent border-none cursor-pointer text-[11.5px] px-1 py-0.5 disabled:opacity-50 ${isAcademic ? 'text-[#d99a86] hover:text-[#f2a487]' : 'text-[#b04a3a] hover:text-[#933c2d]'}`}
                  >删除</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}

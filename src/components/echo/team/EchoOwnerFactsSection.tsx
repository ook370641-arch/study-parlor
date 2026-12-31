import { useCallback, useEffect, useState } from 'react'
import type { EchoOwnerFact } from '@/lib/echo-owner-facts'
import { deleteOwnerFact, listOwnerFacts, setOwnerFactStatus, subscribeOrganizedChanged } from '@/lib/echo-owner-facts'
import { formatTopicSec } from '@/lib/echo-topic-labels'
import { useEchoStore } from '@/store/echo'

const CATEGORY_LABELS: Record<string, string> = {
  identity: '身份',
  preference: '偏好',
  role: '角色职责',
  relationship: '人物关系',
  goal: '目标',
  habit: '习惯',
}

export function EchoOwnerFactsSection({ isAcademic }: { isAcademic: boolean }) {
  const [facts, setFacts] = useState<EchoOwnerFact[]>([])
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set())
  const [confirmedOpen, setConfirmedOpen] = useState(false)
  const materials = useEchoStore(s => s.materials)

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
    } finally {
      setBusyIds(prev => { const next = new Set(prev); next.delete(id); return next })
    }
  }

  const pending = facts.filter(f => f.status === 'pending')
  const confirmed = facts.filter(f => f.status === 'confirmed')
  if (pending.length === 0 && confirmed.length === 0) return null

  const mutedCls = isAcademic ? 'text-[#9c8c77]' : 'text-[#857768]'
  const cardCls = isAcademic ? 'bg-white/[0.04] border-parchment/[0.09]' : 'bg-white border-black/[0.08]'

  return (
    <section data-testid="echo-owner-facts-section" className="space-y-2.5 pt-1">
      {pending.length > 0 && (
        <div>
          <div className="flex items-center justify-between px-1 pb-2 text-[12px] font-medium">
            <span className={isAcademic ? 'text-[#f1e7d7]' : 'text-[#2d261f]'}>待你确认的关于你的事实</span>
            <span data-testid="echo-owner-facts-pending-count" className={`text-[11.5px] tabular-nums ${mutedCls}`}>{pending.length}</span>
          </div>
          <div className="space-y-2">
            {pending.map(f => {
              const recTitle = f.evidence?.recordingId ? materials.find(m => m.id === f.evidence.recordingId)?.title : ''
              const timeStr = formatTopicSec(f.evidence?.startSec)
              return (
                <div key={f.id} data-testid={`echo-owner-fact-${f.id}`} className={`rounded-[12px] border px-3 py-2.5 ${cardCls}`}>
                  <div className={`text-[12.5px] leading-[1.55] font-medium ${isAcademic ? 'text-parchment/95' : 'text-[#2d261f]'}`}>{f.fact}</div>
                  {f.evidence?.quote && (
                    <div className={`mt-1 text-[11.5px] leading-[1.55] break-words ${isAcademic ? 'text-parchment/60' : 'text-[#6f6459]'}`}>「{f.evidence.quote}」</div>
                  )}
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className={`min-w-0 truncate text-[10.5px] ${mutedCls}`}>
                      {[CATEGORY_LABELS[f.category] || f.category, recTitle ? `来源：${recTitle}` : '', timeStr ? formatTopicSec(f.evidence.startSec) : ''].filter(Boolean).join(' · ')}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        data-testid={`echo-owner-fact-confirm-${f.id}`}
                        disabled={busyIds.has(f.id)}
                        onClick={() => { void runFactAction(f.id, () => setOwnerFactStatus(f.id, 'confirmed')) }}
                        className={`h-7 px-2.5 rounded-lg border-none text-[11.5px] font-medium cursor-pointer disabled:opacity-50 ${isAcademic ? 'bg-[#e07c58]/20 text-[#f2a487] hover:bg-[#e07c58]/30' : 'bg-[#c96445]/12 text-[#a84627] hover:bg-[#c96445]/20'}`}
                      >确认</button>
                      <button
                        type="button"
                        data-testid={`echo-owner-fact-reject-${f.id}`}
                        disabled={busyIds.has(f.id)}
                        onClick={() => { void runFactAction(f.id, () => setOwnerFactStatus(f.id, 'rejected')) }}
                        className={`h-7 px-2.5 rounded-lg border-none text-[11.5px] cursor-pointer disabled:opacity-50 ${isAcademic ? 'bg-white/[0.06] text-parchment/70 hover:bg-white/[0.12]' : 'bg-black/[0.05] text-[#6f6a62] hover:bg-black/[0.09]'}`}
                      >忽略</button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {confirmed.length > 0 && (
        <div className={`rounded-[12px] border ${cardCls}`} data-testid="echo-owner-facts-confirmed">
          <button
            type="button"
            data-testid="echo-owner-facts-confirmed-toggle"
            aria-expanded={confirmedOpen}
            onClick={() => setConfirmedOpen(v => !v)}
            className={`w-full flex items-center justify-between px-3 py-2 bg-transparent border-none cursor-pointer text-left text-[12px] font-medium ${isAcademic ? 'text-parchment/85' : 'text-[#4b433a]'}`}
          >
            <span>已记住 {confirmed.length} 条关于你的事实</span>
            <span className={`text-[11px] transition-transform ${confirmedOpen ? 'rotate-90' : ''}`} aria-hidden="true">›</span>
          </button>
          {confirmedOpen && (
            <ul className={`m-0 px-3 pb-2.5 list-none space-y-2 border-t pt-2 ${isAcademic ? 'border-white/[0.06]' : 'border-black/[0.06]'}`}>
              {confirmed.map(f => (
                <li key={f.id} data-testid={`echo-owner-fact-confirmed-${f.id}`} className="flex items-start justify-between gap-2">
                  <span className={`flex-1 min-w-0 text-[12px] leading-[1.55] ${isAcademic ? 'text-parchment/85' : 'text-[#3f3932]'}`}>{f.fact}</span>
                  <button
                    type="button"
                    data-testid={`echo-owner-fact-delete-${f.id}`}
                    disabled={busyIds.has(f.id)}
                    onClick={() => { void runFactAction(f.id, () => deleteOwnerFact(f.id)) }}
                    className={`shrink-0 bg-transparent border-none cursor-pointer text-[11.5px] px-1 py-0.5 disabled:opacity-50 ${isAcademic ? 'text-[#f2a487]/85 hover:text-[#f2a487]' : 'text-[#b04a3a] hover:text-[#933c2d]'}`}
                  >删除</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

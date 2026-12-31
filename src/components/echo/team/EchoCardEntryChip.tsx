import { useEffect } from 'react'
import type { TeamRoomItem } from '@shared/echo'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { makeDigestSideTab } from '@/lib/echo-side-tabs'
import { getResultCardId, todoMatchesCard } from '@/lib/echo-digest-helpers'
import { subscribeOrganizedChanged } from '@/lib/echo-owner-facts'

export { getResultCardId }

export function openDigestCardInSide(cardId: string, title?: string) {
  const team = useEchoTeamStore.getState()
  team.openSideTab(team.activeTarget || 'room', makeDigestSideTab(cardId, title || '整理卡详情'))
}

// 多个入口 chip 共享同一份 organized-changed 订阅，节流刷新卡片/待办与群聊 room items（回写 resultCardId 后同步到气泡）。
let activeChipCount = 0
let disposeSync: (() => void) | null = null
let lastSyncAt = 0
let trailingTimer: ReturnType<typeof setTimeout> | null = null

function runSync() {
  lastSyncAt = Date.now()
  void useEchoStore.getState().refreshOrganized?.()
  const team = useEchoTeamStore.getState()
  if (typeof team.refreshSnapshot === 'function') void team.refreshSnapshot()
}

function mountSharedSync(): () => void {
  activeChipCount += 1
  if (!disposeSync) {
    disposeSync = subscribeOrganizedChanged(() => {
      const waitMs = Math.max(0, 1500 - (Date.now() - lastSyncAt))
      if (waitMs === 0) runSync()
      else if (!trailingTimer) {
        trailingTimer = setTimeout(() => { trailingTimer = null; runSync() }, waitMs)
      }
    })
  }
  return () => {
    activeChipCount = Math.max(0, activeChipCount - 1)
    if (activeChipCount === 0) {
      if (disposeSync) { disposeSync(); disposeSync = null }
      if (trailingTimer) { clearTimeout(trailingTimer); trailingTimer = null }
    }
  }
}

const CARD_ICON = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
    <rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 9h8M8 13h5" />
  </svg>
)

export function EchoCardEntryChip({ item, isAcademic, variant }: {
  item: TeamRoomItem
  isAcademic: boolean
  variant: 'bubble' | 'event'
}) {
  const cardId = getResultCardId(item)
  const cards = useEchoStore(s => s.cards) || []
  const todos = useEchoStore(s => s.todos) || []

  useEffect(() => mountSharedSync(), [])

  if (!cardId) return null
  const card = cards.find(c => c.id === cardId)
  const topicCount = card?.topics?.length || 0
  const openRelatedTodos = card ? todos.filter(t => !t.done && todoMatchesCard(t, card)).length : 0

  if (variant === 'bubble') {
    const label = card
      ? `整理卡已就绪${topicCount > 0 ? ` · ${topicCount} 话题` : ''} · 查看完整整理卡 ›`
      : '查看完整整理卡 ›'
    return (
      <button
        type="button"
        data-testid={`echo-bubble-open-digest-${cardId}`}
        onClick={() => openDigestCardInSide(cardId, card?.title)}
        className={`self-start w-fit max-w-full inline-flex items-center gap-2 rounded-[11px] px-3 py-1.5 border cursor-pointer text-left text-[12px] leading-[1.5] transition-colors font-sans ${isAcademic
          ? 'bg-[#d97757]/[0.14] border-[#d97757]/28 text-[#f5c5ab] hover:bg-[#d97757]/[0.22]'
          : 'bg-[#fdf2ec] border-[#c96445]/25 text-[#9e4226] hover:bg-[#fbe6da]'}`}
      >
        {CARD_ICON}
        <span className="break-words">{label}</span>
      </button>
    )
  }

  return (
    <div
      data-testid={`echo-event-digest-entry-${cardId}`}
      className={`rounded-xl border px-3 py-2.5 flex items-center justify-between gap-3 font-sans ${isAcademic
        ? 'bg-[#d97757]/[0.10] border-[#d97757]/25'
        : 'bg-[#fdf4ee] border-[#c96445]/22'}`}
    >
      <div className="min-w-0 flex-1">
        <div className={`text-[11px] leading-4 ${isAcademic ? 'text-[#f2a487]/90' : 'text-[#a84627]'}`}>
          整理卡已生成{topicCount > 0 ? ` · ${topicCount} 话题` : ''}{openRelatedTodos > 0 ? ` · ${openRelatedTodos} 条待办` : ''}
        </div>
        <div className={`mt-0.5 text-[12.5px] font-medium leading-[1.45] truncate ${isAcademic ? 'text-parchment/90' : 'text-[#2d261f]'}`} title={card?.title}>
          {card?.title || '查看本次录音的完整话题与待办整理'}
        </div>
      </div>
      <button
        type="button"
        data-testid={`echo-event-open-digest-${cardId}`}
        onClick={() => openDigestCardInSide(cardId, card?.title)}
        className={`shrink-0 h-8 px-3 rounded-lg border-none text-[12px] font-medium cursor-pointer whitespace-nowrap ${isAcademic
          ? 'bg-[#e07c58]/22 text-[#f5c5ab] hover:bg-[#e07c58]/32'
          : 'bg-[#c96445]/14 text-[#9e4226] hover:bg-[#c96445]/24'}`}
      >查看完整整理卡 ›</button>
    </div>
  )
}

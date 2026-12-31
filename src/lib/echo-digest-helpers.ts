import type { EchoEventCard, EchoTodo, EchoTopic, TeamRoomItem } from '@shared/echo'

export type EchoCardBrief = {
  oneLiner: string
  keyPoints: string[]
  decisionsNeeded?: string[]
  suggestedNextStep?: string
}

type CardWithExtras = EchoEventCard & {
  brief?: EchoCardBrief
  updatedAt?: string
}

type TopicWithExtras = EchoTopic & {
  quoteRefs?: { startSec?: number; quote: string }[]
  quotes?: { startSec?: number; quote: string }[]
}

export function getCardBrief(card?: EchoEventCard | null): EchoCardBrief | undefined {
  if (!card) return undefined
  const brief = (card as CardWithExtras).brief
  if (!brief || typeof brief !== 'object') return undefined
  return {
    oneLiner: String(brief.oneLiner || '').trim(),
    keyPoints: Array.isArray(brief.keyPoints) ? brief.keyPoints.filter(Boolean) : [],
    ...(Array.isArray(brief.decisionsNeeded) && brief.decisionsNeeded.length ? { decisionsNeeded: brief.decisionsNeeded.filter(Boolean) } : {}),
    ...(brief.suggestedNextStep ? { suggestedNextStep: String(brief.suggestedNextStep) } : {}),
  }
}

export function getCardOneLiner(card: EchoEventCard): string {
  const brief = getCardBrief(card)
  return brief?.oneLiner || card.summary || ''
}

export function getCardTimeIso(card: EchoEventCard): string {
  return (card as CardWithExtras).updatedAt || card.createdAt || ''
}

export function getResultCardId(item?: TeamRoomItem | null): string | undefined {
  if (!item) return undefined
  const top = (item as TeamRoomItem & { resultCardId?: unknown }).resultCardId
  if (typeof top === 'string' && top.trim()) return top.trim()
  const evCardId = (item.event as (TeamRoomItem['event'] & { resultCardId?: unknown }) | undefined)?.resultCardId
  if (typeof evCardId === 'string' && evCardId.trim()) return evCardId.trim()
  return undefined
}

export function getTodoCardId(todo: EchoTodo): string | undefined {
  const r = todo as EchoTodo & { card_id?: unknown; cardId?: unknown }
  if (typeof r.card_id === 'string' && r.card_id.trim()) return r.card_id.trim()
  if (typeof r.cardId === 'string' && r.cardId.trim()) return r.cardId.trim()
  return undefined
}

export function getTodoDueLabel(todo: EchoTodo): string {
  const r = todo as EchoTodo & { due?: unknown }
  if (typeof r.due === 'string' && r.due.trim()) return r.due.trim()
  return todo.remind_at ? String(todo.remind_at) : ''
}

export function todoMatchesCard(todo: EchoTodo, card: EchoEventCard): boolean {
  const cardId = getTodoCardId(todo)
  if (cardId) return cardId === card.id
  return Boolean(card.recordingId && todo.source_recording_id === card.recordingId)
}

export function sortTopicsNeedsUserFirst(topics?: EchoTopic[]): EchoTopic[] {
  if (!topics || topics.length <= 1) return topics ? [...topics] : []
  return topics
    .map((t, i) => ({ t, i }))
    .sort((a, b) => {
      const ra = a.t.status === 'needs_user' ? 0 : 1
      const rb = b.t.status === 'needs_user' ? 0 : 1
      return ra !== rb ? ra - rb : a.i - b.i
    })
    .map(x => x.t)
}

export type QuoteRef = { startSec?: number; quote: string }

/** 把卡片 quoteRefs 按时间段归属到话题；不匹配任何时间段的原话放进 rest，避免重复展示。 */
export function partitionQuoteRefs(card: EchoEventCard): { byTopicTitle: Map<string, QuoteRef[]>; rest: QuoteRef[] } {
  const byTopicTitle = new Map<string, QuoteRef[]>()
  const assigned = new Set<number>()
  const topics = card.topics || []
  const allQuotes: QuoteRef[] = Array.isArray(card.quoteRefs) ? card.quoteRefs.filter(q => q && q.quote) : []

  allQuotes.forEach((q, qi) => {
    if (typeof q.startSec !== 'number') return
    // 话题时间段可能互相重叠/嵌套，归属到最窄的匹配区间避免大话题抢走子话题原话
    const matches = topics.filter(t => t && typeof t.startSec === 'number' && q.startSec! >= t.startSec && (t.endSec === undefined || q.startSec! <= t.endSec))
    const t = matches.sort((a, b) => ((a.endSec ?? Infinity) - a.startSec!) - ((b.endSec ?? Infinity) - b.startSec!))[0]
    if (!t) return
    const list = byTopicTitle.get(t.title) || []
    list.push(q)
    byTopicTitle.set(t.title, list)
    assigned.add(qi)
  })

  // 防御性兼容话题级 quoteRefs（后端若后续下发）
  topics.forEach(t => {
    const ext = t as TopicWithExtras
    const own = [...(Array.isArray(ext.quoteRefs) ? ext.quoteRefs : []), ...(Array.isArray(ext.quotes) ? ext.quotes : [])].filter(q => q && q.quote)
    if (!own.length) return
    const list = byTopicTitle.get(t.title) || []
    for (const q of own) {
      if (!list.some(x => x.quote === q.quote)) list.push(q)
    }
    byTopicTitle.set(t.title, list)
  })

  return { byTopicTitle, rest: allQuotes.filter((_, qi) => !assigned.has(qi)) }
}

export function formatCardTimestamp(iso: string): string {
  if (!iso) return ''
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return iso.slice(0, 16).replace('T', ' ')
  const d = new Date(t)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

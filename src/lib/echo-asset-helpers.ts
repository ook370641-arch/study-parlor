import type { EchoEventCard, EchoTodo, EchoTopic } from '@shared/echo'
import {
  getCardBrief, getCardOneLiner, getTodoCardId, getTodoDueLabel,
  todoMatchesCard, type QuoteRef,
} from '@/lib/echo-digest-helpers'
import { formatTopicRange, formatTopicSec } from '@/lib/echo-topic-labels'

/** 与 electron/lib/echo/transcript-quote.ts 的 normalizeQuoteText 同规则：NFKC + 小写 + 去标点空白。 */
export function normalizeAssetText(s: string): string {
  return String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

export function todoMatchesTopic(todo: EchoTodo, topic: EchoTopic, originalTopicIndex: number, card: EchoEventCard): boolean {
  const sk = typeof todo.source_key === 'string' ? todo.source_key : ''
  if (sk.startsWith(`${card.id}:topic:${originalTopicIndex}:`)) return true

  const linkedCardId = getTodoCardId(todo)
  const belongsToCard = linkedCardId
    ? linkedCardId === card.id
    : Boolean(card.recordingId && todo.source_recording_id === card.recordingId)
  if (!belongsToCard) return false

  const tt = typeof todo.topic_title === 'string' ? todo.topic_title.trim() : ''
  if (tt) {
    const topicTitle = topic.title || ''
    if (!topicTitle.trim()) return false
    return normalizeAssetText(tt) === normalizeAssetText(topicTitle)
  }

  const normText = normalizeAssetText(todo.text)
  if (!normText) return false
  return (topic.todos || []).some(td => normalizeAssetText(td?.text || '') === normText)
}

export type PlainTopicAction = { text: string; due?: string; owner?: string }

export type CardTodoPartition = {
  byTopicIndex: Map<number, EchoTodo[]>
  unmatched: EchoTodo[]
  /** 每个话题未进入 todos.json 且未被其它已展示 EchoTodo 覆盖的纯文本行动项（不渲染假勾选框）。 */
  uncoveredTopicTexts: Map<number, PlainTopicAction[]>
}

/**
 * 把归属于 card 的 EchoTodo 恰好分配一次到话题桶或 unmatched，避免底部全量关联待办与话题行动项重复。
 */
export function partitionCardTodos(card: EchoEventCard, todos: EchoTodo[]): CardTodoPartition {
  const topics = card.topics || []
  const byTopicIndex = new Map<number, EchoTodo[]>()
  const unmatched: EchoTodo[] = []
  const seenIds = new Set<string>()

  const cardTodos = (todos || []).filter(t => t && !seenIds.has(t.id) && todoMatchesCard(t, card))
  for (const t of cardTodos) seenIds.add(t.id)

  for (const todo of cardTodos) {
    let assignedIdx = -1
    const sk = typeof todo.source_key === 'string' ? todo.source_key : ''
    const prefix = `${card.id}:topic:`
    if (sk.startsWith(prefix)) {
      const rest = sk.slice(prefix.length)
      const numPart = Number(rest.split(':')[0])
      if (Number.isInteger(numPart) && numPart >= 0 && numPart < topics.length) assignedIdx = numPart
    }
    if (assignedIdx < 0) {
      const tt = typeof todo.topic_title === 'string' ? todo.topic_title.trim() : ''
      if (tt) {
        const normTitle = normalizeAssetText(tt)
        assignedIdx = topics.findIndex(tp => tp.title && normalizeAssetText(tp.title) === normTitle)
      } else {
        const candidates: number[] = []
        topics.forEach((tp, ti) => { if (todoMatchesTopic(todo, tp, ti, card)) candidates.push(ti) })
        if (candidates.length === 1) assignedIdx = candidates[0]
      }
    }
    if (assignedIdx >= 0) {
      const list = byTopicIndex.get(assignedIdx) || []
      list.push(todo)
      byTopicIndex.set(assignedIdx, list)
    } else {
      unmatched.push(todo)
    }
  }

  // 所有归属到该卡（含即将展示的 EchoTodo）的文本集合，用于去重纯文本行动项
  const displayedNormTexts = new Set<string>()
  for (const t of cardTodos) {
    const n = normalizeAssetText(t.text)
    if (n) displayedNormTexts.add(n)
  }
  const uncoveredTopicTexts = new Map<number, PlainTopicAction[]>()
  topics.forEach((tp, ti) => {
    const bucketNorms = new Set((byTopicIndex.get(ti) || []).map(t => normalizeAssetText(t.text)))
    const plain: PlainTopicAction[] = []
    for (const td of tp.todos || []) {
      if (!td || !String(td.text || '').trim()) continue
      const n = normalizeAssetText(td.text)
      if (bucketNorms.has(n) || displayedNormTexts.has(n)) continue
      // 同一话题重复纯文本也只列一次
      if (plain.some(p => normalizeAssetText(p.text) === n)) continue
      plain.push({ text: td.text, ...(td.due ? { due: td.due } : {}), ...(td.owner ? { owner: td.owner } : {}) })
    }
    if (plain.length) uncoveredTopicTexts.set(ti, plain)
  })

  return { byTopicIndex, unmatched, uncoveredTopicTexts }
}

/** 找到待办所属话题的原始 card.topics 下标（优先 source_key，其次匹配归属规则）。 */
export function findTopicIndexForTodo(todo: EchoTodo, card: EchoEventCard): number | undefined {
  const topics = card.topics || []
  const sk = typeof todo.source_key === 'string' ? todo.source_key : ''
  const prefix = `${card.id}:topic:`
  if (sk.startsWith(prefix)) {
    const idx = Number(sk.slice(prefix.length).split(':')[0])
    if (Number.isInteger(idx) && idx >= 0 && idx < topics.length) return idx
  }
  for (let ti = 0; ti < topics.length; ti++) {
    if (todoMatchesTopic(todo, topics[ti], ti, card)) return ti
  }
  return undefined
}

export function buildTodoQuoteText(
  todo: EchoTodo,
  ctx?: { card?: EchoEventCard; topic?: EchoTopic; materialTitle?: string },
): string {
  const line1 = `【待办】${todo.text}${todo.done ? '（已完成）' : ''}`
  const parts: string[] = []
  const due = getTodoDueLabel(todo)
  if (due) parts.push(`截止：${due}`)
  if (todo.owner && String(todo.owner).trim()) parts.push(`负责人：${todo.owner}`)
  if (ctx?.card) {
    parts.push(`出处：事件卡《${ctx.card.title}》${ctx.topic ? ` · 话题「${ctx.topic.title}」` : ''}`)
  } else if (ctx?.topic) {
    parts.push(`出处：话题「${ctx.topic.title}」`)
  }
  if (ctx?.materialTitle) parts.push(`录音《${ctx.materialTitle}》`)
  return parts.length ? `${line1}\n${parts.join(' · ')}` : line1
}

export function buildTopicQuoteText(
  topic: EchoTopic,
  ctx?: { card?: EchoEventCard; materialTitle?: string; quotes?: QuoteRef[]; todos?: EchoTodo[] },
): string {
  const range = formatTopicRange(topic.startSec, topic.endSec)
  const lines: string[] = [
    `【话题】${topic.title || '未命名话题'}${range ? `（${range}）` : ''}${topic.status === 'needs_user' ? ' · 待拍板' : ''}`,
  ]
  if (topic.conclusions?.length) {
    lines.push(`结论：\n${topic.conclusions.map(c => `- ${c}`).join('\n')}`)
  }
  if (topic.pending?.length) {
    lines.push(`待确认：\n${topic.pending.map(p => `- ${p}`).join('\n')}`)
  }
  const actionLines: string[] = []
  const seenAction = new Set<string>()
  for (const t of ctx?.todos || []) {
    const n = normalizeAssetText(t.text)
    if (n) seenAction.add(n)
    const due = getTodoDueLabel(t)
    actionLines.push(`- [${t.done ? 'x' : ' '}] ${t.text}${due ? `（截止：${due}）` : ''}${t.owner ? `（负责人：${t.owner}）` : ''}`)
  }
  for (const td of topic.todos || []) {
    const n = normalizeAssetText(td.text)
    if (n && !seenAction.has(n)) {
      seenAction.add(n)
      actionLines.push(`- [ ] ${td.text}`)
    }
  }
  if (actionLines.length) lines.push(`行动项：\n${actionLines.join('\n')}`)
  if (ctx?.quotes?.length) {
    lines.push(`原话：\n${ctx.quotes.map(q => {
      const sec = formatTopicSec(q.startSec)
      return `- ${sec ? `[${sec}] ` : ''}「${q.quote}」`
    }).join('\n')}`)
  }
  if (ctx?.card) {
    lines.push(`出处：事件卡《${ctx.card.title}》${ctx.materialTitle ? ` · 录音《${ctx.materialTitle}》` : ''}`)
  } else if (ctx?.materialTitle) {
    lines.push(`出处：录音《${ctx.materialTitle}》`)
  }
  return lines.join('\n')
}

/** 整卡引用：标题 + 一句话研判 + 各话题标题与核心结论/行动项（完整句子不截断）+ 出处。 */
export function buildCardQuoteText(
  card: EchoEventCard,
  opts?: { materialTitle?: string },
): string {
  const parts: string[] = [`【事件卡】${card.title || '未命名整理卡'}`]
  const brief = getCardBrief(card)
  const oneLiner = getCardOneLiner(card)
  if (oneLiner) parts.push(`研判：${oneLiner}`)
  const topicBlocks: string[] = []
  ;(card.topics || []).forEach(tp => {
    const block: string[] = [`- ${tp.title || '未命名话题'}${tp.status === 'needs_user' ? '（待拍板）' : ''}`]
    for (const c of tp.conclusions || []) block.push(`  - 结论：${c}`)
    for (const td of tp.todos || []) block.push(`  - 待办：${td.text}${td.due ? `（截止：${td.due}）` : ''}`)
    topicBlocks.push(block.join('\n'))
  })
  if (topicBlocks.length) parts.push(`话题：\n${topicBlocks.join('\n')}`)
  if (brief?.decisionsNeeded?.length) parts.push(`待拍板：\n${brief.decisionsNeeded.map(d => `- ${d}`).join('\n')}`)
  parts.push(`出处：事件卡《${card.title}》${opts?.materialTitle ? ` · 录音《${opts.materialTitle}》` : ''}`)
  return parts.join('\n')
}

export function buildSegmentQuoteText(text: string, materialTitle: string, startSec?: number): string {
  const n = typeof startSec === 'number' && Number.isFinite(startSec) ? Math.max(0, Math.floor(startSec)) : null
  const clock = n !== null ? `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}` : ''
  return `“${text}” ——《${materialTitle}》${clock}`.trimEnd()
}

export function buildMaterialQuoteText(m: { title: string; durationSec?: number }, card?: EchoEventCard | null): string {
  const dur = typeof m.durationSec === 'number' && m.durationSec > 0
    ? `${Math.floor(m.durationSec / 60)} 分 ${Math.round(m.durationSec % 60)} 秒`
    : ''
  const lines = [`【录音】《${m.title}》${dur ? `（${dur}）` : ''}`]
  const summary = card ? getCardOneLiner(card) || card.summary : ''
  if (summary) lines.push(`概要：${summary}`)
  lines.push(`出处：录音《${m.title}》`)
  return lines.join('\n')
}

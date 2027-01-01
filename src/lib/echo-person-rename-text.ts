import type { EchoEventCard, EchoTurn, PeopleEntry, TeamRoomItem } from '@shared/echo'
import type { TeamThreadRecord } from '../../electron/lib/echo/team/team-storage'

/** 是否为「说话人N」/「speaker N」格式的逐字稿说话人标签（仅当前录音内有效，不进全局人名 aliases）。 */
export function isSpeakerLabel(value: string): boolean {
  return /^(?:说话人|speaker)\s*\d+$/i.test(String(value || '').trim())
}

/** 字面纯子串替换（中文按字面子串处理，不加词边界限制）。 */
export function replaceLiteral(text: string, from: string, to: string): { text: string; count: number } {
  if (typeof text !== 'string' || !from || from === to || !text.includes(from)) return { text, count: 0 }
  const count = text.split(from).length - 1
  return { text: text.split(from).join(to), count }
}

/** 按 speakerMap（原始标签/旧名 → 显示名）纯子串替换，key 按长度降序（防「说话人1」先替换破坏「说话人11」）。 */
export function applySpeakerDisplayMap(text: string, speakerMap?: Record<string, string>): string {
  if (typeof text !== 'string' || !speakerMap || typeof speakerMap !== 'object') return text
  const keys = Object.keys(speakerMap).filter(k => k.trim().length > 0 && typeof speakerMap[k] === 'string')
  if (!keys.length) return text
  keys.sort((a, b) => b.length - a.length)
  let out = text
  for (const k of keys) out = replaceLiteral(out, k, speakerMap[k]).text
  return out
}

/** 在卡片展示白名单字段内做统一字符串映射（quoteRefs / id / createdAt / Agent 负责人 / draftMarkdown 等绝不触碰）。 */
function mapCardDisplayFields(card: EchoEventCard, fn: (s: string) => string): EchoEventCard {
  return {
    ...card,
    title: fn(card.title),
    summary: fn(card.summary),
    ...(card.brief
      ? {
          brief: {
            ...card.brief,
            oneLiner: fn(card.brief.oneLiner),
            keyPoints: Array.isArray(card.brief.keyPoints) ? card.brief.keyPoints.map(fn) : card.brief.keyPoints,
            ...(card.brief.decisionsNeeded ? { decisionsNeeded: card.brief.decisionsNeeded.map(fn) } : {}),
            ...(card.brief.suggestedNextStep !== undefined ? { suggestedNextStep: fn(card.brief.suggestedNextStep) } : {}),
          },
        }
      : {}),
    ...(card.topics
      ? {
          topics: card.topics.map(t => ({
            ...t,
            title: fn(t.title),
            ...(t.conclusions ? { conclusions: t.conclusions.map(fn) } : {}),
            ...(t.pending ? { pending: t.pending.map(fn) } : {}),
            ...(t.insights ? { insights: t.insights.map(fn) } : {}),
            ...(t.todos
              ? {
                  todos: t.todos.map(td => ({
                    ...td,
                    text: fn(td.text),
                    ...(td.owner !== undefined ? { owner: fn(td.owner) } : {}),
                  })),
                }
              : {}),
          })),
        }
      : {}),
    ...(card.todos
      ? {
          todos: card.todos.map(td => ({
            ...td,
            text: fn(td.text),
            ...(td.owner !== undefined ? { owner: fn(td.owner) } : {}),
          })),
        }
      : {}),
    ...(card.ignoredSummary !== undefined ? { ignoredSummary: fn(card.ignoredSummary) } : {}),
  }
}

/**
 * 只在事件卡允许的展示字段内替换人名/标签；保留 quoteRefs / evidenceQuote / 时间区间 / 团队 Agent 负责人字段。
 * updatedAtIso 传入时更新卡片 updatedAt（不传则保留原 updatedAt）。
 */
export function replaceCardDisplayNames(
  card: EchoEventCard,
  from: string,
  to: string,
  updatedAtIso?: string,
): { card: EchoEventCard; replacedCount: number } {
  let replacedCount = 0
  const next = mapCardDisplayFields(card, s => {
    const r = replaceLiteral(s, from, to)
    replacedCount += r.count
    return r.text
  })
  return {
    card: updatedAtIso !== undefined ? { ...next, updatedAt: updatedAtIso } : next,
    replacedCount,
  }
}

/**
 * `save_event_card` 落盘前的展示字段防退化归一（纯函数，不改 updatedAt 等时间语义）：
 * 1) 先用当前录音 speakerMap 把说话人标签替换为显示名（显示名为「我」时替换为「老板」使第三人称通顺，key 长度降序）；
 * 2) 再把 people 里长度 ≥2 的别名替换为规范 name（按别名长度降序，防短别名拆坏长别名）。
 * 绝不改 quoteRefs / evidenceQuote / memory_candidates / Agent 负责人字段 / draftMarkdown。
 */
export function normalizeCardPeopleForDisplay(
  card: EchoEventCard,
  people: PeopleEntry[],
  speakerMap?: Record<string, string>,
): EchoEventCard {
  const bossMap: Record<string, string> = {}
  if (speakerMap && typeof speakerMap === 'object') {
    for (const [k, v] of Object.entries(speakerMap)) {
      if (typeof v === 'string') bossMap[k] = v === '我' ? '老板' : v
    }
  }
  const aliasPairs: Array<{ alias: string; name: string }> = []
  for (const p of Array.isArray(people) ? people : []) {
    if (!p || typeof p.name !== 'string') continue
    const name = p.name.trim()
    if (!name) continue
    for (const rawA of p.aliases || []) {
      const alias = String(rawA ?? '').trim()
      if (alias.length >= 2 && alias !== name) aliasPairs.push({ alias, name })
    }
  }
  aliasPairs.sort((a, b) => b.alias.length - a.alias.length)
  return mapCardDisplayFields(card, s => {
    let out = applySpeakerDisplayMap(s, bossMap)
    for (const { alias, name } of aliasPairs) out = replaceLiteral(out, alias, name).text
    return out
  })
}

function argsReferenceMaterial(value: unknown, materialId: string, depth = 0): boolean {
  if (value === null || value === undefined || depth > 4) return false
  if (typeof value === 'string') return value === materialId
  if (Array.isArray(value)) return value.some(v => argsReferenceMaterial(v, materialId, depth + 1))
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).some(([k, v]) => {
      if (['recording_id', 'materialId', 'material_id', 'recordingId'].includes(k) && v === materialId) return true
      return argsReferenceMaterial(v, materialId, depth + 1)
    })
  }
  return false
}

/** turn 的工具调用参数是否引用了指定 materialId（只读判断归属，绝不改工具块内容）。 */
export function turnReferencesMaterial(turn: EchoTurn | undefined, materialId?: string): boolean {
  if (!turn || !materialId || !Array.isArray(turn.blocks)) return false
  return turn.blocks.some(b => b.kind === 'tool_group' && Array.isArray(b.items) && b.items.some(it => argsReferenceMaterial(it.args, materialId)))
}

/** 只替换 turn 的 assistant_text 可见回复块；reasoning / tool_group / clarify 与 userMessage 一律不动。 */
export function replaceTurnVisibleText(turn: EchoTurn, from: string, to: string): { turn: EchoTurn; replacedCount: number } {
  let replacedCount = 0
  const blocks = turn.blocks.map(b => {
    if (b.kind !== 'assistant_text') return b
    const r = replaceLiteral(b.text, from, to)
    replacedCount += r.count
    return r.count ? { ...b, text: r.text } : b
  })
  return replacedCount ? { turn: { ...turn, blocks }, replacedCount } : { turn, replacedCount: 0 }
}

/**
 * 找出当前录音对应的主助理摘要气泡（非 running），替换 item.text 与 childTurn 的 assistant_text。
 * 匹配依据：resultCardId 属于该录音的卡集合，或 childTurn 工具参数引用 materialId；返回更新的 item 供增量回写。
 */
export function replaceRoomSummaryItems(
  items: TeamRoomItem[],
  opts: { materialId?: string; cardIds: Set<string>; from: string; to: string },
): { items: TeamRoomItem[]; replacedCount: number; changedItems: TeamRoomItem[]; matchedTurnIds: Set<string> } {
  let replacedCount = 0
  const changedItems: TeamRoomItem[] = []
  const matchedTurnIds = new Set<string>()
  const next = items.map(item => {
    if (item.kind !== 'agent' || item.status === 'running' || item.childTurn?.status === 'running') return item
    const hitByCard = Boolean(item.resultCardId && opts.cardIds.has(item.resultCardId))
    const hitByTurn = turnReferencesMaterial(item.childTurn, opts.materialId)
    if (!hitByCard && !hitByTurn) return item
    let count = 0
    let nextText = item.text
    if (typeof item.text === 'string') {
      const r = replaceLiteral(item.text, opts.from, opts.to)
      nextText = r.text
      count += r.count
    }
    let nextChild = item.childTurn
    if (item.childTurn) {
      const r = replaceTurnVisibleText(item.childTurn, opts.from, opts.to)
      nextChild = r.turn
      count += r.replacedCount
      matchedTurnIds.add(item.childTurn.id)
    }
    if (count === 0 && !hitByCard) return item
    replacedCount += count
    const updated: TeamRoomItem = {
      ...item,
      ...(typeof item.text === 'string' ? { text: nextText } : {}),
      ...(nextChild ? { childTurn: nextChild } : {}),
    }
    changedItems.push(updated)
    return updated
  })
  return { items: next, replacedCount, changedItems, matchedTurnIds }
}

/** 在团队线程中只替换目标录音摘要轮（匹配 turn id 或工具参数引用 materialId）非 running turn 的 assistant_text，并同步 history 的 assistant 消息。 */
export function replaceThreadSummaryTexts(
  thread: TeamThreadRecord,
  opts: { materialId?: string; anchorTurnIds: Set<string>; from: string; to: string },
): { thread: TeamThreadRecord; replacedCount: number; changed: boolean } {
  let replacedCount = 0
  let changed = false
  const turns = thread.turns.map(turn => {
    if (turn.status === 'running') return turn
    if (!opts.anchorTurnIds.has(turn.id) && !turnReferencesMaterial(turn, opts.materialId)) return turn
    const r = replaceTurnVisibleText(turn, opts.from, opts.to)
    replacedCount += r.replacedCount
    if (r.replacedCount > 0) changed = true
    return r.turn
  })
  if (!changed) return { thread, replacedCount, changed: false }
  const history = Array.isArray(thread.history)
    ? thread.history.map(m => {
        if (!m || m.role !== 'assistant') return m
        const r = replaceLiteral(m.content, opts.from, opts.to)
        return r.count > 0 ? { ...m, content: r.text } : m
      })
    : thread.history
  return { thread: { ...thread, turns, history }, replacedCount, changed: true }
}

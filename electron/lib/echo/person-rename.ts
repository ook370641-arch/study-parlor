import fs from 'node:fs'
import path from 'node:path'
import type { EchoEventCard, EchoRenamePersonInput, EchoRenamePersonResult, EchoRecordingSpeakerItem, EchoTodo, TeamRoomItem } from '@shared/echo'
import { assertInsideEchoDir, getEchoDir, readJsonSafe, writeJsonAtomic } from './storage'
import { listPeople, upsertPeople, getSpeakerMap, setSpeakerDisplayName } from './people-store'
import { readRecordingTranscript } from './recording-store'
import { buildEventCardMarkdown } from './tools'
import { listRoomItems, writeRoomItemsNow, saveTeamThread as storageSaveTeamThread, type TeamThreadRecord } from './team/team-storage'
import { getTeamThreadsDir } from './team/paths'
import {
  isSpeakerLabel, replaceLiteral, replaceCardDisplayNames, replaceRoomSummaryItems, replaceThreadSummaryTexts,
} from '../../../src/lib/echo-person-rename-text'

export type { EchoRenamePersonInput, EchoRenamePersonResult } from '@shared/echo'

export type RenamePersonDeps = {
  /** 由 EchoTeamEngine 注入：读取引擎当前内存合并态 room items */
  readRoomItems?: () => TeamRoomItem[]
  /** 由 EchoTeamEngine 注入：走引擎 patchRoom 同步内存缓存、落盘并广播 room_item_update */
  patchRoomItem?: (id: string, patch: Partial<TeamRoomItem>) => void
  /** 由 EchoTeamEngine 注入：走引擎 saveTeamThread 清理脏标记并落盘 */
  saveThread?: (thread: TeamThreadRecord) => void
}

function cardsDir(libraryPath: string): string {
  return assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'cards'))
}

/** 按 cardId 定位；未给 cardId 时按 materialId(=recordingId) 取最新一张（与 tools.ts save_event_card 排序一致）。 */
export function findTargetCard(libraryPath: string, opts: { cardId?: string; recordingId?: string }): EchoEventCard | null {
  const dir = cardsDir(libraryPath)
  const cardId = opts.cardId?.trim()
  if (cardId) {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(cardId)) return null
    const p = assertInsideEchoDir(libraryPath, path.join(dir, `${cardId}.json`))
    return fs.existsSync(p) ? readJsonSafe<EchoEventCard | null>(p, null) : null
  }
  const recordingId = opts.recordingId?.trim()
  if (!recordingId || !fs.existsSync(dir)) return null
  return (fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => {
    const p = path.join(dir, f)
    const c = readJsonSafe<EchoEventCard | null>(p, null)
    const mtime = fs.statSync(p).mtimeMs
    return c && c.recordingId === recordingId ? { card: c, mtime } : null
  }).filter((x): x is { card: EchoEventCard; mtime: number } => Boolean(x))
    .sort((a, b) => b.card.createdAt.localeCompare(a.card.createdAt) || b.mtime - a.mtime)[0]?.card) || null
}

/**
 * 唯一的人名改名主进程核心写回函数（GUI、MCP 人名工具、onboarding 内嵌卡共用）。
 * - 记忆规范人名与别名（upsertPeople source='rename-gui'），当前录音说话人标签映射写 speakerMap（不进全局 aliases）。
 * - 只改事件卡 JSON 展示字段、todos.json 对应 text/owner、目标录音非 running 摘要气泡/turn 的可见文本。
 * - 绝不改 transcript.json 原文、quoteRefs / evidenceQuote，也不改卡片 ownerAgentId 等 Agent 负责人字段。
 */
export function renamePersonInLibrary(
  libraryPath: string,
  input: { materialId?: string; cardId?: string; recordingId?: string; from: string; to: string; note?: string; rememberAlias?: boolean },
  deps?: RenamePersonDeps,
): EchoRenamePersonResult {
  try {
    const from = typeof input?.from === 'string' ? input.from.trim() : ''
    const to = typeof input?.to === 'string' ? input.to.trim() : ''
    if (!from) return { ok: false, error: '原写法 / 说话人标签不能为空' }
    if (!to) return { ok: false, error: '正确名字不能为空' }
    const note = typeof input.note === 'string' && input.note.trim() ? input.note.trim() : undefined
    const rememberAlias = input.rememberAlias !== false
    const labelInput = isSpeakerLabel(from)

    const card = findTargetCard(libraryPath, { cardId: input.cardId, recordingId: input.materialId || input.recordingId })
    if (input.cardId?.trim() && !card) return { ok: false, error: '未找到目标事件卡，可能已被重新整理替换' }

    // 1. 词表与说话人映射
    upsertPeople(libraryPath, [{
      name: to,
      ...(rememberAlias && from !== to && !labelInput ? { aliases: [from] } : {}),
      ...(note ? { note } : {}),
    }], 'rename-gui')

    const materialId = (input.materialId || '').trim() || card?.recordingId || undefined
    if (materialId) {
      if (labelInput) {
        setSpeakerDisplayName(libraryPath, materialId, from, to)
      } else if (from !== to) {
        const prevMap = getSpeakerMap(libraryPath, materialId)
        for (const [rawLabel, disp] of Object.entries(prevMap)) {
          if (disp === from) setSpeakerDisplayName(libraryPath, materialId, rawLabel, to)
        }
      }
    }

    // 2. 事件卡展示字段 + 更新 updatedAt（quoteRefs / 时间区间 / Agent 负责人不动）
    let replacedCount = 0
    let savedCard: EchoEventCard | undefined
    const nowIso = new Date().toISOString()
    if (card) {
      const updated = replaceCardDisplayNames(card, from, to, nowIso)
      savedCard = updated.card
      replacedCount += updated.replacedCount
      writeJsonAtomic(assertInsideEchoDir(libraryPath, path.join(cardsDir(libraryPath), `${card.id}.json`)), savedCard)
      fs.writeFileSync(assertInsideEchoDir(libraryPath, path.join(cardsDir(libraryPath), `${card.id}.md`)), buildEventCardMarkdown(savedCard), 'utf8')
    }

    // 3. 长期待办库 todos.json 同步（保留 id / done / created_at / source_recording_id 等字段）
    if (card) {
      const todosPath = assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'todos.json'))
      const rawTodos = readJsonSafe<EchoTodo[]>(todosPath, [])
      const list = Array.isArray(rawTodos) ? rawTodos : []
      let todosChanged = false
      const nextTodos = list.map(t => {
        if (!t || !(t.card_id === card.id || (typeof t.source_key === 'string' && t.source_key.startsWith(`${card.id}:`)))) return t
        const rText = replaceLiteral(t.text, from, to)
        const rOwner = typeof t.owner === 'string' ? replaceLiteral(t.owner, from, to) : null
        if (!rText.count && !(rOwner && rOwner.count)) return t
        todosChanged = true
        replacedCount += rText.count + (rOwner ? rOwner.count : 0)
        return {
          ...t,
          text: rText.text,
          ...(rOwner && t.owner !== undefined ? { owner: rOwner.text } : {}),
        }
      })
      if (todosChanged) writeJsonAtomic(todosPath, nextTodos)
    }

    // 4. 主群摘要气泡（rooms/main-items.json）与团队线程（team-threads/*.json）的可见 assistant_text
    const cardIds = new Set<string>()
    if (card) cardIds.add(card.id)
    const dir = cardsDir(libraryPath)
    if (fs.existsSync(dir)) {
      for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
        const c = readJsonSafe<EchoEventCard | null>(path.join(dir, f), null)
        if (c && ((materialId && c.recordingId === materialId) || (input.cardId && c.id === input.cardId))) cardIds.add(c.id)
      }
    }
    let anchorTurnIds = new Set<string>()
    if (deps?.patchRoomItem) {
      // 引擎钩子路径：只读/写都经 deps，绝不直接调用 listRoomItems / writeRoomItemsNow 绕开引擎内存缓存
      const current = deps.readRoomItems ? deps.readRoomItems() : []
      const roomResult = replaceRoomSummaryItems(current, { materialId, cardIds, from, to })
      replacedCount += roomResult.replacedCount
      for (const item of roomResult.changedItems) {
        deps.patchRoomItem(item.id, { ...(item.text !== undefined ? { text: item.text } : {}), ...(item.childTurn ? { childTurn: item.childTurn } : {}) })
      }
      anchorTurnIds = roomResult.matchedTurnIds
    } else {
      const roomResult = replaceRoomSummaryItems(listRoomItems(libraryPath), { materialId, cardIds, from, to })
      replacedCount += roomResult.replacedCount
      if (roomResult.changedItems.length) writeRoomItemsNow(libraryPath, roomResult.items)
      anchorTurnIds = roomResult.matchedTurnIds
    }

    const threadsDir = getTeamThreadsDir(libraryPath)
    if (fs.existsSync(threadsDir)) {
      for (const file of fs.readdirSync(threadsDir).filter(f => f.endsWith('.json'))) {
        const p = assertInsideEchoDir(libraryPath, path.join(threadsDir, file))
        const thread = readJsonSafe<TeamThreadRecord | null>(p, null)
        if (!thread || !Array.isArray(thread.turns)) continue
        const tr = replaceThreadSummaryTexts(thread, { materialId, anchorTurnIds, from, to })
        replacedCount += tr.replacedCount
        if (tr.changed) {
          if (deps?.saveThread) deps.saveThread(tr.thread)
          else storageSaveTeamThread(libraryPath, tr.thread)
        }
      }
    }

    return {
      ok: true,
      people: listPeople(libraryPath),
      ...(savedCard ? { card: savedCard } : {}),
      replacedCount,
    }
  } catch (e) {
    return { ok: false, error: (e as Error)?.message || String(e) }
  }
}

/** 只读列出某条录音的说话人标签与当前显示名（合并 speakerMap，不修改逐字稿文件）。 */
export function listRecordingSpeakers(libraryPath: string, materialId: string): EchoRecordingSpeakerItem[] {
  const id = String(materialId || '').trim()
  if (!id) return []
  let map: Record<string, string> = {}
  try { map = getSpeakerMap(libraryPath, id) } catch { map = {} }
  const labels: string[] = []
  try {
    const t = readRecordingTranscript(libraryPath, id)
    for (const seg of t?.segments || []) {
      const s = String(seg?.speaker || '').trim()
      if (s && !labels.includes(s)) labels.push(s)
    }
  } catch { /* 逐字稿缺失时仅使用已有映射 */ }
  for (const k of Object.keys(map)) if (!labels.includes(k)) labels.push(k)
  return labels.map(label => ({ label, displayName: map[label] || label }))
}

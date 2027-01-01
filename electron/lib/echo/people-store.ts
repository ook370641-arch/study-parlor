import path from 'node:path'
import type { PeopleEntry } from '@shared/echo'
import { assertInsideEchoDir, getEchoDir, readJsonSafe, writeJsonAtomic } from './storage'

export type { PeopleEntry } from '@shared/echo'

export type PeopleStoreData = {
  version: 1
  people: PeopleEntry[]
  /** key = materialId（仅在该录音内有效，跨录音/重转写编号会变），value = { 原始说话人标签: 显示名 } */
  speakerMap: Record<string, Record<string, string>>
}

const DEFAULT_PROMPT_MAX_CHARS = 6000
const BOSS_DISPLAY_NAMES = new Set(['我', '老板'])

function peopleFile(libraryPath: string): string {
  return assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'people.json'))
}

function cleanAliasList(canonicalName: string, rawAliases: unknown): string[] {
  if (!Array.isArray(rawAliases)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of rawAliases) {
    const a = String(item ?? '').trim()
    if (!a || a === canonicalName || seen.has(a)) continue
    seen.add(a)
    out.push(a)
  }
  return out
}

function sanitizePeopleList(raw: unknown): PeopleEntry[] {
  if (!Array.isArray(raw)) return []
  const out: PeopleEntry[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Partial<PeopleEntry>
    const name = typeof rec.name === 'string' ? rec.name.trim() : ''
    if (!name) continue
    const prevIdx = out.findIndex(p => p.name === name)
    const prevAliases = prevIdx >= 0 ? out[prevIdx].aliases || [] : []
    const aliases = cleanAliasList(name, [...prevAliases, ...(Array.isArray(rec.aliases) ? rec.aliases : [])])
    const entry: PeopleEntry = {
      name,
      ...(aliases.length ? { aliases } : {}),
      ...(typeof rec.note === 'string' && rec.note.trim() ? { note: rec.note.trim() } : prevIdx >= 0 && out[prevIdx].note ? { note: out[prevIdx].note } : {}),
      ...(typeof rec.source === 'string' && rec.source.trim() ? { source: rec.source.trim() } : prevIdx >= 0 && out[prevIdx].source ? { source: out[prevIdx].source } : {}),
      updatedAt: typeof rec.updatedAt === 'string' && rec.updatedAt ? rec.updatedAt : new Date(0).toISOString(),
    }
    if (prevIdx >= 0) out[prevIdx] = entry
    else out.push(entry)
  }
  return out
}

function sanitizeSpeakerMap(raw: unknown): Record<string, Record<string, string>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, Record<string, string>> = {}
  for (const [materialId, mapping] of Object.entries(raw as Record<string, unknown>)) {
    if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) continue
    const clean: Record<string, string> = {}
    for (const [label, display] of Object.entries(mapping as Record<string, unknown>)) {
      const l = label.trim()
      const d = typeof display === 'string' ? display.trim() : ''
      if (l && d) clean[l] = d
    }
    if (Object.keys(clean).length) out[materialId] = clean
  }
  return out
}

function readStore(libraryPath: string): PeopleStoreData {
  const raw = readJsonSafe<Partial<PeopleStoreData> | null>(peopleFile(libraryPath), null)
  if (!raw || typeof raw !== 'object') return { version: 1, people: [], speakerMap: {} }
  return { version: 1, people: sanitizePeopleList(raw.people), speakerMap: sanitizeSpeakerMap(raw.speakerMap) }
}

function writeStore(libraryPath: string, data: PeopleStoreData): void {
  writeJsonAtomic(peopleFile(libraryPath), { version: 1, people: data.people, speakerMap: data.speakerMap })
}

export function listPeople(libraryPath: string): PeopleEntry[] {
  return readStore(libraryPath).people
}

export type PeopleUpsertInput = { name: string; aliases?: string[]; note?: string }

/**
 * 合并 upsert 规则（确定性）：
 * - 新条目的规范 name 始终作为合并后的 canonical name。
 * - 冲突判定：已有条目 name 与传入 name 相同；或已有条目 name 出现在传入 aliases 中；或传入 name 已在已有条目 aliases 中；
 *   合并时把被归并条目的旧 name 与其余 aliases 一并收进 canonical 的 aliases（不含 canonical 自身、去重去空白），
 *   循环归并直到没有任何其他 canonical 名落在某条目的 aliases 里。
 * - note 未传（或空白）保留旧 note；source 未传保留旧 source。
 */
export function upsertPeople(
  libraryPath: string,
  entries: Array<{ name: string; aliases?: string[]; note?: string }>,
  source?: string,
): PeopleEntry[] {
  const store = readStore(libraryPath)
  const list = store.people.slice()
  const cleanSource = typeof source === 'string' && source.trim() ? source.trim() : undefined
  const nowIso = new Date().toISOString()

  for (const item of Array.isArray(entries) ? entries : []) {
    if (!item || typeof item !== 'object') continue
    const name = String(item.name ?? '').trim()
    if (!name) continue
    const incomingAliases = cleanAliasList(name, item.aliases)
    const incomingNote = typeof item.note === 'string' && item.note.trim() ? item.note.trim() : undefined

    let mergedAliases = [...incomingAliases]
    let mergedNote = incomingNote
    let mergedSource = cleanSource
    let firstConflictPos = -1

    for (let pass = 0; pass < 200; pass++) {
      const conflictIdxs: number[] = []
      list.forEach((e, idx) => {
        const hit = e.name === name
          || mergedAliases.includes(e.name)
          || (e.aliases || []).includes(name)
        if (hit) conflictIdxs.push(idx)
      })
      // 若新收进 aliases 的误识名恰是另一条目的 canonical name，下一轮会通过 mergedAliases.includes(e.name) 继续命中归并
      if (!conflictIdxs.length) break
      const conflicts = conflictIdxs.map(i => list[i])
      if (firstConflictPos < 0 || conflictIdxs[0] < firstConflictPos) firstConflictPos = conflictIdxs[0]
      if (mergedNote === undefined) {
        const sameName = conflicts.find(c => c.name === name && c.note)
        mergedNote = (sameName || conflicts.find(c => c.note))?.note
      }
      if (mergedSource === undefined) mergedSource = (conflicts.find(c => c.name === name && c.source) || conflicts.find(c => c.source))?.source
      const collected: string[] = []
      for (const c of conflicts) {
        if (c.name !== name) collected.push(c.name)
        for (const a of c.aliases || []) collected.push(a)
      }
      mergedAliases = cleanAliasList(name, pass === 0 ? [...collected, ...mergedAliases] : [...mergedAliases, ...collected])
      for (let i = conflictIdxs.length - 1; i >= 0; i--) list.splice(conflictIdxs[i], 1)
    }

    const entry: PeopleEntry = {
      name,
      ...(mergedAliases.length ? { aliases: mergedAliases } : {}),
      ...(mergedNote ? { note: mergedNote } : {}),
      ...(mergedSource ? { source: mergedSource } : {}),
      updatedAt: nowIso,
    }
    if (firstConflictPos >= 0 && firstConflictPos <= list.length) list.splice(firstConflictPos, 0, entry)
    else list.push(entry)
  }

  store.people = list
  writeStore(libraryPath, store)
  return store.people
}

/** 按 name 或 alias 清理：命中 name 删除整条目；仅命中 alias 则移除对应别名。 */
export function removePeople(libraryPath: string, names: string[]): PeopleEntry[] {
  const targets = new Set((Array.isArray(names) ? names : []).map(n => String(n ?? '').trim()).filter(Boolean))
  if (!targets.size) return listPeople(libraryPath)
  const store = readStore(libraryPath)
  const nowIso = new Date().toISOString()
  const next: PeopleEntry[] = []
  for (const e of store.people) {
    if (targets.has(e.name)) continue
    const remainingAliases = (e.aliases || []).filter(a => !targets.has(a))
    if (remainingAliases.length !== (e.aliases || []).length) {
      const { aliases: _old, ...rest } = e
      next.push({ ...rest, ...(remainingAliases.length ? { aliases: remainingAliases } : {}), updatedAt: nowIso })
    } else {
      next.push(e)
    }
  }
  store.people = next
  writeStore(libraryPath, store)
  return next
}

/** 读取某条录音的说话人显示名映射（key 为逐字稿原始标签如「说话人4」）。 */
export function getSpeakerMap(libraryPath: string, materialId: string): Record<string, string> {
  const m = String(materialId || '').trim()
  if (!m) return {}
  const map = readStore(libraryPath).speakerMap[m]
  return map ? { ...map } : {}
}

/**
 * 设置某条录音某原始说话人标签的显示名；若 rawLabel 原本是另一条映射的显示名（例如显示名「方迪」改为「李方迪」），
 * 同步把所有指向该旧显示名的原始标签值一并更新为 displayName，保持映射一致。
 */
export function setSpeakerDisplayName(libraryPath: string, materialId: string, rawLabel: string, displayName: string): Record<string, string> {
  const m = String(materialId || '').trim()
  const raw = String(rawLabel || '').trim()
  const disp = String(displayName || '').trim()
  if (!m) throw new Error('materialId 不能为空')
  if (!raw || !disp) throw new Error('原始说话人标签与显示名都不能为空')
  const store = readStore(libraryPath)
  const prev = { ...(store.speakerMap[m] || {}) }
  for (const k of Object.keys(prev)) {
    if (k !== raw && prev[k] === raw) prev[k] = disp
  }
  prev[raw] = disp
  store.speakerMap[m] = prev
  writeStore(libraryPath, store)
  return { ...prev }
}

function formatSpeakerLines(map: Record<string, string>): string[] {
  return Object.entries(map).map(([raw, disp]) => {
    if (BOSS_DISPLAY_NAMES.has(disp)) {
      return `${raw} → 老板本人（摘要中自然用「你」指代，无需解释推断依据）`
    }
    return `${raw} → ${disp}`
  })
}

function buildGlossaryLines(people: PeopleEntry[]): string[] {
  return people.map(p => {
    const aliases = p.aliases?.length ? `（易误识为：${p.aliases.join('、')}）` : ''
    const note = p.note ? `（备注：${p.note}）` : ''
    return `- ${p.name}${aliases}${note}`
  })
}

/** 按行预算拼装完整闭合的 XML 风格块，绝不截断标签结构。 */
function fitTaggedBlock(openTag: string, bodyLines: string[], closeTag: string, budget: number): string {
  const open = `${openTag}\n`
  const close = `\n${closeTag}`
  const minLen = open.length + close.length
  if (budget < minLen + 4) return ''
  const lines: string[] = []
  let used = minLen
  let truncated = false
  for (const line of bodyLines) {
    if (used + line.length + 1 > budget) { truncated = true; break }
    lines.push(line)
    used += line.length + 1
  }
  if (truncated) {
    const marker = '（其余条目省略）'
    if (used + marker.length + 1 <= budget) lines.push(marker)
  }
  if (!lines.length) return ''
  return `${open}${lines.join('\n')}${close}`
}

export function formatSpeakerMapBlock(libraryPath: string, materialId?: string, maxChars = DEFAULT_PROMPT_MAX_CHARS): string {
  const m = String(materialId || '').trim()
  if (!m) return ''
  const map = getSpeakerMap(libraryPath, m)
  const keys = Object.keys(map)
  if (!keys.length) return ''
  const openTag = `<speaker_map material_id="${m}">`
  const header = '仅当前这一条录音内有效的说话人标签映射（编号跨录音或重转写会变，不得外推为全局人名规则）：'
  return fitTaggedBlock(openTag, [header, ...formatSpeakerLines(map)], '</speaker_map>', maxChars)
}

/**
 * 人名词表 + 当前录音说话人映射的紧凑 prompt 上下文。
 * 人名为空且无当前录音 speakerMap 时返回 ''；maxChars 截断时仍保证所有 XML 标签完整闭合。
 */
export function formatPeopleForPrompt(libraryPath: string, opts?: { materialId?: string; maxChars?: number }): string {
  const maxChars = Math.max(0, Math.floor(opts?.maxChars ?? DEFAULT_PROMPT_MAX_CHARS))
  const speakerBlock = opts?.materialId ? formatSpeakerMapBlock(libraryPath, opts.materialId, maxChars) : ''
  const people = listPeople(libraryPath)
  const remaining = speakerBlock ? maxChars - speakerBlock.length - 2 : maxChars
  const glossaryHeader = '以下为已知人物规范名（括号内为易误识写法及与老板的关系备注），正文与 todo.owner 统一用规范名，不要把括号里的别名对照或关系备注直接抄进正文：'
  const glossaryBlock = people.length
    ? fitTaggedBlock('<people_glossary>', [glossaryHeader, ...buildGlossaryLines(people), '提示：用户消息若附 <reference_from_local_history> 引用片段并评论指出名字错误，用 update_people_glossary(action="rename") 一次改正（只有引用没给正确名时先简短问清，不瞎猜替换）。'], '</people_glossary>', remaining)
    : ''
  return [glossaryBlock, speakerBlock].filter(Boolean).join('\n\n')
}

/** 每轮 turn/start user prompt 前缀：仅输出非空块，尾部带空行便于拼接 opts.promptText。 */
export function buildPeopleTurnContext(
  libraryPath: string,
  opts?: { materialId?: string; maxChars?: number; includeSpeakerMap?: boolean },
): string {
  const block = formatPeopleForPrompt(libraryPath, {
    ...(opts?.includeSpeakerMap === false ? {} : { materialId: opts?.materialId }),
    ...(opts?.maxChars !== undefined ? { maxChars: opts.maxChars } : {}),
  })
  return block ? `${block}\n\n` : ''
}

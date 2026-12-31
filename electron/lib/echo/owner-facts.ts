import crypto from 'node:crypto'
import path from 'node:path'
import type { EchoOwnerFact } from '@shared/echo-owner-fact'
import { assertInsideEchoDir, getEchoDir, readJsonSafe, writeJsonAtomic } from './storage'
import { normalizeQuoteText } from './transcript-quote'

function factsFile(libraryPath: string): string {
  return assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'owner-facts.json'))
}

export function listOwnerFacts(libraryPath: string): EchoOwnerFact[] {
  const raw = readJsonSafe<EchoOwnerFact[]>(factsFile(libraryPath), [])
  return Array.isArray(raw) ? raw.filter(f => f && typeof f.id === 'string' && typeof f.fact === 'string') : []
}

function writeAll(libraryPath: string, list: EchoOwnerFact[]): EchoOwnerFact[] {
  writeJsonAtomic(factsFile(libraryPath), list)
  return list
}

export function setOwnerFactStatus(libraryPath: string, id: string, status: 'confirmed' | 'rejected'): EchoOwnerFact[] {
  const list = listOwnerFacts(libraryPath)
  const target = list.find(f => f.id === id)
  if (!target || (status !== 'confirmed' && status !== 'rejected')) return list
  if (status === 'confirmed') {
    // 同一 topicKey 只保留一条已确认事实：移除旧 confirmed 并记录 supersedesId
    let supersededId: string | undefined
    const filtered: EchoOwnerFact[] = []
    for (const f of list) {
      if (f.id !== id && f.topicKey === target.topicKey && f.status === 'confirmed') {
        supersededId = f.id
        continue
      }
      filtered.push(f)
    }
    const next = filtered.map(f => f.id === id
      ? { ...f, status: 'confirmed' as const, confirmedAt: new Date().toISOString(), ...(supersededId ? { supersedesId: supersededId } : {}) }
      : f)
    return writeAll(libraryPath, next)
  }
  const next = list.map(f => {
    if (f.id !== id) return f
    const { confirmedAt: _c, ...rest } = f
    void _c
    return { ...rest, status: 'rejected' as const }
  })
  return writeAll(libraryPath, next)
}

export function deleteOwnerFact(libraryPath: string, id: string): EchoOwnerFact[] {
  const list = listOwnerFacts(libraryPath)
  if (!list.some(f => f.id === id)) return list
  return writeAll(libraryPath, list.filter(f => f.id !== id))
}

export function addPendingOwnerFactCandidates(
  libraryPath: string,
  recordingId: string,
  candidates: Array<{ topicKey: string; category?: string; fact: string; evidenceQuote: string; startSec: number }>,
): { added: EchoOwnerFact[]; skipped: number; all: EchoOwnerFact[] } {
  const list = listOwnerFacts(libraryPath)
  const seenKeys = new Set<string>()
  const rejectedTopicKeys = new Set(list.filter(f => f.status === 'rejected').map(f => f.topicKey))
  for (const f of list) {
    if (f.status === 'pending' || f.status === 'confirmed') seenKeys.add(`${f.topicKey}::${normalizeQuoteText(f.fact)}`)
  }
  const added: EchoOwnerFact[] = []
  let skipped = 0
  for (const c of candidates || []) {
    const topicKey = String(c?.topicKey ?? '').trim()
    const fact = String(c?.fact ?? '').trim()
    const evidenceQuote = String(c?.evidenceQuote ?? '').trim()
    const startSec = Number(c?.startSec)
    if (!topicKey || !fact || !evidenceQuote || !Number.isFinite(startSec)) { skipped++; continue }
    const dedupKey = `${topicKey}::${normalizeQuoteText(fact)}`
    if (seenKeys.has(dedupKey) || rejectedTopicKeys.has(topicKey)) { skipped++; continue }
    seenKeys.add(dedupKey)
    added.push({
      id: crypto.randomUUID(),
      topicKey,
      fact,
      category: String(c?.category || 'preference'),
      status: 'pending',
      evidence: { recordingId, startSec: Math.max(0, startSec), quote: evidenceQuote },
      createdAt: new Date().toISOString(),
    })
  }
  if (!added.length) return { added: [], skipped, all: list }
  const all = [...list, ...added]
  writeAll(libraryPath, all)
  return { added, skipped, all }
}

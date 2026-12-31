import fs from 'node:fs'
import path from 'node:path'
import type { AgentMessage, EchoTeamThreadView, TeamRoomItem } from '@shared/echo'
import { assertInsideEchoDir, readJsonSafe, writeJsonAtomic } from '../storage'
import { getAgentPaths, getRoomItemsPath, getRoomMetaPath, getTeamThreadPath } from './paths'

export type TeamThreadRecord = {
  id: string
  agentId: string
  scope: 'private' | 'room'
  title: string
  externalThreadId?: string
  lastRoomSeqDelivered: number
  history: AgentMessage[]
  turns: import('@shared/echo').EchoTurn[]
  plan?: import('@shared/echo').EchoSessionPlan
  createdAt: string
  updatedAt: string
}

export function toThreadView(t: TeamThreadRecord): EchoTeamThreadView {
  return { id: t.id, agentId: t.agentId, scope: t.scope, title: t.title, ...(t.externalThreadId ? { externalThreadId: t.externalThreadId } : {}), turns: t.turns, ...(t.plan ? { plan: t.plan } : {}), updatedAt: t.updatedAt }
}

export function getTeamThread(libraryPath: string, id: string, fallback?: { agentId: string; scope: 'private' | 'room'; title: string }): TeamThreadRecord {
  const p = getTeamThreadPath(libraryPath, id)
  const existing = fs.existsSync(p) ? readJsonSafe<TeamThreadRecord | null>(p, null) : null
  if (existing) return { ...existing, lastRoomSeqDelivered: existing.lastRoomSeqDelivered || 0, history: existing.history || [], turns: existing.turns || [] }
  const now = new Date().toISOString()
  return {
    id,
    agentId: fallback?.agentId || 'main-assistant',
    scope: fallback?.scope || 'room',
    title: fallback?.title || '会话',
    lastRoomSeqDelivered: 0,
    history: [],
    turns: [],
    createdAt: now,
    updatedAt: now,
  }
}

export function saveTeamThread(libraryPath: string, thread: TeamThreadRecord): TeamThreadRecord {
  const next = { ...thread, updatedAt: new Date().toISOString() }
  writeJsonAtomic(getTeamThreadPath(libraryPath, thread.id), next)
  return next
}

export function ensureRoomMeta(libraryPath: string, memberIds: string[]): void {
  const p = getRoomMetaPath(libraryPath)
  if (!fs.existsSync(p)) writeJsonAtomic(p, { id: 'main', name: '主群聊', replyMode: 'bot', replyBotId: 'main-assistant' })
  void memberIds
}

export function listRoomItems(libraryPath: string): TeamRoomItem[] {
  ensureRoomMeta(libraryPath, [])
  return readJsonSafe<TeamRoomItem[]>(getRoomItemsPath(libraryPath), [])
}

export function appendRoomItem(libraryPath: string, item: Omit<TeamRoomItem, 'seq'>): TeamRoomItem {
  const list = listRoomItems(libraryPath)
  const seq = (list.reduce((m, x) => Math.max(m, x.seq || 0), 0)) + 1
  const full: TeamRoomItem = { ...item, seq }
  const next = [...list, full].slice(-1500)
  writeJsonAtomic(getRoomItemsPath(libraryPath), next)
  return full
}

export function updateRoomItem(libraryPath: string, id: string, patch: Partial<TeamRoomItem>): TeamRoomItem | null {
  const list = listRoomItems(libraryPath)
  let found: TeamRoomItem | null = null
  const next = list.map(x => x.id === id ? (found = { ...x, ...patch, id: x.id }) : x)
  if (found) writeJsonAtomic(getRoomItemsPath(libraryPath), next)
  return found
}

export function writeRoomItemsNow(libraryPath: string, items: TeamRoomItem[]): void {
  ensureRoomMeta(libraryPath, [])
  writeJsonAtomic(getRoomItemsPath(libraryPath), items)
}

export async function writeRoomItemsAsync(libraryPath: string, items: TeamRoomItem[]): Promise<void> {
  ensureRoomMeta(libraryPath, [])
  const target = getRoomItemsPath(libraryPath)
  await fs.promises.mkdir(path.dirname(target), { recursive: true })
  const tmp = `${target}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  try {
    await fs.promises.writeFile(tmp, JSON.stringify(items, null, 2), 'utf8')
    await fs.promises.rename(tmp, target)
  } catch {
    try { await fs.promises.rm(tmp, { force: true }) } catch { /* 忽略临时文件清理失败 */ }
  }
}

export function listAgentArtifacts(libraryPath: string, agentId: string) {
  const dir = getAgentPaths(libraryPath, agentId).artifactsDir
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir)
    .filter(f => !f.startsWith('.') && !fs.statSync(path.join(dir, f)).isDirectory())
    .map(f => {
      const full = path.join(dir, f)
      const st = fs.statSync(full)
      return { name: f, path: full, size: st.size, mtimeMs: st.mtimeMs }
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
}

export function readAgentSpaceFile(libraryPath: string, agentId: string, subdir: 'artifacts' | 'memory' | 'root', name: string): string {
  if (!name || name.includes('/') || name.includes('\\') || name.startsWith('.')) throw new Error('非法文件名')
  const p = getAgentPaths(libraryPath, agentId)
  const base = subdir === 'artifacts' ? p.artifactsDir : subdir === 'memory' ? p.memoryDir : assertInsideEchoDir(libraryPath, p.dir)
  const full = assertInsideEchoDir(libraryPath, path.join(base, name))
  if (!full.startsWith(base + path.sep) || !fs.existsSync(full)) throw new Error('文件不存在')
  return fs.readFileSync(full, 'utf8')
}

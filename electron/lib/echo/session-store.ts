import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { EchoSession, EchoSessionMeta } from '@shared/echo'
import { assertInsideEchoDir, ensureEchoWorkspace, getEchoDir, readJsonSafe, writeJsonAtomic } from './storage'

const MAIN_ID = 'echo-main'
const SAFE_ID = /^[a-zA-Z0-9-]{4,64}$/
const deletedSessionIds = new Set<string>()

function sessionPath(libraryPath: string, id: string): string {
  if (!SAFE_ID.test(id)) throw new Error(`非法会话 ID：${id}`)
  return assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'sessions', `${id}.json`))
}

function toMeta(s: EchoSession): EchoSessionMeta {
  return { id: s.id, title: s.title, isMain: s.isMain, recordingId: s.recordingId, createdAt: s.createdAt, updatedAt: s.updatedAt }
}

function normalizeMaterialIds(s: EchoSession): EchoSession {
  if (Array.isArray(s.materialIds)) return s
  return { ...s, materialIds: s.recordingId ? [s.recordingId] : [] }
}

export function ensureMainSession(libraryPath: string): EchoSession {
  ensureEchoWorkspace(libraryPath)
  const p = sessionPath(libraryPath, MAIN_ID)
  const existing = readJsonSafe<EchoSession | null>(p, null)
  if (existing && existing.isMain) return normalizeMaterialIds(existing)
  const now = new Date().toISOString()
  const main: EchoSession = { id: MAIN_ID, title: '和 Echo 聊聊', isMain: true, createdAt: now, updatedAt: now, history: [], turns: [], materialIds: [] }
  writeJsonAtomic(p, main)
  return main
}

export function listSessionMetas(libraryPath: string): EchoSessionMeta[] {
  ensureMainSession(libraryPath)
  const dir = path.join(getEchoDir(libraryPath), 'sessions')
  const out: EchoSessionMeta[] = []
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue
    const s = readJsonSafe<EchoSession | null>(path.join(dir, f), null)
    if (s && SAFE_ID.test(s.id)) out.push(toMeta(s))
  }
  return out.sort((a, b) => a.isMain === b.isMain ? (b.updatedAt || '').localeCompare(a.updatedAt || '') : (a.isMain ? -1 : 1))
}

export function getSession(libraryPath: string, id: string): EchoSession | null {
  const p = sessionPath(libraryPath, id)
  if (!fs.existsSync(p)) return null
  const s = readJsonSafe<EchoSession | null>(p, null)
  return s ? normalizeMaterialIds(s) : null
}

export function saveSession(libraryPath: string, session: EchoSession): EchoSession {
  // 会话被删除后，后台中止收尾不得把文件重新写回来。
  if (deletedSessionIds.has(session.id)) return session
  const p = sessionPath(libraryPath, session.id)
  let title = session.title
  if (!session.isMain && (!title || title === '新对话') && session.history.some(m => m.role === 'user')) {
    const firstUser = session.history.find(m => m.role === 'user') as { content: string } | undefined
    if (firstUser?.content) title = firstUser.content.trim().slice(0, 18)
  }
  const next: EchoSession = { ...normalizeMaterialIds(session), title, updatedAt: new Date().toISOString() }
  writeJsonAtomic(p, next)
  return next
}

export function createSession(libraryPath: string, opts: { title?: string; recordingId?: string; materialId?: string } = {}): EchoSession {
  ensureEchoWorkspace(libraryPath)
  const now = new Date().toISOString()
  const s: EchoSession = {
    id: crypto.randomUUID(), title: opts.title?.trim() || '新对话', isMain: false,
    ...(opts.recordingId ? { recordingId: opts.recordingId } : {}),
    materialIds: opts.materialId ? [opts.materialId] : [],
    createdAt: now, updatedAt: now, history: [], turns: [],
  }
  return saveSession(libraryPath, s)
}

export function renameSession(libraryPath: string, id: string, title: string): void {
  const s = getSession(libraryPath, id)
  if (!s) throw new Error('会话不存在')
  saveSession(libraryPath, { ...s, title: title.trim() || s.title })
}

export function deleteSession(libraryPath: string, id: string): void {
  const s = getSession(libraryPath, id)
  if (!s) return
  if (s.isMain) throw new Error('主会话不可删除')
  deletedSessionIds.add(id)
  const p = sessionPath(libraryPath, id)
  if (fs.existsSync(p)) fs.unlinkSync(p)
}

/** 清零全部历史会话：非主会话加入删除守卫防后台回写，主会话重置为空白会话。 */
export function clearAllSessions(libraryPath: string): number {
  const dir = assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'sessions'))
  let cleared = 0
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.json')) continue
      const id = f.slice(0, -5)
      if (SAFE_ID.test(id) && id !== MAIN_ID) deletedSessionIds.add(id)
      cleared += 1
    }
    fs.rmSync(dir, { recursive: true, force: true })
  }
  ensureMainSession(libraryPath)
  return cleared
}

import fs from 'node:fs'
import path from 'node:path'
import { assertInsideEchoDir, getEchoDir, writeJsonAtomic } from './storage'
import { clearAllSessions } from './session-store'
import { ensureRoomMeta } from './team/team-storage'

export type EchoDataResetSummary = { ok: true; sessionsCleared: number; materialsCleared: number }

function emptySubdir(libraryPath: string, rel: string): number {
  const dir = assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), rel))
  let count = 0
  if (fs.existsSync(dir)) {
    count = fs.readdirSync(dir).length
    fs.rmSync(dir, { recursive: true, force: true })
  }
  fs.mkdirSync(dir, { recursive: true })
  return count
}

/**
 * 测试阶段临时重置：清零会话数据（群聊/私聊线程、历史录音会话、Codex 会话记录）
 * 与录音数据（原声、逐字稿、解析洞察、卡片与待办）。
 * 保留模型/ASR 设置、密钥、Agent 人设与记忆/产物、技能、提示词、A 社后台摘要基线与 Codex 登录态。
 */
export function clearEchoWorkspaceData(libraryPath: string): EchoDataResetSummary {
  const materialsFile = assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'materials.json'))
  let materialsCleared = 0
  try {
    if (fs.existsSync(materialsFile)) {
      const raw = JSON.parse(fs.readFileSync(materialsFile, 'utf8'))
      if (Array.isArray(raw)) materialsCleared = raw.length
    }
  } catch { /* 损坏索引按 0 计数处理，仍会清空 */ }

  const sessionsCleared = clearAllSessions(libraryPath)

  emptySubdir(libraryPath, 'team-threads')
  emptySubdir(libraryPath, 'rooms')
  ensureRoomMeta(libraryPath, [])
  writeJsonAtomic(assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'rooms', 'main-items.json')), [])

  emptySubdir(libraryPath, 'recordings')
  emptySubdir(libraryPath, 'audio')
  emptySubdir(libraryPath, 'transcripts')
  emptySubdir(libraryPath, 'audio-insights')
  emptySubdir(libraryPath, 'cards')
  emptySubdir(libraryPath, 'drafts')
  writeJsonAtomic(materialsFile, [])
  writeJsonAtomic(assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'todos.json')), [])

  // Codex 会话记录与归档（仅清理点亮灯火目录内的默认 CODEX_HOME，不碰外部自定义目录与 auth.json）
  const codexHome = assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'runtime', 'codex-home'))
  for (const sub of ['sessions', 'archived_sessions']) {
    fs.rmSync(path.join(codexHome, sub), { recursive: true, force: true })
  }
  fs.rmSync(path.join(codexHome, 'history.jsonl'), { force: true })

  return { ok: true, sessionsCleared, materialsCleared }
}

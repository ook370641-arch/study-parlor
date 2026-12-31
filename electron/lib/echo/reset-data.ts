import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { assertInsideEchoDir, getEchoDir, writeJsonAtomic } from './storage'
import { clearAllSessions } from './session-store'
import { ensureRoomMeta } from './team/team-storage'
import { getAgentsRoot } from './team/paths'
import { getEchoCodexHome } from './team/codex-home'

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

function cleanCodexSessionRecords(home: string): void {
  for (const sub of ['sessions', 'archived_sessions']) {
    fs.rmSync(path.join(home, sub), { recursive: true, force: true })
  }
  fs.rmSync(path.join(home, 'history.jsonl'), { force: true })
}

/**
 * 重置点亮灯火回到首次进入：清零会话、录音与 Codex 会话记录，整棵清空 agents/
 * （下次 listAgents/ensureTeamSeed 自动重建纯默认主助理，子 Agent 与旧记忆不恢复）。
 * 保留模型/ASR 设置、密钥、技能、提示词、A 社轮询基线与摘要基线、Codex 登录态与封面资料。
 */
export function clearEchoWorkspaceData(
  libraryPath: string,
  opts?: { codexHomeOverride?: string; legacyHomeOverride?: string },
): EchoDataResetSummary {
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
  writeJsonAtomic(assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'owner-facts.json')), [])

  // 整棵清空 agents/，不在这里手动重建（ensureTeamSeed 在下次读取时生成纯默认主助理）
  fs.rmSync(getAgentsRoot(libraryPath), { recursive: true, force: true })

  // 清当前解析到的 CODEX_HOME 与 legacy 回填补源，防止 prepareEchoCodexHome 把旧 sessions 拷回来；保留 auth/config 与 sqlite 锁文件
  const codexHome = getEchoCodexHome(libraryPath, opts?.codexHomeOverride)
  cleanCodexSessionRecords(codexHome)
  const legacyHome = opts?.legacyHomeOverride || path.join(os.homedir(), '.studyparlor', 'echo-codex-home')
  if (path.resolve(legacyHome) !== path.resolve(codexHome)) cleanCodexSessionRecords(legacyHome)

  return { ok: true, sessionsCleared, materialsCleared }
}

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { RecordingMaterial } from '@shared/echo'
import { assertInsideEchoDir, getEchoDir, readJsonSafe, writeJsonAtomic } from './storage'
import { clearAllSessions } from './session-store'
import { ensureRoomMeta } from './team/team-storage'
import { getAgentsRoot } from './team/paths'
import { getEchoCodexHome } from './team/codex-home'
import { resetEchoOnboarding } from './onboarding'

export type EchoResetMode = 'all' | 'analysis-only'

export type EchoDataResetSummary = {
  ok: true
  sessionsCleared: number
  /** all 模式下为清空的素材条数；analysis-only 下不删素材条目（恒为 0），保留条数见 materialsKept */
  materialsCleared: number
  mode: EchoResetMode
  /** analysis-only 模式下保留的素材条目总数（含本地有转写的 ready 素材与原本无逐字稿的素材） */
  materialsKept?: number
}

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
 * 重置点亮灯火数据：
 * - mode='all'（默认）：回到首次进入，清零会话、录音与 Codex 会话记录，整棵清空 agents/。
 * - mode='analysis-only'：只清解析产物（事件卡/草稿/房间消息/团队线程/待办/老板事实/Codex 会话记录），
 *   保留 recordings/ 整棵转写与原始 ASR、audio-insights/ 听感、agents/ 成员配置与私有记忆、设置、技能与记事板。
 */
export function clearEchoWorkspaceData(
  libraryPath: string,
  opts?: { mode?: EchoResetMode; codexHomeOverride?: string; legacyHomeOverride?: string },
): EchoDataResetSummary {
  const mode: EchoResetMode = opts?.mode === 'analysis-only' ? 'analysis-only' : 'all'
  const materialsFile = assertInsideEchoDir(libraryPath, path.join(getEchoDir(libraryPath), 'materials.json'))
  const echoDir = getEchoDir(libraryPath)
  let materialsCleared = 0
  if (mode === 'all') {
    try {
      if (fs.existsSync(materialsFile)) {
        const raw = JSON.parse(fs.readFileSync(materialsFile, 'utf8'))
        if (Array.isArray(raw)) materialsCleared = raw.length
      }
    } catch { /* 损坏索引按 0 计数处理，仍会清空 */ }
  }

  const sessionsCleared = clearAllSessions(libraryPath)

  emptySubdir(libraryPath, 'team-threads')
  emptySubdir(libraryPath, 'rooms')
  ensureRoomMeta(libraryPath, [])
  writeJsonAtomic(assertInsideEchoDir(libraryPath, path.join(echoDir, 'rooms', 'main-items.json')), [])
  emptySubdir(libraryPath, 'cards')
  emptySubdir(libraryPath, 'drafts')
  writeJsonAtomic(assertInsideEchoDir(libraryPath, path.join(echoDir, 'todos.json')), [])
  writeJsonAtomic(assertInsideEchoDir(libraryPath, path.join(echoDir, 'owner-facts.json')), [])

  // 注：index/ 目录目前只存 skill-stats.json 技能调用计数，不是卡片/待办索引，故两种模式均保留不动。
  // 清当前解析到的 CODEX_HOME 与 legacy 回填补源，防止 prepareEchoCodexHome 把旧 sessions 拷回来；保留 auth/config 与 sqlite 锁文件
  const codexHome = getEchoCodexHome(libraryPath, opts?.codexHomeOverride)
  cleanCodexSessionRecords(codexHome)
  const legacyHome = opts?.legacyHomeOverride || path.join(os.homedir(), '.studyparlor', 'echo-codex-home')
  if (path.resolve(legacyHome) !== path.resolve(codexHome)) cleanCodexSessionRecords(legacyHome)

  if (mode === 'analysis-only') {
    const prev = readJsonSafe<RecordingMaterial[]>(materialsFile, [])
    const list = Array.isArray(prev) ? prev : []
    const next = list.map((m): RecordingMaterial => {
      const canonicalTranscript = path.join(echoDir, 'recordings', m.id, 'transcript.json')
      if (m.status === 'ready' && fs.existsSync(canonicalTranscript)) {
        return {
          ...m,
          status: 'ready',
          cardIds: [],
          agentEventAt: undefined,
          agentEventStatus: undefined,
          agentEventError: undefined,
          summaryError: undefined,
          summary: '',
          tags: [],
        }
      }
      return m
    })
    writeJsonAtomic(materialsFile, next)
    return { ok: true, sessionsCleared, materialsCleared: 0, mode, materialsKept: next.length }
  }

  emptySubdir(libraryPath, 'recordings')
  emptySubdir(libraryPath, 'audio')
  emptySubdir(libraryPath, 'transcripts')
  emptySubdir(libraryPath, 'audio-insights')
  writeJsonAtomic(materialsFile, [])

  // 整棵清空 agents/，不在这里手动重建（ensureTeamSeed 在下次读取时生成纯默认主助理）
  fs.rmSync(getAgentsRoot(libraryPath), { recursive: true, force: true })
  // 全量重置回到开灯前：清 openingMessageId 等状态，但不动共享人名 people.json 与老板画像 .profile.json。
  resetEchoOnboarding(libraryPath)

  return { ok: true, sessionsCleared, materialsCleared, mode: 'all' }
}

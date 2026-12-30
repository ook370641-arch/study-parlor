import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { EchoAsrProvider, EchoSettings, EchoWorkspaceInfo } from '@shared/echo'
import { ECHO_DOMAIN_OPTIONS, DASHSCOPE_DEFAULT_API_BASE, DASHSCOPE_DEFAULT_ASR_MODEL, DASHSCOPE_DEFAULT_AUDIO_MODEL } from '../../../src/types/echo'

const SUBDIRS = ['recordings', 'audio', 'transcripts', 'audio-insights', 'cards', 'drafts', 'skills', 'prompts', 'sessions', 'index']

export const DEFAULT_ECHO_SETTINGS: EchoSettings = {
  followGlobalModel: true,
  llmConfigId: null,
  model: null,
  reasoningEffort: null,
  asrProvider: 'local',
  asrBaseUrl: DASHSCOPE_DEFAULT_API_BASE,
  asrModel: DASHSCOPE_DEFAULT_ASR_MODEL,
  dashscopeWorkspaceId: '',
  audioModel: DASHSCOPE_DEFAULT_AUDIO_MODEL,
  audioInsightEnabled: true,
  disabledTools: [],
  disabledDomains: [],
  disabledSkills: [],
  autoOrganizeOnReady: false,
  teamCodexCommand: '',
  teamMaxDelegationsPerTurn: 6,
  teamDefaultPermissionPreset: 'workspace',
  briefingDailySyncEnabled: true,
  briefingDailySyncTime: '08:00',
  briefingDailySyncCatchUp: true,
  briefingDailyTriggerEnabled: true,
  recordingEventTriggerEnabled: true,
  recordingScanDir: '',
  recordingScanAutoEnabled: false,
}

export function getEchoDir(libraryPath: string): string {
  return path.join(libraryPath, '点亮灯火')
}

export function assertInsideEchoDir(libraryPath: string, targetPath: string): string {
  const root = path.resolve(getEchoDir(libraryPath))
  const resolved = path.resolve(targetPath)
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error(`路径越界：只允许写入点亮灯火专属目录（${root}）`)
  }
  return resolved
}

export function assertAllowedLibraryRead(libraryPath: string, relativePath: string): string {
  const root = path.resolve(libraryPath)
  const resolved = path.resolve(root, relativePath)
  if (!resolved.startsWith(root + path.sep)) throw new Error('禁止读取学习库以外的路径')
  const echoRoot = path.resolve(getEchoDir(libraryPath))
  if (resolved === echoRoot || resolved.startsWith(echoRoot + path.sep)) {
    throw new Error('点亮灯火目录不属于夜航简报上下文检索范围')
  }
  const rel = path.relative(root, resolved)
  const top = rel.split(path.sep)[0]
  const allowedDirs = new Set(ECHO_DOMAIN_OPTIONS.flatMap(d => d.dirs))
  if (!allowedDirs.has(top)) throw new Error(`目录 ${top} 不在允许检索的上下文域内`)
  return resolved
}

const RENAME_RETRY_MS = [10, 20, 30, 50, 80, 120, 150]
const RENAME_SLEEP_BUF = new Int32Array(new SharedArrayBuffer(4))

export function writeJsonAtomic(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  try {
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8')
    for (let attempt = 0; ; attempt++) {
      try {
        fs.renameSync(tmp, filePath)
        return
      } catch (e) {
        const code = (e as NodeJS.ErrnoException)?.code
        const retryable = code === 'EPERM' || code === 'EBUSY' || code === 'EEXIST' || code === 'ENOTEMPTY'
        if (!retryable || attempt >= RENAME_RETRY_MS.length) throw e
        Atomics.wait(RENAME_SLEEP_BUF, 0, 0, RENAME_RETRY_MS[attempt])
      }
    }
  } finally {
    try { if (fs.existsSync(tmp)) fs.rmSync(tmp, { force: true }) } catch { /* 清理失败不覆盖原始错误 */ }
  }
}

export function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T
  } catch {
    return fallback
  }
}

export function ensureEchoWorkspace(libraryPath: string): EchoWorkspaceInfo {
  const root = getEchoDir(libraryPath)
  for (const sub of SUBDIRS) fs.mkdirSync(path.join(root, sub), { recursive: true })
  for (const file of ['materials.json', 'todos.json']) {
    const p = path.join(root, file)
    if (!fs.existsSync(p)) writeJsonAtomic(p, [])
  }
  const settingsPath = path.join(root, 'settings.json')
  if (!fs.existsSync(settingsPath)) writeJsonAtomic(settingsPath, DEFAULT_ECHO_SETTINGS)
  const counts = {
    materials: readJsonSafe<unknown[]>(path.join(root, 'materials.json'), []).length,
    transcripts: fs.readdirSync(path.join(root, 'transcripts')).filter(f => f.endsWith('.json')).length,
    cards: fs.readdirSync(path.join(root, 'cards')).filter(f => f.endsWith('.json')).length,
  }
  return { rootPath: root, counts, sizeBytes: dirSizeBytes(root) }
}

export type EchoWorkspaceStats = EchoWorkspaceInfo

function dirSizeBytes(dir: string): number {
  let total = 0
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name)
      if (entry.isDirectory()) total += dirSizeBytes(p)
      else total += fs.statSync(p).size
    }
  } catch {
    // ignore unreadable child
  }
  return total
}

export function readEchoSettings(libraryPath: string): EchoSettings {
  ensureEchoWorkspace(libraryPath)
  const raw = readJsonSafe<Partial<EchoSettings>>(path.join(getEchoDir(libraryPath), 'settings.json'), {})
  return {
    ...DEFAULT_ECHO_SETTINGS,
    ...raw,
    asrProvider: normalizeEchoAsrProvider(raw.asrProvider),
    disabledTools: Array.isArray(raw.disabledTools) ? raw.disabledTools : [],
    disabledDomains: Array.isArray(raw.disabledDomains) ? raw.disabledDomains : [],
    disabledSkills: Array.isArray(raw.disabledSkills) ? raw.disabledSkills : [],
    recordingScanDir: typeof raw.recordingScanDir === 'string' ? raw.recordingScanDir : '',
    recordingScanAutoEnabled: raw.recordingScanAutoEnabled === true,
    ...(typeof raw.asrSpeakerCount === 'number' && raw.asrSpeakerCount >= 2 && raw.asrSpeakerCount <= 20
      ? { asrSpeakerCount: Math.floor(raw.asrSpeakerCount) }
      : { asrSpeakerCount: undefined }),
  }
}

export function saveEchoSettings(libraryPath: string, partial: Partial<EchoSettings>): EchoSettings {
  ensureEchoWorkspace(libraryPath)
  const next = { ...readEchoSettings(libraryPath), ...partial, asrProvider: normalizeEchoAsrProvider(partial.asrProvider ?? readEchoSettings(libraryPath).asrProvider) }
  if (next.asrSpeakerCount !== undefined && !(typeof next.asrSpeakerCount === 'number' && next.asrSpeakerCount >= 2 && next.asrSpeakerCount <= 20)) {
    next.asrSpeakerCount = undefined
  }
  writeJsonAtomic(path.join(getEchoDir(libraryPath), 'settings.json'), next)
  return next
}

export function normalizeEchoAsrProvider(value: unknown): EchoAsrProvider {
  if (value === 'local' || value === 'dashscope') return value
  return 'local'
}

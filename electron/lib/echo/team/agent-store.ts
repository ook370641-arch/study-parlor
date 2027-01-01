import fs from 'node:fs'
import path from 'node:path'
import type { EchoAgentProfile } from '@shared/echo'
import { assertInsideEchoDir, readJsonSafe, writeJsonAtomic } from '../storage'
import { assertSafeAgentId, getAgentPaths, getAgentsRoot, MAIN_AGENT_ID } from './paths'
import { buildDefaultSoul } from '../../../../src/lib/echo-soul-template'

export { MAIN_AGENT_ID }

const defaultSoul = buildDefaultSoul
const NAME_MAX = 20
const MAIN_NAME_MAX = 24
const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]{1,60}$/

export function ensureAgentDirs(libraryPath: string, agent: EchoAgentProfile): void {
  const p = getAgentPaths(libraryPath, agent.id)
  for (const d of [p.dir, p.memoryDir, p.workspaceDir, p.artifactsDir]) fs.mkdirSync(d, { recursive: true })
  writeJsonAtomic(p.metaPath, agent)
  fs.writeFileSync(p.soulPath, agent.soul || defaultSoul(agent.name, agent.specialty, !!agent.isMain), 'utf8')
  if (!fs.existsSync(p.memoryIndexPath)) {
    fs.writeFileSync(p.memoryIndexPath, `# ${agent.name} 的长期记忆\n\n`, 'utf8')
  }
}

function defaultMainAgent(): EchoAgentProfile {
  const now = new Date().toISOString()
  const name = '主助理'
  return {
    id: MAIN_AGENT_ID,
    name,
    avatarId: 'dengdeng',
    specialty: '统筹主群聊、拆解任务并协调团队成员',
    isMain: true,
    harness: 'codex',
    model: null,
    reasoningEffort: null,
    soul: defaultSoul(name, '统筹主群聊、拆解任务并协调团队成员', true),
    skillNames: ['parlor-notes', 'parlor-study', 'parlor-books', 'parlor-writing', 'parlor-anthropic', 'parlor-changes', 'daily-briefing-digest', 'ingest-recording', 'expand-inspiration', 'create-agent'],
    permissionPreset: 'workspace',
    includeGlobalProfile: true,
    disabledTools: null,
    createdAt: now,
    updatedAt: now,
  }
}

function normalizeProfile(raw: Partial<EchoAgentProfile>): EchoAgentProfile {
  const now = new Date().toISOString()
  const id = assertSafeAgentId(String(raw.id || ''))
  const name = String(raw.name || '').trim()
  return {
    id,
    name,
    avatarId: String(raw.avatarId || 'yier'),
    ...(typeof raw.avatarPath === 'string' && raw.avatarPath ? { avatarPath: raw.avatarPath } : {}),
    specialty: String(raw.specialty || '').trim(),
    ...(raw.isMain ? { isMain: true } : {}),
    harness: raw.harness || 'codex',
    model: raw.model || null,
    reasoningEffort: raw.reasoningEffort || null,
    soul: typeof raw.soul === 'string' ? raw.soul : defaultSoul(name, raw.specialty || '', !!raw.isMain),
    skillNames: Array.isArray(raw.skillNames) ? raw.skillNames.filter(n => typeof n === 'string' && SKILL_NAME_RE.test(n)) : [],
    permissionPreset: raw.permissionPreset === 'readonly' || raw.permissionPreset === 'trusted-workspace' ? raw.permissionPreset : 'workspace',
    includeGlobalProfile: raw.includeGlobalProfile ?? false,
    disabledTools: Array.isArray(raw.disabledTools) ? raw.disabledTools.filter((t): t is string => typeof t === 'string') : null,
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now,
  }
}

export function ensureTeamSeed(libraryPath: string): void {
  const agentsRoot = getAgentsRoot(libraryPath)
  fs.mkdirSync(agentsRoot, { recursive: true })
  const mainPath = getAgentPaths(libraryPath, MAIN_AGENT_ID).metaPath
  if (!fs.existsSync(mainPath)) ensureAgentDirs(libraryPath, defaultMainAgent())
}

export function listAgents(libraryPath: string): EchoAgentProfile[] {
  ensureTeamSeed(libraryPath)
  const root = getAgentsRoot(libraryPath)
  const out: EchoAgentProfile[] = []
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[a-zA-Z0-9-]{3,64}$/.test(entry.name)) continue
    const p = getAgentPaths(libraryPath, entry.name)
    const raw = readJsonSafe<EchoAgentProfile | null>(p.metaPath, null)
    if (!raw) continue
    const soulOnDisk = fs.existsSync(p.soulPath) ? fs.readFileSync(p.soulPath, 'utf8') : raw.soul
    try { out.push(normalizeProfile({ ...raw, soul: soulOnDisk })) } catch { /* skip corrupt entry */ }
  }
  out.sort((a, b) => a.id === MAIN_AGENT_ID ? -1 : b.id === MAIN_AGENT_ID ? 1 : a.createdAt.localeCompare(b.createdAt))
  return out
}

export function getAgent(libraryPath: string, agentId: string): EchoAgentProfile | null {
  return listAgents(libraryPath).find(a => a.id === agentId) ?? null
}

export function upsertAgent(libraryPath: string, input: Partial<EchoAgentProfile> & { name: string }): EchoAgentProfile {
  ensureTeamSeed(libraryPath)
  const agents = listAgents(libraryPath)
  const isNew = !input.id
  const id = input.id ? assertSafeAgentId(input.id) : `agent-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const existing = agents.find(a => a.id === id)
  if (existing?.isMain || id === MAIN_AGENT_ID) {
    if (input.isMain === false) throw new Error('主助理身份不可移除')
  }
  const name = input.name.trim().replace(/\s+/g, ' ')
  const maxName = existing?.isMain || id === MAIN_AGENT_ID ? MAIN_NAME_MAX : NAME_MAX
  if (!name || name.length > maxName) throw new Error(`成员名字需为 1–${maxName} 个字符`)
  const dup = agents.find(a => a.id !== id && a.name.trim().toLowerCase() === name.toLowerCase())
  if (dup) throw new Error(`名字「${name}」已被成员「${dup.name}」使用，请换一个不重复的名字（避免 @ 歧义）`)
  const harness = input.harness ?? existing?.harness ?? 'codex'
  if (harness !== 'codex') throw new Error('第一期运行仅开放 Codex harness，Claude / DSH / Pi 可先用于本机历史搜索')
  const now = new Date().toISOString()
  const merged: EchoAgentProfile = normalizeProfile({
    ...(existing || {}),
    ...input,
    id,
    name,
    harness,
    isMain: existing?.isMain || id === MAIN_AGENT_ID || undefined,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  })
  ensureAgentDirs(libraryPath, merged)
  return merged
}

export function deleteAgent(libraryPath: string, agentId: string): void {
  assertSafeAgentId(agentId)
  if (agentId === MAIN_AGENT_ID) throw new Error('主助理不可删除')
  const existing = getAgent(libraryPath, agentId)
  if (!existing) return
  const p = getAgentPaths(libraryPath, agentId)
  const root = getAgentsRoot(libraryPath)
  assertInsideEchoDir(libraryPath, p.dir)
  const rel = path.relative(path.resolve(root), path.resolve(p.dir))
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || rel.includes(path.sep) || rel.includes('/') || rel.includes('\\') || path.resolve(p.dir) === path.resolve(root)) {
    throw new Error('路径越界')
  }
  fs.rmSync(p.dir, { recursive: true, force: true })
}

export function getAgentMemoryBundle(libraryPath: string, agentId: string, maxChars = 12000): string {
  const p = getAgentPaths(libraryPath, agentId)
  const idx = fs.existsSync(p.memoryIndexPath) ? fs.readFileSync(p.memoryIndexPath, 'utf8').trim() : ''
  const files = fs.existsSync(p.memoryDir) ? fs.readdirSync(p.memoryDir).filter(f => f.endsWith('.md')).sort() : []
  let detail = ''
  for (const f of files) {
    if (detail.length > maxChars / 2) break
    detail += `\n\n--- memory/${f} ---\n` + fs.readFileSync(`${p.memoryDir}/${f}`, 'utf8').trim()
  }
  const all = [idx, detail].filter(Boolean).join('\n\n')
  return all.length > maxChars ? all.slice(0, maxChars) + '\n\n[记忆已截断]' : (all || '（暂无已沉淀的长期记忆）')
}

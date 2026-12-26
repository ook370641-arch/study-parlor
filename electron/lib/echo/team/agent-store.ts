import fs from 'node:fs'
import type { EchoAgentProfile } from '@shared/echo'
import { assertInsideEchoDir, readJsonSafe, writeJsonAtomic } from '../storage'
import { assertSafeAgentId, getAgentPaths, getAgentsRoot, MAIN_AGENT_ID } from './paths'

export { MAIN_AGENT_ID }

const NAME_MAX = 20
const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]{1,60}$/

function defaultSoul(name: string, specialty: string, isMain: boolean): string {
  if (isMain) {
    return [
      `# ${name} · 主助理`,
      '你掌管点亮灯火的主群聊，负责理解用户意图、拆解任务、协调团队成员并最终给出清晰汇总。',
      `你的专长：${specialty || '统筹全局、整合信息、直接回答'}`,
      '',
      '## 团队调度规则',
      '- 简单问答、闲聊或你自己能直接完成的事，直接回答，不必事事委派。',
      '- 需要其他成员的专业能力时，调用 MCP 工具 `invoke_agent`（传 agentId、task、context）委派；主助理之外的成员不能唤起别人。',
      '- 委派时及回复用户时，务必在正文里明确写出 `@成员名字`（例如「我已请 @资料专家 核对原话」），让用户一眼看到你 @ 了谁。',
      '- 成员完成后你要综合其结论给出最终回复，不要只把工具输出原样转发。',
    ].join('\n')
  }
  return [
    `# ${name}`,
    `你是团队中的专业成员，专长：${specialty || '协作研究与内容整理'}。`,
    '- 直接回应主助理委派给你的任务或用户直接 @ 你的请求，把结论说得清楚可核对。',
    '- 有价值的长期事实用 `save_memory_note` 记到你自己的记忆里；正式报告/大纲等产物用 `save_artifact` 存到产物空间。',
    '- 你只对自己的任务负责，不能唤起其他成员（你也没有委派工具权限）。',
  ].join('\n')
}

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
    skillNames: ['parlor-notes', 'parlor-study', 'parlor-books', 'parlor-writing', 'parlor-anthropic', 'parlor-changes', 'daily-briefing-digest', 'ingest-recording', 'expand-inspiration'],
    permissionPreset: 'workspace',
    includeGlobalProfile: true,
    createdAt: now,
    updatedAt: now,
  }
}

function starterAgents(): EchoAgentProfile[] {
  const now = new Date().toISOString()
  return [
    {
      id: 'agent-lib-starter',
      name: '资料专家',
      avatarId: 'yier',
      specialty: '检索学习库、核对录音原话与引用出处',
      harness: 'codex',
      model: null,
      reasoningEffort: null,
      soul: defaultSoul('资料专家', '检索学习库、核对录音原话与引用出处', false),
      skillNames: ['parlor-notes', 'parlor-study', 'parlor-books', 'parlor-anthropic'],
      permissionPreset: 'workspace',
      includeGlobalProfile: false,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'agent-write-starter',
      name: '写作专家',
      avatarId: 'mochi',
      specialty: '把灵感、事件卡与原话扩成文章草稿和大纲',
      harness: 'codex',
      model: null,
      reasoningEffort: null,
      soul: defaultSoul('写作专家', '把灵感、事件卡与原话扩成文章草稿和大纲', false),
      skillNames: ['parlor-writing', 'ingest-recording', 'expand-inspiration', 'weekly-review'],
      permissionPreset: 'workspace',
      includeGlobalProfile: false,
      createdAt: now,
      updatedAt: now,
    },
  ]
}

function normalizeProfile(raw: Partial<EchoAgentProfile>): EchoAgentProfile {
  const now = new Date().toISOString()
  const id = assertSafeAgentId(String(raw.id || ''))
  const name = String(raw.name || '').trim()
  return {
    id,
    name,
    avatarId: String(raw.avatarId || 'yier'),
    specialty: String(raw.specialty || '').trim(),
    ...(raw.isMain ? { isMain: true } : {}),
    harness: raw.harness || 'codex',
    model: raw.model || null,
    reasoningEffort: raw.reasoningEffort || null,
    soul: typeof raw.soul === 'string' ? raw.soul : defaultSoul(name, raw.specialty || '', !!raw.isMain),
    skillNames: Array.isArray(raw.skillNames) ? raw.skillNames.filter(n => typeof n === 'string' && SKILL_NAME_RE.test(n)) : [],
    permissionPreset: raw.permissionPreset === 'readonly' || raw.permissionPreset === 'trusted-workspace' ? raw.permissionPreset : 'workspace',
    includeGlobalProfile: raw.includeGlobalProfile ?? false,
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now,
  }
}

export function ensureTeamSeed(libraryPath: string): void {
  getAgentsRoot(libraryPath)
  const agentsRoot = getAgentsRoot(libraryPath)
  fs.mkdirSync(agentsRoot, { recursive: true })
  const marker = assertInsideEchoDir(libraryPath, `${agentsRoot}/.seeded-v1`)
  const mainPath = getAgentPaths(libraryPath, MAIN_AGENT_ID).metaPath
  if (!fs.existsSync(mainPath)) ensureAgentDirs(libraryPath, defaultMainAgent())
  if (!fs.existsSync(marker)) {
    if (!fs.readdirSync(agentsRoot).some(f => fs.statSync(`${agentsRoot}/${f}`).isDirectory() && f !== MAIN_AGENT_ID)) {
      for (const a of starterAgents()) ensureAgentDirs(libraryPath, a)
    }
    fs.writeFileSync(marker, '1', 'utf8')
  }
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
  if (!name || name.length > NAME_MAX) throw new Error(`成员名字需为 1–${NAME_MAX} 个字符`)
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
  if (!p.dir.startsWith(root + '/')) throw new Error('路径越界')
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

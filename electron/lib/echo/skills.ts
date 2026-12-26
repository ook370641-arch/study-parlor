import fs from 'node:fs'
import path from 'node:path'
import matter from 'gray-matter'
import type { EchoSkillMeta } from '@shared/echo'
import { SKILL_TOOL_NAMES } from './tool-defs'
import { BUILTIN_SKILL_FILES } from './builtin-skills'
import { assertInsideEchoDir, getEchoDir, readEchoSettings, readJsonSafe, writeJsonAtomic } from './storage'

export { BUILTIN_SKILL_COUNT } from './builtin-skills'

const BUILTIN_MAP = new Map(BUILTIN_SKILL_FILES.map(s => [s.name, s.content]))
const VALID_NAME = /^[a-z0-9][a-z0-9-]{1,60}$/

function overridePath(libraryPath: string, name: string): string {
  if (!VALID_NAME.test(name)) throw new Error(`非法技能名称：${name}`)
  const p = path.join(getEchoDir(libraryPath), 'skills', name, 'SKILL.md')
  return assertInsideEchoDir(libraryPath, p)
}

function parseAndValidate(name: string, raw: string, enabled: boolean, overridden: boolean, callCount: number): EchoSkillMeta {
  if (!VALID_NAME.test(name)) throw new Error(`非法技能名称：${name}`)
  const parsed = matter(raw)
  const fm = parsed.data as Record<string, unknown>
  const fmName = typeof fm.name === 'string' ? fm.name.trim() : name
  if (fmName !== name || !VALID_NAME.test(fmName)) throw new Error(`frontmatter name（${fmName}）必须与技能目录名（${name}）一致`)
  const toolsRaw = Array.isArray(fm.tools) ? fm.tools : []
  const tools = toolsRaw.map(String)
  for (const t of tools) {
    if (!SKILL_TOOL_NAMES.includes(t)) throw new Error(`技能引用了不存在的工具：${t}（可用：${SKILL_TOOL_NAMES.join(', ')}）`)
  }
  const type = fm.type === 'task' ? 'task' : 'context'
  const title = typeof fm.title === 'string' && fm.title.trim() ? fm.title.trim() : name
  const description = typeof fm.description === 'string' && fm.description.trim() ? fm.description.trim() : title
  return { name, title, description, type, tools, enabled, overridden, callCount, content: raw }
}

function readStats(libraryPath: string): Record<string, number> {
  return readJsonSafe<Record<string, number>>(path.join(getEchoDir(libraryPath), 'index', 'skill-stats.json'), {})
}

export function listSkills(libraryPath: string): EchoSkillMeta[] {
  const settings = readEchoSettings(libraryPath)
  const stats = readStats(libraryPath)
  const result: EchoSkillMeta[] = []
  for (const b of BUILTIN_SKILL_FILES) {
    const op = overridePath(libraryPath, b.name)
    const overridden = fs.existsSync(op)
    const raw = overridden ? fs.readFileSync(op, 'utf8') : b.content
    try {
      result.push(parseAndValidate(b.name, raw, !settings.disabledSkills.includes(b.name), overridden, stats[b.name] ?? 0))
    } catch {
      result.push(parseAndValidate(b.name, b.content, !settings.disabledSkills.includes(b.name), false, stats[b.name] ?? 0))
    }
  }
  const skillsDir = path.join(getEchoDir(libraryPath), 'skills')
  for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || BUILTIN_MAP.has(entry.name) || !VALID_NAME.test(entry.name)) continue
    const op = path.join(skillsDir, entry.name, 'SKILL.md')
    if (!fs.existsSync(op)) continue
    try {
      result.push(parseAndValidate(entry.name, fs.readFileSync(op, 'utf8'), !settings.disabledSkills.includes(entry.name), true, stats[entry.name] ?? 0))
    } catch {
      // 跳过无效自定义技能目录
    }
  }
  return result
}

export function getSkillContent(libraryPath: string, name: string): string {
  const s = listSkills(libraryPath).find(x => x.name === name)
  if (!s) throw new Error(`技能不存在：${name}`)
  if (!s.enabled) throw new Error(`技能已停用：${s.title}（可在配置页重新启用）`)
  const stats = readStats(libraryPath)
  writeJsonAtomic(path.join(getEchoDir(libraryPath), 'index', 'skill-stats.json'), { ...stats, [name]: (stats[name] ?? 0) + 1 })
  return s.content
}

export function saveSkillContent(libraryPath: string, name: string, content: string): EchoSkillMeta {
  if (!VALID_NAME.test(name)) throw new Error(`非法技能名称：${name}`)
  const op = overridePath(libraryPath, name)
  assertInsideEchoDir(libraryPath, op)
  const settings = readEchoSettings(libraryPath)
  const meta = parseAndValidate(name, content, !settings.disabledSkills.includes(name), true, 0)
  fs.mkdirSync(path.dirname(op), { recursive: true })
  fs.writeFileSync(op, content, 'utf8')
  return meta
}

export function resetSkillOverride(libraryPath: string, name: string): EchoSkillMeta {
  const op = overridePath(libraryPath, name)
  if (fs.existsSync(op)) fs.unlinkSync(op)
  const dir = path.dirname(op)
  try { if (fs.readdirSync(dir).length === 0 && !BUILTIN_MAP.has(name)) fs.rmdirSync(dir) } catch { /* ignore */ }
  const found = listSkills(libraryPath).find(s => s.name === name)
  if (!found) throw new Error(`恢复默认后未找到技能：${name}`)
  return found
}

export function createSkill(libraryPath: string, input: { name: string; title: string; description: string; type: 'context' | 'task' }): EchoSkillMeta {
  const name = input.name.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '')
  if (!VALID_NAME.test(name)) throw new Error('英文标识需为小写字母/数字/短横线（至少 2 位）')
  if (BUILTIN_MAP.has(name) || fs.existsSync(overridePath(libraryPath, name))) throw new Error(`技能已存在：${name}`)
  const body = [
    '---', `name: ${name}`, `title: ${input.title.trim() || name}`, `description: ${(input.description || input.title || name).replace(/\n/g, ' ')}`,
    `type: ${input.type === 'context' ? 'context' : 'task'}`, 'tools: []', '---',
    `# ${input.title.trim() || name}`, '- 在这里写清楚什么时候用这个技能、怎么调用工具、输出什么格式。',
  ].join('\n')
  return saveSkillContent(libraryPath, name, body)
}

export function toggleSkill(libraryPath: string, name: string, enabled: boolean): EchoSkillMeta[] {
  const s = readEchoSettings(libraryPath)
  const set = new Set(s.disabledSkills)
  if (enabled) set.delete(name)
  else set.add(name)
  writeJsonAtomic(path.join(getEchoDir(libraryPath), 'settings.json'), { ...s, disabledSkills: [...set] })
  return listSkills(libraryPath)
}

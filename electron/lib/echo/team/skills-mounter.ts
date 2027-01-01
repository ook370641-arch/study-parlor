import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { listSkills } from '../skills'
import { getEchoDir } from '../storage'

export function getRuntimeBaseDir(libraryPath?: string): string {
  return process.env.ECHO_TEAM_RUNTIME_DIR?.trim() || (libraryPath
    ? path.join(getEchoDir(libraryPath), 'runtime')
    : path.join(os.homedir(), '.studyparlor', 'echo-team-runtime'))
}

export const TEAM_CREATE_AGENT_SKILL = 'create-agent'

/** 团队基建技能：对所有 Agent 线程强制附带（不修改用户 agent.json 里的勾选列表）；技能页手动停用仍生效。 */
export function teamSkillNamesForAgent(skillNames: readonly string[] | undefined): string[] {
  return Array.from(new Set([...(skillNames || []), TEAM_CREATE_AGENT_SKILL]))
}

export function materializeThreadSkills(libraryPath: string, threadId: string, skillNames: string[], options?: { includeCodexSystemSkills?: boolean }): { rootDir: string; names: string[]; skillPaths: string[] } {
  const safeThread = threadId.replace(/[^a-zA-Z0-9-]/g, '-')
  const rootDir = path.join(getRuntimeBaseDir(libraryPath), 'skills', safeThread)
  fs.rmSync(rootDir, { recursive: true, force: true })
  fs.mkdirSync(rootDir, { recursive: true })
  const selected = new Set(skillNames)
  const wanted = listSkills(libraryPath).filter(s => s.enabled && selected.has(s.name))
  for (const s of wanted) {
    if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(s.name)) continue
    const dest = path.join(rootDir, s.name)
    fs.mkdirSync(dest, { recursive: true })
    fs.writeFileSync(path.join(dest, 'SKILL.md'), s.content, 'utf8')
    // 同步可能存在的技能附属资源目录（如果该技能在自定义 skills/ 下有对应目录）
    const candidates = [
      path.join(getEchoDir(libraryPath), 'skills', s.name),
    ]
    for (const src of candidates) {
      if (!fs.existsSync(src) || !fs.statSync(src).isDirectory()) continue
      for (const sub of ['references', 'scripts', 'assets']) {
        const sp = path.join(src, sub)
        if (fs.existsSync(sp) && fs.statSync(sp).isDirectory()) fs.cpSync(sp, path.join(dest, sub), { recursive: true })
      }
    }
  }
  void options
  return {
    rootDir,
    names: wanted.map(s => s.name),
    skillPaths: wanted.map(s => path.join(rootDir, s.name, 'SKILL.md')),
  }
}

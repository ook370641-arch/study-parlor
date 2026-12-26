import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export type ResolvedCommand = { program: string; prefixArgs: string[] }

let shellPathCache: string | null = null
function hydratedPathEnv(): string {
  const base = process.env.PATH || ''
  if (process.platform === 'win32') return base
  if (!shellPathCache) {
    try {
      const shell = process.env.SHELL || '/bin/zsh'
      const out = execFileSync(shell, ['-ilc', 'printf "%s" "$PATH"'], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).trim()
      if (out) shellPathCache = out
    } catch { /* fallback to process PATH */ }
  }
  return shellPathCache ? `${shellPathCache}${path.delimiter}${base}` : base
}

export function parseCommandLine(raw: string): { program: string; prefixArgs: string[] } | null {
  const s = raw.trim()
  if (!s) return null
  const tokens: string[] = []
  let cur = '', quote = '', started = false
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (quote) {
      if (ch === quote) quote = ''
      else if (ch === '\\' && quote === '"' && s[i + 1] === '"') cur += s[++i]
      else cur += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch; started = true
    } else if (ch === '\\' && i + 1 < s.length) {
      const next = s[i + 1]
      if (next === '"' || next === "'" || /\s/.test(next)) cur += s[++i]
      else cur += ch
      started = true
    } else if (/\s/.test(ch)) {
      if (cur || started) tokens.push(cur)
      cur = ''; started = false
    } else {
      cur += ch; started = true
    }
  }
  if (cur || started) tokens.push(cur)
  if (!tokens.length) return null
  return { program: tokens[0], prefixArgs: tokens.slice(1) }
}

export function getHydratedPathEnv(): string { return hydratedPathEnv() }

let cachedAuto: ResolvedCommand | null = null
export function clearCodexCommandCache(): void { cachedAuto = null; shellPathCache = null }

export function resolveCodexCommand(override?: string): ResolvedCommand {
  const ov = override?.trim() || process.env.ECHO_CODEX_COMMAND?.trim() || ''
  if (ov) {
    const parsed = parseCommandLine(ov)
    if (!parsed) throw new Error('Codex 命令覆盖格式无效')
    // 允许测试用 .mjs/.js 脚本直接作为命令入口
    if (/\.(mjs|cjs|js)$/.test(parsed.program)) {
      return { program: process.execPath, prefixArgs: [parsed.program, ...parsed.prefixArgs] }
    }
    return parsed
  }
  if (cachedAuto && fs.existsSync(cachedAuto.program)) return cachedAuto
  const pathEnv = hydratedPathEnv()
  const names = process.platform === 'win32' ? ['codex.cmd', 'codex.exe', 'codex'] : ['codex']
  for (const dir of pathEnv.split(path.delimiter).filter(Boolean)) {
    for (const name of names) {
      const p = path.join(dir, name)
      try {
        if (fs.existsSync(p) && fs.statSync(p).isFile()) {
          cachedAuto = { program: p, prefixArgs: [] }
          return cachedAuto
        }
      } catch { /* next */ }
    }
  }
  const extraDirs = [path.join(os.homedir(), '.local', 'bin'), '/usr/local/bin', '/opt/homebrew/bin']
  for (const dir of extraDirs) {
    const p = path.join(dir, 'codex')
    if (fs.existsSync(p)) { cachedAuto = { program: p, prefixArgs: [] }; return cachedAuto }
  }
  // 裸名兜底（让 spawn 报错给出清晰诊断）
  return { program: 'codex', prefixArgs: [] }
}

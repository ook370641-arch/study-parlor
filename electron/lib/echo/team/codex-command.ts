import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export type ResolvedCommand = { program: string; prefixArgs: string[] }

let shellPathCache: string | null = null

function expandEnvString(raw: string): string {
  return raw.replace(/%([^%]+)%/g, (m, name: string) => process.env[name] || process.env[name.toUpperCase()] || m)
}

function windowsExtraDirs(): string[] {
  const dirs = [
    path.join(os.homedir(), 'npm-global'),
    path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'npm'),
    path.join(os.homedir(), '.local', 'bin'),
  ]
  const winApps = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'WindowsApps')
  try {
    for (const entry of fs.readdirSync(winApps)) {
      if (entry.startsWith('OpenAI.Codex_')) dirs.unshift(path.join(winApps, entry, 'app', 'resources'))
    }
  } catch { /* WindowsApps 目录无权限枚举时走注册表 PATH / where.exe */ }
  return dirs
}

function readWindowsRegistryPath(): string {
  if (process.platform !== 'win32') return ''
  const regExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe')
  if (!fs.existsSync(regExe)) return ''
  const out: string[] = []
  const keys = [
    'HKCU\\Environment',
    'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment',
  ]
  for (const key of keys) {
    try {
      const text = execFileSync(regExe, ['query', key, '/v', 'Path'], { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] })
      for (const line of text.split(/\r?\n/)) {
        const m = /^\s*Path\s+REG_(?:EXPAND_)?SZ\s+(.+)$/i.exec(line)
        if (m) out.push(expandEnvString(m[1].trim()))
      }
    } catch { /* next */ }
  }
  return out.join(path.delimiter)
}

function hydratedPathEnv(): string {
  const base = process.env.PATH || ''
  if (process.platform === 'win32') {
    const extra = [...windowsExtraDirs(), ...readWindowsRegistryPath().split(path.delimiter)]
    return [...new Set([...base.split(path.delimiter), ...extra].map(s => s.trim()).filter(Boolean))].join(path.delimiter)
  }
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
  const names = process.platform === 'win32' ? ['codex.exe', 'codex.cmd', 'codex'] : ['codex']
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
  const extraDirs = process.platform === 'win32'
    ? windowsExtraDirs()
    : [path.join(os.homedir(), '.local', 'bin'), '/usr/local/bin', '/opt/homebrew/bin']
  for (const dir of extraDirs) {
    const p = path.join(dir, process.platform === 'win32' ? 'codex.exe' : 'codex')
    if (fs.existsSync(p)) { cachedAuto = { program: p, prefixArgs: [] }; return cachedAuto }
  }
  if (process.platform === 'win32') {
    try {
      const out = execFileSync('where.exe', ['codex'], {
        encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'],
        env: { ...process.env, PATH: pathEnv },
      })
      const hits = out.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
      const exeHit = hits.find(p => p.toLowerCase().endsWith('.exe') && fs.existsSync(p)) || hits.find(p => fs.existsSync(p))
      if (exeHit) { cachedAuto = { program: exeHit, prefixArgs: [] }; return cachedAuto }
    } catch { /* fallback below */ }
  }
  // 裸名兜底（让 spawn 报错给出清晰诊断）
  return { program: 'codex', prefixArgs: [] }
}

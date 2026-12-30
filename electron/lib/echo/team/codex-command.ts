import { execFile, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export type ResolvedCommand = { program: string; prefixArgs: string[] }

export type CodexExecFileRunner = (file: string, args: string[], options: Record<string, unknown>) => Buffer | string | Promise<Buffer | string>
let execFileRunnerForTest: CodexExecFileRunner | null = null
export function setCodexCommandExecFileRunnerForTest(runner: CodexExecFileRunner | null): void {
  execFileRunnerForTest = runner
}

function runExecFile(file: string, args: string[], options: Record<string, unknown>): Buffer {
  const raw = execFileRunnerForTest
    ? execFileRunnerForTest(file, args, options)
    : execFileSync(file, args, options)
  if (raw instanceof Promise) throw new Error('同步 Codex 命令解析不能混用异步测试 runner')
  const out = raw
  return Buffer.isBuffer(out) ? out : Buffer.from(String(out ?? ''), 'utf8')
}

function runExecFileAsync(file: string, args: string[], options: Record<string, unknown>): Promise<Buffer> {
  if (execFileRunnerForTest) {
    const run = execFileRunnerForTest
    return Promise.resolve()
      .then(() => run(file, args, options))
      .then(out => Buffer.isBuffer(out) ? out : Buffer.from(String(out ?? ''), 'utf8'))
  }
  return new Promise((resolve, reject) => {
    execFile(file, args, {
      encoding: 'buffer',
      timeout: typeof options.timeout === 'number' ? options.timeout : 3000,
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024,
      env: options.env as NodeJS.ProcessEnv | undefined,
    }, (err, stdout) => {
      if (err) reject(err)
      else resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(String(stdout ?? ''), 'utf8'))
    })
  })
}

let shellPathCache: string | null = null
let hydratedPathCache: { key: string; value: string } | null = null

function expandEnvString(raw: string): string {
  return raw.replace(/%([^%]+)%/g, (m, name: string) => process.env[name] || process.env[name.toUpperCase()] || m)
}

function decodeWindowsConsoleOutput(buf: Buffer): string {
  const utf8 = buf.toString('utf8')
  if (!utf8.includes('�')) return utf8
  try { return new TextDecoder('gb18030').decode(buf) } catch { return utf8 }
}

function sourceCodexHomeDir(): string {
  return process.env.ECHO_SOURCE_CODEX_HOME?.trim() || process.env.CODEX_HOME?.trim() || path.join(os.homedir(), '.codex')
}

function windowsExtraDirs(preloadedWinAppsEntries?: string[]): string[] {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
  const standaloneCurrent = path.join(sourceCodexHomeDir(), 'packages', 'standalone', 'current')
  const dirs = [
    // 官方 install.ps1 默认可见 bin 目录与自定义 CODEX_INSTALL_DIR
    ...(process.env.CODEX_INSTALL_DIR?.trim() ? [process.env.CODEX_INSTALL_DIR.trim()] : []),
    path.join(localAppData, 'Programs', 'OpenAI', 'Codex', 'bin'),
    // 官方 install.ps1 的 standalone 版本目录（新 bin/codex.exe 与旧根目录 codex.exe 布局）
    path.join(standaloneCurrent, 'bin'),
    standaloneCurrent,
    path.join(os.homedir(), '.codex', 'bin'),
    path.join(os.homedir(), 'npm-global'),
    path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'npm'),
    path.join(os.homedir(), '.local', 'bin'),
    path.join(localAppData, 'Microsoft', 'WindowsApps'),
  ]
  const winApps = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'WindowsApps')
  if (preloadedWinAppsEntries) {
    for (const entry of preloadedWinAppsEntries) {
      if (entry.startsWith('OpenAI.Codex_')) dirs.unshift(path.join(winApps, entry, 'app', 'resources'))
    }
  } else {
    try {
      for (const entry of fs.readdirSync(winApps)) {
        if (entry.startsWith('OpenAI.Codex_')) dirs.unshift(path.join(winApps, entry, 'app', 'resources'))
      }
    } catch { /* WindowsApps 目录无权限枚举时走注册表 PATH / where.exe */ }
  }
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
      const buf = runExecFile(regExe, ['query', key, '/v', 'Path'], { encoding: 'buffer', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] })
      for (const line of decodeWindowsConsoleOutput(buf).split(/\r?\n/)) {
        const m = /^\s*Path\s+REG_(?:EXPAND_)?SZ\s+(.+)$/i.exec(line)
        if (m) out.push(expandEnvString(m[1].trim()))
      }
    } catch { /* next */ }
  }
  return out.join(path.delimiter)
}

function executableNames(baseName: string): string[] {
  if (process.platform !== 'win32') return [baseName]
  if (/\.(exe|cmd|bat)$/i.test(baseName)) return [baseName]
  return [`${baseName}.exe`, `${baseName}.cmd`, `${baseName}.bat`, baseName]
}

function findInDirs(dirs: string[], baseName: string): string | null {
  const names = executableNames(baseName)
  for (const dir of dirs.filter(Boolean)) {
    for (const name of names) {
      const p = path.join(dir, name)
      try {
        if (fs.existsSync(p) && fs.statSync(p).isFile()) return p
      } catch { /* next */ }
    }
  }
  return null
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
      const out = runExecFile(shell, ['-ilc', 'printf "%s" "$PATH"'], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8').trim()
      if (out) shellPathCache = out
    } catch { /* fallback to process PATH */ }
  }
  return shellPathCache ? `${shellPathCache}${path.delimiter}${base}` : base
}

function findCodexInAppPaths(): string | null {
  const keys = [
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\codex.exe',
    'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\codex.exe',
  ]
  for (const key of keys) {
    try {
      const buf = runExecFile('reg.exe', ['query', key, '/ve'], {
        encoding: 'buffer', timeout: 2000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
      })
      for (const line of decodeWindowsConsoleOutput(buf).split(/\r?\n/)) {
        const m = /REG_SZ\s+(.+)$/.exec(line.trim())
        if (!m) continue
        const candidate = m[1].trim().replace(/^"|"$/g, '')
        if (candidate && fs.existsSync(candidate)) return candidate
      }
    } catch { /* next */ }
  }
  return null
}

function findMsixCodexExe(): string | null {
  try {
    const buf = runExecFile('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; (Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation',
    ], {
      encoding: 'buffer', timeout: 8000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    })
    const utf8 = buf.toString('utf8').replace(/^\uFEFF/, '')
    const decoded = utf8.includes('\uFFFD')
      ? decodeWindowsConsoleOutput(buf).replace(/^\uFEFF/, '')
      : utf8
    const lines = decoded.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    const installLocation = lines[lines.length - 1]
    if (!installLocation) return null
    const exe = path.join(installLocation, 'app', 'resources', 'codex.exe')
    return fs.existsSync(exe) ? exe : null
  } catch { return null }
}

function isWindowsAppsCodexPath(p: string): boolean {
  return /WindowsApps[\\/]+OpenAI\.Codex_/i.test(p)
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
export function clearCodexCommandCache(): void { cachedAuto = null; shellPathCache = null; hydratedPathCache = null }

async function isFileAsync(p: string): Promise<boolean> {
  try { return (await fs.promises.stat(p)).isFile() } catch { return false }
}

async function windowsExtraDirsAsync(): Promise<string[]> {
  const winApps = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'WindowsApps')
  let entries: string[] = []
  try { entries = await fs.promises.readdir(winApps) } catch { /* 无权限时走 PATH/where/MSIX */ }
  return windowsExtraDirs(entries)
}

async function readWindowsRegistryPathAsync(): Promise<string> {
  if (process.platform !== 'win32') return ''
  const regExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe')
  try { await fs.promises.access(regExe) } catch { return '' }
  const keys = [
    'HKCU\\Environment',
    'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment',
  ]
  const bufs = await Promise.all(keys.map(key =>
    runExecFileAsync(regExe, ['query', key, '/v', 'Path'], { encoding: 'buffer', timeout: 2000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
      .catch(() => null),
  ))
  const out: string[] = []
  for (const buf of bufs) {
    if (!buf) continue
    for (const line of decodeWindowsConsoleOutput(buf).split(/\r?\n/)) {
      const m = /^\s*Path\s+REG_(?:EXPAND_)?SZ\s+(.+)$/i.exec(line)
      if (m) out.push(expandEnvString(m[1].trim()))
    }
  }
  return out.join(path.delimiter)
}

export async function getHydratedPathEnvAsync(): Promise<string> {
  const base = process.env.PATH || ''
  if (process.platform === 'win32') {
    const key = [base, process.env.CODEX_INSTALL_DIR || '', process.env.APPDATA || '', process.env.LOCALAPPDATA || '', sourceCodexHomeDir(), os.homedir()].join('|')
    if (hydratedPathCache && hydratedPathCache.key === key) return hydratedPathCache.value
    const [dirs, regPath] = await Promise.all([windowsExtraDirsAsync(), readWindowsRegistryPathAsync()])
    const value = [...new Set([...base.split(path.delimiter), ...dirs, ...regPath.split(path.delimiter)].map(s => s.trim()).filter(Boolean))].join(path.delimiter)
    hydratedPathCache = { key, value }
    return value
  }
  if (!shellPathCache) {
    try {
      const shell = process.env.SHELL || '/bin/zsh'
      const out = (await runExecFileAsync(shell, ['-ilc', 'printf "%s" "$PATH"'], { timeout: 3000 })).toString('utf8').trim()
      if (out) shellPathCache = out
    } catch { /* fallback to process PATH */ }
  }
  return shellPathCache ? `${shellPathCache}${path.delimiter}${base}` : base
}

async function findInDirsAsync(dirs: string[], baseName: string): Promise<string | null> {
  const names = executableNames(baseName)
  for (const dir of dirs.filter(Boolean)) {
    const hits = await Promise.all(names.map(async name => {
      const p = path.join(dir, name)
      return (await isFileAsync(p)) ? p : null
    }))
    const found = hits.find(Boolean)
    if (found) return found
  }
  return null
}

async function findCodexInAppPathsAsync(): Promise<string | null> {
  const keys = [
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\codex.exe',
    'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\codex.exe',
  ]
  for (const key of keys) {
    try {
      const buf = await runExecFileAsync('reg.exe', ['query', key, '/ve'], { encoding: 'buffer', timeout: 2000, windowsHide: true })
      for (const line of decodeWindowsConsoleOutput(buf).split(/\r?\n/)) {
        const m = /REG_SZ\s+(.+)$/.exec(line.trim())
        if (!m) continue
        const candidate = m[1].trim().replace(/^"|"$/g, '')
        if (candidate && await isFileAsync(candidate)) return candidate
      }
    } catch { /* next */ }
  }
  return null
}

async function findMsixCodexExeAsync(): Promise<string | null> {
  try {
    const buf = await runExecFileAsync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; (Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation',
    ], { encoding: 'buffer', timeout: 8000, windowsHide: true })
    const utf8 = buf.toString('utf8').replace(/^\uFEFF/, '')
    const decoded = utf8.includes('\uFFFD') ? decodeWindowsConsoleOutput(buf).replace(/^\uFEFF/, '') : utf8
    const lines = decoded.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    const installLocation = lines[lines.length - 1]
    if (!installLocation) return null
    const exe = path.join(installLocation, 'app', 'resources', 'codex.exe')
    return (await isFileAsync(exe)) ? exe : null
  } catch { return null }
}

/**
 * 与 resolveCodexCommand 决策顺序一致的异步版本：
 * PowerShell Get-AppxPackage / reg / where 全部走 execFile 异步子进程，
 * 绝不在 Electron 主进程事件循环上做 execFileSync。
 */
export async function resolveCodexCommandAsync(override?: string): Promise<ResolvedCommand> {
  const ov = override?.trim() || process.env.ECHO_CODEX_COMMAND?.trim() || ''
  if (ov) {
    if (await isFileAsync(ov)) {
      if (/\.(mjs|cjs|js)$/.test(ov)) return { program: process.execPath, prefixArgs: [ov] }
      return { program: ov, prefixArgs: [] }
    }
    const parsed = parseCommandLine(ov)
    if (!parsed) throw new Error('Codex 命令覆盖格式无效')
    if (!await isFileAsync(parsed.program) && (isWindowsAppsCodexPath(parsed.program) || isWindowsAppsCodexPath(ov))) {
      console.warn(`[codex-command] 配置的 Codex 路径已失效（可能已自动更新），改为自动发现: ${parsed.program}`)
    } else {
      if (/\.(mjs|cjs|js)$/.test(parsed.program)) {
        return { program: process.execPath, prefixArgs: [parsed.program, ...parsed.prefixArgs] }
      }
      if (!/[\\/]/.test(parsed.program)) {
        const found = await findInDirsAsync((await getHydratedPathEnvAsync()).split(path.delimiter), parsed.program)
        if (found) return { program: found, prefixArgs: parsed.prefixArgs }
      }
      return parsed
    }
  }
  if (cachedAuto && await isFileAsync(cachedAuto.program)) return cachedAuto
  const pathEnv = await getHydratedPathEnvAsync()
  const extraDirs = process.platform === 'win32'
    ? await windowsExtraDirsAsync()
    : [path.join(os.homedir(), '.local', 'bin'), '/usr/local/bin', '/opt/homebrew/bin']
  const searchDirs = [...pathEnv.split(path.delimiter), ...extraDirs]
  const hit = await findInDirsAsync(searchDirs, 'codex')
  if (hit) {
    cachedAuto = { program: hit, prefixArgs: [] }
    return cachedAuto
  }
  if (process.platform === 'win32') {
    try {
      const out = await runExecFileAsync('where.exe', ['codex'], { encoding: 'buffer', timeout: 3000, env: { ...process.env, PATH: pathEnv } })
      const hits = decodeWindowsConsoleOutput(out).split(/\r?\n/).map(s => s.trim()).filter(Boolean)
      const exeHit = hits.find(p => p.toLowerCase().endsWith('.exe')) || hits[0]
      if (exeHit && await isFileAsync(exeHit)) {
        cachedAuto = { program: exeHit, prefixArgs: [] }
        return cachedAuto
      }
    } catch { /* fallback below */ }
    const appPathHit = await findCodexInAppPathsAsync()
    if (appPathHit) { cachedAuto = { program: appPathHit, prefixArgs: [] }; return cachedAuto }
    const msixHit = await findMsixCodexExeAsync()
    if (msixHit) { cachedAuto = { program: msixHit, prefixArgs: [] }; return cachedAuto }
  }
  return { program: 'codex', prefixArgs: [] }
}

export function resolveCodexCommand(override?: string): ResolvedCommand {
  const ov = override?.trim() || process.env.ECHO_CODEX_COMMAND?.trim() || ''
  if (ov) {
    // 完整存在的文件路径（尤其未加引号的含空格路径）不按空格拆分，直接作为入口
    let directFile = false
    try { directFile = fs.existsSync(ov) && fs.statSync(ov).isFile() } catch { directFile = false }
    if (directFile) {
      if (/\.(mjs|cjs|js)$/.test(ov)) return { program: process.execPath, prefixArgs: [ov] }
      return { program: ov, prefixArgs: [] }
    }
    const parsed = parseCommandLine(ov)
    if (!parsed) throw new Error('Codex 命令覆盖格式无效')
    if (!fs.existsSync(parsed.program) && (isWindowsAppsCodexPath(parsed.program) || isWindowsAppsCodexPath(ov))) {
      console.warn(`[codex-command] 配置的 Codex 路径已失效（可能已自动更新），改为自动发现: ${parsed.program}`)
    } else {
      // 允许测试用 .mjs/.js 脚本直接作为命令入口
      if (/\.(mjs|cjs|js)$/.test(parsed.program)) {
        return { program: process.execPath, prefixArgs: [parsed.program, ...parsed.prefixArgs] }
      }
      // 裸命令名（如用户填了 "codex"）也先解析成 PATH / 常见安装目录里的完整路径，避免 GUI 环境 spawn ENOENT
      if (!/[\\/]/.test(parsed.program)) {
        const found = findInDirs(hydratedPathEnv().split(path.delimiter), parsed.program)
        if (found) return { program: found, prefixArgs: parsed.prefixArgs }
      }
      return parsed
    }
  }
  if (cachedAuto && fs.existsSync(cachedAuto.program)) return cachedAuto
  const pathEnv = hydratedPathEnv()
  const extraDirs = process.platform === 'win32'
    ? windowsExtraDirs()
    : [path.join(os.homedir(), '.local', 'bin'), '/usr/local/bin', '/opt/homebrew/bin']
  const searchDirs = [...pathEnv.split(path.delimiter), ...extraDirs]
  const hit = findInDirs(searchDirs, 'codex')
  if (hit) {
    cachedAuto = { program: hit, prefixArgs: [] }
    return cachedAuto
  }
  if (process.platform === 'win32') {
    try {
      const out = runExecFile('where.exe', ['codex'], {
        encoding: 'buffer', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'],
        env: { ...process.env, PATH: pathEnv },
      })
      const hits = decodeWindowsConsoleOutput(out).split(/\r?\n/).map(s => s.trim()).filter(Boolean)
      const exeHit = hits.find(p => p.toLowerCase().endsWith('.exe') && fs.existsSync(p)) || hits.find(p => fs.existsSync(p))
      if (exeHit) { cachedAuto = { program: exeHit, prefixArgs: [] }; return cachedAuto }
    } catch { /* fallback below */ }
    const appPathHit = findCodexInAppPaths()
    if (appPathHit) { cachedAuto = { program: appPathHit, prefixArgs: [] }; return cachedAuto }
    const msixHit = findMsixCodexExe()
    if (msixHit) { cachedAuto = { program: msixHit, prefixArgs: [] }; return cachedAuto }
  }
  // 裸名兜底（让 spawn 报错给出清晰诊断）
  return { program: 'codex', prefixArgs: [] }
}

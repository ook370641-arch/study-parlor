import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { getEchoDir } from '../storage'
import { isEchoDemoActive } from '../demo-sandbox'

export function getEchoCodexHome(libraryPath?: string, override?: string): string {
  return override?.trim() || process.env.ECHO_CODEX_HOME?.trim() || (libraryPath
    ? path.join(getEchoDir(libraryPath), 'runtime', 'codex-home')
    : path.join(os.homedir(), '.studyparlor', 'echo-codex-home'))
}

export function getEchoCodexHomeStatus(libraryPath?: string, override?: string): { codexHome: string; authPresent: boolean } {
  const home = getEchoCodexHome(libraryPath, override)
  return { codexHome: home, authPresent: fs.existsSync(path.join(home, 'auth.json')) }
}

export type EchoCodexHomePrepared = { codexHome: string; disabledMcpNames: string[]; authPresent: boolean }

export function readSystemCodexHome(): string {
  return process.env.ECHO_SOURCE_CODEX_HOME?.trim() || process.env.CODEX_HOME?.trim() || path.join(os.homedir(), '.codex')
}

/** TOML 段名提取（只扫段头，不解析配置值；支持 [mcp_servers.foo] 与 [mcp_servers."my name"]）。 */
export function extractMcpServerNames(toml: string): string[] {
  const names = new Set<string>()
  const re = /^\s*\[\s*mcp_servers\s*\.\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))\s*\]/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(toml))) {
    const name = m[1] || m[2] || m[3]
    if (name) names.add(name)
  }
  return [...names]
}

/**
 * 在 Echo CODEX_HOME 的 config.toml 中强制关闭 Codex 原生自动记忆（memories_v2）：
 * [features] memories = false，[memories] generate_memories = false / use_memories = false。
 * 只改对应段的对应键行，其他节与键原样保留；段/键不存在时自动补齐。老板事实统一走 owner-facts.json 确认制。
 */
/** Echo 独立拉起 headless codex app-server 时没有 Codex Desktop 的 elevated provisioning 服务管道，
 * 继承 [windows] sandbox = "elevated" 会让 exec_command 永久挂起或报 provisioning unavailable；强制改 unelevated。 */
export function forceWindowsUnelevatedSandboxInToml(toml: string): string {
  const src = String(toml || '').replace(/\r\n/g, '\n')
  const lines = src.split('\n')
  const out: string[] = []
  let section: string | null = null
  let sawWindows = false, wroteSandbox = false
  const headerRe = /^\s*\[([A-Za-z0-9_.-]+)\]\s*(?:#.*)?$/
  for (const line of lines) {
    const hm = line.match(headerRe)
    if (hm) {
      if (section === 'windows' && !wroteSandbox) out.push('sandbox = "unelevated"')
      section = hm[1]
      if (section === 'windows') sawWindows = true
      out.push(line)
      continue
    }
    if (section === 'windows' && /^\s*sandbox\s*=/.test(line)) {
      out.push('sandbox = "unelevated"')
      wroteSandbox = true
      continue
    }
    out.push(line)
  }
  if (!sawWindows) {
    if (out.length && out[out.length - 1].trim() !== '') out.push('')
    out.push('[windows]', 'sandbox = "unelevated"')
  }
  return out.join('\n')
}

export function disableCodexNativeMemoriesInToml(toml: string): string {
  const lines = String(toml || '').replace(/\r\n/g, '\n').split('\n')
  const out: string[] = []
  let section: string | null = null
  let inTriple: '"""' | "'''" | null = null
  const done = { featuresMemories: false, genMemories: false, useMemories: false }
  let sawFeatures = false
  let sawMemories = false

  const flushMissingForSection = () => {
    if (section === 'features' && !done.featuresMemories) { out.push('memories = false'); done.featuresMemories = true }
    if (section === 'memories') {
      if (!done.genMemories) { out.push('generate_memories = false'); done.genMemories = true }
      if (!done.useMemories) { out.push('use_memories = false'); done.useMemories = true }
    }
  }

  const headerRe = /^\s*\[([A-Za-z0-9_.-]+)\]\s*(?:#.*)?$/
  for (const line of lines) {
    if (inTriple) {
      out.push(line)
      if (line.includes(inTriple)) inTriple = null
      continue
    }
    const triMatch = line.match(/"""|'''/g)
    if (triMatch && triMatch.length % 2 === 1) inTriple = triMatch[0] as '"""' | "'''"

    const hm = line.match(headerRe)
    if (hm) {
      flushMissingForSection()
      section = hm[1]
      if (section === 'features') sawFeatures = true
      if (section === 'memories') sawMemories = true
      out.push(line)
      continue
    }
    if (section === 'features' && /^\s*memories\s*=/.test(line)) {
      out.push('memories = false')
      done.featuresMemories = true
      continue
    }
    if (section === 'memories' && /^\s*generate_memories\s*=/.test(line)) {
      out.push('generate_memories = false')
      done.genMemories = true
      continue
    }
    if (section === 'memories' && /^\s*use_memories\s*=/.test(line)) {
      out.push('use_memories = false')
      done.useMemories = true
      continue
    }
    out.push(line)
  }
  flushMissingForSection()
  while (out.length && out[out.length - 1] === '') out.pop()
  if (!sawFeatures || !done.featuresMemories) out.push('', '[features]', 'memories = false')
  if (!sawMemories || !done.genMemories || !done.useMemories) {
    out.push('', '[memories]')
    if (!done.genMemories) out.push('generate_memories = false')
    if (!done.useMemories) out.push('use_memories = false')
  }
  return out.join('\n') + '\n'
}

export function prepareEchoCodexHome(opts?: { libraryPath?: string; codexHome?: string; sourceHome?: string; resyncAuth?: boolean; legacyHomeOverride?: string }): EchoCodexHomePrepared {
  const home = getEchoCodexHome(opts?.libraryPath, opts?.codexHome)
  const usingLibraryDefault = !!opts?.libraryPath && !opts?.codexHome?.trim() && !process.env.ECHO_CODEX_HOME?.trim()
  const legacyHome = opts?.legacyHomeOverride || path.join(os.homedir(), '.studyparlor', 'echo-codex-home')
  // demo 沙盒期间绝不把旧 legacy home 的 sessions/archived_sessions 会话历史迁入沙盒
  if (usingLibraryDefault && !isEchoDemoActive() && fs.existsSync(legacyHome) && path.resolve(legacyHome) !== path.resolve(home)) {
    fs.mkdirSync(home, { recursive: true, mode: 0o700 })
    for (const rel of ['auth.json', 'config.toml', 'sessions', 'archived_sessions']) {
      const from = path.join(legacyHome, rel)
      const to = path.join(home, rel)
      if (fs.existsSync(from) && !fs.existsSync(to)) {
        try { fs.cpSync(from, to, { recursive: true }) } catch { /* 单项迁移失败由下面初始化兜底 */ }
      }
    }
  }
  fs.mkdirSync(home, { recursive: true, mode: 0o700 })
  try { fs.chmodSync(home, 0o700) } catch { /* ignore */ }
  const srcHome = opts?.sourceHome || readSystemCodexHome()
  const srcAuth = path.join(srcHome, 'auth.json')
  const dstAuth = path.join(home, 'auth.json')
  // 首次或显式重同步时复制认证；之后保留 Echo 自己较新的 token（防旧文件覆盖已刷新的 refresh token）。
  if (fs.existsSync(srcAuth) && (!fs.existsSync(dstAuth) || opts?.resyncAuth)) {
    fs.copyFileSync(srcAuth, dstAuth)
    try { fs.chmodSync(dstAuth, 0o600) } catch { /* ignore */ }
  }

  const dstConfig = path.join(home, 'config.toml')
  if (!fs.existsSync(dstConfig)) {
    const srcConfig = path.join(srcHome, 'config.toml')
    if (fs.existsSync(srcConfig)) fs.copyFileSync(srcConfig, dstConfig)
    else fs.writeFileSync(dstConfig, '# Echo 专属 Codex 配置（模型 provider 同步自本机首次初始化）\n', 'utf8')
  }
  // 注：即使 Codex 桌面端/终端运行期间刷新了 ~/.codex/auth.json，只要 Echo 自己的 auth.json 还存在就不盲覆盖。
  let toml = fs.existsSync(dstConfig) ? fs.readFileSync(dstConfig, 'utf8') : ''
  const withMemoriesOff = forceWindowsUnelevatedSandboxInToml(disableCodexNativeMemoriesInToml(toml))
  if (withMemoriesOff !== toml) {
    fs.writeFileSync(dstConfig, withMemoriesOff, 'utf8')
    toml = withMemoriesOff
  }
  return {
    codexHome: home,
    disabledMcpNames: extractMcpServerNames(toml),
    authPresent: fs.existsSync(dstAuth),
  }
}

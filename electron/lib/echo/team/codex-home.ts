import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export function getEchoCodexHome(libraryPath?: string, override?: string): string {
  return override?.trim() || process.env.ECHO_CODEX_HOME?.trim() || (libraryPath
    ? path.join(libraryPath, '点亮灯火', 'runtime', 'codex-home')
    : path.join(os.homedir(), '.studyparlor', 'echo-codex-home'))
}

export function getEchoCodexHomeStatus(libraryPath?: string, override?: string): { codexHome: string; authPresent: boolean } {
  const home = getEchoCodexHome(libraryPath, override)
  return { codexHome: home, authPresent: fs.existsSync(path.join(home, 'auth.json')) }
}

export type EchoCodexHomePrepared = { codexHome: string; disabledMcpNames: string[]; authPresent: boolean }

function readSystemCodexHome(): string {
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

export function prepareEchoCodexHome(opts?: { libraryPath?: string; codexHome?: string; sourceHome?: string; resyncAuth?: boolean; legacyHomeOverride?: string }): EchoCodexHomePrepared {
  const home = getEchoCodexHome(opts?.libraryPath, opts?.codexHome)
  const usingLibraryDefault = !!opts?.libraryPath && !opts?.codexHome?.trim() && !process.env.ECHO_CODEX_HOME?.trim()
  const legacyHome = opts?.legacyHomeOverride || path.join(os.homedir(), '.studyparlor', 'echo-codex-home')
  if (usingLibraryDefault && fs.existsSync(legacyHome) && path.resolve(legacyHome) !== path.resolve(home)) {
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
  const toml = fs.existsSync(dstConfig) ? fs.readFileSync(dstConfig, 'utf8') : ''
  return {
    codexHome: home,
    disabledMcpNames: extractMcpServerNames(toml),
    authPresent: fs.existsSync(dstAuth),
  }
}

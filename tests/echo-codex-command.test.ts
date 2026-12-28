import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { vi } from 'vitest'
import {
  parseCommandLine,
  resolveCodexCommand,
  clearCodexCommandCache,
  setCodexCommandExecFileRunnerForTest,
} from '@electron/lib/echo/team/codex-command'
import { needsShellForCodexCommand } from '@electron/lib/echo/team/codex-client'

afterEach(() => {
  setCodexCommandExecFileRunnerForTest(null)
  clearCodexCommandCache()
  vi.restoreAllMocks()
})

describe('Windows Codex 可执行文件定位与 shell 兼容', () => {
  const envKeys = ['PATH', 'APPDATA', 'LOCALAPPDATA', 'ProgramFiles', 'SystemRoot', 'CODEX_HOME', 'ECHO_SOURCE_CODEX_HOME', 'CODEX_INSTALL_DIR', 'ECHO_CODEX_COMMAND']

  function withSimulatedWindows(fn: (home: string) => void) {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-win-sim-'))
    const origPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
    const prevEnv: Record<string, string | undefined> = {}
    for (const k of envKeys) prevEnv[k] = process.env[k]
    const spyHome = vi.spyOn(os, 'homedir').mockReturnValue(home)
    Object.defineProperty(process, 'platform', { configurable: true, value: 'win32' })
    process.env.PATH = path.join(home, 'empty-path')
    process.env.APPDATA = path.join(home, 'AppData', 'Roaming')
    process.env.LOCALAPPDATA = path.join(home, 'AppData', 'Local')
    process.env.ProgramFiles = path.join(home, 'ProgramFiles')
    process.env.SystemRoot = path.join(home, 'Windows')
    delete process.env.CODEX_HOME
    delete process.env.ECHO_SOURCE_CODEX_HOME
    delete process.env.CODEX_INSTALL_DIR
    delete process.env.ECHO_CODEX_COMMAND
    clearCodexCommandCache()
    try {
      fn(home)
    } finally {
      spyHome.mockRestore()
      Object.defineProperty(process, 'platform', origPlatform)
      for (const k of envKeys) {
        if (prevEnv[k] === undefined) delete process.env[k]
        else process.env[k] = prevEnv[k]
      }
      clearCodexCommandCache()
      setCodexCommandExecFileRunnerForTest(null)
      fs.rmSync(home, { recursive: true, force: true })
    }
  }

  function touchFakeExe(exe: string): void {
    fs.mkdirSync(path.dirname(exe), { recursive: true })
    fs.writeFileSync(exe, Buffer.from('MZ-fake'))
  }

  function mockMsixPowerShell(installLocation: string | (() => string | null)) {
    const calls: Array<{ file: string; args: string[]; options: Record<string, unknown> }> = []
    setCodexCommandExecFileRunnerForTest((file, args, options) => {
      calls.push({ file, args, options })
      const base = path.basename(file).toLowerCase()
      if (base === 'powershell.exe') {
        const loc = typeof installLocation === 'function' ? installLocation() : installLocation
        if (!loc) throw new Error('no package')
        return Buffer.from(`\uFEFF${loc}\r\n`, 'utf8')
      }
      throw new Error(`${base} not found in test mock`)
    })
    return calls
  }

  it('GUI PATH 为空时仍能从官方 install.ps1 默认目录找到 codex.exe', () => {
    withSimulatedWindows(home => {
      const exe = path.join(home, 'AppData', 'Local', 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe')
      fs.mkdirSync(path.dirname(exe), { recursive: true })
      fs.writeFileSync(exe, Buffer.from('MZ-fake'))
      expect(resolveCodexCommand().program).toBe(exe)
    })
  })

  it('GUI PATH 为空时仍能从 ~/.codex/packages/standalone/current/bin 找到 codex.exe', () => {
    withSimulatedWindows(home => {
      const exe = path.join(home, '.codex', 'packages', 'standalone', 'current', 'bin', 'codex.exe')
      fs.mkdirSync(path.dirname(exe), { recursive: true })
      fs.writeFileSync(exe, Buffer.from('MZ-fake'))
      expect(resolveCodexCommand().program).toBe(exe)
    })
  })

  it('覆盖配置为裸名 codex 时解析为完整路径而非原样 spawn codex', () => {
    withSimulatedWindows(home => {
      const binDir = path.join(home, 'npm-bin')
      const cmd = path.join(binDir, 'codex.cmd')
      fs.mkdirSync(binDir, { recursive: true })
      fs.writeFileSync(cmd, '@echo off')
      process.env.PATH = binDir
      clearCodexCommandCache()
      expect(resolveCodexCommand('codex')).toEqual({ program: cmd, prefixArgs: [] })
      expect(resolveCodexCommand('"codex" --flag')).toEqual({ program: cmd, prefixArgs: ['--flag'] })
    })
  })

  it('Windows 下 .cmd/.bat 与裸命令走 shell，原生 .exe 不走 shell', () => {
    expect(needsShellForCodexCommand('codex', 'win32')).toBe(true)
    expect(needsShellForCodexCommand('C:\\npm\\codex.cmd', 'win32')).toBe(true)
    expect(needsShellForCodexCommand('C:\\OpenAI\\codex.exe', 'win32')).toBe(false)
    expect(needsShellForCodexCommand('codex', 'darwin')).toBe(false)
  })

  it('覆盖配置为未加引号的含空格真实 .exe 路径时不再被空格切开', () => {
    withSimulatedWindows(home => {
      const exe = path.join(home, 'Program Files Fake', 'OpenAI Codex', 'app', 'resources', 'codex.exe')
      touchFakeExe(exe)
      expect(resolveCodexCommand(`  ${exe}  `)).toEqual({ program: exe, prefixArgs: [] })
      const mjs = path.join(home, 'Program Files Fake', 'fake-codex.mjs')
      fs.writeFileSync(mjs, '// fake')
      expect(resolveCodexCommand(mjs)).toEqual({ program: process.execPath, prefixArgs: [mjs] })
    })
  })

  it('覆盖配置为带引号的含空格路径仍解析正确 program', () => {
    withSimulatedWindows(home => {
      const exe = path.join(home, 'Program Files Fake', 'codex.exe')
      touchFakeExe(exe)
      expect(resolveCodexCommand(`"${exe}"`)).toEqual({ program: exe, prefixArgs: [] })
      expect(resolveCodexCommand(`"${exe}" --flag`)).toEqual({ program: exe, prefixArgs: ['--flag'] })
    })
  })

  it('覆盖配置指向已被更新删除的 WindowsApps 版本目录时自动回退重新发现', () => {
    withSimulatedWindows(home => {
      const stale = path.join(
        home, 'Program Files', 'WindowsApps', 'OpenAI.Codex_26.1.1.0_x64__abc', 'app', 'resources', 'codex.exe',
      )
      const installDir = path.join(home, 'MSIX 包 目录', 'OpenAI.Codex_26.2.0.0_x64__abc')
      const current = path.join(installDir, 'app', 'resources', 'codex.exe')
      touchFakeExe(current)
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const calls = mockMsixPowerShell(installDir)
      expect(resolveCodexCommand(stale)).toEqual({ program: current, prefixArgs: [] })
      expect(warnSpy).toHaveBeenCalled()
      expect(calls.some(c => c.file.toLowerCase() === 'powershell.exe')).toBe(true)
    })
  })

  it('普通非 MSIX 的不存在自定义覆盖路径保持原样返回', () => {
    withSimulatedWindows(home => {
      const missing = path.join(home, 'definitely-not-codex-xyz')
      mockMsixPowerShell(path.join(home, 'msix-install'))
      expect(resolveCodexCommand(missing)).toEqual({ program: missing, prefixArgs: [] })
    })
  })

  it('自动模式常规目录与 where 未命中时通过 Get-AppxPackage 定位 MSIX 并缓存', () => {
    withSimulatedWindows(home => {
      const installDir = path.join(home, 'MSIX 安装目录 中文', 'OpenAI.Codex_26.1218.6710.0_x64__2p2nqsd0c76g0')
      const exe = path.join(installDir, 'app', 'resources', 'codex.exe')
      touchFakeExe(exe)
      const readdirSpy = vi.spyOn(fs, 'readdirSync').mockImplementation(((dir: unknown, ...rest: unknown[]) => {
        if (String(dir).endsWith('WindowsApps')) {
          const err = Object.assign(new Error('EPERM'), { code: 'EPERM' })
          throw err
        }
        return fs.readdirSync(dir as fs.PathLike, ...(rest as []))
      }) as typeof fs.readdirSync)
      const calls = mockMsixPowerShell(installDir)
      expect(resolveCodexCommand()).toEqual({ program: exe, prefixArgs: [] })
      const psCalls = calls.filter(c => path.basename(c.file).toLowerCase() === 'powershell.exe')
      expect(psCalls).toHaveLength(1)
      expect(psCalls[0].args.join(' ')).toContain('Get-AppxPackage -Name OpenAI.Codex')
      expect(psCalls[0].options.windowsHide).toBe(true)
      // 第二次命中 cachedAuto，不再调 PowerShell
      expect(resolveCodexCommand()).toEqual({ program: exe, prefixArgs: [] })
      expect(calls.filter(c => path.basename(c.file).toLowerCase() === 'powershell.exe')).toHaveLength(1)
      readdirSpy.mockRestore()
    })
  })

  it('Get-AppxPackage 抛错或输出空或 InstallLocation 下无 codex.exe 时回退裸名 codex', () => {
    withSimulatedWindows(home => {
      setCodexCommandExecFileRunnerForTest(file => {
        if (path.basename(file).toLowerCase() === 'powershell.exe') throw new Error('powershell unavailable')
        throw new Error('not found')
      })
      expect(resolveCodexCommand()).toEqual({ program: 'codex', prefixArgs: [] })
      clearCodexCommandCache()
      setCodexCommandExecFileRunnerForTest(file => {
        if (path.basename(file).toLowerCase() === 'powershell.exe') return Buffer.from('  \r\n')
        throw new Error('not found')
      })
      expect(resolveCodexCommand()).toEqual({ program: 'codex', prefixArgs: [] })
      clearCodexCommandCache()
      const emptyDir = path.join(home, 'empty-msix')
      fs.mkdirSync(emptyDir, { recursive: true })
      setCodexCommandExecFileRunnerForTest(file => {
        if (path.basename(file).toLowerCase() === 'powershell.exe') return Buffer.from(`${emptyDir}\n`)
        throw new Error('not found')
      })
      expect(resolveCodexCommand()).toEqual({ program: 'codex', prefixArgs: [] })
    })
  })

  it('MSIX 自动更新删除旧版本目录后缓存自动失效并重新解析，clearCodexCommandCache 也可强制刷新', () => {
    withSimulatedWindows(home => {
      const dirV1 = path.join(home, 'msix-v1')
      const exeV1 = path.join(dirV1, 'app', 'resources', 'codex.exe')
      touchFakeExe(exeV1)
      let currentInstall = dirV1
      const calls = mockMsixPowerShell(() => currentInstall)
      expect(resolveCodexCommand().program).toBe(exeV1)
      expect(calls.filter(c => path.basename(c.file).toLowerCase() === 'powershell.exe')).toHaveLength(1)

      clearCodexCommandCache()
      expect(resolveCodexCommand().program).toBe(exeV1)
      expect(calls.filter(c => path.basename(c.file).toLowerCase() === 'powershell.exe')).toHaveLength(2)

      const dirV2 = path.join(home, 'msix-v2')
      const exeV2 = path.join(dirV2, 'app', 'resources', 'codex.exe')
      touchFakeExe(exeV2)
      currentInstall = dirV2
      fs.rmSync(dirV1, { recursive: true, force: true })
      expect(resolveCodexCommand().program).toBe(exeV2)
    })
  })

  it('App Paths 注册表命中可用 codex.exe 时优先于 MSIX 返回', () => {
    withSimulatedWindows(home => {
      const appPathExe = path.join(home, 'App Paths Bin', 'codex.exe')
      touchFakeExe(appPathExe)
      setCodexCommandExecFileRunnerForTest((file, args) => {
        if (path.basename(file).toLowerCase() === 'reg.exe' && args.includes('/ve')) {
          return Buffer.from(`    (默认)    REG_SZ    "${appPathExe}"\r\n`, 'utf8')
        }
        throw new Error('not found')
      })
      expect(resolveCodexCommand()).toEqual({ program: appPathExe, prefixArgs: [] })
    })
  })
})

describe('Codex 命令行解析跨平台路径', () => {
  it('Windows 裸路径与双引号路径都保留盘符后的反斜杠', () => {
    expect(parseCommandLine('C:\\Users\\alice\\fake-codex.mjs')).toEqual({
      program: 'C:\\Users\\alice\\fake-codex.mjs', prefixArgs: [],
    })
    expect(parseCommandLine('"C:\\Users\\Alice Smith\\fake-codex.mjs" --flag')).toEqual({
      program: 'C:\\Users\\Alice Smith\\fake-codex.mjs', prefixArgs: ['--flag'],
    })
  })

  it('POSIX 路径仍支持反斜杠转义空格与转义引号', () => {
    expect(parseCommandLine('/tmp/my\\ script/fake.js --name=\\"hi\\"')).toEqual({
      program: '/tmp/my script/fake.js', prefixArgs: ['--name="hi"'],
    })
    expect(parseCommandLine('"C:\\Users\\Alice\\fake.js" --arg="a\\"b"')).toEqual({
      program: 'C:\\Users\\Alice\\fake.js', prefixArgs: ['--arg=a"b'],
    })
  })

  it.runIf(process.platform === 'win32')('主进程 PATH 缺失时仍能从 npm-global / WindowsApps 资源目录找到 codex.exe', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-home-resolve-'))
    const binDir = path.join(home, 'npm-global')
    fs.mkdirSync(binDir, { recursive: true })
    const exe = path.join(binDir, 'codex.exe')
    fs.writeFileSync(exe, Buffer.from('MZ-fake-exe'))
    fs.writeFileSync(path.join(binDir, 'codex.cmd'), '@echo off')
    const prevPath = process.env.PATH
    clearCodexCommandCache()
    try {
      process.env.PATH = path.join(home, 'empty-bin')
      const spy = vi.spyOn(os, 'homedir').mockReturnValue(home)
      const found = resolveCodexCommand()
      spy.mockRestore()
      expect(found.program).toBe(exe)
      expect(fs.existsSync(found.program)).toBe(true)
    } finally {
      process.env.PATH = prevPath
      clearCodexCommandCache()
      fs.rmSync(home, { recursive: true, force: true })
    }
  })
})

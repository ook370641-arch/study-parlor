import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { vi } from 'vitest'
import { parseCommandLine, resolveCodexCommand, clearCodexCommandCache } from '@electron/lib/echo/team/codex-command'
import { needsShellForCodexCommand } from '@electron/lib/echo/team/codex-client'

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
      fs.rmSync(home, { recursive: true, force: true })
    }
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

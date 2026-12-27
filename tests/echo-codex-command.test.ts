import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { vi } from 'vitest'
import { parseCommandLine, resolveCodexCommand, clearCodexCommandCache } from '@electron/lib/echo/team/codex-command'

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

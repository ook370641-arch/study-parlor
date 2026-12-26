import { describe, expect, it } from 'vitest'
import { parseCommandLine } from '@electron/lib/echo/team/codex-command'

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
})

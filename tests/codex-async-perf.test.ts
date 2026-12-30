import { afterEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  clearCodexCommandCache,
  resolveCodexCommandAsync,
  getHydratedPathEnvAsync,
  setCodexCommandExecFileRunnerForTest,
} from '@electron/lib/echo/team/codex-command'

afterEach(() => {
  setCodexCommandExecFileRunnerForTest(null)
  clearCodexCommandCache()
  vi.restoreAllMocks()
})

describe('Codex 命令解析异步化（主进程不被同步 PowerShell/reg 子进程卡死）', () => {
  it('MSIX 回退查询走异步子进程，PowerShell 未返回期间事件循环 timer 正常触发，结果缓存避免重复查询', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-async-test-'))
    const installDir = path.join(home, 'OpenAI.Codex_26.1_x64__abc')
    const exe = path.join(installDir, 'app', 'resources', 'codex.exe')
    fs.mkdirSync(path.dirname(exe), { recursive: true })
    fs.writeFileSync(exe, 'MZ-fake')
    fs.mkdirSync(path.join(home, 'Windows', 'System32'), { recursive: true })
    fs.writeFileSync(path.join(home, 'Windows', 'System32', 'reg.exe'), '')

    const origPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
    const prev = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ProgramFiles: process.env.ProgramFiles, LOCALAPPDATA: process.env.LOCALAPPDATA, APPDATA: process.env.APPDATA }
    Object.defineProperty(process, 'platform', { configurable: true, value: 'win32' })
    process.env.PATH = path.join(home, 'empty-path')
    process.env.SystemRoot = path.join(home, 'Windows')
    process.env.ProgramFiles = path.join(home, 'ProgramFiles')
    process.env.LOCALAPPDATA = path.join(home, 'LocalAppData')
    process.env.APPDATA = path.join(home, 'AppData', 'Roaming')

    let psCalls = 0
    let regCalls = 0
    let whereCalls = 0
    let psDone = false
    setCodexCommandExecFileRunnerForTest((file) => {
      const base = path.basename(file).toLowerCase()
      if (base === 'powershell.exe') {
        psCalls++
        return new Promise(resolve => {
          setTimeout(() => {
            psDone = true
            resolve(Buffer.from(installDir + '\r\n', 'utf8'))
          }, 90)
        })
      }
      if (base === 'reg.exe') { regCalls++; return Promise.reject(new Error('no reg')) }
      if (base === 'where.exe') { whereCalls++; return Promise.reject(new Error('no where')) }
      return Promise.reject(new Error('unexpected ' + base))
    })

    try {
      clearCodexCommandCache()
      const pendingResolve = resolveCodexCommandAsync()
      const timerFiredEarly = await new Promise<boolean>(resolve => {
        setTimeout(() => resolve(!psDone), 20)
      })
      expect(timerFiredEarly).toBe(true)
      expect(psDone).toBe(false)
      expect((await pendingResolve).program).toBe(exe)

      const regAfterFirst = regCalls
      await resolveCodexCommandAsync()
      await getHydratedPathEnvAsync()
      await getHydratedPathEnvAsync()
      expect(psCalls).toBe(1)
      expect(regCalls).toBe(regAfterFirst)
      expect(whereCalls).toBeLessThanOrEqual(1)
    } finally {
      Object.defineProperty(process, 'platform', origPlatform)
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
      fs.rmSync(home, { recursive: true, force: true })
    }
  })
})

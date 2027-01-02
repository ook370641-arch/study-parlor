import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const handlers = new Map<string, (...args: any[]) => any>()

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (...args: any[]) => unknown) => { handlers.set(channel, fn) },
    on: () => {},
  },
  app: { on: () => {}, getPath: () => os.tmpdir(), isPackaged: false },
  BrowserWindow: { getAllWindows: () => [] },
  dialog: { showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })) },
  shell: { openPath: vi.fn(async () => '') },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from(s),
    decryptString: (b: Buffer) => b.toString(),
  },
}))

vi.mock('@electron/ipc/state', () => ({
  getCurrentState: () => ({ llmConfigs: [], activeLlmConfigId: null }),
  patchState: () => ({}),
}))

vi.mock('@electron/lib/credentials', () => ({
  getAsrApiKey: vi.fn(async () => null),
  getAsrApiKeyDetailed: vi.fn(async () => ({ key: null, reason: 'not_configured' })),
  hasAsrApiKey: vi.fn(async () => false),
}))

import { registerEchoIpc } from '@electron/ipc/echo'
import { closeAllTeamEngines } from '@electron/lib/echo/team/team-engine'
import { getEchoDir } from '@electron/lib/echo/storage'
import { loadProfile } from '@electron/lib/library-data'
import { getActiveDemoSession } from '@electron/lib/echo/demo-sandbox'
import type { AppConfig } from '@electron/env'

const invoke = (channel: string, ...args: unknown[]) => {
  const fn = handlers.get(channel)
  if (!fn) throw new Error(`IPC channel 未注册: ${channel}`)
  return fn({}, ...args)
}

describe('registerEchoIpc demo start/stop 端到端主进程链路', () => {
  let workDir: string
  let lib: string
  let realAgentFile: string
  let realAgentRaw: string

  beforeEach(async () => {
    handlers.clear()
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-demo-ipc-'))
    lib = path.join(workDir, 'lib')
    // 老板真实主助理已调教过名字与人设、真实 .profile.json 有称呼
    const mainDir = path.join(lib, '点亮灯火', 'agents', 'main-assistant')
    fs.mkdirSync(mainDir, { recursive: true })
    realAgentRaw = JSON.stringify({
      id: 'main-assistant', name: '老板专属小狐狸', avatarId: 'yier', specialty: '定制统筹',
      isMain: true, harness: 'codex', model: null, reasoningEffort: null, soul: '老板专属人设',
      skillNames: [], permissionPreset: 'workspace', includeGlobalProfile: true, createdAt: '1', updatedAt: '1',
    })
    realAgentFile = path.join(mainDir, 'agent.json')
    fs.writeFileSync(realAgentFile, realAgentRaw, 'utf8')
    fs.writeFileSync(path.join(mainDir, 'SOUL.md'), '老板专属人设', 'utf8')
    fs.writeFileSync(path.join(lib, '.profile.json'), JSON.stringify({ name: '真实老板', profile_text: '', preferred_topics: [] }), 'utf8')

    registerEchoIpc({ libraryPath: lib } as AppConfig, () => null)
    await invoke('echo:team-snapshot') // 预热正式引擎缓存，模拟老板已经用过 Echo 再退到封面
  })

  afterEach(async () => {
    await invoke('echo:stop-demo').catch(() => null)
    await closeAllTeamEngines()
    fs.rmSync(workDir, { recursive: true, force: true })
  })

  it('沙盒内确认内置玩偶头像只写沙盒 agent.json/onboarding.json 并广播沙盒 agents，非法 id 不写盘', async () => {
    const realOnboardingFile = path.join(lib, '点亮灯火', 'onboarding.json')
    const teamEvents: unknown[] = []
    const { onEchoOnboardingChanged } = await import('@electron/lib/echo/onboarding')

    await invoke('echo:start-demo')
    const session = getActiveDemoSession()!
    const sandboxLib = session.sandboxLibRoot

    const bad = await invoke('echo:confirm-onboarding-avatar', 'not-a-doll')
    expect(bad.ok).toBe(false)
    expect(fs.existsSync(path.join(sandboxLib, '点亮灯火', 'onboarding.json'))).toBe(false)
    expect(fs.existsSync(realOnboardingFile)).toBe(false)

    const off = onEchoOnboardingChanged((snap, changedLib) => {
      if (changedLib === sandboxLib) teamEvents.push({ type: 'onboard', snap })
    })
    try {
      const res = await invoke('echo:confirm-onboarding-avatar', 'bubu')
      expect(res.ok).toBe(true)
      expect(res.snapshot.avatarId).toBe('bubu')
      expect(res.snapshot.state.avatarConfirmed).toBe(true)
      expect(teamEvents.length).toBeGreaterThan(0)
    } finally {
      off()
    }

    const sandboxOnboarding = JSON.parse(fs.readFileSync(path.join(sandboxLib, '点亮灯火', 'onboarding.json'), 'utf8'))
    expect(sandboxOnboarding.avatarConfirmed).toBe(true)
    const sandboxAgent = JSON.parse(fs.readFileSync(path.join(sandboxLib, '点亮灯火', 'agents', 'main-assistant', 'agent.json'), 'utf8'))
    expect(sandboxAgent.avatarId).toBe('bubu')
    expect(sandboxAgent.avatarPath).toBeUndefined()

    // 真实库完全未动
    expect(fs.readFileSync(realAgentFile, 'utf8')).toBe(realAgentRaw)
    expect(fs.existsSync(realOnboardingFile)).toBe(false)
    const snap = await invoke('echo:team-snapshot')
    expect(snap.agents.find((a: { isMain?: boolean }) => a.isMain)?.avatarId).toBe('bubu')
  }, 30000)

  it('start 后团队快照使用沙盒默认主助理而非老板专属人设；写称呼/事实只进沙盒；stop 清空沙盒并恢复正式引擎读真实数据', async () => {
    const formalSnap = await invoke('echo:team-snapshot')
    expect(formalSnap.agents.find(a => a.isMain)?.name).toBe('老板专属小狐狸')

    await invoke('echo:start-demo')
    const session = getActiveDemoSession()
    expect(session).not.toBeNull()
    const sandboxLib = session!.sandboxLibRoot

    // demo 引擎快照：全新默认主助理、空房间（不继承老板名字/人设/历史）
    const demoSnap = await invoke('echo:team-snapshot')
    expect(demoSnap.agents.filter(a => a.isMain)).toHaveLength(1)
    expect(demoSnap.agents[0].name).not.toBe('老板专属小狐狸')
    expect(demoSnap.agents[0].name).toBe('主助理')
    expect(demoSnap.roomItems).toEqual([])
    expect(fs.existsSync(path.join(sandboxLib, '.profile.json'))).toBe(false)
    expect(loadProfile(lib).name).toBe('')

    // 演示中读取 owner-facts 来自沙盒（真实库尚未产生 owner-facts.json）
    const facts = await invoke('echo:owner-facts-list')
    expect(Array.isArray(facts)).toBe(true)
    expect(fs.existsSync(path.join(lib, '点亮灯火', 'owner-facts.json'))).toBe(false)

    await invoke('echo:stop-demo')
    expect(getActiveDemoSession()).toBeNull()
    expect(fs.existsSync(sandboxLib)).toBe(false)
    expect(getEchoDir(lib)).toBe(path.join(lib, '点亮灯火'))
    expect(loadProfile(lib).name).toBe('真实老板')
    expect(fs.readFileSync(realAgentFile, 'utf8')).toBe(realAgentRaw)

    // 重新进正式模式：新团队引擎从真实盘加载，老板专属助理人设与称呼完整回来
    const formalAgain = await invoke('echo:team-snapshot')
    expect(formalAgain.agents.find(a => a.isMain)?.name).toBe('老板专属小狐狸')
  }, 30000)
})

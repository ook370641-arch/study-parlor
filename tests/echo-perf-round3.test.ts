import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const captured = new Map<string, (...args: any[]) => any>()
const ingestCtor = vi.fn()
const teamFactory = vi.fn()
const resumePendingEvents = vi.fn()

vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...args: any[]) => any) => { captured.set(ch, fn) }, on: vi.fn() },
  app: { on: vi.fn(), getPath: () => os.tmpdir() },
  BrowserWindow: { getAllWindows: () => [] },
  dialog: { showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })) },
  shell: { openPath: vi.fn(async () => ''), showItemInFolder: vi.fn() },
  safeStorage: { isEncryptionAvailable: () => true, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() },
}))

vi.mock('@electron/lib/echo/ingest', () => ({
  IngestEngine: class MockIngestEngine {
    constructor() { ingestCtor() }
    recoverInterruptedJobs() {}
  },
}))

vi.mock('@electron/lib/echo/team/team-engine', () => ({
  getTeamEngine: (...args: unknown[]) => { teamFactory(...args); return { resumePendingEvents } },
  closeTeamEngine: vi.fn(async () => {}),
}))

import {
  ensureEchoDirs, computeEchoWorkspaceInfo, getEchoDir, readEchoSettings, writeJsonAtomic,
} from '@electron/lib/echo/storage'
import { registerEchoIpc } from '@electron/ipc/echo'
import { preloadAgentEditorModal, preloadEchoAgentConfigPage } from '@/lib/page-preload'

describe('Echo 工作区与 IPC 非阻塞契约（round3）', () => {
  let lib: string
  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-r3-'))
    captured.clear()
    ingestCtor.mockClear()
    teamFactory.mockClear()
    resumePendingEvents.mockClear()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    fs.rmSync(lib, { recursive: true, force: true })
  })

  it('ensureEchoDirs 与 readEchoSettings 只确保目录与默认文件，绝不 readdir/stat 递归统计', () => {
    ensureEchoDirs(lib)
    const root = getEchoDir(lib)
    for (const rel of ['runtime/codex-home/.tmp/plugins/p1', 'runtime/codex-home/.tmp/plugins/p2']) {
      fs.mkdirSync(path.join(root, rel), { recursive: true })
      fs.writeFileSync(path.join(root, rel, 'a.json'), '{}')
    }
    const readdirSpy = vi.spyOn(fs, 'readdirSync')
    const statSpy = vi.spyOn(fs, 'statSync')
    for (let i = 0; i < 20; i++) readEchoSettings(lib)
    expect(readdirSpy).not.toHaveBeenCalled()
    expect(statSpy).not.toHaveBeenCalled()
  })

  it('computeEchoWorkspaceInfo 异步统计业务数据并排除 runtime 缓存', async () => {
    const root = ensureEchoDirs(lib)
    writeJsonAtomic(path.join(root, 'materials.json'), [{ id: 'm1' }])
    writeJsonAtomic(path.join(root, 'cards', 'c1.json'), { id: 'c1' })
    fs.writeFileSync(path.join(root, 'audio', 'a.mp3'), '12345')
    fs.mkdirSync(path.join(root, 'runtime', 'codex-home', '.tmp'), { recursive: true })
    fs.writeFileSync(path.join(root, 'runtime', 'codex-home', '.tmp', 'cache.bin'), Buffer.alloc(50_000))
    const info = await computeEchoWorkspaceInfo(lib)
    expect(info.rootPath).toBe(root)
    expect(info.counts).toEqual({ materials: 1, transcripts: 0, cards: 1 })
    expect(info.sizeBytes).toBeGreaterThanOrEqual(5)
    expect(info.sizeBytes).toBeLessThan(10_000)
  })

  it('echoListCards / echoListTodos 返回 Promise、并发异步读取并维持排序与容错契约', async () => {
    vi.useFakeTimers()
    const root = ensureEchoDirs(lib)
    writeJsonAtomic(path.join(root, 'cards', 'b.json'), { id: 'b', createdAt: '2026-12-02T00:00:00Z' })
    writeJsonAtomic(path.join(root, 'cards', 'a.json'), { id: 'a', createdAt: '2026-12-01T00:00:00Z' })
    fs.writeFileSync(path.join(root, 'cards', 'broken.json'), '{bad', 'utf8')
    writeJsonAtomic(path.join(root, 'todos.json'), [{ id: 't1', text: '待办' }])
    registerEchoIpc({ apiKey: 'k', baseUrl: 'https://x', model: 'm', libraryPath: lib } as never, () => null)

    const pCards = captured.get('echo:list-cards')!({})
    const pTodos = captured.get('echo:list-todos')!({})
    expect(pCards).toBeInstanceOf(Promise)
    expect(pTodos).toBeInstanceOf(Promise)
    expect((await pCards).map((x: { id: string }) => x.id)).toEqual(['b', 'a'])
    expect(await pTodos).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(100)
    vi.clearAllTimers()
  })

  it('echoWorkspaceInfo 与注册路径同步阶段均不扫盘、不实例化引擎，后台再幂等初始化', async () => {
    vi.useFakeTimers()
    registerEchoIpc({ apiKey: 'k', baseUrl: 'https://x', model: 'm', libraryPath: lib } as never, () => null)
    expect(ingestCtor).not.toHaveBeenCalled()
    expect(teamFactory).not.toHaveBeenCalled()
    expect(resumePendingEvents).not.toHaveBeenCalled()
    const wsP = captured.get('echo:workspace-info')!({})
    expect(wsP).toBeInstanceOf(Promise)
    await wsP
    await vi.advanceTimersByTimeAsync(200)
    expect(ingestCtor).toHaveBeenCalledTimes(1)
    expect(teamFactory).toHaveBeenCalledTimes(1)
    expect(resumePendingEvents).toHaveBeenCalledTimes(1)
    vi.clearAllTimers()
  })

  it('预取 helper 幂等复用同一 Promise', async () => {
    expect(preloadAgentEditorModal()).toBe(preloadAgentEditorModal())
    expect(preloadEchoAgentConfigPage()).toBe(preloadEchoAgentConfigPage())
    await Promise.all([preloadAgentEditorModal(), preloadEchoAgentConfigPage()])
  })
})

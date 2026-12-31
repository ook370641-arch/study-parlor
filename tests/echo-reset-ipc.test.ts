import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const capturedIpc = vi.hoisted(() => new Map<string, (...args: any[]) => unknown>())

vi.mock('electron', () => {
  return {
    BrowserWindow: Object.assign(vi.fn(), { getAllWindows: () => [] }),
    ipcMain: { handle: (channel: string, fn: (...args: any[]) => unknown) => { capturedIpc.set(channel, fn) }, on: () => {} },
    ipcRenderer: { invoke: vi.fn(), on: () => {}, removeListener: () => {} },
    contextBridge: { exposeInMainWorld: () => {} },
    dialog: { showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })) },
    shell: { openPath: vi.fn(async () => ''), showItemInFolder: vi.fn() },
    app: { getPath: () => fs.mkdtempSync(path.join(os.tmpdir(), 'echo-reset-ipc-app-')) },
    safeStorage: { isEncryptionAvailable: () => false, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() },
  }
})
vi.mock('@electron/ipc/state', () => ({
  getCurrentState: () => ({ llmConfigs: [], activeLlmConfigId: null }),
  patchState: vi.fn(),
}))
vi.mock('@electron/lib/briefing/runtime', () => ({
  configureBriefingSyncRuntime: vi.fn(),
  getBriefingSyncService: vi.fn(),
  dispatchBriefingAgentEvent: vi.fn(async () => ({ ok: true })),
}))

import { registerEchoIpc } from '@electron/ipc/echo'
import { closeAllTeamEngines } from '@electron/lib/echo/team/team-engine'
import { ensureEchoWorkspace, getEchoDir, writeJsonAtomic, readJsonSafe } from '@electron/lib/echo/storage'
import { writeRecordingTranscript } from '@electron/lib/echo/recording-store'

const tempDirs: string[] = []
function makeTemp(prefix: string): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(d)
  return d
}

afterAll(async () => {
  await closeAllTeamEngines()
})

afterEach(() => {
  vi.restoreAllMocks()
  delete process.env.ECHO_CODEX_HOME
  for (const d of tempDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

async function callIpc<T = any>(channel: string, ...args: unknown[]): Promise<T> {
  const fn = capturedIpc.get(channel)
  if (!fn) throw new Error(`未注册 IPC: ${channel}`)
  return await fn({}, ...args) as T
}

describe('echo:reset-data IPC 模式参数', () => {
  it("传 'analysis-only' 时 cancelAll 不清空 materials.json，保留 ready 素材并广播最新素材列表与 organized 变更", async () => {
    const lib = makeTemp('echo-reset-ipc-lib-')
    const echoDir = getEchoDir(lib)
    ensureEchoWorkspace(lib)
    writeJsonAtomic(path.join(echoDir, 'materials.json'), [{
      id: 'm-ipc-1', title: '2026年12月23日 12点08分', fileName: '2026年12月23日 12点08分.m4a', format: 'm4a', sizeBytes: 10,
      durationSec: 5, sourceType: 'pick', status: 'ready', provider: 'dashscope-filetrans', model: 'm',
      summary: '旧简介', tags: ['旧'], cardIds: ['c1'], agentEventAt: '2026-12-31T00:00:00.000Z', agentEventStatus: 'done',
      createdAt: '2026-12-23T04:08:00.000Z',
    }])
    writeRecordingTranscript(lib, {
      recordingId: 'm-ipc-1', title: '2026年12月23日 12点08分', sourceType: 'pick', provider: 'dashscope-filetrans', model: 'm',
      durationSec: 5, createdAt: '2026-12-31T00:00:00.000Z', segments: [{ index: 1, startSec: 0, endSec: 5, text: '原话。' }],
    })
    const m4aPath = path.join(echoDir, 'recordings', 'm-ipc-1', 'original.m4a')
    fs.writeFileSync(m4aPath, Buffer.from('KEEP-ME'))
    writeJsonAtomic(path.join(echoDir, 'cards', 'c1.json'), { id: 'c1', title: '旧卡' })

    const sent: Array<{ channel: string; payload: any }> = []
    const fakeWin = { isDestroyed: () => false, webContents: { send: (channel: string, payload: any) => { sent.push({ channel, payload }) } } }
    const fakeHome = makeTemp('echo-reset-ipc-home-')
    vi.spyOn(os, 'homedir').mockReturnValue(fakeHome)
    process.env.ECHO_CODEX_HOME = path.join(fakeHome, 'custom-codex-home')
    registerEchoIpc({ apiKey: 'k', baseUrl: 'https://x', model: 'm', libraryPath: lib } as never, () => fakeWin as never)

    const res = await callIpc('echo:reset-data', 'analysis-only')
    expect(res.ok).toBe(true)
    expect(res.mode).toBe('analysis-only')
    expect(res.materialsCleared).toBe(0)
    expect(res.materialsKept).toBe(1)

    expect(fs.readFileSync(m4aPath, 'utf8')).toBe('KEEP-ME')
    const mats = readJsonSafe<any[]>(path.join(echoDir, 'materials.json'), [])
    expect(mats).toHaveLength(1)
    expect(mats[0]).toMatchObject({ id: 'm-ipc-1', status: 'ready', cardIds: [], summary: '', tags: [] })
    expect(fs.existsSync(path.join(echoDir, 'cards', 'c1.json'))).toBe(false)

    const matPush = sent.filter(x => x.channel === 'echo:materials-progress').pop()
    expect(matPush?.payload).toHaveLength(1)
    expect(matPush?.payload[0].id).toBe('m-ipc-1')
    expect(sent.some(x => x.channel === 'echo:team-event' && x.payload?.type === 'agents')).toBe(true)
    expect(sent.some(x => x.channel === 'echo:organized-changed')).toBe(true)
  }, 30_000)
})

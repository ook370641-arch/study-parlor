import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const handlers = new Map<string, (...args: any[]) => any>()
const ipcListeners = new Map<string, Set<(...args: any[]) => void>>()
const broadcastMessages: Array<{ channel: string; payload: unknown }> = []
let exposedApi: Record<string, any> = {}

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (...args: any[]) => unknown) => { handlers.set(channel, fn) },
    on: () => {},
  },
  ipcRenderer: {
    invoke: vi.fn(async (channel: string, ...args: any[]) => handlers.get(channel)?.({}, ...args)),
    on: (channel: string, fn: (...args: any[]) => void) => {
      if (!ipcListeners.has(channel)) ipcListeners.set(channel, new Set())
      ipcListeners.get(channel)!.add(fn)
    },
    removeListener: (channel: string, fn: (...args: any[]) => void) => {
      ipcListeners.get(channel)?.delete(fn)
    },
  },
  contextBridge: { exposeInMainWorld: (_name: string, api: Record<string, any>) => { exposedApi = api } },
  webUtils: { getPathForFile: () => '/tmp/a.mp3' },
  app: { on: () => {}, getPath: () => os.tmpdir(), isPackaged: false, whenReady: () => Promise.resolve() },
  protocol: { handle: vi.fn(), registerSchemesAsPrivileged: vi.fn() },
  net: { fetch: vi.fn() },
  BrowserWindow: {
    getAllWindows: () => [{
      isDestroyed: () => false,
      webContents: { send: (channel: string, payload: unknown) => { broadcastMessages.push({ channel, payload }) } },
    }],
  },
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

import { registerEchoIpc } from '@electron/ipc/echo'
import { closeTeamEngine } from '@electron/lib/echo/team/team-engine'
import { addPendingOwnerFactCandidates } from '@electron/lib/echo/owner-facts'
import { ensureEchoWorkspace } from '@electron/lib/echo/storage'

describe('owner-facts IPC、推送事件与重跑 IPC 契约', () => {
  let lib: string
  beforeEach(async () => {
    handlers.clear()
    ipcListeners.clear()
    broadcastMessages.length = 0
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-facts-ipc-'))
    ensureEchoWorkspace(lib)
    registerEchoIpc({ apiKey: 'k', baseUrl: 'https://x', model: 'm', libraryPath: lib } as any, () => null)
    await import('../electron/preload')
  })

  afterEach(async () => {
    await closeTeamEngine(lib)
    fs.rmSync(lib, { recursive: true, force: true })
  })

  it('注册精确通道 echo:owner-facts-list / set-status / delete，并广播 echo:organized-changed', async () => {
    expect(handlers.has('echo:owner-facts-list')).toBe(true)
    expect(handlers.has('echo:owner-facts-set-status')).toBe(true)
    expect(handlers.has('echo:owner-facts-delete')).toBe(true)
    expect(handlers.has('echo:organize-material')).toBe(true)

    const { added } = addPendingOwnerFactCandidates(lib, 'rec-1', [
      { topicKey: 'identity.role', category: 'identity', fact: '老板是产品经理', evidenceQuote: '我做产品', startSec: 2 },
    ])
    const listed = await handlers.get('echo:owner-facts-list')!({})
    expect(listed).toHaveLength(1)

    const confirmed = await handlers.get('echo:owner-facts-set-status')!({}, added[0].id, 'confirmed')
    expect(confirmed[0].status).toBe('confirmed')
    expect(broadcastMessages.filter(m => m.channel === 'echo:organized-changed').length).toBeGreaterThanOrEqual(1)

    // preload 事件订阅桥接
    const received: any[] = []
    const off = exposedApi.onEchoOrganizedChanged((p: any) => received.push(p))
    for (const fn of ipcListeners.get('echo:organized-changed') || []) fn({}, { cardId: 'c-1', recordingId: 'rec-1' })
    expect(received).toEqual([{ cardId: 'c-1', recordingId: 'rec-1' }])
    off()
    expect(ipcListeners.get('echo:organized-changed')?.size || 0).toBe(0)

    // preload IPC 通道调用精确匹配
    await exposedApi.echoSetOwnerFactStatus(added[0].id, 'rejected')
    const rejectedList = await handlers.get('echo:owner-facts-list')!({})
    expect(rejectedList[0].status).toBe('rejected')

    const afterDel = await handlers.get('echo:owner-facts-delete')!({}, added[0].id)
    expect(afterDel).toHaveLength(0)
  })

  it('echo:organize-material 与重试入口对缺参数/不存在素材给出明确 ok:false，不崩主进程', async () => {
    const r1 = await handlers.get('echo:organize-material')!({}, undefined)
    expect(r1.ok).toBe(false)
    const r2 = await handlers.get('echo:organize-material')!({}, { materialId: 'no-such-recording' })
    expect(r2.ok).toBe(false)
    expect(r2.error).toContain('素材不存在')
    const r3 = await handlers.get('echo:team-retry-material-event')!({}, 'no-such-recording', true)
    expect(r3.ok).toBe(false)
  })
})

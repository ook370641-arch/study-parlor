import { describe, expect, it, vi, beforeEach } from 'vitest'

const invokeCalls: { channel: string; args: unknown[] }[] = []
const registered = new Map<string, (...args: unknown[]) => unknown>()
let exposedApi: Record<string, (...args: unknown[]) => unknown> = {}

vi.mock('electron', () => ({
  ipcRenderer: {
    invoke: (channel: string, ...args: unknown[]) => { invokeCalls.push({ channel, args }); return Promise.resolve({ ok: true }) },
    on: () => {},
    removeListener: () => {},
  },
  contextBridge: { exposeInMainWorld: (_name: string, api: typeof exposedApi) => { exposedApi = api } },
  webUtils: { getPathForFile: () => '/tmp/a.mp3' },
  ipcMain: {
    handle: (channel: string, fn: (...args: unknown[]) => unknown) => { registered.set(channel, fn) },
  },
  app: { on: () => {} },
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
}))

describe('Echo preload ↔ 主进程 IPC 真实桥接契约', () => {
  beforeEach(() => { registered.clear(); invokeCalls.length = 0 })

  it('preload 暴露的每个 echo 方法调用的通道都在 registerEchoIpc 中真实注册', async () => {
    await import('../electron/preload')
    const { registerEchoIpc } = await import('@electron/ipc/echo')
    registerEchoIpc({ apiKey: 'k', baseUrl: 'https://x', model: 'm', libraryPath: '/tmp/lib' }, () => null)

    const echoMethods = Object.keys(exposedApi).filter(k => k.startsWith('echo'))
    expect(echoMethods.length).toBeGreaterThan(30)
    for (const m of echoMethods) {
      if (m.startsWith('echoOn')) continue
      invokeCalls.length = 0
      void exposedApi[m](m === 'echoIngestPaths' ? ['/tmp/a.mp3'] : m === 'echoIngestBytes' ? [[1, 2], '.wav'] : undefined)
      const called = invokeCalls[0]
      expect(called, `${m} 未触发 invoke`).toBeTruthy()
      expect(registered.has(called.channel), `${m} 调用通道 ${called.channel} 未在主进程注册`).toBe(true)
    }
  })
})

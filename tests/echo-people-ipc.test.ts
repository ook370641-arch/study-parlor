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

vi.mock('@electron/lib/credentials', () => ({
  getSearchApiKey: vi.fn(async () => ''),
  getAsrApiKey: vi.fn(async () => null),
  getAsrApiKeyDetailed: vi.fn(async () => ({ key: null, reason: 'not_configured' })),
  hasAsrApiKey: vi.fn(async () => false),
}))

import { registerEchoIpc } from '@electron/ipc/echo'
import { closeTeamEngine, getTeamEngine } from '@electron/lib/echo/team/team-engine'
import { ensureEchoWorkspace, getEchoDir, writeJsonAtomic } from '@electron/lib/echo/storage'
import { writeRecordingTranscript } from '@electron/lib/echo/recording-store'
import { listPeople } from '@electron/lib/echo/people-store'

describe('people / rename-person IPC 与 preload 契约', () => {
  let lib: string
  beforeEach(async () => {
    handlers.clear()
    ipcListeners.clear()
    broadcastMessages.length = 0
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-people-ipc-'))
    ensureEchoWorkspace(lib)
    registerEchoIpc({ apiKey: 'k', baseUrl: 'https://x', model: 'm', libraryPath: lib } as any, () => null)
    await import('../electron/preload')
  })

  afterEach(async () => {
    await closeTeamEngine(lib)
    fs.rmSync(lib, { recursive: true, force: true })
  })

  function seedCardAndTranscript() {
    writeJsonAtomic(path.join(getEchoDir(lib), 'cards', 'card-1.json'), {
      id: 'card-1', recordingId: 'm1', title: 'Harver 的方案', summary: 'Harver 讲了重点', category: 'event',
      createdAt: '2026-12-31T10:00:00.000Z', quoteRefs: [{ quote: 'Harver 原话', startSec: 1 }],
      brief: { oneLiner: 'Harver 提议', keyPoints: ['Harver 观点'] },
      todos: [{ text: 'Harver 交稿', owner: 'Harver' }],
    })
    writeJsonAtomic(path.join(getEchoDir(lib), 'rooms', 'main-items.json'), [{
      id: 'bubble-1', seq: 1, createdAt: Date.now(), kind: 'agent', authorId: 'main-assistant', authorName: '主助理',
      text: 'Harver 讲了重点', status: 'done', resultCardId: 'card-1',
      childTurn: { id: 'turn-b1', userMessage: '', startedAt: Date.now(), status: 'done', blocks: [{ kind: 'assistant_text', text: 'Harver 讲了重点' }] },
    }])
    writeRecordingTranscript(lib, {
      recordingId: 'm1', title: '录音', sourceType: 'pick', provider: 'p', model: 'm', durationSec: 10, createdAt: new Date().toISOString(),
      segments: [{ index: 1, startSec: 0, endSec: 3, speaker: '说话人4', text: 'Harver 原话' }],
    })
  }

  it('echo:people-list / people-upsert / people-remove 通道与 window.api 方法可用且广播 organized-changed', async () => {
    for (const ch of ['echo:people-list', 'echo:people-upsert', 'echo:people-remove', 'echo:rename-person', 'echo:list-recording-speakers']) {
      expect(handlers.has(ch), ch).toBe(true)
    }
    const up = await exposedApi.echoUpsertPeople([{ name: '洛柯', aliases: ['罗柯'], note: '算法' }], 'onboarding')
    expect(up[0].name).toBe('洛柯')
    expect(listPeople(lib)).toHaveLength(1)

    const listed = await exposedApi.echoListPeople()
    expect(listed[0].aliases).toEqual(['罗柯'])

    // 非数组输入不崩溃
    const invalid = await exposedApi.echoUpsertPeople('bad')
    expect(invalid).toHaveLength(1)

    const rem = await exposedApi.echoRemovePeople(['罗柯'])
    expect(rem[0].aliases || []).toEqual([])
    expect(broadcastMessages.filter(m => m.channel === 'echo:organized-changed').length).toBeGreaterThanOrEqual(3)
  })

  it('echo:rename-person 走唯一核心函数并联动更新引擎内存 roomItems 缓存与广播事件，错误分支返回 ok:false', async () => {
    seedCardAndTranscript()
    const teamEmitEvents: any[] = []
    const engine = getTeamEngine(lib, e => teamEmitEvents.push(e), {})
    await engine.getSnapshot()

    const speakers = await exposedApi.echoListRecordingSpeakers('m1')
    expect(speakers).toEqual([{ label: '说话人4', displayName: '说话人4' }])

    const r1 = await exposedApi.echoRenamePerson({ cardId: 'card-1', materialId: 'm1', from: 'Harver', to: '哈珀' })
    expect(r1.ok).toBe(true)
    expect(r1.card.title).toBe('哈珀 的方案')
    expect(r1.card.quoteRefs[0].quote).toBe('Harver 原话')
    expect(r1.people.find((p: any) => p.name === '哈珀').aliases).toContain('Harver')

    // 引擎内存缓存里的 room items 同步更新且广播 room_item_update，无需重启应用
    const snap = await engine.getSnapshot()
    expect(snap.roomItems.find(i => i.id === 'bubble-1')?.text).toBe('哈珀 讲了重点')
    expect(teamEmitEvents.some(e => e.type === 'room_item_update' && e.item?.id === 'bubble-1' && e.item?.text === '哈珀 讲了重点')).toBe(true)
    expect(broadcastMessages.some(m => m.channel === 'echo:organized-changed' && m.payload?.cardId === 'card-1')).toBe(true)

    const r2 = await exposedApi.echoRenamePerson({ materialId: 'm1', from: '说话人4', to: '我' })
    expect(r2.ok).toBe(true)
    const afterMapSpeakers = await exposedApi.echoListRecordingSpeakers('m1')
    expect(afterMapSpeakers[0].displayName).toBe('我')

    expect((await exposedApi.echoRenamePerson({ from: '  ', to: 'b' })).ok).toBe(false)
    expect((await exposedApi.echoRenamePerson(null)).ok).toBe(false)
    expect((await exposedApi.echoRenamePerson({ cardId: 'missing', from: 'a', to: 'b' })).ok).toBe(false)
  })
})

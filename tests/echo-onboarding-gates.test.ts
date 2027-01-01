import { afterEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const capturedIpc = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>())
const fakeEngine = vi.hoisted(() => ({
  listMaterials: vi.fn(() => []),
  enqueuePathsWithReport: vi.fn(() => ({ added: [{ id: 'm-1' }], failed: [] })),
  enqueueBytes: vi.fn(() => ({ id: 'b-1' })),
  importText: vi.fn(() => ({ id: 't-1' })),
  useFixture: vi.fn(() => ({ id: 'f-1' })),
  retry: vi.fn(),
  cancel: vi.fn(),
  cancelAll: vi.fn(),
  waitForIdle: vi.fn(async () => {}),
  deleteMaterial: vi.fn(),
  getTranscript: vi.fn(() => null),
  updateMaterialMeta: vi.fn(),
}))
const dialogMock = vi.hoisted(() => vi.fn(async () => ({ canceled: true, filePaths: [] as string[] })))
const ingestOptsList = vi.hoisted(() => [] as Array<Record<string, any>>)
const dashTranscribeMock = vi.hoisted(() => vi.fn(async () => ({ segments: [], rawText: '', durationSec: 1 })))
const localTranscribeMock = vi.hoisted(() => vi.fn(async () => ({ segments: [], rawText: '', durationSec: 1 })))

vi.mock('electron', () => ({
  BrowserWindow: Object.assign(vi.fn(), { getAllWindows: () => [] }),
  ipcMain: { handle: (ch: string, fn: (...args: never[]) => unknown) => { capturedIpc.set(ch, fn as (...args: unknown[]) => unknown) }, on: () => {} },
  ipcRenderer: { invoke: vi.fn(), on: () => {}, removeListener: () => {} },
  contextBridge: { exposeInMainWorld: () => {} },
  dialog: { showOpenDialog: dialogMock },
  shell: { openPath: vi.fn(async () => ''), showItemInFolder: vi.fn() },
  app: { getPath: () => fs.mkdtempSync(path.join(os.tmpdir(), 'echo-onb-app-')) },
  safeStorage: { isEncryptionAvailable: () => false, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() },
  nativeImage: {
    createFromPath: () => ({
      isEmpty: () => false,
      getSize: () => ({ width: 20, height: 20 }),
      resize: () => ({ toPNG: () => Buffer.from('png') }),
    }),
  },
}))
vi.mock('@electron/lib/echo/ingest', () => ({
  IngestEngine: class {
    constructor(opts: Record<string, any>) { ingestOptsList.push(opts); return fakeEngine }
  },
}))
vi.mock('@electron/lib/echo/asr-dashscope', async importOriginal => ({
  ...(await importOriginal<typeof import('@electron/lib/echo/asr-dashscope')>()),
  transcribeDashScopeFile: dashTranscribeMock,
}))
vi.mock('@electron/lib/echo/local-sherpa-asr', async importOriginal => ({
  ...(await importOriginal<typeof import('@electron/lib/echo/local-sherpa-asr')>()),
  transcribeLocalOffline: localTranscribeMock,
}))
vi.mock('@electron/lib/credentials', async importOriginal => ({
  ...(await importOriginal<typeof import('@electron/lib/credentials')>()),
  getAsrApiKeyDetailed: vi.fn(async () => ({ key: 'test-dummy-key', status: 'configured' })),
}))
vi.mock('@electron/ipc/state', () => ({
  getCurrentState: () => ({ llmConfigs: [], activeLlmConfigId: null }),
  patchState: vi.fn(),
}))
vi.mock('@electron/lib/briefing/runtime', () => ({
  configureBriefingSyncRuntime: vi.fn(),
  getBriefingSyncService: vi.fn(),
  dispatchBriefingAgentEvent: vi.fn(async () => ({ ok: true })),
}))
vi.mock('@napi-rs/canvas', () => ({
  createCanvas: () => ({ getContext: () => ({ drawImage: () => {} }), toBuffer: () => Buffer.from('RIFFfake-webp') }),
  Image: class { src: unknown },
}))

import { registerEchoIpc } from '@electron/ipc/echo'
import { applyOnboardingUpdate } from '@electron/lib/echo/onboarding'
import { getAgent, MAIN_AGENT_ID } from '@electron/lib/echo/team/agent-store'

const tempDirs: string[] = []
afterEach(() => {
  for (const d of tempDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 30 })
  vi.clearAllMocks()
})

describe('未完成开灯录音硬门禁与头像上传通道', () => {
  it('所有 ingest IPC 入口未完成返回 ONBOARDING_REQUIRED、扫描跳过；MCP 更新完成后立即推送前端并放行', async () => {
    const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-onb-gate-lib-'))
    tempDirs.push(lib)
    const audioPath = path.join(lib, 'sample.mp3')
    fs.writeFileSync(audioPath, 'audio')
    const sent: Array<{ channel: string; payload: unknown }> = []
    const fakeWin = { isDestroyed: () => false, webContents: { send: (channel: string, payload: unknown) => { sent.push({ channel, payload }) } } }
    dialogMock.mockResolvedValue({ canceled: false, filePaths: [audioPath] })
    registerEchoIpc({ apiKey: 'k', baseUrl: 'https://x', model: 'm', libraryPath: lib } as never, () => fakeWin as never, {
      listPeople: () => [{ name: '洛柯' }, { name: '方笛' }],
    })
    const call = async (ch: string, ...args: unknown[]) => {
      const fn = capturedIpc.get(ch)
      if (!fn) throw new Error('missing channel ' + ch)
      return await fn({}, ...args)
    }

    const channels: Array<[string, unknown[]]> = [
      ['echo:pick-and-ingest-audio', []],
      ['echo:ingest-paths', [[audioPath]]],
      ['echo:ingest-bytes', [[1, 2], '.wav']],
      ['echo:import-transcript-text', ['转写文字']],
      ['echo:use-fixture', ['meeting']],
      ['echo:retry-ingest', ['m-old']],
    ]
    for (const [ch, args] of channels) {
      await expect(call(ch, ...args), ch).rejects.toMatchObject({ code: 'ONBOARDING_REQUIRED', message: '请完成 onboarding 后导入' })
    }
    const scan = await call('echo:scan-recordings-now') as { ok: boolean; code?: string }
    expect(scan).toMatchObject({ ok: false, code: 'ONBOARDING_REQUIRED' })
    expect(fakeEngine.enqueuePathsWithReport).not.toHaveBeenCalled()
    expect(fakeEngine.enqueueBytes).not.toHaveBeenCalled()
    expect(fakeEngine.retry).not.toHaveBeenCalled()

    // 模拟 MCP 工具内部 applyOnboardingUpdate（无前端 IPC 返回值）完成开灯 -> 必须主动推送 webContents
    applyOnboardingUpdate(lib, { userName: '阿澈', assistantName: '灯芯', avatarId: 'dodo', peopleOffered: true, ownerAliases: ['阿澈'], complete: true })
    const pushes = sent.filter(x => x.channel === 'echo:onboarding-changed')
    expect(pushes.length).toBeGreaterThan(0)
    expect((pushes.at(-1)?.payload as { state: { status: string } }).state.status).toBe('completed')

    for (const [ch, args] of channels.slice(0, 5)) {
      await expect(call(ch, ...args), ch).resolves.toBeTruthy()
    }
    expect(fakeEngine.enqueuePathsWithReport).toHaveBeenCalled()
    expect(fakeEngine.retry).not.toHaveBeenCalled()

    // 自定义头像上传通道：不受录音门禁影响，完成后同样可用
    const portrait = path.join(lib, 'me.png')
    fs.writeFileSync(portrait, Buffer.from('png-content'))
    dialogMock.mockResolvedValueOnce({ canceled: false, filePaths: [portrait] })
    const uploaded = await call('echo:upload-assistant-avatar') as { ok: boolean; snapshot?: { avatarPath?: string } }
    expect(uploaded.ok).toBe(true)
    expect(uploaded.snapshot?.avatarPath?.endsWith('avatar.webp')).toBe(true)
    expect(getAgent(lib, MAIN_AGENT_ID)?.avatarPath).toBe(uploaded.snapshot?.avatarPath)
  })

  it('IPC dashscope 转写参数从真实 listPeople(libraryPath) 组装即时热词，local 与预编译词表不混传', async () => {
    const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-onb-vocab-lib-'))
    tempDirs.push(lib)
    const { upsertPeople } = await import('@electron/lib/echo/people-store')
    upsertPeople(lib, [{ name: '洛柯', aliases: ['罗柯'] }, { name: '方笛' }])
    const { saveProfile, loadProfile } = await import('@electron/lib/library-data')
    saveProfile(lib, { ...loadProfile(lib), aliases: ['许总', '洛柯'] })
    dialogMock.mockResolvedValue({ canceled: true, filePaths: [] })
    registerEchoIpc({ apiKey: 'k', baseUrl: 'https://x', model: 'm', libraryPath: lib } as never, () => null)
    await capturedIpc.get('echo:list-materials')!({})
    const opts = ingestOptsList.filter(o => o.libraryPath === lib).at(-1)!
    const transcribe = opts.transcribe as (file: string, signal: AbortSignal, cb: () => void, provider: string) => Promise<unknown>
    const signal = new AbortController().signal

    await transcribe('a.mp3', signal, () => {}, 'dashscope')
    expect(dashTranscribeMock.mock.calls.at(-1)?.[0]).toMatchObject({
      extraParameters: { vocabulary: { 许总: 4, 洛柯: 4, 方笛: 4 } },
    })
    expect(Object.keys((dashTranscribeMock.mock.calls.at(-1)?.[0] as { extraParameters: { vocabulary: object } }).extraParameters.vocabulary)).toEqual(['许总', '洛柯', '方笛'])

    const { readEchoSettings, saveEchoSettings } = await import('@electron/lib/echo/storage')
    saveEchoSettings(lib, { ...readEchoSettings(lib), asrVocabularyId: 'vocab-pre-1' })
    await transcribe('a.mp3', signal, () => {}, 'dashscope')
    expect(dashTranscribeMock.mock.calls.at(-1)?.[0]).toMatchObject({ extraParameters: { vocabulary_id: 'vocab-pre-1' } })

    dashTranscribeMock.mockClear()
    await transcribe('a.mp3', signal, () => {}, 'local')
    expect(dashTranscribeMock).not.toHaveBeenCalled()
    expect(localTranscribeMock).toHaveBeenCalled()
  })
})

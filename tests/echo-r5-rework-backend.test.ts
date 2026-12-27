import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const captured = new Map<string, (...args: unknown[]) => unknown>()

vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...args: unknown[]) => unknown) => { captured.set(ch, fn) }, on: () => {} },
  app: { on: () => {} },
  dialog: { showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })) },
  shell: { openPath: vi.fn(async () => '') },
  protocol: { handle: vi.fn(), registerSchemesAsPrivileged: vi.fn() },
  net: { fetch: vi.fn() },
  safeStorage: { isEncryptionAvailable: () => true, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() },
}))
vi.mock('@electron/lib/credentials', () => ({
  setAsrApiKey: vi.fn(async () => {}),
  getAsrApiKey: vi.fn(async () => 'sk-saved-on-disk'),
  hasAsrApiKey: vi.fn(async () => true),
}))

import { registerEchoIpc } from '@electron/ipc/echo'
import { ensureEchoWorkspace, getEchoDir, saveEchoSettings } from '@electron/lib/echo/storage'
import { getAsrApiKey } from '@electron/lib/credentials'
import { probeDashScopeApiKey } from '@electron/lib/echo/asr-dashscope'

const policyBody = { data: { policy: 'p', signature: 's', upload_host: 'https://oss.example.com', upload_dir: 'u', oss_access_key_id: 'ak' } }

describe('R5 rework backend：ASR 测试使用当前参数且不写盘、不串 Key', () => {
  let lib: string
  let settingsPath: string

  beforeEach(() => {
    captured.clear()
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'r5-asr-backend-'))
    ensureEchoWorkspace(lib)
    settingsPath = path.join(getEchoDir(lib), 'settings.json')
    saveEchoSettings(lib, { asrProvider: 'local', asrBaseUrl: 'http://old-stored.example/v1', asrModel: 'old-model' })
    vi.mocked(getAsrApiKey).mockClear()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(policyBody), { status: 200, headers: { 'Content-Type': 'application/json' } })))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    try { fs.rmSync(lib, { recursive: true, force: true }) } catch { /* ignore */ }
  })

  it('probeDashScopeApiKey 按传入 baseUrl 推导 uploadBase 请求对应域名', async () => {
    const calls: Array<{ url: string; auth: string }> = []
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), auth: String((init?.headers as Record<string, string>)?.Authorization || '') })
      return new Response(JSON.stringify(policyBody), { status: 200 })
    })
    const r = await probeDashScopeApiKey({ apiKey: 'sk-intl', model: 'm-intl', baseUrl: 'https://dashscope-intl.aliyuncs.com/api/v1', fetchImpl: fetchMock })
    expect(r.ok).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0].url.startsWith('https://dashscope-intl.aliyuncs.com/api/v1/uploads?')).toBe(true)
    expect(calls[0].url).toContain('model=m-intl')
    expect(calls[0].auth).toBe('Bearer sk-intl')
  })

  it('IPC echo:asr-test 使用 override 的新加坡 baseUrl 与临时 Key，且磁盘 settings.json 字节不变', async () => {
    registerEchoIpc({ apiKey: 'k', baseUrl: 'https://x', model: 'm', libraryPath: lib } as never, () => null)
    const fn = captured.get('echo:asr-test')!
    const before = fs.readFileSync(settingsPath, 'utf8')
    const r = await fn({}, { provider: 'dashscope', baseUrl: 'https://dashscope-intl.aliyuncs.com/api/v1/', model: 'override-asr-model', apiKey: 'sk-typed-only' }) as { ok: boolean }
    expect(r.ok).toBe(true)
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(String(url).startsWith('https://dashscope-intl.aliyuncs.com/api/v1/uploads?')).toBe(true)
    expect(String(url)).toContain('model=override-asr-model')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-typed-only')
    expect(fs.readFileSync(settingsPath, 'utf8')).toBe(before)
    expect(vi.mocked(getAsrApiKey)).not.toHaveBeenCalled()
  })

  it('切换通道但未输入新 Key 时不拿旧通道保存的 Key 去测新通道，直接给明确提示', async () => {
    registerEchoIpc({ apiKey: 'k', baseUrl: 'https://x', model: 'm', libraryPath: lib } as never, () => null)
    const fn = captured.get('echo:asr-test')!
    const r = await fn({}, { provider: 'dashscope' }) as { ok: boolean; message: string }
    expect(r.ok).toBe(false)
    expect(r.message).toContain('Key')
    expect(fetch).not.toHaveBeenCalled()
    expect(getAsrApiKey).not.toHaveBeenCalled()
  })

  it('非法 provider 与清空 baseUrl 语义安全处理', async () => {
    registerEchoIpc({ apiKey: 'k', baseUrl: 'https://x', model: 'm', libraryPath: lib } as never, () => null)
    const fn = captured.get('echo:asr-test')!
    const bad = await fn({}, { provider: 'not-a-provider' }) as { ok: boolean }
    expect(bad.ok).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
    const cleared = await fn({}, { provider: 'dashscope', baseUrl: '', apiKey: 'sk-k' }) as { ok: boolean }
    expect(cleared.ok).toBe(true)
    const [url] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string]
    expect(String(url).startsWith('https://dashscope.aliyuncs.com/api/v1/uploads?')).toBe(true)
  })
})

import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setAsrApiKey, getAsrApiKey, hasAsrApiKey, removeAsrApiKey } from '@electron/lib/credentials'
import { resolveEchoCreds } from '@electron/lib/echo/creds'
import { DEFAULT_ECHO_SETTINGS } from '@electron/lib/echo/storage'

describe('ASR Key 加密存储与 Echo 独立模型解析', () => {
  let dir: string
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-cred-')) })
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

  it('ASR Key 通过 safeStorage 加密接口写盘（文件不含明文）并可解密还原与删除', async () => {
    vi.resetModules()
    vi.doMock('electron', () => ({
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (s: string) => Buffer.from(Buffer.from(s, 'utf8').toString('base64'), 'utf8'),
        decryptString: (b: Buffer) => Buffer.from(b.toString('utf8'), 'base64').toString('utf8'),
      },
      ipcMain: { handle: () => {}, on: () => {} },
    }))
    const creds = await import('@electron/lib/credentials')
    await creds.setAsrApiKey('sk-asr-super-secret-123', dir)
    expect(await creds.hasAsrApiKey(dir)).toBe(true)
    const rawOnDisk = fs.readFileSync(path.join(dir, 'asr-key.enc'), 'utf8')
    expect(rawOnDisk).not.toContain('sk-asr-super-secret-123')
    expect(await creds.getAsrApiKey(dir)).toBe('sk-asr-super-secret-123')
    await creds.removeAsrApiKey(dir)
    expect(await creds.hasAsrApiKey(dir)).toBe(false)
    expect(await creds.getAsrApiKey(dir)).toBeNull()
  })

  it('默认跟随全局激活模型，用户独立选择时不影响全局 activeId', () => {
    const configs = [
      { id: 'c1', apiKey: 'k1', baseUrl: 'https://api.kimi.com/coding/v1', model: 'kimi-k3.1-pro' },
      { id: 'c2', apiKey: 'k2', baseUrl: 'https://api.example.com/v1', model: 'other-model' },
    ]
    const s0 = DEFAULT_ECHO_SETTINGS
    const r1 = resolveEchoCreds(configs, 'c1', s0)
    expect(r1.apiKey).toBe('k1')
    expect(r1.model).toBe('kimi-k3.1-pro')
    const r2 = resolveEchoCreds(configs, 'c1', { ...s0, followGlobalModel: false, llmConfigId: 'c2', model: 'custom-model-x' })
    expect(r2.apiKey).toBe('k2')
    expect(r2.model).toBe('custom-model-x')
    expect(configs[0].model).toBe('kimi-k3.1-pro')
  })
})
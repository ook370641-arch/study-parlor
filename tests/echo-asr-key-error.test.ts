// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from('enc:' + s, 'utf8'),
    decryptString: (b: Buffer) => {
      const s = b.toString('utf8')
      if (!s.startsWith('enc:')) throw new Error('bad decrypt')
      return s.slice(4)
    },
  },
}))

import { getAsrApiKeyDetailed } from '../electron/lib/credentials'
import { classifyIngestFailure, isRetryableIngestError } from '../electron/lib/echo/ingest-error'

describe('百炼 Key 解密失败/未配置的精确报错与分类', () => {
  let tmpDir: string
  const envBackup = { ASR_API_KEY: process.env.ASR_API_KEY, DASHSCOPE_API_KEY: process.env.DASHSCOPE_API_KEY }
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asr-cred-test-'))
    delete process.env.ASR_API_KEY
    delete process.env.DASHSCOPE_API_KEY
  })
  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
    if (envBackup.ASR_API_KEY) process.env.ASR_API_KEY = envBackup.ASR_API_KEY
    if (envBackup.DASHSCOPE_API_KEY) process.env.DASHSCOPE_API_KEY = envBackup.DASHSCOPE_API_KEY
  })

  it('密钥文件存在但本机解密失败时，返回 decrypt_failed 明确提示重新保存，不再吞成未配置', async () => {
    fs.writeFileSync(path.join(tmpDir, 'asr-key.enc'), Buffer.from('v10corruptedformat'))
    const r = await getAsrApiKeyDetailed(tmpDir)
    expect(r.key).toBeNull()
    expect(r.reason).toBe('decrypt_failed')
    expect(r.message).toContain('无法在本机解密')

    const c = classifyIngestFailure(new Error(r.message!))
    expect(c.message).toContain('重新输入并保存 API Key')
    expect(c.message).not.toContain('检查音频文件')
    expect(isRetryableIngestError(r.message)).toBe(false)
  })

  it('未保存密钥文件时返回 not_configured，分类器给出具体去设置填 Key 提示且不重试', async () => {
    const r = await getAsrApiKeyDetailed(tmpDir)
    expect(r.key).toBeNull()
    expect(r.reason).toBe('not_configured')
    const c = classifyIngestFailure(new Error(r.message!))
    expect(c.message).toContain('未配置百炼 API Key')
    expect(c.message).not.toContain('检查音频文件')
    expect(isRetryableIngestError(r.message!)).toBe(false)
  })

  it('本机正常加密的 Key 能正确解出', async () => {
    fs.writeFileSync(path.join(tmpDir, 'asr-key.enc'), Buffer.from('enc:sk-validkey123'))
    const r = await getAsrApiKeyDetailed(tmpDir)
    expect(r.key).toBe('sk-validkey123')
    expect(r.reason).toBeUndefined()
  })

  it('未知兜底错误透出脱敏后的真实接口原因，不再只说检查音频文件', () => {
    const c = classifyIngestFailure(new Error('HTTP 400（InvalidParameter）：model qwen-audio-3.1 file size or duration exceeded, key=sk-abcdef12345678901234567890'))
    expect(c.message).not.toContain('检查音频文件')
    expect(c.message).toContain('InvalidParameter')
    expect(c.message).not.toContain('sk-abcdef1234567890')
  })
})

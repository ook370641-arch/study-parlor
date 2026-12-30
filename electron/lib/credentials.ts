import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { safeStorage } from 'electron'

const CRED_DIR = path.join(os.homedir(), '.studyparlor')
const CRED_FILE = path.join(CRED_DIR, 'search-key.enc')

async function ensureDir(): Promise<void> {
  try {
    await fs.promises.access(CRED_DIR)
  } catch {
    await fs.promises.mkdir(CRED_DIR, { recursive: true })
  }
}

export async function setSearchApiKey(key: string): Promise<void> {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Encryption is not available on this system')
  }
  await ensureDir()
  try {
    const encrypted = safeStorage.encryptString(key)
    await fs.promises.writeFile(CRED_FILE, encrypted)
  } catch (err) {
    throw new Error(
      `Failed to encrypt and store the API key: ${err instanceof Error ? err.message : String(err)}`
    )
  }
}

export async function getSearchApiKey(): Promise<string | null> {
  const envKey = process.env.TAVILY_API_KEY?.trim()
  if (envKey) return envKey

  if (!safeStorage.isEncryptionAvailable()) {
    console.warn('[credentials] encryption unavailable, cannot retrieve search key')
    return null
  }
  try {
    await fs.promises.access(CRED_FILE)
  } catch {
    return null
  }
  const encrypted = await fs.promises.readFile(CRED_FILE)
  try {
    return safeStorage.decryptString(encrypted)
  } catch (err) {
    console.error('[credentials] failed to decrypt search key:', err)
    return null
  }
}

export async function removeSearchApiKey(): Promise<void> {
  if (!fs.existsSync(CRED_FILE)) return
  await fs.promises.unlink(CRED_FILE)
}

export async function hasSearchApiKey(): Promise<boolean> {
  if (process.env.TAVILY_API_KEY?.trim()) return true
  if (!safeStorage.isEncryptionAvailable()) return false
  try {
    await fs.promises.access(CRED_FILE)
    return true
  } catch {
    return false
  }
}

const ASR_KEY_FILENAME = 'asr-key.enc'
function asrCredDir(dir?: string): string { return dir ?? path.join(os.homedir(), '.studyparlor') }
export async function setAsrApiKey(key: string, dir?: string): Promise<void> {
  if (!key || !key.trim()) throw new Error('ASR API Key 不能为空')
  if (!safeStorage.isEncryptionAvailable()) throw new Error('当前系统不支持密钥加密存储（safeStorage 不可用）')
  const d = asrCredDir(dir)
  await fs.promises.mkdir(d, { recursive: true })
  await fs.promises.writeFile(path.join(d, ASR_KEY_FILENAME), safeStorage.encryptString(key.trim()))
}
export type AsrKeyLookup = { key: string | null; reason?: 'not_configured' | 'encryption_unavailable' | 'decrypt_failed'; message?: string }
export async function getAsrApiKeyDetailed(dir?: string): Promise<AsrKeyLookup> {
  if (process.env.ASR_API_KEY?.trim()) return { key: process.env.ASR_API_KEY.trim() }
  if (process.env.DASHSCOPE_API_KEY?.trim()) return { key: process.env.DASHSCOPE_API_KEY.trim() }
  if (!safeStorage.isEncryptionAvailable()) {
    return { key: null, reason: 'encryption_unavailable', message: '系统密钥加密存储不可用，无法读取百炼 API Key；请在设置中重新保存或配置环境变量 ASR_API_KEY' }
  }
  const f = path.join(asrCredDir(dir), ASR_KEY_FILENAME)
  if (!fs.existsSync(f)) {
    return { key: null, reason: 'not_configured', message: '未配置阿里云百炼 API Key：请到 设置 → 点亮灯火 语音识别卡片填写并保存 API Key 后点击重试' }
  }
  try {
    const plain = safeStorage.decryptString(fs.readFileSync(f)).trim()
    if (plain) return { key: plain }
    return { key: null, reason: 'not_configured', message: '本地保存的百炼 API Key 为空：请到 设置 → 点亮灯火 重新输入并保存 API Key 后点击重试' }
  } catch {
    console.warn('[credentials] asr key decrypt failed (key file format not readable on this machine)')
    return { key: null, reason: 'decrypt_failed', message: '本地保存的百炼 API Key 无法在本机解密（密钥文件损坏或来自其他电脑/系统）：请到 设置 → 点亮灯火 重新输入并保存 API Key 后点击重试' }
  }
}
export async function getAsrApiKey(dir?: string): Promise<string | null> {
  return (await getAsrApiKeyDetailed(dir)).key
}
export async function hasAsrApiKey(dir?: string): Promise<boolean> {
  return Boolean(await getAsrApiKey(dir))
}
export async function removeAsrApiKey(dir?: string): Promise<void> {
  const f = path.join(asrCredDir(dir), ASR_KEY_FILENAME)
  if (fs.existsSync(f)) fs.unlinkSync(f)
}

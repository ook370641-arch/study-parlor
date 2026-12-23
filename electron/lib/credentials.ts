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
export async function getAsrApiKey(dir?: string): Promise<string | null> {
  if (process.env.ASR_API_KEY?.trim()) return process.env.ASR_API_KEY.trim()
  if (!safeStorage.isEncryptionAvailable()) return null
  const f = path.join(asrCredDir(dir), ASR_KEY_FILENAME)
  if (!fs.existsSync(f)) return null
  try { return safeStorage.decryptString(fs.readFileSync(f)) } catch { return null }
}
export async function hasAsrApiKey(dir?: string): Promise<boolean> {
  return Boolean(await getAsrApiKey(dir))
}
export async function removeAsrApiKey(dir?: string): Promise<void> {
  const f = path.join(asrCredDir(dir), ASR_KEY_FILENAME)
  if (fs.existsSync(f)) fs.unlinkSync(f)
}

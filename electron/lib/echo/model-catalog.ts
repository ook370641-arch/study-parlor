import crypto from 'node:crypto'
import path from 'node:path'
import type { LlmConfig } from '@shared/index'
import type { EchoModelCatalogResult, EchoModelGroup } from '@shared/echo'
import { readJsonSafe, writeJsonAtomic, getEchoDir } from './storage'
import {
  parseModelsPayload, staticCapabilityForModel, findCapabilityInGroups,
  type EchoModelCapability,
} from '../../../src/lib/echo-model-capabilities'

type CacheGroup = { fingerprint: string; models: EchoModelCapability[]; fromApi: boolean }
type DiskCache = { savedAt: string; groups: Record<string, CacheGroup> }

const runtimeGroupsByLib = new Map<string, EchoModelGroup[]>()

function cacheFilePath(libraryPath: string): string {
  return path.join(getEchoDir(libraryPath), 'model-catalog-cache.json')
}

function configFingerprint(c: LlmConfig): string {
  return crypto.createHash('sha256').update(`${c.baseUrl.replace(/\/+$/, '')}|${c.apiKey}`).digest('hex').slice(0, 16)
}

async function fetchModelsPayload(c: LlmConfig, fetchImpl: typeof fetch): Promise<unknown> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), 10_000)
  try {
    const res = await fetchImpl(`${c.baseUrl.replace(/\/+$/, '')}/models`, {
      headers: { Authorization: `Bearer ${c.apiKey}`, 'User-Agent': 'claude-code/0.1.0' },
      signal: ctl.signal,
    } as RequestInit)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

export type LoadCatalogOptions = {
  libraryPath: string
  configs: LlmConfig[]
  activeConfigId: string
  labelOf: (c: LlmConfig) => string
  refresh?: boolean
  fetchImpl?: typeof fetch
  onModelsDiscovered?: (configId: string, ids: string[]) => void
}

export async function getEchoModelCatalog(opts: LoadCatalogOptions): Promise<EchoModelCatalogResult> {
  const fetchImpl = opts.fetchImpl ?? fetch
  const cacheFile = cacheFilePath(opts.libraryPath)
  const disk = readJsonSafe<DiskCache>(cacheFile, { savedAt: '', groups: {} })
  const prevGroups: Record<string, CacheGroup> = disk.groups && typeof disk.groups === 'object' ? disk.groups : {}
  const nextGroups: Record<string, CacheGroup> = {}
  const resolved = new Map<string, EchoModelGroup>()
  const idsByConfig = new Map<string, string[]>()

  await Promise.all(opts.configs.map(async c => {
    const fp = configFingerprint(c)
    const cached = prevGroups[c.id]
    const shouldFetch = Boolean(opts.refresh) || !cached || cached.fingerprint !== fp
    if (shouldFetch && c.apiKey && c.baseUrl) {
      try {
        const payload = await fetchModelsPayload(c, fetchImpl)
        const models = parseModelsPayload(payload)
        if (models.length) {
          nextGroups[c.id] = { fingerprint: fp, models, fromApi: true }
          idsByConfig.set(c.id, models.map(m => m.id))
          resolved.set(c.id, { configId: c.id, label: opts.labelOf(c), models, source: 'api' })
          return
        }
      } catch { /* 网络失败时回落本地缓存 */ }
    }

    const validCache = cached && cached.fingerprint === fp ? cached : undefined
    if (validCache?.models?.length) {
      nextGroups[c.id] = validCache
      idsByConfig.set(c.id, validCache.models.map(m => m.id))
      resolved.set(c.id, { configId: c.id, label: opts.labelOf(c), models: validCache.models, source: validCache.fromApi === false ? 'fallback' : 'api' })
    } else {
      const ids = Array.from(new Set([c.model, ...(c.models ?? [])].filter((x): x is string => Boolean(x && x.trim()))))
      const models = ids.map(staticCapabilityForModel)
      nextGroups[c.id] = { fingerprint: fp, models, fromApi: false }
      resolved.set(c.id, { configId: c.id, label: opts.labelOf(c), models, source: 'fallback' })
    }
  }))

  // 后台持久化探测到的可用模型 ID（不改 apiKey/baseUrl/activeId）
  for (const [configId, ids] of idsByConfig) {
    try { opts.onModelsDiscovered?.(configId, ids) } catch { /* ignore */ }
  }
  const updatedAt = new Date().toISOString()
  try { writeJsonAtomic(cacheFile, { savedAt: updatedAt, groups: nextGroups }) } catch { /* ignore */ }

  const groups = opts.configs.map(c => resolved.get(c.id)).filter((g): g is EchoModelGroup => Boolean(g))
  runtimeGroupsByLib.set(opts.libraryPath, groups)
  return { groups, activeConfigId: opts.activeConfigId, updatedAt }
}

export function lookupModelCapability(libraryPath: string, model: string): EchoModelCapability {
  const groups = runtimeGroupsByLib.get(libraryPath)
  if (groups) {
    const hit = findCapabilityInGroups(model, groups)
    if (hit) return hit
  }
  // 尝试从磁盘缓存恢复（例如进程刚重启尚未打开模型菜单）
  const disk = readJsonSafe<DiskCache>(cacheFilePath(libraryPath), { savedAt: '', groups: {} })
  const diskModels = Object.values(disk.groups || {}).flatMap(g => Array.isArray(g.models) ? g.models : [])
  const diskHit = findCapabilityInGroups(model, [{ models: diskModels }])
  return diskHit ?? staticCapabilityForModel(model)
}

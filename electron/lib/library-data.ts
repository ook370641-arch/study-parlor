// electron/lib/library-data.ts
import fs from 'node:fs'
import path from 'node:path'
import { safeReadJson, safeWriteJson } from './safe-json'
import type { Profile, AnthropicBlogCache, ContentPins } from '@shared/index'
import { normalizeContentPins } from '../../src/lib/content-pins'
import { getActiveDemoSandboxLibRoot, assertDemoWriteAllowed } from './echo/demo-sandbox'

export const DEFAULT_PROFILE: Profile = { name: '', profile_text: '', preferred_topics: [] }

/** .cache.json 落盘形状：loading/error 为运行时瞬态，不落盘 */
type BlogCacheFile = {
  lastFetchedAt: string | null
  articles: AnthropicBlogCache['articles']
  sectionStatus: NonNullable<AnthropicBlogCache['sectionStatus']>
  articleMetaCache: NonNullable<AnthropicBlogCache['articleMetaCache']>
  lastSeenAt: string | null
}

export function profilePathFor(lib: string): string {
  // 演示沙盒期间（含 closing）老板称呼/.profile.json（及 .bak）全部读写沙盒根，真实学习库根零写入。
  const demoRoot = getActiveDemoSandboxLibRoot()
  return path.join(demoRoot ?? lib, '.profile.json')
}
export function blogCachePathFor(lib: string): string {
  return path.join(lib, 'Anthropic博客', '.cache.json')
}
export function contentPinsPathFor(lib: string): string {
  return path.join(lib, '.pins.json')
}

export function loadContentPins(lib: string): ContentPins {
  return normalizeContentPins(safeReadJson(contentPinsPathFor(lib), { fallback: {} }))
}

export function saveContentPins(lib: string, pins: ContentPins): void {
  safeWriteJson(contentPinsPathFor(lib), normalizeContentPins(pins))
}

/** 清洗老板录音称呼：字符串 trim、1–20 字、去重、最多 10 个；非字符串/空/超长项丢弃。 */
export function cleanProfileAliases(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const s = item.trim()
    if (!s || s.length > 20 || out.includes(s)) continue
    out.push(s)
    if (out.length >= 10) break
  }
  return out
}

export function loadProfile(lib: string): Profile {
  const raw = safeReadJson<Partial<Profile>>(profilePathFor(lib), { fallback: {} })
  const profile: Profile = {
    name: typeof raw.name === 'string' ? raw.name : '',
    profile_text: typeof raw.profile_text === 'string' ? raw.profile_text : '',
    preferred_topics: Array.isArray(raw.preferred_topics) ? raw.preferred_topics : [],
  }
  if (Array.isArray(raw.aliases)) profile.aliases = cleanProfileAliases(raw.aliases)
  return profile
}

export function saveProfile(lib: string, profile: Profile): void {
  const target = profilePathFor(lib)
  assertDemoWriteAllowed(target)
  const prev = safeReadJson<Partial<Profile>>(target, { fallback: {} })
  const next: Profile = {
    name: typeof profile?.name === 'string' ? profile.name : (typeof prev.name === 'string' ? prev.name : ''),
    profile_text: typeof profile?.profile_text === 'string' ? profile.profile_text : (typeof prev.profile_text === 'string' ? prev.profile_text : ''),
    preferred_topics: Array.isArray(profile?.preferred_topics) ? profile.preferred_topics : (Array.isArray(prev.preferred_topics) ? prev.preferred_topics : []),
  }
  if (profile && profile.aliases !== undefined) next.aliases = cleanProfileAliases(profile.aliases)
  else if (Array.isArray(prev.aliases)) next.aliases = cleanProfileAliases(prev.aliases)
  safeWriteJson(target, next)
}

export function loadBlogCache(lib: string): { cache: AnthropicBlogCache; lastSeenAt: string | null } {
  const raw = safeReadJson<Partial<BlogCacheFile>>(blogCachePathFor(lib), { fallback: {} })
  return {
    cache: {
      lastFetchedAt: raw.lastFetchedAt ?? null,
      articles: Array.isArray(raw.articles) ? raw.articles : [],
      loading: false,
      error: null,
      sectionStatus: raw.sectionStatus ?? {},
      articleMetaCache: raw.articleMetaCache ?? {},
    },
    lastSeenAt: typeof raw.lastSeenAt === 'string' ? raw.lastSeenAt : null,
  }
}

export function saveBlogCache(lib: string, cache: AnthropicBlogCache, lastSeenAt: string | null): void {
  const file: BlogCacheFile = {
    lastFetchedAt: cache.lastFetchedAt ?? null,
    articles: cache.articles ?? [],
    sectionStatus: cache.sectionStatus ?? {},
    articleMetaCache: cache.articleMetaCache ?? {},
    lastSeenAt,
  }
  safeWriteJson(blogCachePathFor(lib), file)
}

// ── 一次性迁移（方案 A：库内为真相源，state.json 导入后剥离） ──

const MIGRATED_KEYS = [
  'profile',
  'anthropicBlogCache',
  'anthropicBlogLastSeenAt',
] as const

function isNonDefaultProfile(p: Profile | undefined): boolean {
  return !!p && (!!p.name || !!p.profile_text || (Array.isArray(p.preferred_topics) && p.preferred_topics.length > 0))
}

function isNonDefaultBlogCache(c: AnthropicBlogCache | undefined, lastSeenAt: unknown): boolean {
  return !!((c && ((c.articles?.length ?? 0) > 0 || c.lastFetchedAt)) || typeof lastSeenAt === 'string')
}

/**
 * 把 state.json 中的三类记忆迁入学习库（仅在库内文件缺失且值非默认时写入），
 * 然后无条件从 state.json 剥离这三个 key。幂等；库内已存在时绝不覆盖。
 */
export function migrateLibraryData(lib: string, stateDir: string): void {
  const statePath = path.join(stateDir, 'state.json')
  const raw = safeReadJson<Record<string, unknown>>(statePath, { fallback: {} })
  if (!MIGRATED_KEYS.some(k => k in raw)) return

  if (!fs.existsSync(profilePathFor(lib))) {
    const p = raw.profile as Profile | undefined
    if (isNonDefaultProfile(p)) saveProfile(lib, p!)
  }

  if (!fs.existsSync(blogCachePathFor(lib))) {
    const c = raw.anthropicBlogCache as AnthropicBlogCache | undefined
    const seen = raw.anthropicBlogLastSeenAt
    if (isNonDefaultBlogCache(c, seen)) {
      saveBlogCache(
        lib,
        {
          lastFetchedAt: c?.lastFetchedAt ?? null,
          articles: c?.articles ?? [],
          loading: false,
          error: null,
          sectionStatus: c?.sectionStatus ?? {},
          articleMetaCache: c?.articleMetaCache ?? {},
        },
        typeof seen === 'string' ? seen : null
      )
    }
  }

  const stripped = { ...raw }
  for (const k of MIGRATED_KEYS) delete stripped[k]
  safeWriteJson(statePath, stripped)
}

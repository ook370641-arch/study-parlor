import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { killProjectProcessesByPattern } from './process-cleanup'
import { SELECTORS } from './selectors'

const TEST_LIBRARY_ROOT = path.join(process.cwd(), 'e2e', '.test-library')
const TEST_CONFIG_ROOT = path.join(process.cwd(), 'e2e', '.test-config')
const OLD_DIR_MAX_AGE_MS = 24 * 60 * 60 * 1000 // 24 hours

/** 本地日期 YYYY-MM-DD，与应用 formatBriefingDate 一致。
 *  禁止用 new Date().toISOString().slice(0,10)——那是 UTC 日期，
 *  本地时间 00:00–08:00（UTC+8）运行时与应用日期差一天，spec 必挂。 */
export function localDateString(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 可达的博客文章行：非宪法置顶、非 Product 源（claude.com 在 E2E 无 VPN 环境不可达，导入会挂起 90s+）。
 *  多来源合并时间线后，最新文章常是 claude.com 的 product 文章，测试导入必须选可达源。 */
export function reachableArticleRow(window: Page): Locator {
  return window
    .locator(SELECTORS.briefing.anthropicArticleRow)
    .filter({ hasNot: window.locator(SELECTORS.briefing.anthropicConstitutionPill) })
    .filter({ hasNot: window.locator(`${SELECTORS.briefing.anthropicSectionTag}:has-text("Product")`) })
    .first()
}

export function createTestLibrary(): string {
  cleanupOldTestDirs(TEST_LIBRARY_ROOT)
  const id = `${Date.now()}-${randomUUID()}`
  const dir = path.join(TEST_LIBRARY_ROOT, id)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function seedBookChapterNote(
  libPath: string,
  fileName: string,
  book: string,
  chapter: string,
  collectedAt: string,
  withCover = false,
): void {
  const notesDir = path.join(libPath, 'notes')
  fs.mkdirSync(notesDir, { recursive: true })
  const lines = [
    '---',
    `title: ${book} · ${chapter}`,
    "url: ''",
    'source: book',
    `book: ${book}`,
    `chapter: ${chapter}`,
    'rating: 0',
    "summary: ''",
    "highlight: ''",
    `collected_at: '${collectedAt}'`,
  ]
  if (withCover) {
    const coversDir = path.join(notesDir, 'covers')
    fs.mkdirSync(coversDir, { recursive: true })
    fs.writeFileSync(path.join(coversDir, `${fileName}.svg`), '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800"><rect width="600" height="800" fill="#211a18"/><path d="M80 120 C220 20 320 300 520 140" fill="none" stroke="#d97757" stroke-width="18"/><circle cx="220" cy="330" r="70" fill="#e8d5b7"/></svg>', 'utf8')
    lines.push(`cover: notes/covers/${fileName}.svg`)
  }
  lines.push('---', '', `${chapter} 笔记正文。`, '')
  fs.writeFileSync(path.join(notesDir, `${fileName}.md`), lines.join('\n'), 'utf8')
}

export async function cleanupTestLibrary(dir: string, keepOnFailure: boolean = false): Promise<void> {
  if (keepOnFailure) return
  await retryRm(dir)
}

export function createTestConfigDir(): string {
  cleanupOldTestDirs(TEST_CONFIG_ROOT)
  const id = `${Date.now()}-${randomUUID()}`
  const dir = path.join(TEST_CONFIG_ROOT, id)
  fs.mkdirSync(dir, { recursive: true })
  // Copy .env so the Electron main process can load credentials in isolation.
  const envPath = path.join(process.cwd(), '.env')
  const targetEnvPath = path.join(dir, '.env')
  if (fs.existsSync(envPath)) {
    fs.copyFileSync(envPath, targetEnvPath)
  } else {
    // Fallback test credentials so E2E can start without a committed .env.
    fs.writeFileSync(
      targetEnvPath,
      `KIMI_API_KEY=sk-kimi-e2e-test-key\nKIMI_BASE_URL=https://api.kimi.com/coding/v1\nKIMI_MODEL=kimi-k2.6\nSTUDY_LIBRARY_PATH=${dir}\n`
    )
  }
  return dir
}

export async function cleanupTestConfigDir(dir: string, keepOnFailure: boolean = false): Promise<void> {
  if (keepOnFailure) return
  // 先终止任何仍锁定该测试配置目录的残留 Electron 进程，再尝试删除。
  // 这是 Windows 上避免 EPERM 的最后一道保险。
  try {
    const killed = await killProjectProcessesByPattern(process.cwd(), dir)
    if (killed.length) {
      console.log('[e2e] killed residual processes before config dir cleanup:', killed.join(', '))
      // Windows may need a few seconds to release file handles after the
      // processes are gone; give it a generous buffer before retrying rm.
      await new Promise((resolve) => setTimeout(resolve, 3000))
    }
  } catch (err) {
    console.warn('[e2e] failed to kill residual processes for config dir:', dir, err)
  }
  await retryRm(dir, {
    onRetry: async () => {
      try {
        const killed = await killProjectProcessesByPattern(process.cwd(), dir)
        if (killed.length) {
          console.log('[e2e] killed residual processes during retry:', killed.join(', '))
        }
      } catch {}
    },
  })
}

async function retryRm(
  dir: string,
  options: { timeoutMs?: number; intervalMs?: number; onRetry?: () => void | Promise<void> } = {}
): Promise<void> {
  const { timeoutMs = 30000, intervalMs = 200, onRetry } = options

  const deadline = Date.now() + timeoutMs
  let lastErr: unknown
  let attempts = 0
  while (Date.now() < deadline) {
    try {
      fs.rmSync(dir, { recursive: true, force: true })
      return
    } catch (err) {
      lastErr = err
      attempts++
      // Periodically ask the caller to release external locks (e.g. kill
      // lingering Electron processes on Windows) instead of waiting passively.
      if (onRetry && attempts % 25 === 0) {
        try {
          await onRetry()
        } catch {}
      }
      // On Windows a single locked file can prevent removing the whole tree.
      // Delete everything we can so the debris is minimal; the next run's
      // age-out cleanup will finish the rest.
      try {
        removeAsMuchAsPossible(dir)
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, intervalMs))
    }
  }

  // Last resort: rename the locked directory so it does not block future
  // test runs and can be picked up by the age-out cleanup later. If even
  // renaming fails (directory is still locked), leave it for the age-out
  // cleanup rather than failing the test run.
  const staleName = `${dir}.stale-${Date.now()}`
  try {
    fs.renameSync(dir, staleName)
    console.warn(`[e2e] could not remove locked dir, renamed to ${staleName}`)
    return
  } catch (renameErr) {
    console.warn(`[e2e] could not remove or rename locked dir ${dir}:`, renameErr)
  }
}

function removeAsMuchAsPossible(dir: string): void {
  if (!fs.existsSync(dir)) return
  for (const entry of fs.readdirSync(dir)) {
    const fullPath = path.join(dir, entry)
    try {
      const stat = fs.statSync(fullPath)
      if (stat.isDirectory()) {
        removeAsMuchAsPossible(fullPath)
        fs.rmdirSync(fullPath)
      } else {
        fs.unlinkSync(fullPath)
      }
    } catch {
      // ignore locked files or directories
    }
  }
}

function cleanupOldTestDirs(root: string): void {
  if (!fs.existsSync(root)) return
  const now = Date.now()
  for (const entry of fs.readdirSync(root)) {
    const fullPath = path.join(root, entry)
    try {
      const stat = fs.statSync(fullPath)
      const age = now - stat.mtimeMs
      if (age > OLD_DIR_MAX_AGE_MS) {
        fs.rmSync(fullPath, { recursive: true, force: true })
        console.log(`[e2e] cleaned up old test dir: ${fullPath}`)
      }
    } catch (err) {
      // If a directory is locked by a running test, skip it silently.
      console.warn(`[e2e] skipped cleanup of ${fullPath}:`, err)
    }
  }
}

/**
 * Force cleanup of all test directories older than maxAgeMs.
 * Useful for CI or manual recovery when Windows file locks have left debris.
 */
export function forceCleanupOldTestDirs(maxAgeMs: number = OLD_DIR_MAX_AGE_MS): void {
  cleanupOldTestDirsWithAge(TEST_LIBRARY_ROOT, maxAgeMs)
  cleanupOldTestDirsWithAge(TEST_CONFIG_ROOT, maxAgeMs)
}

function cleanupOldTestDirsWithAge(root: string, maxAgeMs: number): void {
  if (!fs.existsSync(root)) return
  const now = Date.now()
  for (const entry of fs.readdirSync(root)) {
    const fullPath = path.join(root, entry)
    try {
      const stat = fs.statSync(fullPath)
      const age = now - stat.mtimeMs
      if (age > maxAgeMs) {
        fs.rmSync(fullPath, { recursive: true, force: true })
      }
    } catch {
      // ignore
    }
  }
}

function validateSlug(slug: string): void {
  if (!slug) throw new Error('Slug must be non-empty')
  if (slug.includes('..') || slug.includes('/') || slug.includes('\\') || slug.includes(':')) {
    throw new Error(`Slug contains invalid characters: ${slug}`)
  }
}

export function seedNewTopic(libPath: string, slug: string, title: string): void {
  validateSlug(slug)
  const dir = path.join(libPath, '苏格拉底对话', slug, 's1')
  fs.mkdirSync(dir, { recursive: true })
  const filePath = path.join(dir, '学习报告.md')
  const now = new Date().toISOString()
  const content = `---
title: ${title}
description: 自动生成用于 E2E 测试的主题
type: progress
created: '${now}'
tags:
  - test
session_number: 1
difficulty: high
progress_summary: E2E fixture data
last_studied: '${now}'
review_count: 0
---

# ${title}

这是 E2E 测试用的占位学习报告。
`
  fs.writeFileSync(filePath, content)
}

export function seedReviewableTopic(libPath: string, slug: string, title: string): void {
  validateSlug(slug)
  const dir = path.join(libPath, '苏格拉底对话', slug, 's2')
  fs.mkdirSync(dir, { recursive: true })
  const filePath = path.join(dir, '学习报告.md')
  const d = new Date()
  d.setDate(d.getDate() - 30)
  const ago = d.toISOString()
  const content = `---
title: ${title}
description: 自动生成用于 E2E 复习测试的主题
type: progress
created: '${ago}'
tags:
  - test
session_number: 2
difficulty: mid
progress_summary: E2E fixture data for review
last_studied: '${ago}'
review_count: 1
---

# ${title}

这是 E2E 复习测试用的占位学习报告。
`
  fs.writeFileSync(filePath, content)
}

export function seedMultiSessionTopic(
  libPath: string,
  slug: string,
  title: string,
  sessionCount: number = 3
): void {
  validateSlug(slug)
  const now = new Date()
  for (let i = 1; i <= sessionCount; i++) {
    const d = new Date(now)
    d.setDate(d.getDate() - (sessionCount - i) * 7)
    const dir = path.join(libPath, '苏格拉底对话', slug, `s${i}`)
    fs.mkdirSync(dir, { recursive: true })
    const filePath = path.join(dir, '学习报告.md')
    const content = `---
title: ${title}
description: E2E fixture session ${i}
type: progress
created: '${d.toISOString()}'
tags:
  - test
session_number: ${i}
difficulty: mid
progress_summary: E2E fixture session ${i}
last_studied: '${d.toISOString()}'
review_count: 0
---

# ${title} · 第${i}次

这是 E2E 测试用的占位学习报告。
`
    fs.writeFileSync(filePath, content)
  }
}

export function seedTopicWithFable(
  libPath: string,
  slug: string,
  title: string
): void {
  validateSlug(slug)
  const dir = path.join(libPath, '苏格拉底对话', slug, 's1')
  fs.mkdirSync(dir, { recursive: true })

  const reportContent = `---
title: ${title}
description: E2E fixture with fable
type: progress
created: '${new Date().toISOString()}'
tags:
  - test
session_number: 1
difficulty: mid
progress_summary: E2E fixture with fable
last_studied: '${new Date().toISOString()}'
review_count: 0
---

# ${title}

占位报告。
`
  fs.writeFileSync(path.join(dir, '学习报告.md'), reportContent)

  const fableContent = `---
title: ${title} 的寓言
description: 自动生成
session_number: 1
---

# 寓言

从前有一只用于 E2E 测试的狐狸。
`
  fs.writeFileSync(path.join(dir, '寓言.md'), fableContent)
}

export function seedTopicWithDiagram(
  libPath: string,
  slug: string,
  title: string
): void {
  validateSlug(slug)
  const dir = path.join(libPath, '苏格拉底对话', slug, 's1')
  fs.mkdirSync(dir, { recursive: true })

  const reportContent = `---
title: ${title}
description: E2E fixture with diagram
type: progress
created: '${new Date().toISOString()}'
tags:
  - test
session_number: 1
difficulty: mid
progress_summary: E2E fixture with diagram
last_studied: '${new Date().toISOString()}'
review_count: 0
---

# ${title}

占位报告。
`
  fs.writeFileSync(path.join(dir, '学习报告.md'), reportContent)

  const diagramContent = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100">
  <rect x="10" y="10" width="180" height="80" rx="8" fill="#d97757" opacity="0.2" stroke="#d97757" stroke-width="2"/>
  <text x="100" y="55" text-anchor="middle" fill="#e8d5b7" font-size="14">E2E 测试图表</text>
</svg>
`
  fs.writeFileSync(path.join(dir, '学习图表.svg'), diagramContent)
}

export function seedTopicWithoutFable(
  libPath: string,
  slug: string,
  title: string
): void {
  validateSlug(slug)
  const dir = path.join(libPath, '苏格拉底对话', slug, 's1')
  fs.mkdirSync(dir, { recursive: true })
  const content = `---
title: ${title}
description: E2E fixture without fable
type: progress
created: '${new Date().toISOString()}'
tags:
  - test
session_number: 1
difficulty: mid
progress_summary: E2E fixture without fable
last_studied: '${new Date().toISOString()}'
review_count: 0
---

# ${title}

占位报告，无寓言。
`
  fs.writeFileSync(path.join(dir, '学习报告.md'), content)
}

export function seedTopicWithoutDiagram(
  libPath: string,
  slug: string,
  title: string
): void {
  validateSlug(slug)
  const dir = path.join(libPath, '苏格拉底对话', slug, 's1')
  fs.mkdirSync(dir, { recursive: true })
  const content = `---
title: ${title}
description: E2E fixture without diagram
type: progress
created: '${new Date().toISOString()}'
tags:
  - test
session_number: 1
difficulty: mid
progress_summary: E2E fixture without diagram
last_studied: '${new Date().toISOString()}'
review_count: 0
---

# ${title}

占位报告，无图表。
`
  fs.writeFileSync(path.join(dir, '学习报告.md'), content)
}

type GroupDef = { id: string; name: string; color?: string }

type GroupMapping = Record<string, string | null>

export function seedGroupState(
  libPath: string,
  groups: GroupDef[],
  mapping: GroupMapping
): void {
  const state = {
    version: 1,
    groups,
    mapping,
  }
  fs.writeFileSync(
    path.join(libPath, '.study-groups.json'),
    JSON.stringify(state, null, 2)
  )
}

// llmConfigs 有意缺席：走 .env 播种迁移路径（boot 时从 .env 生成首个 LLM 配置
// 并写回 state.json），这样每条 E2E 都覆盖迁移分支。
const BASE_STATE = {
  profile: {
    name: 'E2E 测试员',
    profile_text: '',
    preferred_topics: [],
  },
  lastUsed: {
    difficulty: 'mid',
    temperature: 0.7,
  },
  session_count: 0,
  groups: [],
  activeGroupId: null,
  archivedTopics: [],
  hiddenPaintings: [],
  paintingDeleteEnabled: true,
  groupInspirations: {},
  topicContinueSuggestions: {},
  unsavedSessions: [],
  pendingArchives: [],
  pendingReports: {},
  terminology: {},
  anthropicBlogCache: { lastFetchedAt: null, articles: [], loading: false, error: null, sectionStatus: {} },
  anthropicBlogLastSeenAt: null,
  articleAssistantGuideWidth: 320,
  articleAssistantGuideCollapsed: false,
  assistantSearchEnabled: false,
  assistantSocraticMode: true,
  assistantThinkingEffort: 'off',
  writingFontSize: 'base',
  writingTone: 'parchment',
  writingListTab: 'articles',
  writingCodeblockCollapsed: {},
  writingAssistantWidth: 320,
  writingAssistantOpen: false,
  lastWritingFile: null,
  lastAnthropicReaderFile: null,
  writingScrollMemory: null,
  anthropicScrollPositions: {},
  anthropicScrollMemory: null,
  writingCompanionScrollMemory: null,
  lastArticleCompanion: null,
  articleCompanionScrollMemory: null,
}

export function seedStateJson(
  configDir: string,
  partialState: Record<string, unknown>
): void {
  const statePath = path.join(configDir, 'state.json')
  const { notepadItems, notepadLog, ...state } = { ...BASE_STATE, ...partialState }
  fs.writeFileSync(
    statePath,
    JSON.stringify(state, null, 2)
  )
  if ('notepadItems' in partialState || 'notepadLog' in partialState) {
    const notepadPath = path.join(configDir, 'notepad.json')
    const current = fs.existsSync(notepadPath)
      ? JSON.parse(fs.readFileSync(notepadPath, 'utf8'))
      : { notepadItems: [], notepadLog: [] }
    fs.writeFileSync(notepadPath, JSON.stringify({
      ...current,
      ...('notepadItems' in partialState ? { notepadItems } : {}),
      ...('notepadLog' in partialState ? { notepadLog } : {}),
    }, null, 2))
  }
}

export function seedTerminology(
  configDir: string,
  terminology: Record<string, string>
): void {
  const statePath = path.join(configDir, 'state.json')
  let state: Record<string, unknown>
  if (fs.existsSync(statePath)) {
    try {
      state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
    } catch (error: any) {
      throw new Error(`Failed to parse state.json at ${statePath}: ${error.message}`)
    }
  } else {
    state = { ...BASE_STATE }
  }
  state.terminology = { ...(state.terminology as Record<string, string> || {}), ...terminology }
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2))
}

export function seedWildCardInspiration(
  configDir: string,
  payload: { title: string; hook: string; topic: string }
): void {
  const statePath = path.join(configDir, 'state.json')
  let state: Record<string, unknown>
  if (fs.existsSync(statePath)) {
    try {
      state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
    } catch (error: any) {
      throw new Error(`Failed to parse state.json at ${statePath}: ${error.message}`)
    }
  } else {
    state = { ...BASE_STATE }
  }
  state.wildcardInspiration = payload
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2))
}

export function seedAnthropicArticle(
  libPath: string,
  slug: string,
  title: string,
  body: string = '正文占位。',
  extraFrontmatter: Record<string, unknown> = {}
): string {
  validateSlug(slug)
  const dir = path.join(libPath, 'Anthropic博客')
  fs.mkdirSync(dir, { recursive: true })
  const filePath = path.join(dir, `${slug}.md`)
  const frontmatter = {
    title,
    type: 'anthropic-article',
    source_url: `https://www.anthropic.com/engineering/${slug}`,
    created: new Date().toISOString(),
    published_at: new Date().toISOString(),
    ...extraFrontmatter,
  }
  const fmLines = Object.entries(frontmatter)
    .map(([key, value]) => {
      if (Array.isArray(value)) {
        return `${key}:\n${value.map((v) => `  - ${v}`).join('\n')}`
      }
      return `${key}: ${value}`
    })
    .join('\n')
  const content = `---\n${fmLines}\n---\n\n${body}\n`
  fs.writeFileSync(filePath, content, 'utf8')
  return filePath
}

export function seedAnthropicArticleWithImage(
  libPath: string,
  slug: string,
  title: string,
  body: string = '正文占位。',
  extraFrontmatter: Record<string, unknown> = {}
): { filePath: string; assetPath: string } {
  const filePath = seedAnthropicArticle(libPath, slug, title, body, extraFrontmatter)
  const assetsDir = path.join(path.dirname(filePath), '.assets')
  fs.mkdirSync(assetsDir, { recursive: true })
  // 1x1 red PNG used as a deterministic image asset for E2E assertions.
  const assetPath = path.join(assetsDir, 'image.png')
  const pngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVQIHWP4DwABAQEAGbBRyQAAAABJRU5ErkJggg=='
  fs.writeFileSync(assetPath, Buffer.from(pngBase64, 'base64'))
  return { filePath, assetPath }
}

/**
 * Seed 一篇已保存的博客文章并把 state.json 预置为「博客来源 + 缓存含该文」。
 * digest 载体下线后，旁注/导读/标注类 spec 的确定性宿主（与
 * blog-guide-terminal.spec.ts 的模式一致：点击列表行直接走 openReader）。
 * 必须在首次访问 window fixture 后尽早调用（seedStateJson 要在 store init
 * 读 state.json 之前落盘）。
 */
export function seedBlogArticleWithCache(
  libPath: string,
  configDir: string,
  opts: { slug: string; title: string; body?: string }
): { filePath: string; url: string } {
  const url = `https://www.anthropic.com/engineering/${opts.slug}`
  const filePath = seedAnthropicArticle(libPath, opts.slug, opts.title, opts.body ?? '正文占位。', {
    source_url: url,
    section: 'engineering',
    published_at: '2026-08-01T00:00:00.000Z',
  })
  seedStateJson(configDir, {
    briefingSource: 'anthropic',
    anthropicBlogCache: {
      lastFetchedAt: new Date().toISOString(),
      articles: [
        {
          url,
          title: opts.title,
          summary: null,
          publishedAt: '2026-08-01T00:00:00.000Z',
          imageUrl: null,
          isSaved: true,
          filePath,
          section: 'engineering',
        },
      ],
      loading: false,
      error: null,
      sectionStatus: {},
    },
  })
  return { filePath, url }
}

export function seedUnsavedSession(
  configDir: string,
  session: {
    id: string
    topic: string
    mode?: string
    difficulty?: string
    temperature?: number | string
    history?: Array<{ role: string; content: string }>
  }
): void {
  const dir = path.join(configDir, 'sessions')
  fs.mkdirSync(dir, { recursive: true })
  const sanitized = session.topic.replace(/[^\w一-龥]/g, '_')
  const fileName = `${sanitized}_${session.id.slice(0, 8)}.json`
  const full = {
    mode: session.mode ?? 'progress',
    difficulty: session.difficulty ?? 'mid',
    temperature: session.temperature ?? 0.7,
    history: session.history ?? [],
    ...session,
  }
  fs.writeFileSync(path.join(dir, fileName), JSON.stringify(full, null, 2), 'utf8')
}

export function seedContinueSuggestions(
  configDir: string,
  topic: string,
  suggestions: Array<Record<string, string>>,
  sessionCount: number
): void {
  const statePath = path.join(configDir, 'state.json')
  let state: Record<string, unknown>
  if (fs.existsSync(statePath)) {
    try {
      state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
    } catch (error: any) {
      throw new Error(`Failed to parse state.json at ${statePath}: ${error.message}`)
    }
  } else {
    state = { ...BASE_STATE }
  }
  state.topicContinueSuggestions = {
    ...(state.topicContinueSuggestions as Record<string, unknown> || {}),
    [topic]: { suggestions, sessionCount },
  }
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2))
}

// ── Writing feature seeds ──────────────────────────────────────────

/**
 * Seed a writing directory tree under `libPath/writing/` with three articles
 * in a nested folder structure, plus an assistant session file for one article.
 */
export function seedWritingTree(libPath: string): void {
  const writingDir = path.join(libPath, 'writing')
  fs.mkdirSync(path.join(writingDir, '随笔'), { recursive: true })
  fs.mkdirSync(path.join(writingDir, '技术笔记', '子组'), { recursive: true })

  // Article 1: 随笔/七月夜话.md
  const f1 = `---\ntype: writing\ntitle: 七月夜话\ncreated: 2026-07-19\nupdated: 2026-07-19\n---\n\n# 七月夜话\n\n这是第一篇写作文章。\n`
  fs.writeFileSync(path.join(writingDir, '随笔', '七月夜话.md'), f1, 'utf8')

  // Article 2: 技术笔记/分布式随笔.md
  const f2 = `---\ntype: writing\ntitle: 分布式随笔\ncreated: 2026-07-18\nupdated: 2026-07-19\n---\n\n# 分布式随笔\n\n关于分布式系统的思考。\n`
  fs.writeFileSync(path.join(writingDir, '技术笔记', '分布式随笔.md'), f2, 'utf8')

  // Article 3: 技术笔记/子组/深度文章.md
  const f3 = `---\ntype: writing\ntitle: 深度文章\ncreated: 2026-07-17\nupdated: 2026-07-17\n---\n\n深度内容。\n`
  fs.writeFileSync(path.join(writingDir, '技术笔记', '子组', '深度文章.md'), f3, 'utf8')

  // Assistant session for 七月夜话
  const sessionContent = `## 用户\n\n帮我看看这篇文章\n\n## 助手\n\n好的，我来分析一下。\n\n> 来源：[repository] 旧随笔.md\n`
  const sessionFm = `---\ntype: article-assistant\nparent_path: writing/随笔/七月夜话.md\nparent_type: writing\ncreated: 2026-07-19\n---\n\n`
  fs.writeFileSync(path.join(writingDir, '随笔', '七月夜话.assistant.md'), sessionFm + sessionContent, 'utf8')
}

/**
 * Seed repository files under `libPath/repository/` — old blog posts and
 * loose markdown files with no frontmatter.
 */
export function seedRepository(libPath: string): void {
  const repoDir = path.join(libPath, 'repository', '2023')
  fs.mkdirSync(repoDir, { recursive: true })

  // Old blog post (no frontmatter)
  fs.writeFileSync(path.join(repoDir, '旧博客-xxx.md'), '# 旧博客\n\n过去的积累。\n', 'utf8')
  fs.writeFileSync(
    path.join(libPath, 'repository', '旧随笔.md'),
    '---\ntype: writing\ntitle: 旧随笔\ncreated: 2026-07-20\nupdated: 2026-07-20\n---\n\n没有 frontmatter 的旧文件。\n',
    'utf8'
  )
}

/**
 * Seed catalog JSON files for both writing and repository directories.
 * These are used by the catalog system for summaries and metadata.
 */
export function seedCatalogJson(libPath: string): void {
  const writingCatalog = {
    version: 1,
    entries: {
      'writing/随笔/七月夜话.md': { title: '七月夜话', summary: '关于七月的随笔', updatedAt: '2026-07-19' },
      'writing/技术笔记/分布式随笔.md': { title: '分布式随笔', summary: '分布式系统思考', updatedAt: '2026-07-19' },
      'writing/技术笔记/子组/深度文章.md': { title: '深度文章', summary: '深度内容', updatedAt: '2026-07-17' },
    },
  }
  fs.mkdirSync(path.join(libPath, 'writing'), { recursive: true })
  fs.writeFileSync(path.join(libPath, 'writing', '.catalog.json'), JSON.stringify(writingCatalog, null, 2), 'utf8')

  const repoCatalog = {
    version: 1,
    entries: {
      'repository/2023/旧博客-xxx.md': { title: '旧博客', summary: '过去的积累', updatedAt: '2026-07-19' },
      'repository/旧随笔.md': { title: '旧随笔', summary: '没有元数据的旧文件', updatedAt: '2026-07-19' },
    },
  }
  fs.mkdirSync(path.join(libPath, 'repository'), { recursive: true })
  fs.writeFileSync(path.join(libPath, 'repository', '.catalog.json'), JSON.stringify(repoCatalog, null, 2), 'utf8')
}

/**
 * Seed a .guide.md file for a blog article, used by the assistant to
 * provide contextual background during Q&A.
 */
export function seedGuideFile(articleDir: string, background: string): void {
  fs.mkdirSync(articleDir, { recursive: true })
  const guide = `---\ntype: article-assistant\ntitle: 导读\ncreated: 2026-07-19\n---\n\n# 背景\n\n${background}\n`
  fs.writeFileSync(path.join(articleDir, '文章.guide.md'), guide, 'utf8')
}

/**
 * Seed state.json with writing-related fields pre-configured, such as
 * switching the briefing source to 'writing'.
 */
export function seedWritingSourceState(configDir: string): void {
  seedStateJson(configDir, {
    briefingSource: 'writing',
    writingListTab: 'articles',
    writingAssistantWidth: 320,
    writingAssistantOpen: false,
    assistantSearchEnabled: false,
    assistantThinkingEffort: 'off',
  })
}

// ── Blog collection seeds ─────────────────────────────────────────

/**
 * Seed the Anthropic blog collection file with pre-read entries, used by the
 * notes shelf "导入已读" flow. Writes <libPath>/Anthropic博客/.collection.json.
 */
export function seedBlogCollection(
  libPath: string,
  read: { sourceUrl: string; title: string; filePath: string; readAt: string }[]
): void {
  const dir = path.join(libPath, 'Anthropic博客')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, '.collection.json'),
    JSON.stringify({ version: 1, entries: [], dismissed: [], history: [], read }),
    'utf8'
  )
}

/**
 * Seed a book under <libPath>/books/<title>/ with chapters + book.json,
 * bypassing PDF parsing for E2E.
 */
export function seedBook(
  libraryPath: string,
  book: { title: string; chapters: { title: string; body: string }[] }
): void {
  const dir = path.join(libraryPath, 'books', book.title)
  fs.mkdirSync(path.join(dir, 'chapters'), { recursive: true })
  const toc = book.chapters.map((c, i) => {
    const chapterFile = `chapters/${String(i + 1).padStart(2, '0')}-ch.md`
    const md = `---\ntitle: "${c.title}"\nchapter_index: ${i + 1}\npage_range: [1, 2]\n---\n\n${c.body}\n`
    fs.writeFileSync(path.join(dir, chapterFile), md, 'utf8')
    return { title: c.title, chapterFile, pageStart: 1, pageEnd: 2 }
  })
  fs.writeFileSync(
    path.join(dir, 'book.json'),
    JSON.stringify(
      {
        title: book.title,
        importedAt: new Date().toISOString(),
        sourceFile: 'source.pdf',
        hasToc: true,
        toc,
        parserVersion: 2,
      },
      null,
      2
    ),
    'utf8'
  )
}

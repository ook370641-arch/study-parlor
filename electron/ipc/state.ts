// electron/ipc/state.ts
import { ipcMain } from 'electron'
import path from 'node:path'
import { safeReadJson, safeWriteJson } from '../lib/safe-json'
import { getConfigDir, getStateDir } from '../env'
import type { AppConfig } from '../env'
import {
  loadProfile,
  saveProfile,
  loadBlogCache,
  saveBlogCache,
  loadContentPins,
  saveContentPins,
  migrateLibraryData,
} from '../lib/library-data'
import { mergeNotepadClaims, pruneNotepadClaims, readNotepadClaims } from '../lib/notepad-claims'
import { loadNotepadData, migrateNotepadData, saveNotepadData } from '../lib/notepad-data'
import type { StateJson, Profile, AnthropicBlogCache, NotepadItem, ContentPins } from '@shared/index'
import { createEmptyContentPins } from '../../src/lib/content-pins'
import { ensureLibraryReadme } from '../lib/library-readme'

function getStateFile(): string {
  return path.join(getStateDir(), 'state.json')
}

const DEFAULT: StateJson = {
  version: 1,
  contentPins: createEmptyContentPins(),
  profile: { name: '', profile_text: '', preferred_topics: [] },
  lastUsed: { difficulty: 'mid', temperature: 0.7 },
  groupInspirations: {},
  ui: { session_count: 0 },
  inspirationStrategy: 'v2',
  fableStyleTags: ['科幻', '童话', '历史', '日常生活', '悬疑', '诗意散文'],
  lastFableTags: [],
  topicContinueSuggestions: {},
  briefingSource: 'writing',
  anthropicBlogCache: { lastFetchedAt: null, articles: [], loading: false, error: null, sectionStatus: {} },
  anthropicBlogLastSeenAt: null,
  assistantSearchEnabled: false,
  assistantSocraticMode: true,
  assistantPlacement: 'floating',
  assistantThinkingEffort: 'off',
  writingFontSize: 'base',
  writingTone: 'parchment',
  writingListTab: 'articles',
  writingWallViewMode: { writing: 'card', repository: 'card' },
  notesSortBy: 'source',
  notesCategory: 'all',
  writingAssistantWidth: 320,
  writingAssistantOpen: false,
  lastWritingFile: null,
  lastAnthropicReaderFile: null,
  writingScrollMemory: null,
  anthropicScrollPositions: {},
  anthropicScrollMemory: null,
  writingCompanionScrollMemory: null,
  writingOrder: {},
  writingExpandedGroups: {},
  writingUIFontSize: 'base',
  writingCodeblockCollapsed: {},
  articlePanelMode: { anthropic: 'guide', book: 'guide' },
  browserLastUrl: null,
  browserFavorites: [],
  booksLastBook: null,
  booksLastChapter: null,
  booksLastChapters: {},
  booksOrder: [],
  bookScrollMemory: {},
  annotationHighlightColor: 'gold',
  articleCompanionMap: {},
  lastArticleCompanion: null,
  articleCompanionScrollMemory: null,
  archivedTopics: [],
  hiddenPaintings: [],
  paintingDeleteEnabled: true,
  coverNotepad: '',
  notepadItems: [],
  notepadLog: [],
  notepadFontSize: 'base',
  notepadPanelSize: null,
  demoNoteOverrides: {},
  demoNotesHidden: [],
  demoNoteFontSize: 'base',
  llmConfigs: [],
  activeLlmConfigId: null,
}

/** 库内文件是真相源，state.json 不再持久化这些字段 */
const LIBRARY_KEYS = new Set([
  'profile',
  'anthropicBlogCache',
  'anthropicBlogLastSeenAt',
  'contentPins',
])

const NOTEPAD_KEYS = new Set(['notepadItems', 'notepadLog'])

let libraryPath: string | null = null

/**
 * 库路径解析：优先 registerStateIpc 注入值，惰性回退环境变量。
 * 回退存在的理由：setup:writeConfig 在 IPC 注册前就会 patchState({profile})，
 * 那时只有 process.env.STUDY_LIBRARY_PATH 可用。返回 null 表示向导前（库未配置）。
 */
function getLibraryPath(): string | null {
  if (libraryPath) return libraryPath
  return process.env.STUDY_LIBRARY_PATH?.trim() || null
}

function readStateJson(): StateJson {
  const raw = safeReadJson(getStateFile(), { fallback: DEFAULT })
  return {
    ...DEFAULT,
    ...raw,
  }
}

/** state.json 基座 + 库内三字段叠加；叠加前做一次兜底迁移（幂等，库内已建则秒退） */
function withLibraryData(base: StateJson): StateJson {
  const lib = getLibraryPath()
  if (!lib) return base
  try {
    migrateLibraryData(lib, getStateDir())
  } catch (err) {
    // 迁移失败时绝不能继续叠加——库内文件可能缺失，load* 会返回全空默认值，
    // 覆盖 base 中 state.json 的真实值，后续写库还会把"库内已存在"坐实。
    // 直接返回 base：state.json 值仍在，下次读取自动重试迁移。
    console.error('[state] library migration failed:', err)
    return base
  }
  const { cache, lastSeenAt } = loadBlogCache(lib)
  return {
    ...base,
    profile: loadProfile(lib),
    anthropicBlogCache: cache,
    anthropicBlogLastSeenAt: lastSeenAt,
    contentPins: loadContentPins(lib),
  }
}

function withNotepadData(base: StateJson): StateJson {
  try {
    migrateNotepadData(getConfigDir(), getStateDir())
    return { ...base, ...loadNotepadData(getConfigDir()) }
  } catch (err) {
    console.error('[state] notepad migration failed:', err)
    return base
  }
}

export function registerStateIpc(cfg?: AppConfig) {
  libraryPath = cfg?.libraryPath ?? null

  const lib = getLibraryPath()
  if (lib) {
    void ensureLibraryReadme(lib)
    try {
      migrateLibraryData(lib, getStateDir())
    } catch (err) {
      console.error('[state] startup migration failed:', err)
    }
  }

  ipcMain.handle('state:get', async (): Promise<StateJson> => {
    const state = withNotepadData(withLibraryData(readStateJson()))
    return {
      ...state,
      notepadItems: mergeNotepadClaims(state.notepadItems ?? [], readNotepadClaims(getStateDir())),
    }
  })

  ipcMain.handle('state:patch', async (_, patch: Partial<StateJson>) => {
    patchState(patch)
  })

  // 同步变体:仅退出路径(beforeunload)的滚动位置落盘使用,见 use-scroll-memory
  ipcMain.on('state:patchSync', (event, patch: Partial<StateJson>) => {
    patchState(patch)
    event.returnValue = true
  })
}

export function getCurrentState(): StateJson {
  return withNotepadData(withLibraryData(readStateJson()))
}

export function patchState(patch: Partial<StateJson>): void {
  const lib = getLibraryPath()
  let notepadMigrationOk = true
  try {
    migrateNotepadData(getConfigDir(), getStateDir())
  } catch (err) {
    console.error('[state] pre-patch notepad migration failed:', err)
    notepadMigrationOk = false
  }
  // 写前先兜底迁移（幂等，正常秒退）：堵住"未导入先删除"窗口——
  // 库内文件缺失 + 外部在运行中写入 state.json 五字段 + 首个动作是 patch 而非 read 时，
  // 种子值必须先落库，否则下方 delete LIBRARY_KEYS 会把未迁移的数据直接抹掉。
  let migrationOk = true
  if (lib) {
    try {
      migrateLibraryData(lib, getStateDir())
    } catch (err) {
      console.error('[state] pre-patch migration failed:', err)
      migrationOk = false
    }
  }
  const statePatch: Record<string, unknown> = {}
  const libraryPatch: Record<string, unknown> = {}
  const notepadPatch: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(patch)) {
    // 库未配置（向导前）时五 key 退回 state.json，保持旧行为
    if (notepadMigrationOk && NOTEPAD_KEYS.has(k)) notepadPatch[k] = v
    else if (lib && LIBRARY_KEYS.has(k)) libraryPatch[k] = v
    else statePatch[k] = v
  }

  if (Object.keys(statePatch).length > 0) {
    // 合并基座从磁盘读（与 state:get 一致），不用缓存——
    // 否则 E2E 在 app 启动后 seed 的 state.json 会被过期缓存覆盖掉。
    const raw = safeReadJson(getStateFile(), { fallback: DEFAULT })
    let merged: Record<string, unknown> = { ...DEFAULT, ...raw, ...statePatch }

    // 深度合并 ui 字段，防止后续 patch 覆盖已有字段
    if (statePatch.ui) {
      merged = { ...merged, ui: { ...(raw.ui as object), ...(statePatch.ui as object) } }
    }

    // LRU: 限制 topicContinueSuggestions 条目数
    if ('topicContinueSuggestions' in statePatch) {
      const MAX_CACHE = 20
      const suggestions = merged.topicContinueSuggestions as StateJson['topicContinueSuggestions']
      const keys = Object.keys(suggestions)
      if (keys.length > MAX_CACHE) {
        const sorted = keys
          .map(k => ({ key: k, generatedAt: suggestions[k].generatedAt }))
          .sort((a, b) => new Date(b.generatedAt).getTime() - new Date(a.generatedAt).getTime())
        const toKeep = new Set(sorted.slice(0, MAX_CACHE).map(x => x.key))
        merged = {
          ...merged,
          topicContinueSuggestions: Object.fromEntries(
            keys.filter(k => toKeep.has(k)).map(k => [k, suggestions[k]])
          )
        }
      }
    }

    // 写作/对照保留单槽，剔除旧 map；博客位置自 2026-12-07 起恢复按文章保存。
    delete merged.writingScrollPositions
    delete merged.articleCompanionScrollPositions

    // 2026-10-10 三来源（求职/前沿/拾贝）删除：旧字段无条件剥离（patchState 每次从
    // 磁盘重读 raw 重合并，只在 readStateJson 剥离会让字段永留磁盘）；嵌套键逐键
    // delete 不重建对象（重建有误删 anthropic 键风险）。
    delete merged.briefingSourceOrder
    delete merged.scoutTab
    delete merged.scoutActiveConversationId
    delete merged.briefingRead
    delete merged.jobBriefingConfig
    delete merged.jobProfile
    delete (merged.articlePanelMode as Record<string, unknown> | undefined)?.scout
    delete (merged.articlePanelMode as Record<string, unknown> | undefined)?.job

    // 关键：基座含 DEFAULT 的三字段默认值，落盘前必须剔除，
    // 否则任何无关 patch 都会把已剥离的 key 重新写回 state.json。
    // 迁移失败（migrationOk=false）时保留 state.json 原值，留待下次重试，绝不抹掉。
    if (lib && migrationOk) {
      for (const k of LIBRARY_KEYS) delete merged[k]
    }
    if (notepadMigrationOk) {
      for (const k of NOTEPAD_KEYS) delete merged[k]
    }

    safeWriteJson(getStateFile(), merged)
    if ('notepadItems' in statePatch) {
      pruneNotepadClaims(getStateDir(), merged.notepadItems as NotepadItem[])
    }
  }

  if (Object.keys(notepadPatch).length > 0) {
    const current = loadNotepadData(getConfigDir())
    const merged = { ...current, ...notepadPatch }
    saveNotepadData(getConfigDir(), merged)
    if ('notepadItems' in notepadPatch) {
      pruneNotepadClaims(getStateDir(), merged.notepadItems)
    }
  }

  if (Object.keys(libraryPatch).length > 0 && lib) {
    if ('profile' in libraryPatch) {
      saveProfile(lib, libraryPatch.profile as Profile)
    }
    if (libraryPatch.anthropicBlogCache || 'anthropicBlogLastSeenAt' in libraryPatch) {
      const cur = loadBlogCache(lib)
      saveBlogCache(
        lib,
        (libraryPatch.anthropicBlogCache as AnthropicBlogCache) ?? cur.cache,
        'anthropicBlogLastSeenAt' in libraryPatch
          ? (libraryPatch.anthropicBlogLastSeenAt as string | null)
          : cur.lastSeenAt
      )
    }
    if (libraryPatch.contentPins) {
      saveContentPins(lib, libraryPatch.contentPins as ContentPins)
    }
  }
}

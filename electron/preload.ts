import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { IpcApi, UnsavedSession } from '@shared/index'

// 本次冷启动轮播槽位（0=ink-a, 1=bleed-b, 2=bokeh-c, 3=original；缺失/异常回落 3 原版）
const bootCarouselVariant: number = (() => {
  try {
    const v = ipcRenderer.sendSync('boot:carousel-variant-sync')
    return typeof v === 'number' && v >= 0 && v <= 3 ? v : 3
  } catch {
    return 3
  }
})()
const BOOT_VARIANT_BY_INDEX = ['ink-a', 'bleed-b', 'bokeh-c', 'original'] as const
const bootVariant: string = BOOT_VARIANT_BY_INDEX[bootCarouselVariant] ?? 'original'

// 启动进度快照缓存：preload 早于页面脚本注册监听，晚挂载的 LoadingScreen 首帧即可衔接而不从 0 回跳。
let cachedBootProgress: { stage: string; progress: number; completed: boolean } | null = null
ipcRenderer.on('boot:progress', (_e, stage: string, p: number) => {
  cachedBootProgress = { stage, progress: p, completed: cachedBootProgress?.completed ?? false }
})
ipcRenderer.on('boot:complete', () => {
  cachedBootProgress = { stage: '就绪', progress: 100, completed: true }
})

const e2eCaptureHook = process.env.E2E_CAPTURE_HOOK === '1'
const e2eFrameDeltas: number[] = []
const e2eFrameTimestamps: number[] = []
const e2eLongTasks: Array<{ start: number; duration: number }> = []
const e2eDomTimeline: Array<{
  ts: number
  splashExists: boolean
  loadingRoot: boolean
  variantRoot: boolean
  variantName: string | null
  quoteOpacity: number | null
  inkDropW: number | null
  inkDropH: number | null
  splashOpacity: number | null
  stageText: string | null
  bootP: number | null
}> = []
let e2eStageMountedAt: number | null = null
let e2eStageRemovedAt: number | null = null
let e2eStagePAtMount: number | null = null
if (e2eCaptureHook) {
  let lastTs: number | null = null
  const loop = (ts: number) => {
    // 窗口未显示（ready-to-show 前隐藏期）rAF 被 Chromium 节流，不计入可见期帧率样本
    if (!document.hidden) {
      if (lastTs !== null) {
        e2eFrameDeltas.push(+(ts - lastTs).toFixed(2))
        e2eFrameTimestamps.push(ts)
      }
      lastTs = ts
    } else {
      lastTs = null
    }
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) e2eLongTasks.push({ start: e.startTime, duration: e.duration })
    }).observe({ entryTypes: ['longtask'] })
  } catch { /* 环境不支持 longtask 时忽略 */ }

  const isStagePresent = () => Boolean(
    document.querySelector('[data-testid="loading-screen-root"]') || document.querySelector('[data-testid="variant-loading-root"]'),
  )
  let prevPresent = false
  const checkStagePresence = () => {
    const nowPresent = isStagePresent()
    if (nowPresent && !prevPresent) {
      e2eStageMountedAt = Date.now()
      e2eStageRemovedAt = null
      e2eStagePAtMount = cachedBootProgress ? cachedBootProgress.progress : null
    } else if (!nowPresent && prevPresent) {
      e2eStageRemovedAt = Date.now()
    }
    prevPresent = nowPresent
  }
  const attachStageObserver = () => {
    if (!document.documentElement) {
      setTimeout(attachStageObserver, 10)
      return
    }
    checkStagePresence()
    new MutationObserver(() => checkStagePresence()).observe(document.documentElement, { childList: true, subtree: true })
  }
  attachStageObserver()

  const sampleDom = () => {
    checkStagePresence()
    const quoteEl = document.querySelector('[data-testid="cover-quote-wrap"]')
    const splash = document.getElementById('loading-splash')
    const drop = document.querySelector('#loading-splash .ink-drop')
    const dropRect = drop ? drop.getBoundingClientRect() : null
    const lr = document.querySelector('[data-testid="loading-screen-root"]')
    const vLabel = document.querySelector('[data-testid="variant-stage-label"]')
    let stageText: string | null = null
    if (vLabel) stageText = vLabel.textContent
    else if (lr) {
      const cand = Array.from(lr.querySelectorAll('div')).find(el => el.style && el.style.bottom === '16px')
      stageText = cand ? cand.textContent : null
    } else if (splash) {
      const ns = splash.querySelector('.stage-label')
      stageText = ns ? ns.textContent : null
    }
    e2eDomTimeline.push({
      ts: Date.now(),
      splashExists: Boolean(splash),
      loadingRoot: Boolean(lr),
      variantRoot: Boolean(document.querySelector('[data-testid="variant-loading-root"]')),
      variantName: document.querySelector('[data-testid="variant-loading-root"]')?.getAttribute('data-variant') ?? null,
      quoteOpacity: quoteEl ? Number(getComputedStyle(quoteEl).opacity) : null,
      inkDropW: dropRect ? dropRect.width : null,
      inkDropH: dropRect ? dropRect.height : null,
      splashOpacity: splash ? Number(getComputedStyle(splash).opacity) : null,
      stageText,
      bootP: cachedBootProgress ? cachedBootProgress.progress : null,
    })
    if (e2eDomTimeline.length > 2000) e2eDomTimeline.shift()
  }
  setInterval(sampleDom, 50)
}

const api: IpcApi = {
  bootCarouselVariant,
  bootVariant,
  getCachedBootProgress: () => (cachedBootProgress ? { ...cachedBootProgress } : null),
  scanLibrary: () => ipcRenderer.invoke('files:scan'),
  readMd: (p) => ipcRenderer.invoke('files:read', p),
  readAssetAsDataUrl: (mdFilePath, relativePath) => ipcRenderer.invoke('files:readAssetAsDataUrl', mdFilePath, relativePath),
  writeProgressMd: (a) => ipcRenderer.invoke('files:writeProgress', a),
  writeReviewReport: (a) => ipcRenderer.invoke('files:writeReviewReport', a),
  readAnchorFile: (dirName) => ipcRenderer.invoke('files:readAnchor', dirName),
  writeTranscript: (a) => ipcRenderer.invoke('files:writeTranscript', a),
  writeFable: (a) => ipcRenderer.invoke('files:writeFable', a),
  readSessionFile: (a) => ipcRenderer.invoke('files:readSessionFile', a),
  recoveryDump: (a) => ipcRenderer.invoke('files:recoveryDump', a),

  loadGroups: () => ipcRenderer.invoke('groups:load'),
  updateGroupMapping: (m) => ipcRenderer.invoke('groups:updateMapping', m),
  createGroup: (name, color) => ipcRenderer.invoke('groups:create', name, color),
  renameGroup: (id, name) => ipcRenderer.invoke('groups:rename', id, name),
  deleteGroup: (id, fallbackId) => ipcRenderer.invoke('groups:delete', id, fallbackId),
  deleteArchivedSession: (a) => ipcRenderer.invoke('files:deleteArchivedSession', a),
  renameTopic: (a) => ipcRenderer.invoke('files:renameTopic', a),

  getState: () => ipcRenderer.invoke('state:get'),
  patchState: (p) => ipcRenderer.invoke('state:patch', p),
  // 退出路径专用:sendSync 阻塞到主进程写完才返回——beforeunload 里 invoke 有投递竞争
  // (渲染进程可能先被卸载,e2e 实测 reload 落盘 1/3 成功),同步通道保证必达
  patchStateSync: (p) => ipcRenderer.sendSync('state:patchSync', p),
  syncTitleBarTheme: (isAcademic) => ipcRenderer.send('window:sync-titlebar-theme', isAcademic),


  llmProbe: () => ipcRenderer.invoke('llm:probe'),
  llmStart: (a) => ipcRenderer.invoke('llm:start', a),
  llmAbort: (s) => ipcRenderer.invoke('llm:abort', s),
  llmFinalizeProgress: (h) => ipcRenderer.invoke('llm:finalizeProgress', h),
  llmFinalizeReview: (a) => ipcRenderer.invoke('llm:finalizeReview', a),
  llmGenerateFable: (a) => ipcRenderer.invoke('llm:generateFable', a),
  llmGroupInspiration: (a) => ipcRenderer.invoke('llm:groupInspiration', a),
  llmGenerateFableFromReport: (a) => ipcRenderer.invoke('llm:generateFableFromReport', a),
  llmGenerateContinueSuggestions: (a) => ipcRenderer.invoke('llm:generateContinueSuggestions', a),
  llmGenerateDiagram: (a) => ipcRenderer.invoke('llm:generateDiagram', a),
  llmWildcardInspiration: (a) => ipcRenderer.invoke('llm:wildcardInspiration', a),

  onLlmChunk: (cb) => {
    const handler = (_: unknown, sid: string, text: string) => cb(sid, text)
    ipcRenderer.on('llm:chunk', handler)
    return () => ipcRenderer.off('llm:chunk', handler)
  },
  onLlmDone: (cb) => {
    const handler = (_: unknown, sid: string) => cb(sid)
    ipcRenderer.on('llm:done', handler)
    return () => ipcRenderer.off('llm:done', handler)
  },
  onLlmError: (cb) => {
    const handler = (_: unknown, sid: string, err: { code: string; message: string }) => cb(sid, err)
    ipcRenderer.on('llm:error', handler)
    return () => ipcRenderer.off('llm:error', handler)
  },
  onArticleAssistantSearchDone: (cb) => {
    const handler = (_: unknown, sessionId: string, payload: { searchSources?: { title: string; url: string; snippet: string }[]; searchError?: 'NO_RESULTS' | 'SEARCH_ERROR' }) => cb(sessionId, payload)
    ipcRenderer.on('articleAssistant:searchDone', handler)
    return () => ipcRenderer.off('articleAssistant:searchDone', handler)
  },
  onArticleAssistantReasoningChunk: (cb) => {
    const handler = (_: unknown, sessionId: string, text: string) => cb(sessionId, text)
    ipcRenderer.on('articleAssistant:reasoningChunk', handler)
    return () => ipcRenderer.off('articleAssistant:reasoningChunk', handler)
  },
  onArticleAssistantTool: (cb) => {
    const handler = (_: unknown, event: import('@shared/index').ArticleAssistantToolEvent) => cb(event)
    ipcRenderer.on('articleAssistant:tool', handler)
    return () => ipcRenderer.removeListener('articleAssistant:tool', handler)
  },
  onArticleAssistantGuideProgress: (cb) => {
    const handler = (_e: unknown, payload: unknown) => cb(payload as import('@shared/index').GuideProgress)
    ipcRenderer.on('articleAssistant:guideProgress', handler)
    return () => ipcRenderer.off('articleAssistant:guideProgress', handler)
  },

  bootFatal: () => ipcRenderer.invoke('boot:fatal'),
  getExtensionInfo: () => ipcRenderer.invoke('files:getExtensionInfo'),

  // External materials
  readExternalMaterials: (dirName) => ipcRenderer.invoke('files:readExternalMaterials', dirName),
  writeExternalMaterials: (a) => ipcRenderer.invoke('files:writeExternalMaterials', a),
  localFilePick: () => ipcRenderer.invoke('files:pickLocalMaterial'),
  writeLocalMaterials: (a) => ipcRenderer.invoke('files:writeLocalMaterials', a),

  // Search
  searchPrepare: (a) => ipcRenderer.invoke('search:prepare', a),
  searchCheckConfig: () => ipcRenderer.invoke('search:checkConfig'),
  setSearchApiKey: (key) => ipcRenderer.invoke('search:setApiKey', key),

  // Config
  getConfig: () => ipcRenderer.invoke('config:get'),
  llmConfigList: () => ipcRenderer.invoke('llmConfig:list'),
  llmConfigSetActive: (id: string) => ipcRenderer.invoke('llmConfig:setActive', id),
  llmConfigSave: (id: string | null, fields: { apiKey: string; baseUrl: string; model: string; models?: string[] }) =>
    ipcRenderer.invoke('llmConfig:save', id, fields),
  llmConfigSaveModels: (id: string, models: string[]) => ipcRenderer.invoke('llmConfig:saveModels', id, models),
  llmConfigListModels: (creds: { apiKey: string; baseUrl: string }) =>
    ipcRenderer.invoke('llmConfig:listModels', creds),
  configSetLibraryPath: (p: string) => ipcRenderer.invoke('config:setLibraryPath', p),

  // Setup wizard
  bootNeedsSetup: () =>
    ipcRenderer.invoke('boot:needsSetup') as Promise<boolean>,
  setupSelectDirectory: () =>
    ipcRenderer.invoke('setup:selectDirectory') as Promise<{ canceled: boolean; path: string | null }>,
  setupProbeKey: (args) =>
    ipcRenderer.invoke('setup:probeKey', args),
  setupWriteConfig: (args) =>
    ipcRenderer.invoke('setup:writeConfig', args),
  onSetupDone: (cb) => {
    const handler = () => cb()
    ipcRenderer.on('setup:done', handler)
    return () => ipcRenderer.off('setup:done', handler)
  },

  anthropicDiscover: () => ipcRenderer.invoke('anthropic:discover'),
  anthropicImportArticle: (url) => ipcRenderer.invoke('anthropic:importArticle', url),
  anthropicCancelImport: (url?: string) => ipcRenderer.invoke('anthropic:cancelImport', url),
  anthropicDeleteArticle: (a) => ipcRenderer.invoke('anthropic:deleteArticle', a),
  anthropicWriteArticleBody: (a) => ipcRenderer.invoke('anthropic:writeArticleBody', a),
  onAnthropicBackfill: (cb) => {
    const handler = (_: unknown, payload: { articles: import('@shared/index').AnthropicArticleMeta[] }) => cb(payload)
    ipcRenderer.on('anthropic:backfill', handler)
    return () => ipcRenderer.removeListener('anthropic:backfill', handler)
  },
  anthropicCollectionRead: () => ipcRenderer.invoke('anthropic:collectionRead'),
  anthropicCollectionAdd: (a) => ipcRenderer.invoke('anthropic:collectionAdd', a),
  anthropicCollectionRemove: (a) => ipcRenderer.invoke('anthropic:collectionRemove', a),
  anthropicCollectionMarkRead: (a) => ipcRenderer.invoke('anthropic:collectionMarkRead', a),
  anthropicCollectionRemoveRead: (a) => ipcRenderer.invoke('anthropic:collectionRemoveRead', a),
  anthropicCollectionArchive: (a) => ipcRenderer.invoke('anthropic:collectionArchive', a),
  anthropicCollectionRestore: (a) => ipcRenderer.invoke('anthropic:collectionRestore', a),
  anthropicCollectionRemoveBatch: (a) => ipcRenderer.invoke('anthropic:collectionRemoveBatch', a),
    anthropicCollectionReorder: (a) => ipcRenderer.invoke('anthropic:collectionReorder', a),
  anthropicRecommendStart: (note) => ipcRenderer.invoke('anthropic:recommendStart', note),
  anthropicRecommendCancel: () => ipcRenderer.invoke('anthropic:recommendCancel'),
  onAnthropicRecommendStage: (cb) => {
    const handler = (_: unknown, p: { stage: import('@shared/index').RecommendStage }) => cb(p)
    ipcRenderer.on('anthropic:recommendStage', handler)
    return () => ipcRenderer.removeListener('anthropic:recommendStage', handler)
  },
  onAnthropicRecommendDone: (cb) => {
    const handler = (_: unknown, p: import('@shared/index').RecommendDonePayload) => cb(p)
    ipcRenderer.on('anthropic:recommendDone', handler)
    return () => ipcRenderer.removeListener('anthropic:recommendDone', handler)
  },

  annotationsRead: (articlePath) => ipcRenderer.invoke('annotations:read', articlePath),
  annotationsWrite: (articlePath, annotations) => ipcRenderer.invoke('annotations:write', articlePath, annotations),

  notesList: () => ipcRenderer.invoke('notes:list'),
  notesCreate: (a) => ipcRenderer.invoke('notes:create', a),
  notesUpdateMeta: (a) => ipcRenderer.invoke('notes:updateMeta', a),
  notesDelete: (a) => ipcRenderer.invoke('notes:delete', a),
  notesImportRead: () => ipcRenderer.invoke('notes:importRead'),
  notesGenerateCovers: (a) => ipcRenderer.invoke('notes:generateCovers', a),
  notesSaveCover: (a) => ipcRenderer.invoke('notes:saveCover', a),
  notesGenerateAi: (a) => ipcRenderer.invoke('notes:generateAi', a),
  notesApplyAi: (a) => ipcRenderer.invoke('notes:applyAi', a),
  notesAbortAi: (a) => ipcRenderer.invoke('notes:abortAi', a),
  onNotesAiProgress: (cb) => {
    const handler = (_event: unknown, payload: import('@shared/index').AiNoteProgress) => cb(payload)
    ipcRenderer.on('notes:aiProgress', handler)
    return () => ipcRenderer.removeListener('notes:aiProgress', handler)
  },

  booksList: () => ipcRenderer.invoke('books:list'),
  booksImport: () => ipcRenderer.invoke('books:import'),
  booksChapters: (a) => ipcRenderer.invoke('books:chapters', a),
  booksReadChapter: (a) => ipcRenderer.invoke('books:readChapter', a),
  booksReadOriginalPage: (a) => ipcRenderer.invoke('books:readOriginalPage', a),
  booksBookGuide: (a) => ipcRenderer.invoke('books:bookGuide', a),
  booksDelete: (a) => ipcRenderer.invoke('books:delete', a),
  booksReparse: (a) => ipcRenderer.invoke('books:reparse', a),

  browserShow: (a) => ipcRenderer.invoke('browser:show', a),
  browserHide: () => ipcRenderer.invoke('browser:hide'),
  browserSetBounds: (bounds) => ipcRenderer.invoke('browser:setBounds', bounds),
  browserNavigate: (input) => ipcRenderer.invoke('browser:navigate', input),
  browserGoBack: () => ipcRenderer.invoke('browser:goBack'),
  browserGoForward: () => ipcRenderer.invoke('browser:goForward'),
  browserReload: () => ipcRenderer.invoke('browser:reload'),
  browserOpenExternal: () => ipcRenderer.invoke('browser:openExternal'),
  browserFind: (a) => ipcRenderer.invoke('browser:find', a),
  browserStopFind: () => ipcRenderer.invoke('browser:stopFind'),
  onBrowserState: (cb) => {
    const handler = (_event: unknown, state: import('@shared/index').BrowserViewState) => cb(state)
    ipcRenderer.on('browser:state', handler)
    return () => ipcRenderer.removeListener('browser:state', handler)
  },
  onBrowserFindResult: (cb) => {
    const handler = (_event: unknown, result: import('@shared/index').BrowserFindResult) => cb(result)
    ipcRenderer.on('browser:findResult', handler)
    return () => ipcRenderer.removeListener('browser:findResult', handler)
  },
  onBrowserShortcut: (cb) => {
    const handler = (_event: unknown, shortcut: import('@shared/index').BrowserShortcut) => cb(shortcut)
    ipcRenderer.on('browser:shortcut', handler)
    return () => ipcRenderer.removeListener('browser:shortcut', handler)
  },

  articleAssistantGenerateGuide: (a) => ipcRenderer.invoke('articleAssistant:generateGuide', a),
  articleAssistantSendMessage: (a) => ipcRenderer.invoke('articleAssistant:sendMessage', a),
  articleAssistantAbort: (a) => ipcRenderer.invoke('articleAssistant:abort', a),
  articleAssistantReadSession: (a) => ipcRenderer.invoke('articleAssistant:readSession', a),
  articleAssistantWriteSession: (a) => ipcRenderer.invoke('articleAssistant:writeSession', a),
  articleAssistantReadGuide: (a) => ipcRenderer.invoke('articleAssistant:readGuide', a),
  articleAssistantWriteGuide: (a) => ipcRenderer.invoke('articleAssistant:writeGuide', a),

  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  openLocalFile: (url) => ipcRenderer.invoke('app:openLocalFile', url),

  // Timing instrumentation — fire-and-forget so renderer doesn't await
  logTiming: (label, elapsed) => ipcRenderer.send('log:timing', label, elapsed),

  bootStart: () => ipcRenderer.invoke('boot:start') as Promise<{ alreadyCompleted: boolean }>,
  bootWorkReady: () => ipcRenderer.send('boot:work-ready'),

  onBootProgress: (cb: (stage: string, progress: number) => void) => {
    const handler = (_: unknown, stage: string, progress: number) => cb(stage, progress)
    ipcRenderer.on('boot:progress', handler)
    return () => ipcRenderer.off('boot:progress', handler)
  },
  onBootComplete: (cb: () => void) => {
    const handler = () => cb()
    ipcRenderer.on('boot:complete', handler)
    return () => ipcRenderer.off('boot:complete', handler)
  },

  loadSessions: () => ipcRenderer.invoke('sessions:load'),
  saveSession: (s) => ipcRenderer.invoke('sessions:save', s),
  deleteSession: (id) => ipcRenderer.invoke('sessions:delete', id),

  // Writing feature
  writingScanTree: () => ipcRenderer.invoke('writing:scanTree'),
  writingCreateFile: (a) => ipcRenderer.invoke('writing:createFile', a),
  writingCreateFolder: (a) => ipcRenderer.invoke('writing:createFolder', a),
  writingRename: (a) => ipcRenderer.invoke('writing:rename', a),
  writingMove: (a) => ipcRenderer.invoke('writing:move', a),
  writingDelete: (a) => ipcRenderer.invoke('writing:delete', a),
  writingRead: (a) => ipcRenderer.invoke('writing:read', a),
  writingWrite: (a) => ipcRenderer.invoke('writing:write', a),
  writingImportFiles: (a) => ipcRenderer.invoke('writing:importFiles', a),
  writingImportPaths: (a) => ipcRenderer.invoke('writing:importPaths', a),
  writingReadPreview: (a) => ipcRenderer.invoke('writing:readPreview', a),
  writingOpenInSystem: (a) => ipcRenderer.invoke('writing:openInSystem', a),
  writingSaveHtml: (a) => ipcRenderer.invoke('writing:saveHtml', a),
  writingGenerateCovers: (a) => ipcRenderer.invoke('writing:generateCovers', a),
  writingSaveCover: (a) => ipcRenderer.invoke('writing:saveCover', a),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  writingRefreshCatalog: () => ipcRenderer.invoke('writing:refreshCatalog'),
  writingAssistantSendMessage: (a) => ipcRenderer.invoke('writingAssistant:sendMessage', a),
  writingAssistantAbort: (a) => ipcRenderer.invoke('writingAssistant:abort', a),
  onWritingAssistantTool: (cb) => {
    const handler = (_: unknown, payload: any) => cb(payload)
    ipcRenderer.on('writingAssistant:tool', handler)
    return () => ipcRenderer.removeListener('writingAssistant:tool', handler)
  },
  onWritingAssistantReasoningChunk: (cb) => {
    const handler = (_: unknown, sessionId: string, text: string) => cb(sessionId, text)
    ipcRenderer.on('writingAssistant:reasoningChunk', handler)
    return () => ipcRenderer.removeListener('writingAssistant:reasoningChunk', handler)
  },

  paintingsCanEdit: () => ipcRenderer.invoke('paintings:canEdit'),
  paintingsSetFocus: (a) => ipcRenderer.invoke('paintings:setFocus', a),
  echoWorkspaceInfo: (...args: any[]) => ipcRenderer.invoke('echo:workspace-info', ...args),
  echoOnboardingGet: (...args: any[]) => ipcRenderer.invoke('echo:onboarding-get', ...args),
  echoEnsureOnboardingOpening: (...args: any[]) => ipcRenderer.invoke('echo:ensure-onboarding-opening', ...args),
  echoConfirmOnboardingAvatar: (...args: any[]) => ipcRenderer.invoke('echo:confirm-onboarding-avatar', ...args),
  echoUploadAssistantAvatar: (...args: any[]) => ipcRenderer.invoke('echo:upload-assistant-avatar', ...args),
  echoOnOnboardingChanged: (cb: (snapshot: import('../src/types/echo').EchoOnboardingSnapshot) => void) => {
    const handler = (_: unknown, payload: unknown) => cb(payload as import('../src/types/echo').EchoOnboardingSnapshot)
    ipcRenderer.on('echo:onboarding-changed', handler)
    return () => { ipcRenderer.removeListener('echo:onboarding-changed', handler) }
  },
  echoStartDemo: () => ipcRenderer.invoke('echo:start-demo'),
  echoStopDemo: () => ipcRenderer.invoke('echo:stop-demo'),
  echoResetData: (...args: any[]) => ipcRenderer.invoke('echo:reset-data', ...args),
  echoOpenFolder: (...args: any[]) => ipcRenderer.invoke('echo:open-folder', ...args),
  echoListMaterials: (...args: any[]) => ipcRenderer.invoke('echo:list-materials', ...args),
  echoPickAndIngestAudio: (...args: any[]) => ipcRenderer.invoke('echo:pick-and-ingest-audio', ...args),
  echoIngestPaths: (...args: any[]) => ipcRenderer.invoke('echo:ingest-paths', ...args),
  echoIngestBytes: (...args: any[]) => ipcRenderer.invoke('echo:ingest-bytes', ...args),
  echoImportTranscriptText: (...args: any[]) => ipcRenderer.invoke('echo:import-transcript-text', ...args),
  echoUseFixture: (...args: any[]) => ipcRenderer.invoke('echo:use-fixture', ...args),
  echoCancelIngest: (...args: any[]) => ipcRenderer.invoke('echo:cancel-ingest', ...args),
  echoDeleteMaterial: (...args: any[]) => ipcRenderer.invoke('echo:delete-material', ...args),
  echoRetryIngest: (...args: any[]) => ipcRenderer.invoke('echo:retry-ingest', ...args),
  echoGetTranscript: (...args: any[]) => ipcRenderer.invoke('echo:get-transcript', ...args),
  echoGetMaterialAudioData: (...args: any[]) => ipcRenderer.invoke('echo:get-material-audio-data', ...args),
  echoOpenMaterialFolder: (...args: any[]) => ipcRenderer.invoke('echo:open-material-folder', ...args),
  echoListCards: (...args: any[]) => ipcRenderer.invoke('echo:list-cards', ...args),
  echoListTodos: (...args: any[]) => ipcRenderer.invoke('echo:list-todos', ...args),
  echoToggleTodo: (...args: any[]) => ipcRenderer.invoke('echo:toggle-todo', ...args),
  echoListSessions: (...args: any[]) => ipcRenderer.invoke('echo:list-sessions', ...args),
  echoGetSession: (...args: any[]) => ipcRenderer.invoke('echo:get-session', ...args),
  echoCreateSession: (...args: any[]) => ipcRenderer.invoke('echo:create-session', ...args),
  echoSetSessionMaterials: (...args: any[]) => ipcRenderer.invoke('echo:set-session-materials', ...args),
  echoRenameSession: (...args: any[]) => ipcRenderer.invoke('echo:rename-session', ...args),
  echoDeleteSession: (...args: any[]) => ipcRenderer.invoke('echo:delete-session', ...args),
  echoSendTurn: (...args: any[]) => ipcRenderer.invoke('echo:send-turn', ...args),
  echoStopTurn: (...args: any[]) => ipcRenderer.invoke('echo:stop-turn', ...args),
  echoCompactSession: (...args: any[]) => ipcRenderer.invoke('echo:compact-session', ...args),
  echoAnswerClarify: (...args: any[]) => ipcRenderer.invoke('echo:answer-clarify', ...args),
  echoOnStream: (cb) => {
    const handler = (_: unknown, payload: unknown) => cb(payload as never)
    ipcRenderer.on('echo:stream-event', handler)
    return () => ipcRenderer.removeListener('echo:stream-event', handler)
  },
  echoOnMaterials: (cb) => {
    const handler = (_: unknown, payload: unknown) => cb(payload as never)
    ipcRenderer.on('echo:materials-progress', handler)
    return () => ipcRenderer.removeListener('echo:materials-progress', handler)
  },
  echoSkillsList: (...args: any[]) => ipcRenderer.invoke('echo:skills-list', ...args),
  echoSkillsSave: (...args: any[]) => ipcRenderer.invoke('echo:skills-save', ...args),
  echoSkillsReset: (...args: any[]) => ipcRenderer.invoke('echo:skills-reset', ...args),
  echoSkillsCreate: (...args: any[]) => ipcRenderer.invoke('echo:skills-create', ...args),
  echoSkillsToggle: (...args: any[]) => ipcRenderer.invoke('echo:skills-toggle', ...args),
  echoPromptGet: (...args: any[]) => ipcRenderer.invoke('echo:prompt-get', ...args),
  echoPromptSaveBase: (...args: any[]) => ipcRenderer.invoke('echo:prompt-save-base', ...args),
  echoPromptResetBase: (...args: any[]) => ipcRenderer.invoke('echo:prompt-reset-base', ...args),
  echoPromptPreview: (...args: any[]) => ipcRenderer.invoke('echo:prompt-preview', ...args),
  echoToolsList: (...args: any[]) => ipcRenderer.invoke('echo:tools-list', ...args),
  echoSettingsGet: (...args: any[]) => ipcRenderer.invoke('echo:settings-get', ...args),
  echoSettingsSave: (...args: any[]) => ipcRenderer.invoke('echo:settings-save', ...args),
  echoBriefingSyncStatus: (...args: any[]) => ipcRenderer.invoke('echo:briefing-sync-status', ...args),
  echoBriefingEntrySync: (...args: any[]) => ipcRenderer.invoke('echo:briefing-entry-sync', ...args),
  echoBriefingSyncNow: (...args: any[]) => ipcRenderer.invoke('echo:briefing-sync-now', ...args),
  echoBriefingChanges: (...args: any[]) => ipcRenderer.invoke('echo:briefing-changes', ...args),
  echoBriefingDiff: (...args: any[]) => ipcRenderer.invoke('echo:briefing-diff', ...args),
  echoLlmOptions: (...args: any[]) => ipcRenderer.invoke('echo:llm-options', ...args),
  echoModelCatalog: (...args: any[]) => ipcRenderer.invoke('echo:model-catalog', ...args),
  echoAsrSettingsGet: (...args: any[]) => ipcRenderer.invoke('echo:asr-settings-get', ...args),
  echoAsrSettingsSave: (...args: any[]) => ipcRenderer.invoke('echo:asr-settings-save', ...args),
  echoAsrTest: (...args: any[]) => ipcRenderer.invoke('echo:asr-test', ...args),
  echoLocalAsrStatus: (...args: any[]) => ipcRenderer.invoke('echo:local-asr-status', ...args),
  echoLocalAsrPrepare: (...args: any[]) => ipcRenderer.invoke('echo:local-asr-prepare', ...args),
  echoGetAudioInsights: (...args: any[]) => ipcRenderer.invoke('echo:get-audio-insights', ...args),
  echoGenerateAudioInsights: (...args: any[]) => ipcRenderer.invoke('echo:generate-audio-insights', ...args),
  echoListenAudioSegment: (...args: any[]) => ipcRenderer.invoke('echo:listen-audio-segment', ...args),
  echoHealthCheck: (...args: any[]) => ipcRenderer.invoke('echo:health-check', ...args),
  echoTeamSnapshot: (...args: any[]) => ipcRenderer.invoke('echo:team-snapshot', ...args),
  echoTeamUpsertAgent: (...args: any[]) => ipcRenderer.invoke('echo:team-upsert-agent', ...args),
  echoTeamDeleteAgent: (...args: any[]) => ipcRenderer.invoke('echo:team-delete-agent', ...args),
  echoTeamSend: (...args: any[]) => ipcRenderer.invoke('echo:team-send', ...args),
  echoTeamStop: (...args: any[]) => ipcRenderer.invoke('echo:team-stop', ...args),
  echoTeamApprovalRespond: (...args: any[]) => ipcRenderer.invoke('echo:team-approval-respond', ...args),
  echoTeamRetryEvent: (...args: any[]) => ipcRenderer.invoke('echo:team-retry-event', ...args),
  echoTeamRetryMaterialEvent: (...args: any[]) => ipcRenderer.invoke('echo:team-retry-material-event', ...args),
  echoTeamListArtifacts: (...args: any[]) => ipcRenderer.invoke('echo:team-list-artifacts', ...args),
  echoTeamListWorkspace: (...args: any[]) => ipcRenderer.invoke('echo:team-list-workspace', ...args),
  echoTeamReadFile: (...args: any[]) => ipcRenderer.invoke('echo:team-read-file', ...args),
  echoTeamOpenDir: (...args: any[]) => ipcRenderer.invoke('echo:team-open-dir', ...args),
  echoTeamCodexStatus: (...args: any[]) => ipcRenderer.invoke('echo:team-codex-status', ...args),
  echoTeamModels: (...args: any[]) => ipcRenderer.invoke('echo:team-models', ...args),
  echoOnTeamEvent: (cb: (e: any) => void) => {
    const handler = (_: unknown, payload: unknown) => cb(payload)
    ipcRenderer.on('echo:team-event', handler)
    return () => { ipcRenderer.removeListener('echo:team-event', handler) }
  },
  echoLocalSearch: (...args: any[]) => ipcRenderer.invoke('echo:local-search', ...args),
  echoLocalSearchPreview: (...args: any[]) => ipcRenderer.invoke('echo:local-search-preview', ...args),
  echoLocalSearchReindex: (...args: any[]) => ipcRenderer.invoke('echo:local-search-reindex', ...args),
  echoScanRecordingsNow: (...args: any[]) => ipcRenderer.invoke('echo:scan-recordings-now', ...args),
  echoOpenScanDir: (...args: any[]) => ipcRenderer.invoke('echo:open-scan-dir', ...args),
  echoTeamApproveAgentProposal: (...args: any[]) => ipcRenderer.invoke('echo:team-approve-agent-proposal', ...args),
  echoTeamRejectAgentProposal: (...args: any[]) => ipcRenderer.invoke('echo:team-reject-agent-proposal', ...args),
  echoOrganizeMaterial: (...args: any[]) => ipcRenderer.invoke('echo:organize-material', ...args),
  echoListOwnerFacts: (...args: any[]) => ipcRenderer.invoke('echo:owner-facts-list', ...args),
  echoSetOwnerFactStatus: (...args: any[]) => ipcRenderer.invoke('echo:owner-facts-set-status', ...args),
  echoDeleteOwnerFact: (...args: any[]) => ipcRenderer.invoke('echo:owner-facts-delete', ...args),
  echoListPeople: (...args: any[]) => ipcRenderer.invoke('echo:people-list', ...args),
  echoUpsertPeople: (...args: any[]) => ipcRenderer.invoke('echo:people-upsert', ...args),
  echoRemovePeople: (...args: any[]) => ipcRenderer.invoke('echo:people-remove', ...args),
  echoRenamePerson: (...args: any[]) => ipcRenderer.invoke('echo:rename-person', ...args),
  echoListRecordingSpeakers: (...args: any[]) => ipcRenderer.invoke('echo:list-recording-speakers', ...args),
  onEchoOrganizedChanged: (cb: (payload: { cardId?: string; recordingId?: string }) => void) => {
    const handler = (_: unknown, p: { cardId?: string; recordingId?: string }) => cb(p)
    ipcRenderer.on('echo:organized-changed', handler)
    return () => { ipcRenderer.removeListener('echo:organized-changed', handler) }
  },
}

if (e2eCaptureHook) {
  Object.assign(api as unknown as Record<string, unknown>, {
    __e2eCapturePage: () => ipcRenderer.invoke('e2e:capture-page'),
    __e2eDumpBootFrames: () => ipcRenderer.invoke('e2e:dump-boot-frames'),
    __e2eGetFrameStats: () => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
      return {
        deltas: e2eFrameDeltas.slice(),
        timestamps: e2eFrameTimestamps.slice(),
        longTasks: e2eLongTasks.slice(),
        paintEntries: performance.getEntriesByType('paint').map(e => ({ name: e.name, startTime: e.startTime })),
        navTiming: nav ? {
          responseStart: nav.responseStart, responseEnd: nav.responseEnd,
          domInteractive: nav.domInteractive, domContentLoadedEventEnd: nav.domContentLoadedEventEnd,
          loadEventEnd: nav.loadEventEnd,
        } : null,
        timeOrigin: performance.timeOrigin,
        stageMountedAt: e2eStageMountedAt,
        stageRemovedAt: e2eStageRemovedAt,
        stagePAtMount: e2eStagePAtMount,
      }
    },
    __e2eGetDomTimeline: () => e2eDomTimeline.slice(),
  })
}

contextBridge.exposeInMainWorld('api', api)

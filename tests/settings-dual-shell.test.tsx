import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createEmptyContentPins } from '@/lib/content-pins'

configure({ asyncUtilTimeout: 15000 })

const mockIpc = vi.hoisted(() => ({
  bootFatal: vi.fn().mockResolvedValue(null),
  bootNeedsSetup: vi.fn().mockResolvedValue(false),
  llmProbe: vi.fn().mockResolvedValue({ ok: true }),
  patchState: vi.fn().mockResolvedValue(undefined),
  getState: vi.fn().mockResolvedValue({}),
  getConfig: vi.fn().mockResolvedValue({ apiKey: 'sk-kimi-test', baseUrl: 'https://api.kimi.com/coding/v1', model: 'kimi-k3', libraryPath: 'C:/test-library' }),
  searchCheckConfig: vi.fn().mockResolvedValue({ configured: false }),
  llmConfigList: vi.fn().mockResolvedValue({ configs: [], activeId: '' }),
  llmConfigListModels: vi.fn().mockResolvedValue({ ok: true, models: [] }),
  setupSelectDirectory: vi.fn().mockResolvedValue({ canceled: true, path: null }),
  echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: 'C:/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
  echoOpenFolder: vi.fn().mockResolvedValue(undefined),
  echoListMaterials: vi.fn().mockResolvedValue([]),
  echoListSessions: vi.fn().mockResolvedValue([]),
  echoGetSession: vi.fn().mockResolvedValue(null),
  echoSkillsList: vi.fn().mockResolvedValue([]),
  echoPromptGet: vi.fn().mockResolvedValue({ fullSystem: '', layers: [] }),
  echoToolsList: vi.fn().mockResolvedValue([]),
  echoSettingsGet: vi.fn().mockResolvedValue({ followGlobalModel: true, asrProvider: 'local', asrBaseUrl: '', asrModel: '', disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false }),
  echoLlmOptions: vi.fn().mockResolvedValue({ activeId: '', options: [] }),
  echoAsrSettingsGet: vi.fn().mockResolvedValue({ provider: 'local', baseUrl: '', model: '', configured: false }),
  echoLocalAsrStatus: vi.fn().mockResolvedValue({ ready: true, modelDir: '', missing: [], modelName: 'SenseVoice', license: '', nativeAddonLoaded: true, detail: '' }),
  echoOnStream: vi.fn(() => () => {}),
  echoOnMaterials: vi.fn(() => () => {}),
  echoOnTeamEvent: vi.fn(() => () => {}),
  echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp' }),
  echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true }),
  getExtensionInfo: vi.fn().mockResolvedValue({ libraryPath: '/tmp', paintingCount: 0 }),
}))

vi.mock('@/lib/ipc', () => ({
  ipc: new Proxy(mockIpc as Record<string | symbol, unknown>, {
    get(target, key) {
      if (key in target) return target[key]
      return (..._args: unknown[]) => Promise.resolve(undefined)
    },
  }),
}))
vi.mock('@/lib/paintings', () => ({ manifest: [], pickRandom: vi.fn(() => null), paintingPool: [], preloadPaintings: vi.fn(), formatAttribution: vi.fn(() => '') }))
vi.mock('@/lib/assistant-session-runtime', () => ({ attachAssistantSessionListeners: vi.fn() }))
vi.mock('@/lib/writing-assistant-runtime', () => ({ attachWritingAssistantListeners: vi.fn() }))
vi.mock('@/lib/anthropic-runtime', () => ({ initAnthropicRuntime: vi.fn() }))
vi.mock('@/components/LoadingScreen', async () => {
  const { useEffect } = await import('react')
  return {
    LoadingScreen: ({ onComplete }: { onComplete?: () => void }) => {
      useEffect(() => { onComplete?.() }, [onComplete])
      return null
    },
  }
})
vi.mock('@/components/NotepadFab', () => ({ NotepadFab: () => null }))
vi.mock('@/components/PreStudyModal', () => ({ PreStudyModal: () => null }))
vi.mock('@/pages/Cover', () => ({ Cover: () => <div data-testid="mock-cover" /> }))
vi.mock('@/components/study/StudyWall', () => ({ StudyWall: () => <div data-testid="mock-study-wall" /> }))
vi.mock('@/components/study/StudyTopicBoard', () => ({ StudyTopicBoard: () => <div data-testid="mock-study-topic-board" /> }))
vi.mock('@/components/writing/WritingBoard', () => ({ WritingBoard: () => <div data-testid="mock-writing-board" /> }))
vi.mock('@/components/writing/WritingWall', () => ({ WritingWall: () => <div data-testid="mock-writing-wall" /> }))
vi.mock('@/components/notes/NoteBoard', () => ({ NoteBoard: () => <div data-testid="mock-note-board" /> }))
vi.mock('@/components/notes/NotesWall', () => ({ NotesWall: () => <div data-testid="mock-notes-wall" /> }))
vi.mock('@/components/writing-assistant/WritingAssistantPanel', () => ({ WritingAssistantPanel: () => <div data-testid="mock-writing-assistant-panel" /> }))
vi.mock('@/components/echo/EchoTeamRoomMain', () => ({ EchoTeamRoomMain: () => <div data-testid="mock-echo-room-main" /> }))
vi.mock('@/components/echo/team/AgentEditorModal', () => ({ AgentEditorModal: () => null }))
vi.mock('@/components/echo/EchoOnboardingModal', () => ({ EchoOnboardingModal: () => null }))

import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { App } from '@/App'
import { Briefing } from '@/pages/Briefing'
import { Echo } from '@/pages/Echo'
import { Settings } from '@/pages/Settings'
import { SettingsNav } from '@/components/settings/SettingsNav'
import { resolveSettingsSectionFromTarget } from '@/store'

const echoSettings = {
  followGlobalModel: true, asrProvider: 'local' as const, asrBaseUrl: '', asrModel: '',
  disabledTools: [], disabledDomains: [], disabledSkills: [], autoOrganizeOnReady: false,
}

function seedStore(overrides: Record<string, unknown> = {}) {
  useStore.setState({
    currentPage: 'briefing',
    settingsReturnTo: null,
    settingsTarget: null,
    settingsSection: 'ai',
    briefingSource: 'study',
    briefingTheme: 'academic',
    briefingFontSize: 'base',
    writingUIFontSize: 'base',
    studyFontSize: 'base',
    immersiveMode: false,
    htmlDeleteMode: false,
    writingListTab: 'articles',
    writingWallVisible: { writing: false, repository: false },
    writingFile: null,
    lastWritingFile: null,
    notesList: [],
    writingTree: { writing: [], repository: [] },
    writingExpandedGroups: {},
    writingOrder: {},
    library: [],
    groups: [],
    activeGroupId: null,
    studySelectedDirName: null,
    unsavedSessions: [],
    pendingArchives: [],
    pendingReports: {},
    contentPins: createEmptyContentPins(),
    anthropicReaderFilePath: null,
    anthropicReaderBody: null,
    constitutionReportOpen: false,
    articleAssistantGuideCollapsed: false,
    articlePanelMode: { anthropic: 'guide' },
    writingAssistantOpen: false,
    writingPanelMode: 'assistant',
    booksList: [],
    activeBookDir: null,
    activeChapter: null,
    currentPaintings: { briefing: null, cover: null, home: null, study: null },
    demoNotesHidden: [],
    loadWritingTree: vi.fn().mockResolvedValue(undefined),
    loadNotes: vi.fn().mockResolvedValue(undefined),
    loadBooks: vi.fn().mockResolvedValue(undefined),
    syncArticleCompanion: vi.fn().mockResolvedValue(undefined),
    discoverAnthropicArticles: vi.fn().mockResolvedValue({ ok: true, articles: [], lastFetchedAt: null }),
    loadBlogCollection: vi.fn().mockResolvedValue(undefined),
    init: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as never)
}

beforeEach(() => {
  cleanup()
  window.localStorage.clear()
  vi.clearAllMocks()
  seedStore()
  useEchoStore.setState({ initialized: true, tab: 'chat', session: null, sessionsMeta: [], settings: echoSettings, materials: [], recentImportIds: [], skills: [], tools: [], promptBundle: null, sourceDrawer: null } as never)
  ;(window as unknown as { api: unknown }).api = { syncTitleBarTheme: vi.fn(), logTiming: vi.fn(), onBootComplete: () => () => {} }
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
})

afterEach(() => {
  cleanup()
  useEchoStore.getState().dispose()
  delete (window as unknown as { api?: unknown }).api
  vi.unstubAllGlobals()
})

describe('两侧设置共用全量内容 + 各自原生外壳', () => {
  it('简报侧经 App 路由进设置：Briefing/图标坞/顶栏不卸载，目录列为全量设置，◧ 可收起展开，来源图标可退出', { timeout: 30000 }, async () => {
    render(<App />)
    await screen.findByTestId('briefing-page')

    fireEvent.click(screen.getByTestId('briefing-settings-button'))
    await waitFor(() => expect(useStore.getState().currentPage).toBe('settings'))
    expect(useStore.getState().settingsReturnTo).not.toBe('echo')

    // 简报外壳、图标坞与顶栏保持挂载
    expect(screen.getByTestId('briefing-page')).toBeInTheDocument()
    expect(screen.getByTestId('briefing-icon-dock')).toBeInTheDocument()
    expect(screen.getByTestId('app-titlebar-title').textContent).toBe('夜航简报')
    expect(document.getElementById('app-titlebar-left-slot')?.querySelector('[data-testid="briefing-dir-toggle"]')).toBeTruthy()

    // 设置按钮选中高亮、来源图标不误亮
    const settingsBtn = screen.getByTestId('briefing-settings-button')
    expect(settingsBtn).toHaveAttribute('aria-current', 'page')
    expect(settingsBtn).not.toBeDisabled()
    expect(screen.getByTestId('briefing-dock-study')).not.toHaveAttribute('aria-current')

    // 第二栏出现全量设置目录，普通来源目录不叠加
    const dirCol = screen.getByTestId('briefing-dir-col')
    expect(dirCol.style.width).toBe('256px')
    expect(dirCol.querySelector('[data-testid="settings-general-ai"]')).toBeTruthy()
    expect(dirCol.querySelector('[data-testid="settings-primary-profile"]')).toBeTruthy()
    expect(dirCol.querySelector('[data-testid="settings-extension-agent"]')).toBeTruthy()
    expect(dirCol.querySelector('[data-testid="settings-echo-sub-service"]')).toBeTruthy()
    expect(screen.queryByTestId('briefing-source-sidebar')).toBeNull()
    expect(screen.queryByTestId('briefing-writing-dir-list')).toBeNull()
    expect(screen.queryByTestId('study-reader-toolbar')).toBeNull()
    expect(screen.queryByText(/仪器调校/)).toBeNull()
    expect(screen.queryByText('重置点亮灯火')).toBeNull()
    expect(screen.queryByTestId('settings-back-button')).toBeNull()
    const settingsPage = screen.getByTestId('settings-page')
    expect(settingsPage.className).toContain('font-sans')
    expect(settingsPage.style.fontFamily).toContain('Microsoft YaHei')
    expect(/(^|[,\s])serif([,\s]|$)|SimSun|Songti|思源宋体/i.test(settingsPage.style.fontFamily)).toBe(false)

    // 默认选中 AI 面板
    expect(screen.getByTestId('settings-general-ai')).toHaveAttribute('aria-current', 'page')
    expect(await screen.findByTestId('settings-search-api-key-input')).toBeInTheDocument()

    // ◧ 收起为 0 再展开恢复
    fireEvent.click(screen.getByTestId('briefing-dir-toggle'))
    expect(screen.getByTestId('briefing-dir-col').style.width).toBe('0px')
    fireEvent.click(screen.getByTestId('briefing-dir-toggle'))
    expect(screen.getByTestId('briefing-dir-col').style.width).toBe('256px')

    // 切换存储分类 → 存储表单与高亮同步
    fireEvent.click(screen.getByTestId('settings-echo-sub-storage'))
    expect(await screen.findByTestId('settings-echo-storage')).toBeVisible()
    expect(screen.getByTestId('settings-echo-sub-storage')).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByTestId('settings-general-ai')).not.toHaveAttribute('aria-current')

    // 点击图标坞来源图标回到对应简报来源
    fireEvent.click(screen.getByTestId('briefing-dock-book'))
    await waitFor(() => expect(useStore.getState().currentPage).toBe('briefing'))
    expect(useStore.getState().briefingSource).toBe('book')
    expect(screen.queryByTestId('settings-general-ai')).toBeNull()
    expect(screen.getByTestId('briefing-dock-book')).toHaveAttribute('aria-current', 'page')
  })

  it('Echo 侧进设置：侧导切换为返回灯火 + 全量分类目录，右侧主区复用同一 Settings', async () => {
    useStore.setState({ currentPage: 'echo', settingsReturnTo: null } as never)
    render(<Echo />)
    expect(await screen.findByTestId('echo-team-room-btn')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('echo-bottom-settings-btn'))
    await waitFor(() => expect(useStore.getState().currentPage).toBe('settings'))
    expect(useStore.getState().settingsReturnTo).toBe('echo')
    expect(screen.getByTestId('echo-page')).toBeInTheDocument()
    expect(screen.queryByTestId('echo-side-panel-toggle')).toBeNull()

    // 左栏变为设置目录模式
    expect(screen.getByTestId('settings-back-button')).toBeInTheDocument()
    expect(await screen.findByTestId('settings-general-ai')).toBeInTheDocument()
    expect(screen.getByTestId('settings-primary-profile')).toBeInTheDocument()
    expect(screen.getByTestId('settings-extension-agent')).toBeInTheDocument()
    expect(screen.getByTestId('settings-primary-echo')).toBeInTheDocument()
    expect(screen.queryByTestId('echo-team-room-btn')).toBeNull()
    expect(screen.queryByTestId('echo-sidebar-import-audio')).toBeNull()
    expect(screen.getByTestId('echo-bottom-settings-btn').className).toContain('font-normal')
    expect(screen.getByTestId('settings-back-button').style.fontSize).toBe('15px')
    expect(screen.getByTestId('settings-back-button').style.fontFamily).toContain('sans-serif')
    expect(screen.getByTestId('settings-general-ai').style.fontSize).toBe('15px')
    expect(screen.getByTestId('settings-general-ai').className).toContain('font-sans')
    expect(screen.getByTestId('settings-general-ai').className).toContain('h-9')
    expect(screen.getByTestId('settings-general-ai').style.fontFamily.toLowerCase()).not.toContain('serif,')
    expect(screen.getByTestId('settings-primary-profile').style.fontSize).toBe('15px')
    expect(screen.getByTestId('settings-primary-profile').className).toContain('h-9')
    expect(screen.getByTestId('settings-primary-general').className).toContain('text-[12px]')
    expect(screen.getByTestId('settings-primary-general').className).toContain('font-normal')

    // 右侧 EchoSettings 全量内容，无阉割/无仪器调校/无重置卡
    expect(await screen.findByTestId('settings-echo-service')).toBeVisible()
    expect(screen.queryByText(/仪器调校/)).toBeNull()
    expect(screen.queryByText('重置点亮灯火')).toBeNull()
    expect(document.querySelectorAll('[data-testid="settings-back-button"]').length).toBe(1)

    fireEvent.click(screen.getByTestId('settings-general-ai'))
    expect(await screen.findByTestId('settings-search-api-key-input')).toBeInTheDocument()
    expect(screen.getByTestId('settings-general-ai')).toHaveAttribute('aria-current', 'page')

    fireEvent.click(screen.getByTestId('settings-echo-sub-storage'))
    expect(await screen.findByTestId('settings-echo-storage')).toBeVisible()

    // 返回灯火恢复普通 Codex 轻菜单
    fireEvent.click(screen.getByTestId('settings-back-button'))
    await waitFor(() => expect(useStore.getState().currentPage).toBe('echo'))
    expect(await screen.findByTestId('echo-team-room-btn')).toBeInTheDocument()
    expect(screen.getByTestId('echo-sidebar-import-audio')).toBeInTheDocument()
    expect(screen.queryByTestId('settings-page')).toBeNull()
    expect(await screen.findByTestId('echo-side-panel-toggle')).toBeInTheDocument()
  })

  it('同一 settingsSection 在两侧渲染完全相同的表单根与导航高亮', async () => {
    useStore.setState({ currentPage: 'settings', settingsReturnTo: 'briefing' } as never)
    const first = render(
      <div className="flex h-full">
        <SettingsNav variant="briefing" />
        <Settings />
      </div>,
    )
    fireEvent.click(screen.getByTestId('settings-echo-sub-service'))
    expect(await screen.findByTestId('settings-echo-service')).toBeVisible()
    expect(screen.getByTestId('settings-echo-sub-service')).toHaveAttribute('aria-current', 'page')
    first.unmount()

    useStore.setState({ currentPage: 'settings', settingsReturnTo: 'echo' } as never)
    render(
      <div className="flex h-full">
        <SettingsNav variant="echo" />
        <Settings />
      </div>,
    )
    expect(screen.getByTestId('settings-echo-sub-service')).toHaveAttribute('aria-current', 'page')
    expect(await screen.findByTestId('settings-echo-service')).toBeVisible()
  })

  it('settingsTarget 兼容解析并同步 settingsSection，消费后清空 target', async () => {
    expect(resolveSettingsSectionFromTarget({ primary: 'echo', echo: 'storage' })).toBe('storage')
    expect(resolveSettingsSectionFromTarget({ primary: 'echo' })).toBe('service')
    expect(resolveSettingsSectionFromTarget({ primary: 'profile' })).toBe('profile')
    expect(resolveSettingsSectionFromTarget({ primary: 'general' })).toBe('ai')
    expect(resolveSettingsSectionFromTarget({ primary: 'extension' })).toBe('terminology')

    await act(async () => { await useEchoStore.getState().gotoSettingsSection('profile') })
    expect(useStore.getState().settingsSection).toBe('profile')
    expect(useStore.getState().settingsTarget).toBeNull()
    expect(useStore.getState().settingsReturnTo).toBe('briefing')

    act(() => { useStore.setState({ settingsTarget: { primary: 'echo', echo: 'storage' } } as never) })
    expect(useStore.getState().settingsSection).toBe('storage')
    expect(useStore.getState().settingsTarget).toBeNull()
  })
})

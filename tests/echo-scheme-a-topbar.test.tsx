import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, fireEvent, cleanup } from '@testing-library/react'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { Echo } from '@/pages/Echo'
import { ECHO_SCHEME_A_BAR_HEIGHT } from '@/lib/echo-topbar'
import { clampEchoSidePanelWidth } from '@/components/echo/team/EchoSidePanel'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    getState: vi.fn().mockResolvedValue({}), patchState: vi.fn().mockResolvedValue(undefined),
    echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: '/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
    echoOpenFolder: vi.fn(), echoListMaterials: vi.fn().mockResolvedValue([]), echoPickAndIngestAudio: vi.fn(),
    echoIngestPaths: vi.fn(), echoIngestBytes: vi.fn(), echoImportTranscriptText: vi.fn(), echoUseFixture: vi.fn(),
    echoCancelIngest: vi.fn(), echoRetryIngest: vi.fn(), echoGetTranscript: vi.fn().mockResolvedValue(null),
    echoListCards: vi.fn().mockResolvedValue([]), echoListTodos: vi.fn().mockResolvedValue([]), echoToggleTodo: vi.fn(),
    echoListSessions: vi.fn().mockResolvedValue([]), echoGetSession: vi.fn(),
    echoCreateSession: vi.fn(), echoRenameSession: vi.fn(), echoDeleteSession: vi.fn(), echoSendTurn: vi.fn(), echoAnswerClarify: vi.fn(),
    echoStopTurn: vi.fn(), echoOnStream: vi.fn(() => () => {}), echoOnMaterials: vi.fn(() => () => {}),
    echoSetSessionMaterials: vi.fn().mockResolvedValue({ materialIds: [] }),
    echoSkillsList: vi.fn().mockResolvedValue([]), echoSkillsSave: vi.fn(), echoSkillsReset: vi.fn(), echoSkillsCreate: vi.fn(), echoSkillsToggle: vi.fn(),
    echoPromptGet: vi.fn().mockResolvedValue({ fullSystem: '', layers: [] }), echoPromptSaveBase: vi.fn(), echoPromptResetBase: vi.fn(), echoPromptPreview: vi.fn(),
    echoToolsList: vi.fn().mockResolvedValue([]), echoSettingsGet: vi.fn(), echoSettingsSave: vi.fn(), echoLlmOptions: vi.fn().mockResolvedValue({ options: [] }),
    echoAsrSettingsGet: vi.fn(), echoAsrSettingsSave: vi.fn(), echoAsrTest: vi.fn(), echoHealthCheck: vi.fn(),
    llmConfigList: vi.fn().mockResolvedValue({ configs: [], activeId: '' }), getPathForFile: vi.fn(),
    echoOnTeamEvent: vi.fn(() => () => {}),
    echoTeamSnapshot: vi.fn().mockResolvedValue({
      agents: [{ id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1' }],
      roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp',
    }),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true, resolvedCommand: 'codex' }),
    echoTeamUpsertAgent: vi.fn(), echoTeamDeleteAgent: vi.fn(), echoTeamSend: vi.fn(), echoTeamStop: vi.fn(),
    echoTeamApprovalRespond: vi.fn(), echoTeamListArtifacts: vi.fn().mockResolvedValue([]), echoTeamReadFile: vi.fn().mockResolvedValue({ content: '' }), echoTeamOpenDir: vi.fn(), echoTeamModels: vi.fn(),
    echoLocalSearch: vi.fn(), echoLocalSearchPreview: vi.fn(),
    echoBriefingDiff: vi.fn().mockResolvedValue({ items: [], truncated: false }),
    echoBriefingEntrySync: vi.fn().mockResolvedValue(undefined), echoMountMaterial: vi.fn(),
  },
}))

vi.mock('@/pages/Settings', () => ({ Settings: () => <div data-testid="mock-embedded-settings" /> }))
vi.mock('@/components/echo/EchoMaterialsPanel', () => ({ EchoMaterialsPanel: () => <div data-testid="mock-materials-panel" /> }))
vi.mock('@/components/echo/EchoConfigPanel', () => ({ EchoConfigPanel: () => <div data-testid="mock-config-panel" /> }))

describe('方案 A（三段延伸 · 40px 顶栏）外壳契约', () => {
  beforeEach(() => {
    cleanup()
    localStorage.clear()
    useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', settingsReturnTo: null, paintingPlateEnabled: false } as never)
    useEchoStore.setState({ tab: 'chat', session: null, sessionsMeta: [], streaming: false, materials: [], sourceDrawer: null } as never)
    useEchoTeamStore.setState({ initialized: true, agents: [], roomItems: [], activeTarget: 'room', sidePanelOpen: true, sideTabsByTarget: {} } as never)
  })
  afterEach(() => cleanup())

  it('统一顶段高度常量 40；外层 gap-0 p-0，会话区仅一层 0.72 暗化层无第二层全屏黑罩', () => {
    expect(ECHO_SCHEME_A_BAR_HEIGHT).toBe(40)
    render(<Echo />)
    const page = screen.getByTestId('echo-page')
    expect(page.className).toContain('gap-0')
    expect(page.className).toContain('p-0')
    expect(page.className).not.toContain('p-2')
    const overlays = screen.getAllByTestId('echo-dark-overlay')
    expect(overlays).toHaveLength(1)
    expect(overlays[0].className).toContain('bg-[#0c0806]/[0.72]')
  })

  it('左栏贴边方形、材质与 1px 右发丝线，无旧 40px 品牌行双顶槽', () => {
    render(<Echo />)
    const aside = screen.getByTestId('echo-left-sidebar')
    expect(aside.className).not.toContain('rounded-2xl')
    expect(aside.style.backgroundColor.replace(/\s/g, '')).toBe('rgba(18,13,10,0.48)')
    expect(aside.style.backdropFilter).toBe('blur(16px)')
    expect(aside.style.borderRight.replace(/\s/g, '')).toBe('1pxsolidrgba(232,213,183,0.09)')

    expect(screen.queryByTestId('echo-brand-row')).toBeNull()

    act(() => { useStore.setState({ briefingTheme: 'newspaper' } as never) })
    expect(screen.getByTestId('echo-left-sidebar').style.backgroundColor).toMatch(/#f2ede4|rgb\(242,\s*237,\s*228\)/)
    expect(screen.getByTestId('echo-left-sidebar').style.borderRight.replace(/\s/g, '')).toBe('1pxsolidrgba(42,31,26,0.1)')
  })

  it('中栏顶段为常驻陪伴块+右侧工具行：左侧无会话文字标题、含常驻动态玩偶块，右侧放外观工具条/成员簇/侧栏开关且整体可拖拽', () => {
    render(<Echo />)
    const main = screen.getByTestId('echo-team-room-main')
    const header = main.querySelector('header') as HTMLElement
    expect(header).toBeTruthy()
    expect(header.style.height).toBe('48px')
    expect(header.className).toContain('app-drag-region')
    expect(header.className).toContain('bg-transparent')
    expect(header.style.paddingLeft).toBe('16px')
    expect(header.style.paddingRight).toBe('16px')
    expect(header.style.textShadow.replace(/\s/g, '')).toContain('rgba(0,0,0,0.55)')

    expect(header.textContent).not.toContain('主对话')
    expect(header.textContent).not.toContain('主群聊')
    expect(screen.queryByTestId('echo-room-member-count')).toBeNull()
    expect(screen.queryByTestId('echo-doll-companion-capsule')).toBeNull()
    expect(screen.getByTestId('echo-doll-companion-resident')).toBeTruthy()
    expect(header.contains(screen.getByTestId('echo-hover-painting-controls'))).toBe(true)
    expect(screen.getByTestId('study-controls-font-size-decrease')).toHaveAttribute('aria-label', '减小界面字号')
    expect(screen.getByTestId('echo-body-font-decrease')).toHaveAttribute('aria-label', '减小阅读字号')

    fireEvent.click(screen.getByTestId('echo-left-sidebar-toggle')) // 收起左栏
    expect((screen.getByTestId('echo-team-room-main').querySelector('header') as HTMLElement).style.paddingLeft).toBe('16px')
    expect(header.style.paddingRight).toBe('16px')
  })

  it('右栏 D42 浮板表面 rounded-xl + 1px border，tabsHeader 48px 且 + 紧跟标签、收起钮归入顶栏最右', () => {
    render(<Echo />)
    const side = screen.getByTestId('echo-side-panel')
    expect(side.className).toContain('rounded-xl')
    expect(side.className).not.toContain('rounded-2xl')
    expect(side.className).toContain('font-sans')
    const surface = screen.getByTestId('echo-side-panel-surface')
    expect(surface.className).toContain('overflow-hidden')
    expect(surface.style.background).toBeTruthy()
    expect(surface.style.border).toContain('1px solid')
    expect(surface.style.backdropFilter).toBe('blur(20px)')

    const plus = screen.getByTestId('echo-side-panel-new-tab')
    const tabsHeader = plus.parentElement as HTMLElement
    expect(tabsHeader.style.height).toBe('48px')
    expect(plus.className.split(/\s+/)).not.toContain('ml-auto')
    expect(plus.previousElementSibling?.getAttribute('aria-label')).toBe('聊天标签')
    const collapseBtn = screen.getByTestId('echo-side-panel-toggle')
    expect(tabsHeader.contains(collapseBtn)).toBe(true)
    expect(tabsHeader.lastElementChild).toBe(collapseBtn)
    expect(collapseBtn.getAttribute('aria-label')).toBe('收起侧栏')
    expect(collapseBtn.className).toContain('border-none')
    expect(collapseBtn.className).toContain('bg-transparent')
    expect(collapseBtn.className).toContain('app-no-drag')

    expect(screen.getByTestId('echo-side-resize-handle')).toBeTruthy()
    expect(side.parentElement!.className).toBe('pl-2 pr-2 pb-2 shrink-0 flex min-h-0')
  })

  it('D42 宽度 clamp 上限放宽到 880、下限 300 默认 380，localStorage 超上限 900 自动收敛为 880', () => {
    expect(clampEchoSidePanelWidth(900)).toBe(880)
    expect(clampEchoSidePanelWidth(580)).toBe(580)
    expect(clampEchoSidePanelWidth(100)).toBe(300)
    expect(clampEchoSidePanelWidth(350)).toBe(350)
    localStorage.setItem('studyparlor.echo.sidePanelWidth', '900')
    render(<Echo />)
    expect(screen.getByTestId('echo-side-panel').style.width).toBe('880px')
  })

  it('右栏开关收起/展开真实生效且任意时刻全页唯一（打开在顶栏最右，收起为 fixed 浮钮）', () => {
    render(<Echo />)
    expect(screen.getByTestId('echo-side-panel')).toBeTruthy()
    expect(screen.getAllByTestId('echo-side-panel-toggle')).toHaveLength(1)
    const btn = screen.getByTestId('echo-side-panel-toggle')
    expect(screen.getByTestId('echo-side-panel').contains(btn)).toBe(true)
    expect(btn.className).toContain('border-none')
    expect(btn.className).toContain('bg-transparent')
    expect(btn.getAttribute('aria-expanded')).toBe('true')
    expect(btn.getAttribute('aria-label')).toBe('收起侧栏')

    fireEvent.click(btn)
    expect(useEchoTeamStore.getState().sidePanelOpen).toBe(false)
    expect(screen.queryByTestId('echo-side-panel')).toBeNull()
    const expandBtn = screen.getByTestId('echo-side-panel-toggle')
    expect(screen.getAllByTestId('echo-side-panel-toggle')).toHaveLength(1)
    expect(expandBtn.parentElement).toBe(document.body)
    expect(expandBtn.style.position).toBe('fixed')
    expect(expandBtn.style.top).toBe('48px')
    expect(expandBtn.style.right).toBe('14px')
    expect(expandBtn.getAttribute('aria-expanded')).toBe('false')
    expect(expandBtn.getAttribute('aria-label')).toBe('展开侧栏')

    fireEvent.click(expandBtn)
    expect(useEchoTeamStore.getState().sidePanelOpen).toBe(true)
    expect(screen.getByTestId('echo-side-panel')).toBeTruthy()
    const reopened = screen.getByTestId('echo-side-panel-toggle')
    expect(screen.getAllByTestId('echo-side-panel-toggle')).toHaveLength(1)
    expect(screen.getByTestId('echo-side-panel').contains(reopened)).toBe(true)
    expect(reopened.getAttribute('aria-label')).toBe('收起侧栏')
  })

  it('内嵌设置页左开关已入顶栏槽位、设置区不再留 40px 顶部空槽，按钮仍挂在稳定槽位不卸载', async () => {
    render(<Echo />)
    fireEvent.click(screen.getByTestId('echo-left-sidebar-toggle')) // 收起左栏
    act(() => { useStore.setState({ currentPage: 'settings', settingsReturnTo: 'echo' } as never) })
    const settingsEl = await screen.findByTestId('mock-embedded-settings')
    expect(settingsEl).toBeTruthy()
    const settingsWrap = settingsEl.parentElement as HTMLElement
    expect(settingsWrap.style.paddingTop).toBe('')
    const btn = screen.getByTestId('echo-left-sidebar-toggle')
    expect(btn.parentElement).toHaveAttribute('data-testid', 'echo-titlebar-toggle-slot')
    expect(btn.className).toContain('app-no-drag')
  })
})

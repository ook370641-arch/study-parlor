import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { EchoAgentProfile } from '@shared/echo'

const browserState = vi.hoisted(() => ({
  url: 'https://example.com/', title: '示例网站', loading: false, canGoBack: false, canGoForward: false, error: null,
}))

vi.mock('@/lib/ipc', () => ({
  ipc: {
    echoTeamReadFile: vi.fn().mockResolvedValue({ content: '# 文件正文内容' }),
    echoTeamOpenDir: vi.fn().mockResolvedValue(undefined),
    echoLocalSearch: vi.fn().mockResolvedValue({ indexedFiles: 0, items: [] }),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, resolvedCommand: '/opt/homebrew/bin/codex', version: '0.155.1', codexHome: '/lib/codex-home', authPresent: true }),
    echoSettingsSave: vi.fn(),
    browserShow: vi.fn().mockResolvedValue(browserState),
    browserHide: vi.fn().mockResolvedValue(undefined),
    browserSetBounds: vi.fn().mockResolvedValue(undefined),
    browserNavigate: vi.fn().mockResolvedValue(browserState),
    browserGoBack: vi.fn().mockResolvedValue(undefined),
    browserGoForward: vi.fn().mockResolvedValue(undefined),
    browserReload: vi.fn().mockResolvedValue(undefined),
    browserOpenExternal: vi.fn().mockResolvedValue(undefined),
    browserFind: vi.fn().mockResolvedValue(undefined),
    browserStopFind: vi.fn().mockResolvedValue(undefined),
    onBrowserState: vi.fn(() => () => {}),
    onBrowserFindResult: vi.fn(() => () => {}),
    onBrowserShortcut: vi.fn(() => () => {}),
  },
}))

import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { EchoSidePanel } from '@/components/echo/team/EchoSidePanel'
import { TeamConfigTab } from '@/components/echo/team/TeamConfigTab'

const agents = [
  { id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true, skillNames: [] },
  { id: 'agent-lib', name: '资料专家', avatarId: 'yier', specialty: '查资料', skillNames: [] },
] as unknown as EchoAgentProfile[]

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

beforeEach(() => {
  vi.clearAllMocks()
  useStore.setState({ briefingTheme: 'academic', currentPage: 'echo', browserLastUrl: null, browserFavorites: [], notepadOpen: false } as never)
  useEchoStore.setState({ tab: 'chat', materials: [] } as never)
  useEchoTeamStore.setState({
    initialized: true,
    agents,
    roomItems: [],
    privateThreads: {},
    artifacts: {
      'main-assistant': [{ name: '主理报告.md', path: '/a/1.md', size: 2048, mtimeMs: 2 }],
      'agent-lib': [{ name: '文献清单.md', path: '/a/2.md', size: 1024, mtimeMs: 1 }],
    } as never,
    memoryFiles: { 'main-assistant': ['偏好.md'], 'agent-lib': ['领域术语.md'] },
    activeTarget: 'room',
    sideTabsByTarget: {},
    sidePanelOpen: true,
  } as never)
})

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
})

describe('右侧栏两个工具：文件 + 浏览器', () => {
  it('文件工具合并浏览产物与记忆，支持成员筛选、侧栏阅读与打开目录', async () => {
    useEchoTeamStore.getState().openSideTab('room', { key: 'special:workspace', kind: 'workspace', title: '文件' })
    render(<EchoSidePanel />)

    // 默认全部成员产物
    expect(await screen.findByTestId('echo-side-files-artifact-main-assistant-主理报告.md')).toBeTruthy()
    expect(screen.getByTestId('echo-side-files-artifact-agent-lib-文献清单.md')).toBeTruthy()

    // 按成员筛选
    fireEvent.change(screen.getByTestId('echo-side-files-artifact-owner'), { target: { value: 'agent-lib' } })
    expect(screen.queryByTestId('echo-side-files-artifact-main-assistant-主理报告.md')).toBeNull()
    expect(screen.getByTestId('echo-side-files-artifact-agent-lib-文献清单.md')).toBeTruthy()

    // 点产物在侧栏打开 Markdown 阅读标签
    fireEvent.click(screen.getByTestId('echo-side-files-artifact-agent-lib-文献清单.md'))
    await screen.findByTestId('echo-side-file-content')
    expect(useEchoTeamStore.getState().sideTabsByTarget.room!.tabs.find(t => t.key === useEchoTeamStore.getState().sideTabsByTarget.room!.activeKey)?.kind).toBe('artifact')

    // 回到文件标签切到记忆分段
    fireEvent.click(screen.getByTestId('echo-side-tab-special:workspace'))
    fireEvent.click(screen.getByTestId('echo-side-files-tab-memory'))
    expect(screen.getByTestId('echo-side-files-memory-index')).toBeTruthy()
    fireEvent.change(screen.getByTestId('echo-side-files-memory-owner'), { target: { value: 'agent-lib' } })
    expect(screen.getByTestId('echo-side-files-memory-领域术语.md')).toBeTruthy()

    // 打开工作区目录
    fireEvent.click(screen.getByTestId('echo-side-open-workspace-dir'))
    expect(ipc.echoTeamOpenDir).toHaveBeenCalledWith({ agentId: 'agent-lib', subdir: 'workspace' })
  })

  it('新标签页只列文件、浏览器与历史检索三个工具；浏览器工具挂载原生视图并在切走时隐藏', async () => {
    useEchoTeamStore.getState().openNewSideTab('room')
    render(<EchoSidePanel />)

    const list = screen.getByTestId('echo-side-newtab-tool-list')
    expect(list.children).toHaveLength(3)
    expect(screen.getByTestId('echo-side-newtab-tool-search')).toBeTruthy()
    expect(screen.queryByTestId('echo-side-newtab-tool-service')).toBeNull()

    fireEvent.click(screen.getByTestId('echo-side-newtab-tool-browser'))
    expect(await screen.findByTestId('echo-side-browser-tab')).toBeTruthy()
    expect(await screen.findByTestId('browser-panel')).toBeTruthy()
    await waitFor(() => expect(ipc.browserShow).toHaveBeenCalledTimes(1))

    // 在 newtab 原位替换为 browser 标签，不额外追加标签
    const set = useEchoTeamStore.getState().sideTabsByTarget.room!
    expect(set.tabs).toHaveLength(2)
    expect(set.tabs[1].kind).toBe('browser')
    expect(set.tabs[1].title).toBe('浏览器')

    fireEvent.change(screen.getByTestId('browser-address'), { target: { value: 'https://anthropic.com' } })
    fireEvent.submit(screen.getByTestId('browser-address').closest('form')!)
    await waitFor(() => expect(ipc.browserNavigate).toHaveBeenCalledWith('https://anthropic.com'))

    // 切回概览后浏览器组件卸载，原生 WebContentsView 被隐藏
    fireEvent.click(screen.getByTestId('echo-side-tab-home'))
    await waitFor(() => expect(ipc.browserHide).toHaveBeenCalled())
    expect(screen.queryByTestId('browser-panel')).toBeNull()
  })
})

describe('运行状态页删除后信息归位到配置 Team 页', () => {
  it('技术细节折叠块动态展示实际解析命令路径与版本', async () => {
    useEchoStore.setState({ settings: { asrProvider: 'local', teamCodexCommand: '', teamMaxDelegationsPerTurn: 6, teamDefaultPermissionPreset: 'workspace' } } as never)
    render(<TeamConfigTab />)
    fireEvent.click(screen.getByText('技术细节'))
    const pathLine = screen.getByTestId('echo-team-codex-resolved')
    await waitFor(() => expect(pathLine.textContent).toContain('/opt/homebrew/bin/codex'))
    expect(screen.getByTestId('echo-team-codex-version').textContent).toContain('0.155.1')
  })
})

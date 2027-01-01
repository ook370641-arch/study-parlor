import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { EchoAgentProfile } from '@shared/echo'

const browserState = vi.hoisted(() => ({
  url: 'https://example.com/', title: '示例网站', loading: false, canGoBack: false, canGoForward: false, error: null,
}))

vi.mock('@/lib/ipc', () => ({
  ipc: {
    echoTeamReadFile: vi.fn().mockResolvedValue({ content: '# 文件正文内容' }),
    echoTeamListWorkspace: vi.fn(async ({ agentId }: { agentId: string }) => agentId === 'agent-lib'
      ? [{ name: '文献目录', relPath: '文献目录', type: 'dir', children: [{ name: '文献清单.md', relPath: '文献目录/文献清单.md', type: 'file' }] }]
      : [{ name: '主理报告.md', relPath: '主理报告.md', type: 'file' }]),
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

describe('右侧栏工具标签：Agent 工作区文件树 + 保留浏览器分支', () => {
  it('Agent 工作区为单列文件树，支持成员切换、点击文件只读预览、返回目录与打开工作区目录', async () => {
    useEchoTeamStore.getState().openSideTab('room', { key: 'special:workspace', kind: 'workspace', title: 'Agent 工作区' })
    render(<EchoSidePanel />)

    // 默认主助理工作区
    expect(await screen.findByTestId('echo-ws-node-主理报告.md')).toBeTruthy()
    expect(screen.queryByTestId('echo-side-files-tab-artifacts')).toBeNull()

    // 切换成员 Agent
    fireEvent.change(screen.getByTestId('echo-side-workspace-agent-select'), { target: { value: 'agent-lib' } })
    expect(await screen.findByTestId('echo-ws-node-文献目录')).toBeTruthy()
    expect(screen.queryByTestId('echo-ws-node-主理报告.md')).toBeNull()

    // 点击文件在工作区标签内只读预览
    fireEvent.click(screen.getByTestId('echo-ws-node-文献目录/文献清单.md'))
    await waitFor(() => expect(ipc.echoTeamReadFile).toHaveBeenCalledWith({ agentId: 'agent-lib', subdir: 'workspace', name: 'agents/agent-lib/文献目录/文献清单.md' }))
    expect((await screen.findByTestId('echo-side-workspace-preview')).textContent).toContain('# 文件正文内容')
    fireEvent.click(screen.getByRole('button', { name: /返回目录/ }))

    // 打开工作区目录
    fireEvent.click(await screen.findByTestId('echo-side-open-workspace-dir'))
    expect(ipc.echoTeamOpenDir).toHaveBeenCalledWith({ agentId: 'agent-lib', subdir: 'root' })
  })

  it('新标签页只列三个新核心工具；保留的 browser 分支仍挂载原生视图并在切走时隐藏', async () => {
    useEchoTeamStore.getState().openNewSideTab('room')
    render(<EchoSidePanel />)

    const list = screen.getByTestId('echo-side-newtab-tool-list')
    expect(list.children).toHaveLength(2)
    expect(screen.queryByTestId('echo-side-newtab-tool-home')).toBeNull()
    expect(screen.getByTestId('echo-side-newtab-tool-events')).toBeTruthy()
    expect(screen.getByTestId('echo-side-newtab-tool-workspace')).toBeTruthy()
    expect(screen.queryByTestId('echo-side-newtab-tool-browser')).toBeNull()
    expect(screen.queryByTestId('echo-side-newtab-tool-search')).toBeNull()

    act(() => {
      useEchoTeamStore.getState().openSideTab('room', { key: 'special:browser', kind: 'browser', title: '浏览器' })
    })
    expect(await screen.findByTestId('echo-side-browser-tab')).toBeTruthy()
    expect(await screen.findByTestId('browser-panel')).toBeTruthy()
    await waitFor(() => expect(ipc.browserShow).toHaveBeenCalledTimes(1))

    // 在 newtab 原位替换为 browser 标签，不额外追加标签
    const set = useEchoTeamStore.getState().sideTabsByTarget.room!
    expect(set.tabs).toHaveLength(3)
    expect(set.tabs[2].kind).toBe('browser')
    expect(set.tabs[2].title).toBe('浏览器')

    fireEvent.change(screen.getByTestId('browser-address'), { target: { value: 'https://anthropic.com' } })
    fireEvent.submit(screen.getByTestId('browser-address').closest('form')!)
    await waitFor(() => expect(ipc.browserNavigate).toHaveBeenCalledWith('https://anthropic.com'))

    // 切回首页后浏览器组件卸载，原生 WebContentsView 被隐藏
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

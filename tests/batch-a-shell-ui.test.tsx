import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { EchoAgentProfile, TeamRoomItem } from '@shared/echo'

vi.mock('@/lib/ipc', () => {
  const noopUnsub = () => () => {}
  const base: Record<string, unknown> = {
    getState: vi.fn().mockResolvedValue({}),
    patchState: vi.fn().mockResolvedValue(undefined),
    logTiming: vi.fn(),
    echoOnTeamEvent: noopUnsub,
    echoOnStream: noopUnsub,
    echoOnMaterials: noopUnsub,
    echoListMaterials: vi.fn().mockResolvedValue([]),
    echoTeamCodexStatus: vi.fn().mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true }),
    echoTeamSnapshot: vi.fn().mockResolvedValue({ agents: [], roomItems: [], privateThreads: {}, runningByKey: {}, artifacts: {}, memoryFiles: {}, codexHome: '/tmp' }),
    echoBriefingEntrySync: vi.fn().mockResolvedValue(undefined),
    echoWorkspaceInfo: vi.fn().mockResolvedValue({ rootPath: '/lib/点亮灯火', counts: { materials: 0, transcripts: 0, cards: 0 }, sizeBytes: 0 }),
  }
  const ipc = new Proxy(base, {
    get(target, prop: string) {
      if (prop in target) return target[prop]
      const fn = vi.fn().mockResolvedValue(undefined)
      target[prop] = fn
      return fn
    },
  })
  return { ipc }
})

vi.mock('@/pages/Settings', () => ({ Settings: () => <div data-testid="mock-echo-settings" /> }))
vi.mock('@/components/echo/EchoMaterialsPanel', () => ({ EchoMaterialsPanel: () => <div data-testid="mock-echo-materials" /> }))
vi.mock('@/components/echo/EchoConfigPanel', () => ({ EchoConfigPanel: () => <div data-testid="mock-echo-config" /> }))

import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { AppTitleBar } from '@/components/AppTitleBar'
import { BriefingIconDock } from '@/components/BriefingIconDock'
import { BriefingReaderControls } from '@/components/briefing/BriefingReaderControls'
import { EchoHoverControls } from '@/components/echo/team/EchoHoverControls'
import { EchoTeamSidebar } from '@/components/echo/team/EchoTeamSidebar'
import { EchoTeamRoomMain } from '@/components/echo/team/EchoTeamRoomMain'
import { EchoSidePanel } from '@/components/echo/team/EchoSidePanel'
import { Echo } from '@/pages/Echo'

const mainAgent: EchoAgentProfile = {
  id: 'main-assistant', name: '主助理', avatarId: 'dengdeng', specialty: '统筹', isMain: true,
  harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '1', updatedAt: '1',
} as EchoAgentProfile
const libAgent: EchoAgentProfile = {
  id: 'agent-lib', name: '资料检索', avatarId: 'yier', specialty: '查资料', isMain: false,
  harness: 'codex', soul: '', skillNames: [], permissionPreset: 'workspace', createdAt: '2', updatedAt: '2',
} as EchoAgentProfile
const writeAgent: EchoAgentProfile = {
  ...libAgent, id: 'agent-w', name: '文案打磨', avatarId: 'tuanzi',
} as EchoAgentProfile

describe('Batch A 全 A 定稿：40px 顶栏 + 统一外观工具条 + Muse 陪伴徽章与左栏细节', () => {
  beforeEach(() => {
    cleanup()
    localStorage.clear()
    useStore.setState({
      briefingTheme: 'academic', currentPage: 'echo', settingsReturnTo: null,
      writingUIFontSize: 'base', briefingFontSize: 'base', immersiveMode: false,
      paintingPlateEnabled: false, currentPaintings: { briefing: null, cover: null, home: null, study: null },
    } as never)
    useEchoStore.setState({ initialized: true, tab: 'chat', sourceDrawer: null, materials: [] } as never)
    useEchoTeamStore.setState({
      initialized: true, agents: [mainAgent, libAgent, writeAgent],
      activeTarget: 'room', roomItems: [], privateThreads: {}, runningByKey: {},
      sidePanelOpen: false, sideTabsByTarget: {}, editorOpen: null,
    } as never)
  })

  afterEach(() => {
    cleanup()
    useEchoStore.setState({ initialized: false } as never)
    useEchoTeamStore.setState({ initialized: false } as never)
  })

  it('① 简报 ◧ portal 共享 AppTitleBar 左格：全局 (18,6) 不位移，dock 下不再空出第二个 40px 槽', () => {
    render(
      <div className="flex h-full flex-col">
        <AppTitleBar platform="win32" title="夜航简报" />
        <div className="flex min-h-0 flex-1">
          <BriefingIconDock theme="academic" dirCollapsed={false} onDirToggleClick={() => {}} />
        </div>
      </div>,
    )
    const bar = screen.getByTestId('app-titlebar')
    const btn = screen.getByTestId('briefing-dir-toggle')
    expect(bar.contains(btn)).toBe(true)
    expect(bar.contains(screen.getByTestId('app-titlebar-title'))).toBe(true)
    expect(bar.className).toContain('pr-[138px]')
    expect(bar.className).toContain('app-drag-region')
    expect(btn.className).toContain('app-no-drag')
    expect(btn.style.left).toBe('18px')
    expect(btn.style.top).toBe('6px')
    expect(btn.parentElement).toHaveAttribute('data-testid', 'briefing-dir-toggle-slot')
    expect(screen.getByTestId('briefing-dir-toggle-slot').style.width || screen.getByTestId('briefing-dir-toggle-slot').className).toBeTruthy()
    expect(screen.getByTestId('briefing-icon-dock').contains(btn)).toBe(false)
    expect(screen.getAllByTestId('briefing-dir-toggle')).toHaveLength(1)
  })

  it('① Echo 左栏开关移入 AppTitleBar 左槽（带 app-no-drag），左栏品牌行不重复占 40px', () => {
    render(
      <div className="flex h-full flex-col">
        <AppTitleBar platform="win32" title="点亮灯火" />
        <div className="min-h-0 flex-1"><Echo /></div>
      </div>,
    )
    const bar = screen.getByTestId('app-titlebar')
    const toggle = screen.getByTestId('echo-left-sidebar-toggle')
    expect(bar.contains(toggle)).toBe(true)
    expect(toggle.className).toContain('app-no-drag')
    expect(screen.getAllByTestId('echo-left-sidebar-toggle')).toHaveLength(1)
    expect(screen.queryByTestId('echo-brand-row')).toBeNull()
    expect(screen.getByTestId('app-titlebar-title').textContent).toBe('点亮灯火')
  })

  it('② BriefingReaderControls 统一「字体/界面」胶囊 + 复制全文 + 沉浸保留，沉浸态 hover 浮现类完整', () => {
    const onDec = vi.fn()
    const onInc = vi.fn()
    render(
      <BriefingReaderControls
        theme="academic" fontSize="base" onDecrease={onDec} onIncrease={onInc}
        swapTestId="book-swap-painting-button" fontTestIdPrefix="book"
        copyContent="章节全文" copyTestId="book-copy-full-text"
      />,
    )
    const rc = screen.getByTestId('reader-controls')
    expect(rc.parentElement?.className).toContain('relative')
    expect(rc.parentElement?.className).not.toContain('absolute')
    expect(rc.textContent).toContain('字体')
    expect(rc.textContent).toContain('界面')
    expect(screen.getByTestId('book-copy-full-text')).toBeTruthy()
    expect(screen.getByTestId('book-swap-painting-button')).toBeTruthy()
    const imm = screen.getByTestId('book-immersive-toggle')
    expect(imm.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(screen.getByTestId('book-font-size-increase'))
    expect(onInc).toHaveBeenCalledTimes(1)

    fireEvent.click(imm)
    expect(useStore.getState().immersiveMode).toBe(true)
    const rcAfter = screen.getByTestId('reader-controls')
    expect(rcAfter.className).toContain('opacity-0')
    expect(rcAfter.className).toContain('group-hover/reader:opacity-100')
    expect(screen.getByTestId('book-immersive-toggle').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByTestId('book-immersive-toggle'))
    expect(useStore.getState().immersiveMode).toBe(false)
  })

  it('② EchoHoverControls 与简报共用 swap/胶囊造型；「字体」调 briefingFontSize、「界面」调 writingUIFontSize 互不串', () => {
    const incBody = vi.fn()
    const incUi = vi.fn()
    useStore.setState({
      increaseBriefingFontSize: incBody,
      increaseWritingUIFontSize: incUi,
      currentPaintings: { briefing: { id: 'p1', url: 'data:image/svg+xml,<svg/>', painter: 'Lane', title: 'Harbor' }, cover: null, home: null, study: null },
    } as never)
    render(<EchoHoverControls />)
    const box = screen.getByTestId('echo-hover-painting-controls')
    expect(box.textContent).toContain('字体')
    expect(box.textContent).toContain('界面')
    expect(within(box).getByTestId('study-controls-swap-painting')).toBeTruthy()

    fireEvent.click(screen.getByTestId('echo-body-font-increase'))
    expect(incBody).toHaveBeenCalledTimes(1)
    expect(incUi).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('study-controls-font-size-increase'))
    expect(incUi).toHaveBeenCalledTimes(1)
    expect(incBody).toHaveBeenCalledTimes(1)
  })

  it('③ 左栏去掉录音 tab，菜单「配置」切换 tab，非聊天 tab 外观工具行在顶部右端文档流内', () => {
    render(<Echo />)
    expect(screen.queryByTestId('echo-tab-chat')).toBeNull()
    expect(screen.queryByTestId('echo-tab-materials')).toBeNull()
    const config = screen.getByTestId('echo-tab-config')
    expect(config.querySelector('svg')).not.toBeNull()
    expect(config.style.fontSize).toBe('15px')
    expect(config.className).toContain('font-sans')

    fireEvent.click(config)
    expect(useEchoStore.getState().tab).toBe('config')
    const secondaryBar = screen.getByTestId('echo-secondary-toolbar')
    expect(secondaryBar.className).not.toContain('absolute')
    expect(secondaryBar.className).toContain('justify-end')
    expect(secondaryBar.contains(screen.getByTestId('echo-hover-painting-controls'))).toBe(true)

    fireEvent.click(config)
    expect(useEchoStore.getState().tab).toBe('config')
    expect(screen.getByTestId('echo-secondary-toolbar')).toBeTruthy()

    fireEvent.click(screen.getByTestId('echo-team-room-btn'))
    expect(useEchoStore.getState().tab).toBe('chat')
    expect(useEchoTeamStore.getState().activeTarget).toBe('room')
    expect(screen.queryByTestId('echo-secondary-toolbar')).toBeNull()
  })

  it('③ 主对话行含 18px 线性图标+主对话（无玩偶头像/成员数副标题），＋新增浮现，专属 Agent 行两态无短语', () => {
    useEchoTeamStore.setState({ activeTarget: 'agent-lib', runningByKey: { 'private:agent-lib': true } } as never)
    render(<EchoTeamSidebar />)
    const roomBtn = screen.getByTestId('echo-team-room-btn')
    expect(roomBtn.textContent).toBe('主对话')
    expect(roomBtn.querySelector('img')).toBeNull()
    expect(roomBtn.querySelector('svg')?.getAttribute('width')).toBe('18')

    const addBtn = screen.getByTestId('echo-team-add-agent')
    expect(addBtn.className).toContain('group-hover/side:opacity-100')
    expect(addBtn.className).toContain('group-focus-within/side:opacity-100')
    expect(screen.getByTestId('echo-team-sidebar').className).toContain('group/side')

    const runningRow = screen.getByTestId('echo-team-agent-item-agent-lib')
    expect(runningRow.textContent).toBe('资料检索')
    expect(screen.getByTestId('echo-agent-running-dot-agent-lib').getAttribute('title')).toBe('运行中')
    expect(screen.queryByTestId('echo-agent-doll-label-agent-lib')).toBeNull()

    const doneRow = screen.getByTestId('echo-team-agent-item-agent-w')
    expect(doneRow.textContent).toBe('文案打磨')
    expect(screen.queryByTestId('echo-agent-running-dot-agent-w')).toBeNull()
  })

  it('③ 常驻动态陪伴头像在顶栏左侧（玩偶→状态→名字），消息左侧为固定发送人头像、无气泡徽章', () => {
    const items: TeamRoomItem[] = [
      { id: 'u1', seq: 1, createdAt: 1, kind: 'user', authorName: '我', text: '问题' } as TeamRoomItem,
      { id: 'run', seq: 2, createdAt: 2, kind: 'agent', authorId: 'main-assistant', authorAvatarId: 'dengdeng', authorName: '主助理', text: '正在写', status: 'running' } as TeamRoomItem,
      { id: 'done', seq: 3, createdAt: 3, kind: 'agent', authorId: 'main-assistant', authorAvatarId: 'dengdeng', authorName: '主助理', text: '历史回复', status: 'done' } as TeamRoomItem,
    ]
    useEchoTeamStore.setState({ roomItems: items, runningByKey: { room: true } } as never)
    render(<EchoTeamRoomMain />)

    const header = screen.getByTestId('echo-team-room-main').querySelector('header') as HTMLElement
    expect(header.style.height).toBe('48px')
    expect(header.style.paddingRight).toBe('16px')
    expect(header.textContent).not.toContain('主对话')
    expect(header.textContent).not.toContain('主群聊')
    expect(header.contains(screen.getByTestId('echo-hover-painting-controls'))).toBe(true)
    expect(screen.getByTestId('echo-room-member-cluster')).toBeTruthy()
    expect((screen.getByTestId('echo-team-stream') as HTMLElement).style.maskImage || (screen.getByTestId('echo-team-stream') as HTMLElement).style.webkitMaskImage).toContain('linear-gradient')
    expect(screen.queryByTestId('echo-side-panel-toggle')).toBeNull()
    expect(screen.queryByTestId('echo-doll-companion-capsule')).toBeNull()
    expect(screen.queryByTestId('echo-room-member-count')).toBeNull()
    expect(screen.queryByTestId('echo-doll-companion-badge')).toBeNull()

    const resident = screen.getByTestId('echo-doll-companion-resident')
    expect(header.contains(resident)).toBe(false)
    expect(resident.style.top).toBe('10px')
    expect(resident.className).toContain('z-20')
    expect(resident.querySelector('img')?.getAttribute('width')).toBe('56')
    expect(resident.children[1]).toHaveAttribute('data-testid', 'echo-doll-companion-label')
    expect(resident.children[1].textContent).toBeTruthy()
    expect(resident.children[1].textContent).not.toBe('陪伴中')
    expect(resident.children[2]).toHaveAttribute('data-testid', 'echo-doll-companion-name')
    expect(resident.children[2].textContent).toBe('主助理')

    expect(within(screen.getByTestId('echo-room-item-u1')).queryByTestId('echo-sender-avatar')).toBeNull()
    for (const id of ['run', 'done']) {
      const row = screen.getByTestId(`echo-room-item-${id}`)
      const av = within(row).getByTestId('echo-sender-avatar').querySelector('img') as HTMLImageElement
      expect(av.getAttribute('width')).toBe('36')
      expect(av.src).toContain('_anchor.webp')
      expect(within(row).queryByTestId('echo-doll-companion-label')).toBeNull()
    }
  })

  it('③ 左栏菜单固定 15px 不随 --echo-font-scale 放大，--echo-body-scale 独立驱动聊天气泡正文', () => {
    useStore.setState({ writingUIFontSize: '4xl', briefingFontSize: 'xl' } as never)
    useEchoTeamStore.setState({
      roomItems: [{ id: 'a1', seq: 1, createdAt: 1, kind: 'agent', authorName: '主助理', text: '正文气泡', status: 'done' } as TeamRoomItem],
    } as never)
    render(<Echo />)
    const page = screen.getByTestId('echo-page')
    const fontScale = page.style.getPropertyValue('--echo-font-scale')
    const bodyScale = page.style.getPropertyValue('--echo-body-scale')
    expect(Number(fontScale)).toBeGreaterThan(1.25)
    expect(Number(bodyScale)).toBeGreaterThan(1)
    expect(fontScale).not.toBe(bodyScale)
    expect(screen.getByTestId('echo-team-agent-item-agent-lib').style.fontSize).toBe('15px')
    expect(screen.getByTestId('echo-team-agent-item-agent-lib').className).toContain('font-sans')
    expect(screen.getByTestId('echo-agent-bubble').style.fontSize).toContain('var(--echo-body-scale')
  })

  it('④ 右侧成员编辑面板头像选择器放大为 38px 且 grid 四列排列，保留 aria 与选中描边', () => {
    useEchoTeamStore.setState({
      activeTarget: 'room',
      sidePanelOpen: true,
      sideTabsByTarget: {
        room: {
          activeKey: 'agent-edit:agent-lib',
          tabs: [
            { key: 'home', kind: 'home', title: '概览', pinned: true },
            { key: 'agent-edit:agent-lib', kind: 'agent-edit', title: '成员设置', refId: 'agent-lib' },
          ],
        },
      },
    } as never)
    render(<EchoSidePanel />)
    const grid = screen.getByTestId('echo-side-avatar-grid')
    expect(grid.className.split(/\s+/)).toContain('grid')
    expect(grid.className).toContain('grid-cols-4')
    const buttons = within(grid).getAllByRole('button')
    expect(buttons).toHaveLength(8)
    for (const btn of buttons) {
      expect(btn.querySelector('img')?.getAttribute('width')).toBe('38')
      expect(btn.getAttribute('aria-label')).toContain('头像 ')
      expect(btn.getAttribute('title')).toBeTruthy()
      expect(btn.getAttribute('aria-pressed')).toBeTruthy()
    }
    const selected = buttons.find(b => b.getAttribute('aria-pressed') === 'true')
    expect(selected?.className).toContain('border-[#d97757]')
  })
})

describe('界面字号步进与右栏全量缩放（修复点击不变问题）', () => {
  afterEach(() => cleanup())
  it('界面按钮接通 store 步进 action，且 --echo-font-scale 在 base/lg/xl 严格递增无死档，右栏带缩放作用域类', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const spy = vi.fn()
    useStore.setState({ writingUIFontSize: 'base', increaseWritingUIFontSize: spy } as never)
    render(<Echo />)
    fireEvent.click(screen.getByTestId('study-controls-font-size-increase'))
    expect(spy).toHaveBeenCalledTimes(1)

    const scaleNow = () => parseFloat(screen.getByTestId('echo-page').style.getPropertyValue('--echo-font-scale'))
    expect(scaleNow()).toBe(1)
    act(() => useStore.setState({ writingUIFontSize: 'lg' } as never))
    expect(scaleNow()).toBe(1.12)
    act(() => useStore.setState({ writingUIFontSize: 'xl' } as never))
    expect(scaleNow()).toBe(1.24)

    const css = fs.readFileSync(path.join(process.cwd(), 'src/styles/globals.css'), 'utf8')
    expect(css).toContain('.echo-side-panel-root .text-xs')
    expect(css).toContain('--echo-font-scale')
    expect(screen.getByTestId('echo-side-panel').className).toContain('echo-side-panel-root')
  })
})

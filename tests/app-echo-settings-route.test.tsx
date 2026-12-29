import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor, act } from '@testing-library/react'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { App } from '@/App'

const mocks = vi.hoisted(() => ({ echoMounts: 0 }))

vi.mock('@/lib/ipc', () => ({
  ipc: {
    bootFatal: vi.fn().mockResolvedValue(null),
    bootNeedsSetup: vi.fn().mockResolvedValue(false),
    llmProbe: vi.fn().mockResolvedValue({ ok: true }),
    patchState: vi.fn().mockResolvedValue(undefined),
  },
}))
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
vi.mock('@/pages/Cover', () => ({ Cover: () => <div data-testid="route-cover" /> }))
vi.mock('@/pages/Study', () => ({ Study: () => <div data-testid="route-study" /> }))
vi.mock('@/pages/Briefing', () => ({ Briefing: () => <div data-testid="route-briefing" /> }))
vi.mock('@/pages/Echo', async () => {
  const { useEffect } = await import('react')
  return {
    Echo: () => {
      useEffect(() => { mocks.echoMounts += 1 }, [])
      return <div data-testid="route-echo" />
    },
  }
})

describe('App Echo 设置路由外壳', () => {
  const syncTitleBarTheme = vi.fn()
  beforeEach(() => {
    cleanup()
    mocks.echoMounts = 0
    syncTitleBarTheme.mockClear()
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
    ;(window as unknown as { api: unknown }).api = { syncTitleBarTheme, logTiming: vi.fn(), onBootComplete: () => () => {} }
    useStore.setState({
      currentPage: 'echo', settingsTarget: null, settingsReturnTo: null,
      briefingTheme: 'academic',
      init: vi.fn().mockResolvedValue(undefined),
    } as never)
  })

  afterEach(() => {
    cleanup()
    delete (window as unknown as { api?: unknown }).api
    vi.unstubAllGlobals()
  })

  it('Echo、简报页（含 Echo 内嵌设置）与其他页面统一渲染 40px AppTitleBar 拖拽条，三键符号色随 briefingTheme 同步', async () => {
    render(<App />)
    await screen.findByTestId('route-echo')
    const titleBar = screen.getByTestId('app-titlebar')
    expect(titleBar).toBeInTheDocument()
    expect(titleBar.className).toContain('app-drag-region')
    expect(titleBar.className).toContain('pr-[138px]')
    expect(titleBar.className).toContain('h-10')
    expect(screen.getByTestId('app-titlebar-title').textContent).toBe('点亮灯火')
    expect(syncTitleBarTheme).toHaveBeenCalledWith(true)

    await act(async () => { useStore.setState({ briefingTheme: 'newspaper' } as never) })
    expect(syncTitleBarTheme).toHaveBeenCalledWith(false)

    await act(async () => { await useEchoStore.getState().gotoSettingsSection('service') })
    expect(screen.getByTestId('route-echo')).toBeInTheDocument()
    expect(screen.getByTestId('app-titlebar')).toBeInTheDocument()

    await act(async () => { await useStore.getState().goto('briefing') })
    expect(screen.getByTestId('app-titlebar')).toBeInTheDocument()
    expect(screen.getByTestId('app-titlebar-title').textContent).toBe('夜航简报')

    await act(async () => { await useStore.getState().goto('study') })
    expect(screen.getByTestId('app-titlebar')).toBeInTheDocument()
  })

  it('Echo 进入设置保持 Echo 挂载；简报进入设置也保持 Briefing 外壳挂载且顶栏为「夜航简报」', async () => {
    render(<App />)
    await screen.findByTestId('route-echo')
    await waitFor(() => expect(mocks.echoMounts).toBe(1))

    await act(async () => { await useEchoStore.getState().gotoSettingsSection('service') })
    expect(useStore.getState().currentPage).toBe('settings')
    expect(screen.getByTestId('route-echo')).toBeInTheDocument()
    expect(screen.queryByTestId('route-global-settings')).not.toBeInTheDocument()
    expect(mocks.echoMounts).toBe(1)

    await act(async () => { await useStore.getState().goto('briefing') })
    expect(screen.getByTestId('route-briefing')).toBeInTheDocument()
    await act(async () => { await useStore.getState().goto('settings') })
    expect(useStore.getState().currentPage).toBe('settings')
    expect(screen.getByTestId('route-briefing')).toBeInTheDocument()
    expect(screen.getByTestId('app-titlebar-title').textContent).toBe('夜航简报')
    expect(screen.queryByTestId('route-echo')).not.toBeInTheDocument()
  })
})

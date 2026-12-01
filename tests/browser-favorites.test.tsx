import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BrowserPanel } from '@/components/article-assistant/BrowserPanel'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn().mockResolvedValue(undefined),
    browserShow: vi.fn(),
    browserHide: vi.fn(),
    browserSetBounds: vi.fn(),
    browserNavigate: vi.fn(),
    browserGoBack: vi.fn(),
    browserGoForward: vi.fn(),
    browserReload: vi.fn(),
    browserOpenExternal: vi.fn(),
    browserStopFind: vi.fn(),
    onBrowserState: vi.fn(() => () => {}),
    onBrowserFindResult: vi.fn(() => () => {}),
    onBrowserShortcut: vi.fn(() => () => {}),
  },
}))

class ResizeObserverStub {
  observe() {}
  disconnect() {}
}
vi.stubGlobal('ResizeObserver', ResizeObserverStub)

const current = {
  url: 'https://www.doubao.com/chat/1', title: '豆包对话', loading: false,
  canGoBack: false, canGoForward: false, error: null,
}

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.mocked(ipc.browserShow).mockResolvedValue(current)
  vi.mocked(ipc.browserNavigate).mockResolvedValue(current)
  useStore.setState({ browserFavorites: [], browserLastUrl: null, notepadOpen: false } as any)
})

describe('内置浏览器收藏', () => {
  it('收藏和取消当前页并按 URL 持久化', async () => {
    render(<BrowserPanel />)
    const toggle = await screen.findByTestId('browser-favorite-toggle')
    await waitFor(() => expect(toggle).toBeEnabled())

    fireEvent.click(toggle)
    expect(useStore.getState().browserFavorites).toEqual([
      expect.objectContaining({ url: current.url, title: current.title }),
    ])
    expect(ipc.patchState).toHaveBeenCalledWith({ browserFavorites: useStore.getState().browserFavorites })
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('browser-favorites-bar')).toBeVisible()

    fireEvent.click(toggle)
    expect(useStore.getState().browserFavorites).toEqual([])
    expect(screen.queryByTestId('browser-favorites-bar')).not.toBeInTheDocument()
  })

  it('每个收藏直接显示为地址栏工具行中的一个书签', async () => {
    useStore.setState({ browserFavorites: [{ url: current.url, title: current.title, addedAt: '2026-12-01T00:00:00Z' }] })
    render(<BrowserPanel />)

    const bar = screen.getByTestId('browser-favorites-bar')
    const address = screen.getByTestId('browser-address')
    expect(bar).toBeVisible()
    expect(bar.parentElement).toBe(address.parentElement)
    expect(screen.queryByTestId('browser-favorites-toggle')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('browser-favorite-open-0'))

    await waitFor(() => expect(ipc.browserNavigate).toHaveBeenCalledWith(current.url))
    expect(screen.getByTestId('browser-favorites-bar')).toBeVisible()
    expect(ipc.browserHide).not.toHaveBeenCalled()
  })

  it('删除只移除对应书签且不打开网页', async () => {
    useStore.setState({ browserFavorites: [{ url: current.url, title: current.title, addedAt: '2026-12-01T00:00:00Z' }] })
    render(<BrowserPanel />)
    fireEvent.click(screen.getByTestId('browser-favorite-delete-0'))

    expect(useStore.getState().browserFavorites).toEqual([])
    expect(ipc.browserNavigate).not.toHaveBeenCalled()
    expect(screen.queryByTestId('browser-favorites-bar')).not.toBeInTheDocument()
  })

  it('报纸版式工具栏使用深色图标', async () => {
    render(<BrowserPanel theme="newspaper" />)
    const back = screen.getByTestId('browser-back')
    expect(back).toHaveClass('text-[#5e5148]')
    expect(back.className).not.toContain('text-parchment')

    fireEvent.click(screen.getByTestId('browser-find-open'))
    expect(screen.getByTestId('browser-find-count')).toHaveClass('text-[#6b5d52]')
  })

  it('收藏落盘失败时回滚内存状态', async () => {
    vi.mocked(ipc.patchState).mockRejectedValueOnce(new Error('disk full'))
    render(<BrowserPanel />)
    const toggle = await screen.findByTestId('browser-favorite-toggle')
    await waitFor(() => expect(toggle).toBeEnabled())
    fireEvent.click(toggle)

    await waitFor(() => expect(useStore.getState().toast?.message).toBe('收藏保存失败'))
    expect(useStore.getState().browserFavorites).toEqual([])
  })

  it('旧实例的网页恢复请求不会隐藏新实例的页面', async () => {
    let resolveFirst: (state: typeof current) => void = () => {}
    const first = new Promise<typeof current>(resolve => { resolveFirst = resolve })
    vi.mocked(ipc.browserShow).mockImplementationOnce(() => first).mockResolvedValue(current)
    const firstView = render(<BrowserPanel />)
    await waitFor(() => expect(ipc.browserShow).toHaveBeenCalledTimes(1))

    firstView.unmount()
    render(<BrowserPanel />)
    await waitFor(() => expect(ipc.browserShow).toHaveBeenCalledTimes(2))
    vi.mocked(ipc.browserHide).mockClear()

    await act(async () => { resolveFirst(current); await first })
    expect(ipc.browserHide).not.toHaveBeenCalled()
  })
})

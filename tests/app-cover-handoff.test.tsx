import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'

const llmProbeMock = vi.fn().mockResolvedValue({ ok: true })
const bootListeners = new Set<() => void>()
const progressListeners = new Set<(stage: string, p: number) => void>()

vi.mock('@/lib/ipc', () => ({
  ipc: {
    bootFatal: vi.fn().mockResolvedValue(null),
    bootNeedsSetup: vi.fn().mockResolvedValue(false),
    llmProbe: (...args: unknown[]) => llmProbeMock(...args),
    patchState: vi.fn().mockResolvedValue(undefined),
  },
}))

vi.mock('@/components/NotepadFab', () => ({ NotepadFab: () => null }))
vi.mock('@/lib/page-preload', () => ({
  preloadBriefingPage: vi.fn(() => Promise.resolve()),
  preloadEchoPage: vi.fn(() => Promise.resolve()),
  preloadStudyPage: vi.fn(() => Promise.resolve()),
}))

import { App } from '@/App'
import { Cover } from '@/pages/Cover'
import { useStore } from '@/store'

const quoteOpacity = () => getComputedStyle(screen.getByTestId('cover-quote-wrap')).opacity
const leftBlock = () => screen.getByTestId('cover-light-button').parentElement as HTMLElement

describe('App 加载→封面 baseline 渐亮交接（真实 LoadingScreen + 真实 Cover）', () => {
  beforeEach(() => {
    cleanup()
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 16) as unknown as number)
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
    bootListeners.clear()
    progressListeners.clear()
    llmProbeMock.mockClear()
    ;(window as unknown as { api?: unknown }).api = {
      onBootComplete: (cb: () => void) => { bootListeners.add(cb); return () => bootListeners.delete(cb) },
      onBootProgress: (cb: (stage: string, p: number) => void) => { progressListeners.add(cb); return () => progressListeners.delete(cb) },
      bootStart: vi.fn().mockResolvedValue({ alreadyCompleted: false }),
      bootWorkReady: vi.fn(),
      logTiming: vi.fn(),
      syncTitleBarTheme: vi.fn(),
    }
    useStore.setState({
      currentPage: 'cover', briefingTheme: 'academic', modal: null, settingsReturnTo: null,
      profile: { name: 'k', profile_text: '', preferred_topics: [] },
      paintingDeleteEnabled: false, paintingsEditable: false,
      currentPaintings: {
        cover: { id: 'bocklin-1', painter: 'Arnold Böcklin', title: 'The Isle of the Dead', url: 'paintings/test.jpg' },
      },
      init: vi.fn().mockResolvedValue(undefined),
    } as never)
  })

  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks() })

  it('Cover handoffProgress 曲线：语录 Ie(0.2,1,h) 延迟淡入，左下按钮 h>=1 才出现；默认态完全不透明', () => {
    const { rerender } = render(<Cover handoffProgress={0} />)
    expect(Number(quoteOpacity())).toBe(0)
    expect(leftBlock().style.opacity).toBe('0')
    expect(leftBlock().style.pointerEvents).toBe('none')

    rerender(<Cover handoffProgress={0.15} />)
    expect(Number(quoteOpacity())).toBe(0)

    rerender(<Cover handoffProgress={0.6} />)
    // Ie(0.2, 1, 0.6) = smoothstep(0.5) = 0.5
    expect(Number(quoteOpacity())).toBeCloseTo(0.5, 5)
    expect(leftBlock().style.opacity).toBe('0')

    rerender(<Cover handoffProgress={1} />)
    expect(Number(quoteOpacity())).toBe(1)
    expect(leftBlock().style.opacity).toBe('1')
    expect(leftBlock().style.pointerEvents).toBe('auto')

    rerender(<Cover />)
    expect(quoteOpacity()).toBe('1')
    expect(getComputedStyle(leftBlock()).opacity).toBe('1')
  })

  it('h=0 遮罩为实色不透明；过渡中 DOM 引用不变；onComplete 前后 quote 与左下按钮 opacity 恒为 1 不闪变', async () => {
    const { container } = render(<App />)
    act(() => {
      progressListeners.forEach(cb => cb('初始化状态', 70))
      bootListeners.forEach(cb => cb())
    })
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
    await act(async () => { await vi.advanceTimersByTimeAsync(50) })

    // 叠化前 Cover 已预挂载，底棕层实色不透明、opacity=1（0% 不透画），语录与按钮 0
    const bg = container.querySelector('[data-testid="loading-veil-bg"]') as HTMLElement
    expect(bg).toBeTruthy()
    expect(bg.style.backgroundColor).toBe('rgb(26, 20, 16)')
    expect(bg.style.opacity).toBe('1')
    expect(screen.queryByTestId('cover-loading-shell')).toBeNull()

    const btnBefore = screen.getByTestId('cover-light-button')
    const quoteWrapBefore = screen.getByTestId('cover-quote-wrap')
    expect(Number(quoteOpacity())).toBe(0)
    expect(Number(getComputedStyle(leftBlock()).opacity)).toBe(0)

    // 放行 readyToExit 并推进到中段
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    await act(async () => { await vi.advanceTimersByTimeAsync(550) })
    const veilBgEl = container.querySelector('[data-testid="loading-veil-bg"]') as HTMLElement
    const midVeilOpacity = parseFloat(veilBgEl.style.opacity)
    expect(midVeilOpacity).toBeGreaterThan(0.2)
    expect(midVeilOpacity).toBeLessThan(0.8)
    expect(Number(quoteOpacity())).toBeGreaterThanOrEqual(0)
    expect(screen.getByTestId('cover-light-button')).toBe(btnBefore)
    expect(screen.getByTestId('cover-quote-wrap')).toBe(quoteWrapBefore)
    expect(screen.queryByTestId('cover-loading-shell')).toBeNull()

    // 推进至 handoff=1 前（末端未触发 onComplete 前按钮仍为 0）
    await act(async () => { await vi.advanceTimersByTimeAsync(700) })
    // 叠化完成：LoadingScreen 卸载，Cover DOM 未重挂，quote 与按钮 opacity 保持 1
    expect(container.querySelector('[data-testid="loading-screen-root"]')).toBeNull()
    expect(screen.getByTestId('cover-light-button')).toBe(btnBefore)
    expect(screen.getByTestId('cover-quote-wrap')).toBe(quoteWrapBefore)
    expect(quoteOpacity()).toBe('1')
    expect(getComputedStyle(leftBlock()).opacity).toBe('1')
    expect(llmProbeMock).toHaveBeenCalledTimes(1)
  })
})

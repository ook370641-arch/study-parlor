import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { LoadingScreen } from '@/components/LoadingScreen'
import { BootToCoverStage } from '@/components/BootToCoverStage'
import { Cover } from '@/pages/Cover'
import { smoothstep01 } from '@/lib/handoff-curve'
import { bootCarouselVariantFromIndex } from '@/lib/boot-carousel'
import { useStore } from '@/store'

const ORIGINAL_STORE = useStore.getState()

function mockCanvas2d() {
  const proto = window.HTMLCanvasElement.prototype
  return vi.spyOn(proto, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
    if (kind !== '2d') return null
    return {
      canvas: this,
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      filter: 'none',
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'low',
      fillStyle: '#000',
      createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: () => {},
      drawImage: () => {},
      clearRect: () => {},
      fillRect: () => {},
      createRadialGradient: () => ({ addColorStop: () => {} }),
    } as unknown as CanvasRenderingContext2D
  })
}

function setupBootApi(opts?: { alreadyCompleted?: boolean; bootCarouselVariant?: number }) {
  const progressCbs = new Set<(s: string, p: number) => void>()
  const completeCbs = new Set<() => void>()
  const api: Record<string, unknown> = {
    onBootProgress: (cb: (s: string, p: number) => void) => { progressCbs.add(cb); return () => progressCbs.delete(cb) },
    onBootComplete: (cb: () => void) => { completeCbs.add(cb); return () => completeCbs.delete(cb) },
    bootStart: vi.fn(async () => ({ alreadyCompleted: opts?.alreadyCompleted ?? false })),
  }
  if (opts?.bootCarouselVariant !== undefined) api.bootCarouselVariant = opts.bootCarouselVariant
  vi.stubGlobal('api', api)
  return { progressCbs, completeCbs }
}

describe('四案冷启动轮播：变体映射、LoadingScreen 渲染与生命周期、Cover 集成', () => {
  beforeEach(() => {
    mockCanvas2d()
    setupBootApi()
    useStore.setState({
      currentPage: 'cover',
      briefingTheme: 'academic',
      profile: { name: 'k', profile_text: '', preferred_topics: [] },
      paintingDeleteEnabled: false,
      currentPaintings: {
        cover: { id: 'rothko-2', painter: 'Mark Rothko', title: 'Composition I', url: 'paintings/002-composition-i-1931.jpg' },
      },
    } as never)
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    useStore.setState(ORIGINAL_STORE, true)
  })

  it('映射函数与 window.api 默认读取：0..3 映射四案，缺失/非法回落 original', () => {
    expect(bootCarouselVariantFromIndex(0)).toBe('ink-a')
    expect(bootCarouselVariantFromIndex(1)).toBe('bleed-b')
    expect(bootCarouselVariantFromIndex(2)).toBe('bokeh-c')
    expect(bootCarouselVariantFromIndex(3)).toBe('original')
    expect(bootCarouselVariantFromIndex(4)).toBe('original')
    expect(bootCarouselVariantFromIndex(undefined)).toBe('original')

    for (const [idx, testid] of [
      [0, 'boot-media-ink-a'],
      [1, 'boot-media-bleed-b'],
      [2, 'boot-media-bokeh-c'],
      [3, 'loading-veil-bg'],
    ] as const) {
      setupBootApi({ bootCarouselVariant: idx })
      const { unmount } = render(<LoadingScreen testOverride={{ progress: 40, handoff: 0 }} />)
      expect(document.querySelector(`[data-testid="${testid}"]`)).toBeTruthy()
      unmount()
    }
  })

  it('variant 四值各自渲染对应 testid，original 含 loading-veil-bg，window.api 缺失时默认 original', () => {
    vi.stubGlobal('api', undefined)
    const { container, rerender } = render(<LoadingScreen testOverride={{ progress: 30, handoff: 0 }} />)
    expect(container.querySelector('[data-testid="loading-veil-bg"]')).toBeTruthy()

    rerender(<LoadingScreen variant="ink-a" testOverride={{ progress: 68, handoff: 0, time: 2 }} />)
    expect(container.querySelector('[data-testid="boot-media-ink-a"]')).toBeTruthy()
    expect(container.querySelector('[data-testid="boot-stage-label"]')?.textContent).toBe('扫描学习库')

    rerender(<LoadingScreen variant="bleed-b" testOverride={{ progress: 68, handoff: 0 }} />)
    expect(container.querySelector('[data-testid="boot-media-bleed-b"]')).toBeTruthy()

    rerender(<LoadingScreen variant="bokeh-c" testOverride={{ progress: 68, handoff: 0 }} />)
    expect(container.querySelector('[data-testid="boot-media-bokeh-c"]')).toBeTruthy()

    rerender(<LoadingScreen variant="original" testOverride={{ progress: 68, handoff: 0 }} />)
    expect(container.querySelector('[data-testid="loading-veil-bg"]')).toBeTruthy()
  })

  it('testOverride 下交接 opacity 正确：h=0 为 1、h=0.5 为 0.5，进度条宽度用真实 progress', () => {
    const { container, rerender } = render(
      <LoadingScreen variant="ink-a" testOverride={{ progress: 68, handoff: 0 }} />,
    )
    const fade = () => container.querySelector('[data-testid="boot-media-fade-layer"]') as HTMLElement
    const fill = () => container.querySelector('[data-testid="boot-progress-fill"]') as HTMLElement
    expect(parseFloat(fade().style.opacity)).toBeCloseTo(1, 6)
    expect(fill().style.width).toBe('68%')

    rerender(<LoadingScreen variant="ink-a" testOverride={{ progress: 68, handoff: 0.5 }} />)
    expect(parseFloat(fade().style.opacity)).toBeCloseTo(1 - smoothstep01(0.5), 6)
    expect(container.querySelector('[data-testid="loading-veil-bg"]')).toBeNull()
  })

  it('新案真实时间轴下 onComplete 严格一次（含 timeout 兜底），unmount 清理后不再触发', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 16) as unknown as number)
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
    setupBootApi({ alreadyCompleted: true })
    const onComplete = vi.fn()
    const { unmount } = render(<LoadingScreen variant="bleed-b" onComplete={onComplete} />)

    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    await act(async () => { await vi.advanceTimersByTimeAsync(1199) })
    expect(onComplete).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(onComplete).toHaveBeenCalledTimes(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)

    // rAF 失效被节流时由 1200ms timeout 兜底且严格一次
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1))
    vi.stubGlobal("cancelAnimationFrame", vi.fn())
    const onCompleteFallback = vi.fn()
    const { unmount: unmountFb } = render(<LoadingScreen variant="bokeh-c" onComplete={onCompleteFallback} />)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    await act(async () => { await vi.advanceTimersByTimeAsync(1199) })
    expect(onCompleteFallback).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(2) })
    expect(onCompleteFallback).toHaveBeenCalledTimes(1)
    unmountFb()

    // 第二次挂载后在交接中途卸载：清理 rAF 与定时器，不再调用 onComplete
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 16) as unknown as number)
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id))
    const onComplete2 = vi.fn()
    const { unmount: unmount2 } = render(<LoadingScreen variant="bokeh-c" onComplete={onComplete2} />)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    await act(async () => { await vi.advanceTimersByTimeAsync(200) })
    unmount2()
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(onComplete2).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('BootToCoverStage 三个新案：Quote/SurfaceBackground 全页各一份，h=1 介质 opacity=0 且按钮可点；完成后 overlay 移除', () => {
    setupBootApi({ bootCarouselVariant: 2 })
    const gotoMock = vi.fn()
    useStore.setState({ goto: gotoMock } as never)

    const renderStage = (testHandoff: { h: number; progress: number } | undefined, isBooting = true) => (
      <BootToCoverStage
        variant="bokeh-c"
        isBooting={isBooting}
        preMountReady={true}
        readyToExit={true}
        routeFallback={<div />}
        onBootComplete={() => {}}
        testHandoff={testHandoff}
        renderMain={(h, bv, bp) => <Cover handoffProgress={h} bootVariant={bv} bootProgress={bp} />}
      />
    )
    const { container, rerender } = render(renderStage({ h: 0.5, progress: 96 }))

    expect(container.querySelectorAll('[data-testid="cover-quote-wrap"]').length).toBe(1)
    expect(container.querySelectorAll('[data-testid="surface-background"]').length).toBe(1)
    expect(container.querySelector('[data-testid="loading-veil-bg"]')).toBeNull()

    const leftBlock = () => container.querySelector('[data-testid="cover-light-button"]')!.parentElement as HTMLElement
    expect(leftBlock().style.pointerEvents).toBe('none')

    rerender(renderStage({ h: 1, progress: 100 }))
    const fade = container.querySelector('[data-testid="boot-media-fade-layer"]') as HTMLElement | null
    expect(fade === null || parseFloat(fade.style.opacity) === 0).toBe(true)
    expect(leftBlock().style.pointerEvents).toBe('auto')
    expect(Number((container.querySelector('[data-testid="cover-quote-wrap"]') as HTMLElement).style.opacity)).toBe(1)
    fireEvent.click(container.querySelector('[data-testid="cover-light-button"]')!)
    expect(gotoMock).toHaveBeenCalledWith('echo')

    // 正常结束：bootOverlay/宿主移除、Cover 恢复正常且按钮可见
    rerender(renderStage(undefined, false))
    expect(container.querySelector('[data-testid="boot-overlay-host"]')).toBeNull()
    expect(container.querySelector('[data-testid="loading-screen-root"]')).toBeNull()
    expect(container.querySelectorAll('[data-testid="cover-quote-wrap"]').length).toBe(1)
    expect(container.querySelectorAll('[data-testid="surface-background"]').length).toBe(1)
  })

  it('original 案 baseline 不变：loading-veil-bg 曲线与 quoteOpacityForHandoff 保持现状', () => {
    const { container } = render(
      <BootToCoverStage
        variant="original"
        isBooting={true}
        preMountReady={true}
        readyToExit={true}
        routeFallback={<div />}
        onBootComplete={() => {}}
        testHandoff={{ h: 0.6, progress: 80 }}
        renderMain={(h) => <Cover handoffProgress={h} />}
      />,
    )
    expect(container.querySelector('[data-testid="boot-overlay-host"]')).toBeNull()
    const bg = container.querySelector('[data-testid="loading-veil-bg"]') as HTMLElement
    expect(bg).toBeTruthy()
    expect(parseFloat(bg.style.opacity)).toBeCloseTo(1 - smoothstep01(0.6), 6)
    expect(Number((container.querySelector('[data-testid="cover-quote-wrap"]') as HTMLElement).style.opacity)).toBeCloseTo(0.5, 5)
  })
})

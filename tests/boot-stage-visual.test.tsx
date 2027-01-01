import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { LoadingScreen } from '@/components/LoadingScreen'
import { Cover } from '@/pages/Cover'
import { StarMap } from '@/components/boot/StarMap'
import { formatBootStageLabel } from '@/lib/boot-stage-label'
import { stepVisualProgress } from '@/lib/boot-visual-progress'
import { useStore } from '@/store'

const ORIGINAL_STORE = useStore.getState()

const ANCHORS = [
  { at: 0, progress: 0, stage: '注册服务' },
  { at: 0.38, progress: 15, stage: '加载模型配置' },
  { at: 0.68, progress: 45, stage: '扫描学习库' },
  { at: 0.8, progress: 65, stage: '初始化状态' },
  { at: 0.92, progress: 85, stage: '就绪' },
  { at: 1, progress: 90, stage: '就绪' },
]

function progressAtRatio(t: number) {
  for (let i = 1; i < ANCHORS.length; i++) {
    const prev = ANCHORS[i - 1], next = ANCHORS[i]
    if (t <= next.at) {
      const local = (t - prev.at) / (next.at - prev.at)
      return { progress: Math.round((prev.progress + (next.progress - prev.progress) * local) * 10) / 10, stage: t < 0.08 ? '注册服务' : next.stage }
    }
  }
  return { progress: 90, stage: '就绪' }
}

function setupFakeRafTimers() {
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 16) as unknown as number)
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
}

/** 按 runBootSequenceCore 的真实 6s/60ms 广播节奏把进度推进到 rawP 目标（可继续停滞 extraStallMs） */
function advanceNativeBootTo(emit: (s: string, p: number) => void, targetP: number, extraStallMs = 0) {
  let lastP = -1
  for (let ms = 0; ms <= 6000 + extraStallMs; ms += 60) {
    const base = progressAtRatio(Math.min(1, ms / 6000))
    let p = base.progress
    if (ms > 6000) p = Math.min(95, 90 + Math.floor((ms - 6000) / 500))
    const stage = ms > 5000 ? '就绪' : base.stage
    if (p !== lastP) { emit(stage, p); lastP = p }
    if (extraStallMs === 0 && p >= targetP) break
    vi.advanceTimersByTime(60)
  }
  vi.advanceTimersByTime(120)
}

function getInlineScript(): string {
  const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8')
  const body = html.match(/<script>([\s\S]*?)<\/script>/)?.[1]
  if (!body) throw new Error('inline splash script missing')
  return body
}

function extractNativeFormatStageLabel(): (p: number) => string {
  const body = getInlineScript()
  const fnSrc = body.match(/function formatStageLabel\(p\) \{[\s\S]*?\n  \}/)?.[0]
  if (!fnSrc) throw new Error('formatStageLabel not found in inline script')
  return new Function(`${fnSrc}; return formatStageLabel`)() as (p: number) => string
}

function runNativeSplash(variantIndex: number) {
  const body = getInlineScript()
  document.body.innerHTML = '<div id="loading-splash"></div><div id="react-host"></div>'
  const listeners = new Set<(s: string, p: number) => void>()
  const completeListeners = new Set<() => void>()
  const api = {
    bootCarouselVariant: variantIndex,
    getCachedBootProgress: () => null,
    onBootProgress: (cb: (s: string, p: number) => void) => { listeners.add(cb); return () => listeners.delete(cb) },
    onBootComplete: (cb: () => void) => { completeListeners.add(cb); return () => completeListeners.delete(cb) },
    bootStart: vi.fn(() => new Promise(() => {})),
  }
  ;(window as unknown as Record<string, unknown>).api = api
  new Function('window', 'document', body)(window, document)
  return {
    emit: (stage: string, p: number) => listeners.forEach(cb => cb(stage, p)),
    complete: () => completeListeners.forEach(cb => cb()),
  }
}

describe('启动返工：阶段文案、visualP 单调爬升、preload 缓存初值、原生介质与星图几何', () => {
  beforeEach(() => {
    vi.spyOn(window.HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
      if (kind !== '2d') return null
      return {
        canvas: this, globalAlpha: 1, globalCompositeOperation: 'source-over', filter: 'none',
        imageSmoothingEnabled: true, imageSmoothingQuality: 'low', fillStyle: '#000',
        createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
        getImageData: (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: () => {}, drawImage: () => {}, clearRect: () => {}, fillRect: () => {},
        createRadialGradient: () => ({ addColorStop: () => {} }),
      } as unknown as CanvasRenderingContext2D
    })
    ;(window as unknown as Record<string, unknown>).__splashLastP = undefined
    ;(window as unknown as Record<string, unknown>).__splashVisualP = undefined
    ;(window as unknown as Record<string, unknown>).__splashBootUnsub = null
  })

  afterEach(() => {
    cleanup()
    document.getElementById('loading-splash')?.remove()
    document.body.innerHTML = ''
    delete (window as unknown as Record<string, unknown>).api
    delete (window as unknown as Record<string, unknown>).__splashBootUnsub
    useStore.setState(ORIGINAL_STORE, true)
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('index.html 第一个 <script> 标签无任何属性（保 electron/main.ts CSP sha256 正则匹配）', () => {
    const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8')
    const firstScriptOpen = html.match(/<script\b[^>]*>/)?.[0]
    expect(firstScriptOpen).toBe('<script>')
    expect(html.match(/<script>([\s\S]*?)<\/script>/)?.[1]).toBeTruthy()
  })

  it('formatBootStageLabel 阈值规则正确且与原生内联 formatStageLabel 逐点一致', () => {
    const cases: Array<[number, string]> = [
      [0, '注册服务'], [14.9, '注册服务'], [15, '探活模型'], [30, '探活模型'], [44.9, '探活模型'],
      [45, '扫描学习库'], [74.9, '扫描学习库'], [75, '初始化状态'], [90, '初始化状态'],
      [95, '初始化状态'], [99.4, '初始化状态'], [100, '就绪'],
    ]
    const nativeFn = extractNativeFormatStageLabel()
    for (const [p, expected] of cases) {
      expect(formatBootStageLabel(p, '就绪')).toBe(expected)
      expect(nativeFn(p)).toBe(expected)
    }
  })

  it('原生 splash 在 rawP=90 且广播 stage 为「就绪」时仍显示「初始化状态」，四变体均渲染可见介质元素', () => {
    for (const v of [0, 1, 2, 3]) {
      setupFakeRafTimers()
      const s = runNativeSplash(v)
      advanceNativeBootTo(s.emit, 90, 3000)
      const splash = document.getElementById('loading-splash')!
      expect(splash.querySelector('.stage-label')?.textContent).toBe('初始化状态')
      if (v === 0) {
        const svg = splash.querySelector('svg.splash-starmap')!
        expect(svg).toBeTruthy()
        const dots = Array.from(svg.querySelectorAll('circle[fill="#f3dcb4"], circle[fill="#f2a36f"]'))
        expect(dots.length).toBe(28)
        expect(dots.every(c => Number(c.getAttribute('opacity')) > 0.05)).toBe(true)
      } else if (v === 1) {
        const blooms = Array.from(splash.querySelectorAll<HTMLElement>('div')).filter(d => d.style.background.includes('radial-gradient'))
        expect(blooms.length).toBeGreaterThanOrEqual(6)
      } else if (v === 2) {
        const spots = Array.from(splash.querySelectorAll<HTMLElement>('div')).filter(d => d.style.borderRadius === '50%' && d.style.background.includes('radial-gradient'))
        expect(spots.length).toBe(14)
      } else {
        expect(splash.querySelector('.ink-drop')).toBeTruthy()
      }
      // 未完成前任何时刻都不出现「就绪」
      document.getElementById('loading-splash')?.remove()
      vi.advanceTimersByTime(50)
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })

  it('原生 ink-a 星图曲线 d 与可见主节点数在 p=15/45/80 与 React StarMap 几何完全一致', () => {
    for (const targetP of [15, 45, 80]) {
      setupFakeRafTimers()
      const s = runNativeSplash(0)
      advanceNativeBootTo(s.emit, targetP)
      const vp = (window as unknown as Record<string, number>).__splashVisualP
      expect(vp).toBeGreaterThan(targetP - 6)
      const splash = document.getElementById('loading-splash')!
      const nativeVisibleEdgePaths = Array.from(splash.querySelectorAll('svg.splash-starmap > g'))
        .filter(g => g.getAttribute('display') !== 'none' && g.querySelectorAll('path').length === 2)
        .map(g => g.querySelectorAll('path')[1].getAttribute('d'))
      expect(nativeVisibleEdgePaths.length).toBeGreaterThan(0)

      const { container } = render(
        <div><StarMap p={vp} coreScale={0} uid="parity" /></div>,
        { container: document.getElementById('react-host')! },
      )
      const reactPaths = Array.from(container.querySelectorAll('path'))
        .filter(p => (p.getAttribute('stroke') || '').startsWith('url(#lg-parity-'))
        .map(p => p.getAttribute('d'))
      expect(nativeVisibleEdgePaths).toEqual(reactPaths)

      const nativeNodeCount = Array.from(splash.querySelectorAll('svg.splash-starmap > g'))
        .filter(g => g.getAttribute('display') !== 'none' && (g.getAttribute('transform') || '').startsWith('translate(') && g.querySelectorAll('circle').length === 3).length
      const reactNodeCount = Array.from(container.querySelectorAll('g'))
        .filter(g => (g.getAttribute('transform') || '').startsWith('translate(') && g.querySelectorAll('circle').length === 3).length
      expect(nativeNodeCount).toBe(reactNodeCount)
      cleanup()
      document.getElementById('loading-splash')?.remove()
      vi.advanceTimersByTime(50)
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })

  it('stepVisualProgress：停滞 6s 爬升至 96–97.5 封顶、单调不减、rawP=100 收敛 100', () => {
    let v = 85
    let prev = v
    // 0.3s 内不爬升
    v = stepVisualProgress(v, 90, 0.05, 0.2)
    expect(v).toBeGreaterThanOrEqual(85)
    v = stepVisualProgress(v, 90, 0.5, 0.2)
    expect(v).toBeGreaterThanOrEqual(89.5)
    for (let i = 0; i < 120; i++) {
      prev = v
      v = stepVisualProgress(v, 90, 0.05, 0.35 + i * 0.05)
      expect(v).toBeGreaterThanOrEqual(prev)
      expect(v).toBeLessThanOrEqual(97.5)
    }
    expect(v).toBeGreaterThanOrEqual(96)
    expect(v).toBeLessThanOrEqual(97.5)
    // 继续停滞 30s 也不超 97.5
    for (let i = 0; i < 200; i++) {
      v = stepVisualProgress(v, 95, 0.1, 30 + i * 0.1)
      expect(v).toBeLessThanOrEqual(97.5)
      expect(v).toBeGreaterThanOrEqual(96)
    }
    // rawP 回跳也不回退
    expect(stepVisualProgress(97.5, 40, 0.05, 0)).toBe(97.5)
    // rawP=100 收敛 100
    for (let i = 0; i < 100; i++) {
      v = stepVisualProgress(v, 100, 0.05, 0)
    }
    expect(v).toBe(100)
  })

  it('preload 缓存初值使 LoadingScreen 不从 0 起步且 data-progress 接近缓存值', () => {
    vi.stubGlobal('api', {
      getCachedBootProgress: () => ({ stage: '就绪', progress: 78, completed: false }),
      onBootProgress: () => () => {},
      onBootComplete: () => () => {},
      bootStart: vi.fn(async () => ({ alreadyCompleted: false })),
    })
    const { container } = render(<LoadingScreen variant="ink-a" />)
    const root = container.querySelector('[data-testid="loading-screen-root"]') as HTMLElement
    expect(Number(root.getAttribute('data-progress'))).toBeCloseTo(78, 0)
    expect(container.querySelector('[data-testid="boot-stage-label"]')?.textContent).toBe('初始化状态')
    expect(container.querySelector('[data-testid="boot-intro-brown-veil"]')).toBeNull()
    vi.unstubAllGlobals()
  })

  it('Cover 语录在缓存进度与 boot:complete 驱动下不卡 0', () => {
    const progressCbs = new Set<(s: string, p: number) => void>()
    const completeCbs = new Set<() => void>()
    vi.stubGlobal('api', {
      getCachedBootProgress: () => ({ stage: '注册服务', progress: 12, completed: false }),
      onBootProgress: (cb: (s: string, p: number) => void) => { progressCbs.add(cb); return () => progressCbs.delete(cb) },
      onBootComplete: (cb: () => void) => { completeCbs.add(cb); return () => completeCbs.delete(cb) },
    })
    useStore.setState({
      profile: { name: 'k', profile_text: '', preferred_topics: [] },
      currentPaintings: { cover: null, home: null, study: null, briefing: null },
    } as never)
    const { container, rerender } = render(<Cover bootVariant="ink-a" handoffProgress={0.3} />)
    const quote = container.querySelector('[data-testid="cover-quote-wrap"]') as HTMLElement
    const beforeOp = Number(quote.style.opacity)
    expect(beforeOp).toBeGreaterThan(0.05)
    act(() => { completeCbs.forEach(cb => cb()) })
    expect(Number(quote.style.opacity)).toBeGreaterThan(beforeOp)
    rerender(<Cover bootVariant="ink-a" handoffProgress={1} />)
    expect(Number(quote.style.opacity)).toBe(1)
    vi.unstubAllGlobals()
  })

  it('loading-veil-bg 只在 original 渲染，三新案在 p=0/4 均不渲染不透明棕幕，p=90 阶段字不是就绪', () => {
    for (const variant of ['ink-a', 'bleed-b', 'bokeh-c', 'original'] as const) {
      const { container, unmount } = render(<LoadingScreen variant={variant} testOverride={{ progress: variant === 'original' ? 90 : 4, handoff: 0 }} />)
      expect(container.querySelector('[data-testid="boot-intro-brown-veil"]')).toBeNull()
      expect(container.querySelector('[data-testid="loading-veil-bg"]') !== null).toBe(variant === 'original')
      if (variant !== 'original') {
        expect(container.querySelector('[data-testid="boot-stage-label"]')?.textContent).toBe('注册服务')
      }
      unmount()
    }
    const { container } = render(<LoadingScreen variant="ink-a" testOverride={{ progress: 90, handoff: 0, stage: '就绪' }} />)
    expect(container.querySelector('[data-testid="boot-stage-label"]')?.textContent).toBe('初始化状态')
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { BootToCoverStage } from '@/components/BootToCoverStage'
import { VariantLoadingStage, type NewBootVariant } from '@/components/boot-variants/VariantLoadingStage'

function setupBootApi(cached: { stage: string; progress: number; completed: boolean } | null = null) {
  const progressCbs = new Set<(s: string, p: number) => void>()
  const completeCbs = new Set<() => void>()
  const bootStartMock = vi.fn(async () => ({ alreadyCompleted: false }))
  const api = {
    onBootProgress: (cb: (s: string, p: number) => void) => {
      progressCbs.add(cb)
      return () => progressCbs.delete(cb)
    },
    onBootComplete: (cb: () => void) => {
      completeCbs.add(cb)
      return () => completeCbs.delete(cb)
    },
    bootStart: bootStartMock,
    getCachedBootProgress: () => cached,
  }
  ;(window as unknown as { api?: unknown }).api = api
  return {
    progressCbs,
    completeCbs,
    bootStartMock,
    emitProgress(s: string, p: number) {
      progressCbs.forEach(cb => cb(s, p))
    },
    emitComplete() {
      completeCbs.forEach(cb => cb())
    },
  }
}

describe('原版文件受保护 + 四案隔离外壳契约', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 16) as unknown as number)
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    setupBootApi()
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    delete (window as unknown as { api?: unknown }).api
  })

  it('LoadingScreen.tsx 与 Cover.tsx 与基线 commit 24d62788 逐字节一致（CRLF 检出归一 LF 后哈希一致且 git diff 为空）', () => {
    const expectedNormSha: Record<string, string> = {
      'src/components/LoadingScreen.tsx': '1de8d14c3723dc8a158289ec71736a963c91870b8755d3738a98cb9fbda99a3e',
      'src/pages/Cover.tsx': 'c3c2a88f9382ad336dde3721cdc29e4023d50592af8352637cc5bcb273855e85',
    }
    for (const rel of ['src/components/LoadingScreen.tsx', 'src/pages/Cover.tsx']) {
      const baseline = execFileSync('git', ['show', `24d62788:${rel}`], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
      const current = fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8')
      const norm = (s: string) => s.replace(/\r\n/g, '\n')
      expect(norm(current)).toBe(norm(baseline))
      const sha = createHash('sha256').update(norm(current), 'utf8').digest('hex')
      expect(sha).toBe(expectedNormSha[rel])
      const gitDiff = execFileSync('git', ['diff', '24d62788', '--', rel], { encoding: 'utf8' })
      expect(gitDiff).toBe('')
    }
  })

  it('BootToCoverStage 默认 / variant="original" 渲染原版 loading-screen-root 而非 variant-loading-root', () => {
    const props = {
      isBooting: true,
      preMountReady: true,
      readyToExit: false,
      routeFallback: <div>fallback</div>,
      onBootComplete: vi.fn(),
      renderMain: () => <div data-testid="cover-stub" />,
    }
    const { rerender } = render(<BootToCoverStage {...props} />)
    expect(screen.getByTestId('loading-screen-root')).toBeTruthy()
    expect(screen.queryByTestId('variant-loading-root')).toBeNull()

    rerender(<BootToCoverStage {...props} variant="original" />)
    expect(screen.getByTestId('loading-screen-root')).toBeTruthy()
    expect(screen.queryByTestId('variant-loading-root')).toBeNull()

    rerender(<BootToCoverStage {...props} variant="bleed-b" />)
    expect(screen.queryByTestId('loading-screen-root')).toBeNull()
    expect(screen.getByTestId('variant-loading-root').getAttribute('data-variant')).toBe('bleed-b')
  })

  it('window.api.bootCarouselVariant 映射四个槽位，缺失/非法回落 original', () => {
    const props = {
      isBooting: true,
      preMountReady: false,
      readyToExit: false,
      routeFallback: <div />,
      onBootComplete: vi.fn(),
      renderMain: () => <div />,
    }
    ;(window as unknown as { api: Record<string, unknown> }).api.bootVariant = 'bokeh-c'
    const { unmount } = render(<BootToCoverStage {...props} />)
    expect(screen.getByTestId('variant-loading-root').getAttribute('data-variant')).toBe('bokeh-c')
    unmount()

    setupBootApi() // 无 bootVariant / bootCarouselVariant
    render(<BootToCoverStage {...props} />)
    expect(screen.getByTestId('loading-screen-root')).toBeTruthy()
  })

  it('三个新案各自渲染对应 data-variant、初始不丢缓存进度，onComplete 严格一次（含 timer 兜底）并清理订阅', async () => {
    for (const variant of ['ink-a', 'bleed-b', 'bokeh-c'] as NewBootVariant[]) {
      cleanup()
      const apiMocks = setupBootApi({ stage: '扫描学习库', progress: 42, completed: false })
      const onComplete = vi.fn()
      const onHandoffProgress = vi.fn()
      const { unmount, container } = render(
        <VariantLoadingStage variant={variant} onComplete={onComplete} readyToExit={true} onHandoffProgress={onHandoffProgress} />,
      )
      expect(container.querySelector(`[data-testid="variant-loading-root"][data-variant="${variant}"]`)).toBeTruthy()
      expect(screen.getByTestId('variant-early-ball')).toBeTruthy()

      act(() => {
        apiMocks.emitProgress('就绪', 100)
        apiMocks.emitComplete()
        apiMocks.emitComplete()
        void apiMocks.bootStartMock.mockResolvedValueOnce({ alreadyCompleted: true })()
      })
      // 推进超过 1100ms handoff + rAF；onComplete 严格只调 1 次
      act(() => {
        vi.advanceTimersByTime(2000)
      })
      expect(onComplete).toHaveBeenCalledTimes(1)
      expect(onHandoffProgress).toHaveBeenLastCalledWith(1)
      expect(screen.queryByTestId('variant-loading-root')).toBeNull()

      unmount()
      expect(apiMocks.progressCbs.size).toBe(0)
      expect(apiMocks.completeCbs.size).toBe(0)
      act(() => { vi.advanceTimersByTime(3000) })
      expect(onComplete).toHaveBeenCalledTimes(1)
    }

    // 挂载后未 complete 即 unmount：订阅必须清理且之后触发事件不回调
    const apiMocks2 = setupBootApi()
    const onComplete2 = vi.fn()
    const v2 = render(<VariantLoadingStage variant="bokeh-c" onComplete={onComplete2} />)
    v2.unmount()
    expect(apiMocks2.progressCbs.size).toBe(0)
    expect(apiMocks2.completeCbs.size).toBe(0)
    act(() => {
      apiMocks2.emitComplete()
      vi.advanceTimersByTime(3000)
    })
    expect(onComplete2).not.toHaveBeenCalled()
  })

  it('rAF 完全冻结时 1200ms timer 兜底仍保证 onComplete 只调用一次', () => {
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', () => {})
    const apiMocks = setupBootApi()
    const onComplete = vi.fn()
    const view = render(<VariantLoadingStage variant="bleed-b" onComplete={onComplete} readyToExit={true} />)
    act(() => { apiMocks.emitComplete() })
    act(() => { vi.advanceTimersByTime(1500) })
    expect(onComplete).toHaveBeenCalledTimes(1)
    view.unmount()
    act(() => { vi.advanceTimersByTime(3000) })
    expect(onComplete).toHaveBeenCalledTimes(1)
  })

  it('index.html 首屏内联 <style>、无外链 loading.css、无内联 <script>、静态 HTML 直接含 .ink-drop 呼吸球节点', () => {
    const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8')
    expect(html).not.toContain('href="/loading.css"')
    expect(html).toContain('<style>')
    expect(html).toContain('@keyframes inkPulse')
    expect(html).toContain('@keyframes progressGrow')
    const inlineScripts = html.match(/<script(?![^>]*\bsrc=)[^>]*>/gi) ?? []
    expect(inlineScripts).toEqual([])
    expect(html).toContain('id="loading-splash"')
    expect(html).toContain('class="ink-drop"')
    expect(html).toContain('class="ink-drop-core"')
    expect(html).toContain('class="ink-drop-halo"')
    expect(html).toContain('width: 72px')
    expect(html).toContain('width: 120px')
    expect(html).toContain('class="progress-track"')
    expect(html).toContain('class="stage-label"')
    expect(html).toContain('class="emerging-label"')
    expect(html).toContain('class="vignette"')
  })

  it('dev 提速与早期编舞配置契约：scripts/dev.js 设 UV_THREADPOOL_SIZE=24、holdUntilCrawlEnd:false、变体外壳预热、提前 registerAllIpc 不等 did-finish-load', () => {
    const rootDir = path.resolve(__dirname, '..')
    const devJs = fs.readFileSync(path.join(rootDir, 'scripts/dev.js'), 'utf8')
    expect(devJs.split(/\r?\n/)[0]).toContain("process.env.UV_THREADPOOL_SIZE = '24'")
    const viteConfig = fs.readFileSync(path.join(rootDir, 'electron.vite.config.ts'), 'utf8')
    expect(viteConfig).toContain('holdUntilCrawlEnd: false')
    expect(viteConfig).toContain('./src/components/boot-variants/VariantLoadingStage.tsx')
    const mainTs = fs.readFileSync(path.join(rootDir, 'electron/main.ts'), 'utf8')
    expect(mainTs).not.toContain("win.webContents.once('did-finish-load', resolve)")
    expect(mainTs).toContain('durationMs: 4500')
    expect(mainTs).toContain('intervalMs: 40')
  })
})

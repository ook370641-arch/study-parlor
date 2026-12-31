import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { runBootSequenceCore } from '@electron/lib/boot-sequence'

const runtimeMocks = vi.hoisted(() => ({ a: vi.fn(), w: vi.fn(), anth: vi.fn() }))
vi.mock('@/lib/assistant-session-runtime', () => ({ attachAssistantSessionListeners: runtimeMocks.a }))
vi.mock('@/lib/writing-assistant-runtime', () => ({ attachWritingAssistantListeners: runtimeMocks.w }))
vi.mock('@/lib/anthropic-runtime', () => ({ initAnthropicRuntime: runtimeMocks.anth }))
vi.mock('@/lib/echo-avatar-preload', () => ({ preloadEchoAnchorAvatars: vi.fn(async () => {}) }))
vi.mock('@/lib/ipc', () => ({
  ipc: {
    bootFatal: vi.fn().mockResolvedValue(null),
    bootNeedsSetup: vi.fn().mockResolvedValue(false),
    llmProbe: vi.fn().mockResolvedValue({ ok: true }),
  },
}))
vi.mock('@/components/NotepadFab', () => ({ NotepadFab: () => null }))
vi.mock('@/components/PreStudyModal', () => ({ PreStudyModal: () => null }))
vi.mock('@/components/SetupWizard', () => ({ SetupWizard: () => null }))
vi.mock('@/pages/Cover', () => ({
  Cover: () => <div data-testid="cover-briefing-button">真实预挂载封面</div>,
}))

import { App } from '@/App'
import { useStore } from '@/store'

describe('App + 真实 LoadingScreen + runBootSequenceCore 交接链路', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 16) as unknown as number)
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('progress → startBootWork → work-ready → complete → 1.1s 叠化中途底层已是预挂载 Cover → Cover 可见且不重挂', async () => {
    const progressCbs = new Set<(s: string, p: number) => void>()
    const completeCbs = new Set<() => void>()
    const timeline: string[] = []
    let workReady = false
    let finishInit!: () => void
    const initMock = vi.fn(() => new Promise<void>(resolve => { finishInit = resolve }))

    vi.stubGlobal('api', {
      onBootProgress: (cb: (s: string, p: number) => void) => { progressCbs.add(cb); return () => progressCbs.delete(cb) },
      onBootComplete: (cb: () => void) => { completeCbs.add(cb); return () => completeCbs.delete(cb) },
      bootStart: () => {
        queueMicrotask(() => {
          void runBootSequenceCore({
            durationMs: 600,
            intervalMs: 45,
            prepareAndRegisterIpc: () => {},
            sendProgress: (s, p) => { timeline.push(`progress:${p}`); progressCbs.forEach(cb => cb(s, p)) },
            sendComplete: () => { timeline.push('complete'); completeCbs.forEach(cb => cb()) },
            syncNonCriticalReport: () => {},
            scheduleNonCritical: () => {},
            isWorkReady: () => workReady,
            workReadyTimeoutMs: 2000,
          })
        })
        return Promise.resolve({ alreadyCompleted: false })
      },
      bootWorkReady: () => {
        if (!workReady) timeline.push('work-ready')
        workReady = true
      },
      logTiming: vi.fn(),
      syncTitleBarTheme: vi.fn(),
    })
    useStore.setState({ currentPage: 'cover', briefingTheme: 'academic', modal: null, settingsReturnTo: null, init: initMock } as never)
    setTimeout(() => finishInit(), 850)

    const { container } = render(<App />)
    await act(async () => { await Promise.resolve(); await vi.advanceTimersByTimeAsync(700) })
    expect(timeline[0]).toMatch(/^progress:/)
    expect(timeline).not.toContain('complete')
    expect(workReady).toBe(false)
    expect(screen.queryByTestId('cover-briefing-button')).toBeNull()

    await act(async () => { await vi.advanceTimersByTimeAsync(400) })
    expect(timeline).toContain('work-ready')
    expect(timeline).toContain('complete')
    expect(timeline.indexOf('work-ready')).toBeLessThan(timeline.indexOf('complete'))

    let midLoading: HTMLElement | null = null
    for (let i = 0; i < 40; i++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(40) })
      const root = container.querySelector<HTMLElement>('[data-testid="loading-veil-bg"]')
      const opacity = root ? parseFloat(root.style.opacity || '1') : 0
      if (root && opacity > 0.35 && opacity < 0.65) { midLoading = root; break }
    }
    expect(midLoading).not.toBeNull()
    const coverAtMid = screen.getByTestId('cover-briefing-button')
    expect(coverAtMid.textContent).toContain('真实预挂载封面')
    expect(screen.queryByTestId('cover-loading-shell')).toBeNull()

    await act(async () => { await vi.advanceTimersByTimeAsync(1600) })
    expect(container.querySelector('div.fixed.z-50')).toBeNull()
    expect(screen.getByTestId('cover-briefing-button')).toBe(coverAtMid)
    expect(timeline.filter(x => x === 'complete')).toHaveLength(1)
  })
})

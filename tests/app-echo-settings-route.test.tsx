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
vi.mock('@/pages/Settings', () => ({ Settings: () => <div data-testid="route-global-settings" /> }))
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
  beforeEach(() => {
    cleanup()
    mocks.echoMounts = 0
    useStore.setState({
      currentPage: 'echo', settingsTarget: null, settingsReturnTo: null,
      init: vi.fn().mockResolvedValue(undefined),
    } as never)
  })

  afterEach(cleanup)

  it('Echo 进入设置时保持 Echo 挂载、不替换为全局 Settings；简报进入设置仍用全局 Settings', async () => {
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
    expect(screen.getByTestId('route-global-settings')).toBeInTheDocument()
    expect(screen.queryByTestId('route-echo')).not.toBeInTheDocument()
  })
})

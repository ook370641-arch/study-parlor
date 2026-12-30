import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

const statusMock = vi.hoisted(() => vi.fn())

vi.mock('@/lib/ipc', () => ({
  ipc: {
    echoTeamCodexStatus: (...args: unknown[]) => statusMock(...args),
    echoOnTeamEvent: vi.fn(() => () => {}),
  },
}))

import { useEchoTeamStore } from '@/store/echo-team'

describe('Echo Team Codex 状态检测缓存与并发去重', () => {
  beforeEach(() => {
    statusMock.mockReset()
    useEchoTeamStore.getState().dispose()
  })
  afterEach(() => {
    useEchoTeamStore.getState().dispose()
  })

  it('健康结果 TTL 内复用缓存且并发调用只打一次 IPC，force=true 强制重新检测', async () => {
    statusMock.mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true })
    const [a, b] = await Promise.all([
      useEchoTeamStore.getState().refreshCodexStatus(),
      useEchoTeamStore.getState().refreshCodexStatus(),
    ])
    expect(a?.installed).toBe(true)
    expect(b?.installed).toBe(true)
    expect(statusMock).toHaveBeenCalledTimes(1)

    await useEchoTeamStore.getState().refreshCodexStatus()
    expect(statusMock).toHaveBeenCalledTimes(1)

    await useEchoTeamStore.getState().refreshCodexStatus(true)
    expect(statusMock).toHaveBeenCalledTimes(2)
  })

  it('dispose 清空状态缓存，避免跨测试或重置后串用旧结果', async () => {
    statusMock.mockResolvedValue({ installed: false, codexHome: '/tmp', authPresent: false, error: 'x' })
    await useEchoTeamStore.getState().refreshCodexStatus()
    expect(statusMock).toHaveBeenCalledTimes(1)
    useEchoTeamStore.getState().dispose()
    statusMock.mockResolvedValue({ installed: true, codexHome: '/tmp', authPresent: true })
    const r = await useEchoTeamStore.getState().refreshCodexStatus()
    expect(r?.installed).toBe(true)
    expect(statusMock).toHaveBeenCalledTimes(2)
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    onAnthropicBackfill: vi.fn(),
    onAnthropicRecommendStage: vi.fn(),
    onAnthropicRecommendDone: vi.fn(),
  },
}))

import { ipc } from '@/lib/ipc'
import { initAnthropicRuntime } from '@/lib/anthropic-runtime'
import { useStore } from '@/store'
import type { BlogCollectionFile, RecommendDonePayload } from '@shared/index'

const collection: BlogCollectionFile = {
  version: 1,
  entries: [],
  dismissed: [],
  read: [],
  history: [{ batch: 3, generatedAt: 'now', profile: 'p', gaps: [], queries: [], searchUsed: false }],
}

describe('anthropic runtime', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useStore.setState({
      recommendRunning: true,
      recommendStage: 'pick',
      recommendViewBatch: null,
      recommendViewVersion: 0,
      anthropicReaderFilePath: 'other-article.md',
    })
  })

  it('推荐完成时不打断用户已经打开的其他博客', () => {
    let onDone: ((payload: RecommendDonePayload) => void) | undefined
    vi.mocked(ipc.onAnthropicRecommendDone).mockImplementation(callback => {
      onDone = callback
      return vi.fn()
    })
    initAnthropicRuntime()

    onDone?.({ ok: true, collection })

    expect(useStore.getState().blogCollection).toBe(collection)
    expect(useStore.getState().recommendRunning).toBe(false)
    expect(useStore.getState().anthropicReaderFilePath).toBe('other-article.md')
    expect(useStore.getState().recommendViewBatch).toBeNull()

    useStore.setState({ anthropicReaderFilePath: null, recommendRunning: true })
    onDone?.({ ok: true, collection })
    expect(useStore.getState().recommendViewBatch).toBe(3)
    expect(useStore.getState().recommendViewVersion).toBe(1)
  })
})

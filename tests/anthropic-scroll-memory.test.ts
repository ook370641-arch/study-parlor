import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn(async () => {}),
    patchStateSync: vi.fn(),
    getState: vi.fn(),
    scanLibrary: vi.fn(async () => []),
    loadSessions: vi.fn(async () => []),
    loadGroups: vi.fn(async () => ({ groups: [], mapping: {} })),
    paintingsCanEdit: vi.fn(async () => false),
    llmWildcardInspiration: vi.fn(async () => ({ topic: '', hook: '' })),
  },
}))

import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'

const A = 'C:/library/Anthropic博客/a.md'
const B = 'C:/library/Anthropic博客/b.md'

describe('博客阅读位置按文章保存', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useStore.setState({ anthropicScrollPositions: {} } as any)
  })

  it('保存 B 的位置不会覆盖 A', () => {
    useStore.getState().flushAnthropicScrollPosition(A, 8)
    useStore.getState().flushAnthropicScrollPosition(B, 3)

    expect(useStore.getState().anthropicScrollPositions).toEqual({ [A]: 8, [B]: 3 })
    expect(ipc.patchStateSync).toHaveBeenLastCalledWith({
      anthropicScrollPositions: { [A]: 8, [B]: 3 },
    })
  })

  it('启动时迁移旧单槽位置', async () => {
    vi.mocked(ipc.getState).mockResolvedValue({
      version: 1,
      profile: { name: '', profile_text: '', preferred_topics: [] },
      anthropicScrollMemory: { filePath: A, blockIndex: 8 },
    } as any)

    await useStore.getState().init()

    expect(useStore.getState().anthropicScrollPositions).toEqual({ [A]: 8 })
  })
})

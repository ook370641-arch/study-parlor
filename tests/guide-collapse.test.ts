// 折叠只改变右栏可见性；重新展开后应恢复先前选定的页签。
import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/ipc', () => ({ ipc: { patchState: vi.fn() } }))

import { useStore } from '@/store'

describe('setArticleAssistantGuideCollapsed', () => {
  it('折叠右栏时保留对照模式并关闭挑选器', () => {
    useStore.setState({
      articlePanelMode: { anthropic: 'companion' },
      writingCompanionPicker: 'anthropic',
      articleAssistantGuideCollapsed: false,
    } as any)

    useStore.getState().setArticleAssistantGuideCollapsed(true)

    const s = useStore.getState()
    expect(s.articlePanelMode.anthropic).toBe('companion')
    expect(s.writingCompanionPicker).toBeNull()
    expect(s.articleAssistantGuideCollapsed).toBe(true)
  })

  it('展开右栏不改对照模式', () => {
    useStore.setState({
      articlePanelMode: { anthropic: 'companion' },
      writingCompanionPicker: null,
      articleAssistantGuideCollapsed: true,
    } as any)

    useStore.getState().setArticleAssistantGuideCollapsed(false)

    expect(useStore.getState().articlePanelMode.anthropic).toBe('companion')
  })

  it('书籍对照模式折叠右栏 → book 保留对照且 picker 清空', () => {
    useStore.setState({
      articlePanelMode: { anthropic: 'guide', book: 'companion' },
      writingCompanionPicker: 'book',
      articleAssistantGuideCollapsed: false,
    } as any)

    useStore.getState().setArticleAssistantGuideCollapsed(true)

    const s = useStore.getState()
    expect(s.articlePanelMode.book).toBe('companion')
    expect(s.articlePanelMode.anthropic).toBe('guide')
    expect(s.writingCompanionPicker).toBeNull()
    expect(s.articleAssistantGuideCollapsed).toBe(true)
  })

  it('两栏都是 guide 时折叠不产生 modeReset（避免无意义的 patch）', () => {
    useStore.setState({
      articlePanelMode: { anthropic: 'guide', book: 'guide' },
      writingCompanionPicker: 'book',
      articleAssistantGuideCollapsed: false,
    } as any)

    useStore.getState().setArticleAssistantGuideCollapsed(true)

    const s = useStore.getState()
    expect(s.articlePanelMode).toEqual({ anthropic: 'guide', book: 'guide' })
    expect(s.writingCompanionPicker).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import {
  appendNewTabInSet, closeSideTabInSet, createEchoSideTabSet,
  openSideTabInSet, updateSideTabMetaInSet,
} from '@/lib/echo-side-tabs'

describe('Echo 右侧概览侧栏 · 浏览器式标签状态机', () => {
  it('固定「任务与事项」首页不可关闭', () => {
    const s = createEchoSideTabSet()
    expect(s.tabs[0]).toMatchObject({ kind: 'home', title: '任务与事项', pinned: true })
    expect(closeSideTabInSet(s, 'home')).toBe(s)
  })

  it('同一资产去重激活，不重复开同名标签', () => {
    const s0 = createEchoSideTabSet()
    const s1 = openSideTabInSet(s0, { key: 'artifact:main:a.md', kind: 'artifact', title: 'a.md' })
    const s2 = openSideTabInSet(s1, { key: 'artifact:main:b.md', kind: 'artifact', title: 'b.md' })
    const s3 = openSideTabInSet(s2, { key: 'artifact:main:a.md', kind: 'artifact', title: 'a.md' })
    expect(s3.tabs).toHaveLength(3)
    expect(s3.activeKey).toBe('artifact:main:a.md')
  })

  it('新标签页内打开搜索结果会替换当前新标签，不额外增加标签', () => {
    let s = appendNewTabInSet(createEchoSideTabSet())
    expect(s.activeKey).toBe('nt-1')
    s = updateSideTabMetaInSet(s, 'nt-1', { query: '出处' })
    s = openSideTabInSet(s, { key: 'artifact:main:a.md', kind: 'artifact', title: 'a.md' })
    expect(s.tabs).toHaveLength(2)
    expect(s.tabs.map(t => t.kind)).toEqual(['home', 'artifact'])
    expect(s.activeKey).toBe('artifact:main:a.md')
  })

  it('关闭激活标签后回到左侧相邻标签；新标签 key 不复用', () => {
    let s = appendNewTabInSet(createEchoSideTabSet())
    s = appendNewTabInSet(s) // 前一个 nt-1 仍在场，新标签 key 递增为 nt-2
    expect(s.activeKey).toBe('nt-2')
    expect(s.tabs.map(t => t.key)).toEqual(['home', 'nt-1', 'nt-2'])
    s = closeSideTabInSet(s, 'nt-2')
    expect(s.activeKey).toBe('nt-1')
    s = closeSideTabInSet(s, 'nt-1')
    expect(s.activeKey).toBe('home')
  })
})

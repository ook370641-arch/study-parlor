import { describe, expect, it } from 'vitest'
import {
  appendNewTabInSet, closeSideTabInSet, createEchoSideTabSet,
  getAvailableNewtabTools, getTargetTabSet, openSideTabInSet, updateSideTabMetaInSet,
  type EchoSideTabsByTarget,
} from '@/lib/echo-side-tabs'

describe('Echo 右侧概览侧栏 · 浏览器式标签状态机', () => {
  it('固定「任务与事项」与「关于我」两个 pinned 首页不可关闭', () => {
    const s = createEchoSideTabSet()
    expect(s.tabs).toHaveLength(2)
    expect(s.tabs[0]).toMatchObject({ kind: 'home', title: '任务与事项', pinned: true })
    expect(s.tabs[1]).toMatchObject({ kind: 'about', title: '关于我', pinned: true })
    expect(s.activeKey).toBe('home')
    expect(closeSideTabInSet(s, 'home')).toBe(s)
    expect(closeSideTabInSet(s, 'about')).toBe(s)
  })

  it('同一资产去重激活，不重复开同名标签', () => {
    const s0 = createEchoSideTabSet()
    const s1 = openSideTabInSet(s0, { key: 'artifact:main:a.md', kind: 'artifact', title: 'a.md' })
    const s2 = openSideTabInSet(s1, { key: 'artifact:main:b.md', kind: 'artifact', title: 'b.md' })
    const s3 = openSideTabInSet(s2, { key: 'artifact:main:a.md', kind: 'artifact', title: 'a.md' })
    expect(s3.tabs).toHaveLength(4)
    expect(s3.activeKey).toBe('artifact:main:a.md')
  })

  it('新标签页内打开搜索结果会替换当前新标签，不额外增加标签', () => {
    let s = appendNewTabInSet(createEchoSideTabSet())
    expect(s.activeKey).toBe('nt-1')
    s = updateSideTabMetaInSet(s, 'nt-1', { query: '出处' })
    s = openSideTabInSet(s, { key: 'artifact:main:a.md', kind: 'artifact', title: 'a.md' })
    expect(s.tabs).toHaveLength(3)
    expect(s.tabs.map(t => t.kind)).toEqual(['home', 'about', 'artifact'])
    expect(s.activeKey).toBe('artifact:main:a.md')
  })

  it('关闭激活标签后回到左侧相邻标签；新标签 key 不复用', () => {
    let s = appendNewTabInSet(createEchoSideTabSet())
    s = appendNewTabInSet(s)
    expect(s.activeKey).toBe('nt-2')
    expect(s.tabs.map(t => t.key)).toEqual(['home', 'about', 'nt-1', 'nt-2'])
    s = closeSideTabInSet(s, 'nt-2')
    expect(s.activeKey).toBe('nt-1')
    s = closeSideTabInSet(s, 'nt-1')
    expect(s.activeKey).toBe('home')
  })

  it('getTargetTabSet 过滤旧内存里的 agent-edit 标签，并为旧集合补 pinned「关于我」且幂等', () => {
    const legacySet = {
      tabs: [
        { key: 'agent-edit:agent-lib', kind: 'agent-edit', title: '成员设置' },
        { key: 'special:workspace', kind: 'workspace', title: 'Agent 工作区' },
      ],
      activeKey: 'agent-edit:agent-lib',
    } as unknown as EchoSideTabsByTarget[string]
    const cleaned = getTargetTabSet({ room: legacySet }, 'room')
    expect(cleaned.tabs.map(t => t.kind)).toEqual(['about', 'workspace'])
    expect(cleaned.activeKey).toBe('special:workspace')

    const onlyLegacy = { tabs: [legacySet.tabs[0]], activeKey: 'agent-edit:agent-lib' } as unknown as EchoSideTabsByTarget[string]
    const fallback = getTargetTabSet({ room: onlyLegacy }, 'room')
    expect(fallback.tabs.map(t => t.kind)).toEqual(['home', 'about'])
    expect(fallback.activeKey).toBe('home')

    // 旧内存只有 home（无 about）→ 自动插到 home 后面、保留 activeKey、第二次调用结果完全一致（引用相同）
    const homeOnly = { tabs: [{ key: 'home', kind: 'home' as const, title: '任务与事项', pinned: true }], activeKey: 'home' }
    const migrated = getTargetTabSet({ room: homeOnly }, 'room')
    expect(migrated.tabs.map(t => t.key)).toEqual(['home', 'about'])
    expect(migrated.activeKey).toBe('home')
    const migratedAgain = getTargetTabSet({ room: migrated }, 'room')
    expect(migratedAgain).toBe(migrated)

    // 已有 about 但位置不对 → 移到 home 紧后且不重复；activeKey 被滤掉时仍有效
    const outOfOrder = {
      tabs: [
        { key: 'home', kind: 'home' as const, title: '任务与事项', pinned: true },
        { key: 'special:events', kind: 'events' as const, title: '录音与事件' },
        { key: 'about', kind: 'about' as const, title: '关于我', pinned: true },
      ],
      activeKey: 'gone-key',
    }
    const reordered = getTargetTabSet({ room: outOfOrder }, 'room')
    expect(reordered.tabs.map(t => t.key)).toEqual(['home', 'about', 'special:events'])
    expect(reordered.activeKey).toBe('home')
  })

  it('历史 digest 整理卡标签在底层状态机中仍可去重激活与关闭（兼容旧内存，UI 主流程不再新建）', () => {
    let s = createEchoSideTabSet()
    const tab = { key: 'digest:c1', kind: 'digest' as const, title: '午餐长聊整理卡', refId: 'c1' }
    s = openSideTabInSet(s, tab)
    expect(s.activeKey).toBe('digest:c1')
    s = openSideTabInSet(s, { key: 'digest:c2', kind: 'digest', title: '第二张卡', refId: 'c2' })
    s = openSideTabInSet(s, tab)
    expect(s.tabs.filter(t => t.kind === 'digest')).toHaveLength(2)
    expect(s.activeKey).toBe('digest:c1')

    const viaGet = getTargetTabSet({ room: s }, 'room')
    expect(viaGet.tabs.map(t => t.kind)).toEqual(['home', 'about', 'digest', 'digest'])
    expect(viaGet.activeKey).toBe('digest:c1')

    s = closeSideTabInSet(s, 'digest:c1')
    expect(s.tabs.some(t => t.key === 'digest:c1')).toBe(false)
    expect(s.activeKey).toBe('home')
  })

  it('getAvailableNewtabTools 只列 events/workspace 非固定工具并过滤已开标签', () => {
    const base = createEchoSideTabSet().tabs
    const avail0 = getAvailableNewtabTools(base)
    expect(avail0.map(o => o.kind)).toEqual(['events', 'workspace'])
    expect(avail0.find(o => o.kind === 'events')?.desc).toBe('录音导入解析记录与事件源开关')

    const withEvents = [...base, { key: 'special:events', kind: 'events' as const, title: '录音与事件' }]
    expect(getAvailableNewtabTools(withEvents).map(o => o.kind)).toEqual(['workspace'])
    // 自定义 key 的 events 标签同样算已打开
    const withCustomKey = [...base, { key: 'ev-custom', kind: 'events' as const, title: '录音与事件' }]
    expect(getAvailableNewtabTools(withCustomKey).map(o => o.kind)).toEqual(['workspace'])

    const allOpen = [...withEvents, { key: 'special:workspace', kind: 'workspace' as const, title: 'Agent 工作区' }]
    expect(getAvailableNewtabTools(allOpen)).toEqual([])
  })
})

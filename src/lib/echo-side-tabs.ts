export type EchoSideTabKind =
  | 'home' | 'newtab' | 'artifact' | 'memory' | 'work' | 'plan'
  | 'workspace' | 'members' | 'agent-edit' | 'search' | 'search-result'
  | 'exhibit' | 'runtime' | 'service' | 'material' | 'browser'

export type EchoSideTab = {
  key: string
  kind: EchoSideTabKind
  title: string
  pinned?: boolean
  refId?: string
  meta?: Record<string, unknown>
}

export type EchoSideTabSet = { tabs: EchoSideTab[]; activeKey: string }
export type EchoSideTabsByTarget = Record<string, EchoSideTabSet>

export function createEchoSideTabSet(): EchoSideTabSet {
  const home: EchoSideTab = { key: 'home', kind: 'home', title: '概览', pinned: true }
  return { tabs: [home], activeKey: 'home' }
}

function nextNewTabKey(tabs: EchoSideTab[]): string {
  let i = 1
  while (tabs.some(t => t.key === `nt-${i}`)) i += 1
  return `nt-${i}`
}

/** 浏览器式打开：已存在则去重激活；当前在「新标签页」则在原标签内打开；否则追加新标签。 */
export function openSideTabInSet(set: EchoSideTabSet, tab: EchoSideTab): EchoSideTabSet {
  const existing = set.tabs.find(t => t.key === tab.key)
  if (existing) return { tabs: set.tabs, activeKey: existing.key }
  const cur = set.tabs.find(t => t.key === set.activeKey)
  if (cur?.kind === 'newtab') {
    return {
      tabs: set.tabs.map(t => (t.key === cur.key ? tab : t)),
      activeKey: tab.key,
    }
  }
  return { tabs: [...set.tabs, tab], activeKey: tab.key }
}

export function appendNewTabInSet(set: EchoSideTabSet): EchoSideTabSet {
  const tab: EchoSideTab = {
    key: nextNewTabKey(set.tabs), kind: 'newtab', title: '新标签页',
    meta: { query: '', filter: 'all' },
  }
  return { tabs: [...set.tabs, tab], activeKey: tab.key }
}

export function closeSideTabInSet(set: EchoSideTabSet, key: string): EchoSideTabSet {
  const idx = set.tabs.findIndex(t => t.key === key)
  if (idx < 0 || set.tabs[idx].pinned) return set
  const tabs = set.tabs.filter(t => t.key !== key)
  const activeKey = set.activeKey === key
    ? (tabs[Math.max(0, idx - 1)] || tabs[0]).key
    : set.activeKey
  return { tabs, activeKey }
}

export function updateSideTabMetaInSet(
  set: EchoSideTabSet, key: string, patch: Record<string, unknown>,
): EchoSideTabSet {
  return {
    ...set,
    tabs: set.tabs.map(t => (t.key === key ? { ...t, meta: { ...(t.meta || {}), ...patch } } : t)),
  }
}

export function getTargetTabSet(map: EchoSideTabsByTarget, target: string): EchoSideTabSet {
  return map[target] || createEchoSideTabSet()
}

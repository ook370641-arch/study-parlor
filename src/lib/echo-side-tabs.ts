export type EchoSideTabKind =
  | 'home' | 'about' | 'newtab' | 'artifact' | 'memory' | 'work' | 'plan'
  | 'workspace' | 'search' | 'search-result'
  | 'material' | 'browser' | 'events' | 'digest'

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

export function createHomeSideTab(): EchoSideTab {
  return { key: 'home', kind: 'home', title: '任务与事项', pinned: true }
}

export function createAboutSideTab(): EchoSideTab {
  return { key: 'about', kind: 'about', title: '关于我', pinned: true }
}

export function createEchoSideTabSet(): EchoSideTabSet {
  return { tabs: [createHomeSideTab(), createAboutSideTab()], activeKey: 'home' }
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
  const homeFallback = tabs.some(t => t.key === 'home') ? 'home' : (tabs[0]?.key || 'home')
  const left = tabs[Math.max(0, idx - 1)]
  const activeKey = set.activeKey === key
    ? (left && left.key !== 'about' ? left.key : homeFallback)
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

export function digestSideTabKey(cardId: string): string {
  return `digest:${cardId}`
}

export function makeDigestSideTab(cardId: string, title?: string): EchoSideTab {
  return { key: digestSideTabKey(cardId), kind: 'digest', title: title || '整理卡详情', refId: cardId }
}

export function getTargetTabSet(map: EchoSideTabsByTarget, target: string): EchoSideTabSet {
  const set = map[target]
  if (!set) return createEchoSideTabSet()
  // 过滤内存里遗留的已下线标签 kind（如旧的成员内联编辑标签），并补齐 pinned「关于我」
  const validKinds: ReadonlySet<string> = new Set<EchoSideTabKind>([
    'home', 'about', 'newtab', 'artifact', 'memory', 'work', 'plan', 'workspace',
    'search', 'search-result', 'material', 'browser', 'events', 'digest',
  ])
  const filtered = set.tabs.filter(t => validKinds.has(t.kind as string))
  if (!filtered.length) return createEchoSideTabSet()

  // home / about 各自只保留第一个 pinned 实例，防止旧内存重复
  const seen = { home: false, about: false }
  const unique = filtered.filter(t => {
    if (t.key === 'home' || t.kind === 'home') {
      if (seen.home) return false
      seen.home = true
    } else if (t.key === 'about' || t.kind === 'about') {
      if (seen.about) return false
      seen.about = true
    }
    return true
  })
  const survivingFirstKey = unique[0]?.key || 'home'
  const tabs = [...unique]
  const homeIdx = tabs.findIndex(t => t.key === 'home' || t.kind === 'home')
  const aboutIdx = tabs.findIndex(t => t.key === 'about' || t.kind === 'about')
  if (aboutIdx === -1) {
    if (homeIdx >= 0) tabs.splice(homeIdx + 1, 0, createAboutSideTab())
    else {
      const lastPinnedIdx = tabs.reduce((acc, t, i) => (t.pinned ? i : acc), -1)
      tabs.splice(lastPinnedIdx + 1, 0, createAboutSideTab())
    }
  } else if (homeIdx >= 0 && aboutIdx !== homeIdx + 1) {
    const [aboutTab] = tabs.splice(aboutIdx, 1)
    const insertIdx = tabs.findIndex(t => t.key === 'home' || t.kind === 'home') + 1
    tabs.splice(insertIdx, 0, aboutTab)
  }
  const activeKey = tabs.some(t => t.key === set.activeKey)
    ? set.activeKey
    : (tabs.some(t => t.key === survivingFirstKey) ? survivingFirstKey : tabs[0].key)

  const unchanged = tabs.length === set.tabs.length
    && activeKey === set.activeKey
    && tabs.every((t, i) => t === set.tabs[i])
  return unchanged ? set : { tabs, activeKey }
}

export type EchoNewtabToolOption = { kind: 'events' | 'workspace'; label: string; desc: string; meta: string; icon: string }

const NEWTAB_TOOLS: EchoNewtabToolOption[] = [
  { kind: 'events', label: '录音与事件', desc: '录音导入解析记录与事件源开关', meta: '', icon: 'mic' },
  { kind: 'workspace', label: 'Agent 工作区', desc: '浏览成员工作区文件树并预览文件', meta: '', icon: 'folder' },
]

/** `+` 新标签页工具列表：只列非固定工具，并隐藏当前已经打开在标签栏里的工具。 */
export function getAvailableNewtabTools(openTabs: EchoSideTab[]): EchoNewtabToolOption[] {
  const openKinds = new Set(openTabs.map(t => t.kind))
  return NEWTAB_TOOLS.filter(o => !openKinds.has(o.kind))
}

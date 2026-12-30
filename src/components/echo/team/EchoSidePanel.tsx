import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type {
  EchoAgentProfile, EchoLocalSearchPreviewMessage, EchoLocalSearchResultItem, EchoLocalSearchSource,
  EchoPlanItem, EchoSettings, EchoTeamThreadView, EchoWorkspaceTreeNode, MaterialStatus, TeamRoomItem, TranscriptData,
} from '@shared/echo'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { getTargetTabSet, type EchoSideTab, type EchoSideTabKind } from '@/lib/echo-side-tabs'
import { EchoAvatar } from '../EchoAvatar'
import { EchoMarkdown } from '../EchoMarkdown'
import { MentionMarkdown } from './MentionText'
import { ToolTraceSummary } from './TraceBlocksView'
import { BrowserPanel } from '../../article-assistant/BrowserPanel'
import { MaterialTopicSection } from './TopicCardsView'

const PANEL_SVG: Record<string, string> = {
  panel: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M15 4v16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  grid: '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8"/>',
  brain: '<path d="M9.5 4.5A3 3 0 0 0 6.5 7.5 3.5 3.5 0 0 0 4 11c0 1.4.8 2.6 2 3.2A3.5 3.5 0 0 0 9.5 20c1 0 2-.5 2.5-1.4V6a2.5 2.5 0 0 0-2.5-1.5Z"/><path d="M14.5 4.5A3 3 0 0 1 17.5 7.5 3.5 3.5 0 0 1 20 11c0 1.4-.8 2.6-2 3.2A3.5 3.5 0 0 1 14.5 20c-1 0-2-.5-2.5-1.4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h5l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1l2-1.5-2-3.4-2.3 1a7 7 0 0 0-1.7-1L14.5 3h-4l-.4 2.6a7 7 0 0 0-1.7 1l-2.3-1-2 3.4 2 1.5a7 7 0 0 0 0 2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 1.7 1l.4 2.6h4l.4-2.6a7 7 0 0 0 1.7-1l2.3 1 2-3.4-2-1.5c.1-.3.1-.7.1-1Z"/>',
  spark: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6"/>',
}
function Svg({ name, size = 15 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: PANEL_SVG[name] || PANEL_SVG.file }} />
}

const KIND_ICONS: Record<EchoSideTabKind, string> = {
  home: 'check', newtab: 'spark', artifact: 'file', memory: 'brain', work: 'clock', plan: 'check',
  workspace: 'folder', search: 'search',
  'search-result': 'search', material: 'mic', browser: 'globe', events: 'mic',
}
const SHORT_SPECIAL_TITLES: Partial<Record<EchoSideTabKind, string>> = {
  plan: '任务清单', workspace: '工作区', search: '历史检索', browser: '浏览器', events: '录音与事件',
}

type ToolOption = { kind: EchoSideTabKind; label: string; desc: string; meta: string; icon: string; testId: string }

const HOME_SPACE_TOOLS: Omit<ToolOption, 'testId'>[] = [
  { kind: 'home', label: '任务与事项', desc: '查看当前会话的任务与负责人', meta: '', icon: 'check' },
  { kind: 'events', label: '录音与事件', desc: '录音导入解析记录与主动触发事件源', meta: '', icon: 'mic' },
  { kind: 'workspace', label: 'Agent 工作区', desc: '浏览成员工作区文件树并预览文件', meta: '', icon: 'folder' },
]

function ToolOptionList({ options, onOpen, isAcademic, testId }: {
  options: ToolOption[]; onOpen: (opt: ToolOption) => void; isAcademic: boolean; testId?: string
}) {
  return (
    <div data-testid={testId} className="flex flex-col gap-2.5">
      {options.map(opt => (
        <button
          key={opt.kind}
          type="button"
          data-testid={opt.testId}
          onClick={() => onOpen(opt)}
          className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-[13px] border cursor-pointer text-left transition-colors ${isAcademic ? 'bg-[#271e17] border-parchment/[0.08] text-[#f1e7d7] hover:bg-[#2f241b]' : 'bg-[#f5f0e7] border-black/[0.06] text-[#2d261f] hover:bg-[#efe8dc]'}`}
        >
          <span className={`w-10 h-10 rounded-[11px] flex items-center justify-center shrink-0 ${isAcademic ? 'bg-[#e07c58]/[0.14] text-[#e07c58] border border-[#e07c58]/20' : 'bg-[#c96445]/[0.10] text-[#c96445] border border-[#c96445]/15'}`}><Svg name={opt.icon} size={18} /></span>
          <span className="min-w-0 flex-1 flex flex-col">
            <span className="text-[13.5px] font-medium leading-[1.4]">{opt.label}</span>
            <span className={`text-[11.5px] leading-[1.5] mt-1 ${isAcademic ? 'text-[#9c8c77]' : 'text-[#7a6d5e]'}`}>{opt.desc}</span>
          </span>
          {opt.meta && <span className={`text-[11.5px] shrink-0 ${isAcademic ? 'text-[#9c8c77]' : 'text-[#7a6d5e]'}`}>{opt.meta}</span>}
          <span className={`shrink-0 ${isAcademic ? 'text-parchment/45' : 'text-[#9a8f84]'}`}><Svg name="chevron" size={14} /></span>
        </button>
      ))}
    </div>
  )
}
const SOURCE_LABEL: Record<EchoLocalSearchSource, string> = { codex: 'Codex', claude: 'Claude', dsh: 'DSH', pi: 'Pi' }

function longestCommonSubstringLength(a: string, b: string): number {
  if (!a || !b) return 0
  let prev = new Uint16Array(b.length + 1)
  let best = 0
  for (let i = 1; i <= a.length; i++) {
    const cur = new Uint16Array(b.length + 1)
    for (let j = 1; j <= b.length; j++) {
      if (a.charCodeAt(i - 1) === b.charCodeAt(j - 1)) {
        cur[j] = prev[j - 1] + 1
        if (cur[j] > best) best = cur[j]
      }
    }
    prev = cur
  }
  return best
}

export function resolveEchoSearchHitIndex(
  messages: EchoLocalSearchPreviewMessage[],
  opts: { hitIndex?: number; snippet?: string; query?: string },
): number {
  if (opts.hitIndex !== undefined && opts.hitIndex >= 0 && opts.hitIndex < messages.length && messages[opts.hitIndex]) return opts.hitIndex
  const candidates: number[] = []
  messages.forEach((m, i) => { if (m.role !== 'tool') candidates.push(i) })
  if (!candidates.length) return -1
  const snip = String(opts.snippet || '').replace(/[…\s]/g, '').slice(0, 300)
  if (snip.length >= 4) {
    let best = -1, bestScore = 0
    for (const i of candidates) {
      const normText = messages[i].text.replace(/\s+/g, '')
      if (!normText) continue
      if (normText.includes(snip) || (snip.length <= 40 && snip.includes(normText) && normText.length >= 4)) return i
      const score = longestCommonSubstringLength(snip, normText)
      if (score > bestScore) { bestScore = score; best = i }
    }
    if (best >= 0 && bestScore >= Math.min(5, snip.length)) return best
  }
  const q = String(opts.query || '').trim().toLowerCase()
  if (q) {
    const fullIdx = candidates.find(i => messages[i].text.toLowerCase().includes(q))
    if (fullIdx !== undefined) return fullIdx
    const words = q.split(/\s+/).filter(w => w.length >= 2 && !w.startsWith('repo:') && !w.startsWith('path:'))
    for (const w of words) {
      const idx = candidates.find(i => messages[i].text.toLowerCase().includes(w))
      if (idx !== undefined) return idx
    }
  }
  return -1
}

export function buildEchoSearchQuote(
  messages: EchoLocalSearchPreviewMessage[],
  opts: { hitIndex?: number; snippet?: string; query?: string; title: string; sourceLabel: string },
): string {
  const idx = resolveEchoSearchHitIndex(messages, opts)
  const sourceSuffix = `（来源：本机 ${opts.sourceLabel} 历史会话《${opts.title}》，只读参考）`
  if (idx < 0) {
    const fallbackText = String(opts.snippet || '').replace(/\s+/g, ' ').trim() || String(opts.query || '').trim()
    return fallbackText ? `“${fallbackText}”\n\n${sourceSuffix}` : ''
  }
  const hitText = idx >= 0 ? messages[idx].text.slice(0, 800) : ''
  let prevText = ''
  for (let i = idx - 1; i >= 0; i--) {
    if (messages[i].role === 'tool') continue
    prevText = messages[i].text.trim()
    break
  }
  const contextPart = prevText && prevText !== hitText.trim() ? `\n\n（上文参考：${prevText.slice(0, 300)}）` : ''
  return `“${hitText}”${contextPart}\n\n${sourceSuffix}`
}

const SIDE_WIDTH_KEY = 'studyparlor.echo.sidePanelWidth'
const SIDE_WIDTH_DEFAULT = 380
const SIDE_PANEL_FONT_FAMILY = '"Source Han Sans SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif'
const EMPTY_QUOTED_REFS: string[] = []
export function clampEchoSidePanelWidth(w: number): number {
  if (!Number.isFinite(w)) return SIDE_WIDTH_DEFAULT
  return Math.min(880, Math.max(300, Math.round(w)))
}
function initSidePanelWidth(): number {
  try {
    const raw = localStorage.getItem(SIDE_WIDTH_KEY)
    if (raw !== null) return clampEchoSidePanelWidth(Number(raw))
  } catch { /* ignore storage errors */ }
  return SIDE_WIDTH_DEFAULT
}

export function collectTeamPlanItems(isRoom: boolean, target: string, threads: ReturnType<typeof useEchoTeamStore.getState>['privateThreads']): EchoPlanItem[] {
  const plans = isRoom
    ? Object.values(threads).map(t => t.plan).filter(Boolean)
    : [threads[target]?.plan].filter(Boolean)
  const out: EchoPlanItem[] = []
  const seen = new Set<string>()
  for (const p of plans) {
    for (const it of p!.items) {
      const key = `${it.id}:${it.text}`
      if (!seen.has(key)) { seen.add(key); out.push(it) }
    }
  }
  return out
}

function SideRow({ icon, title, meta, onOpen, actionLabel, onAction, testId, isAcademic }: {
  icon: string; title: string; meta?: string; onOpen: () => void; actionLabel?: string; onAction?: () => void; testId?: string; isAcademic: boolean
}) {
  return (
    <div className={`group relative flex items-center rounded-lg ${isAcademic ? 'text-parchment/85 hover:bg-white/[0.06]' : 'text-[#3f3932] hover:bg-black/[0.045]'}`}>
      <button
        type="button" role="button" data-testid={testId} onClick={onOpen}
        className="flex-1 min-w-0 flex items-center gap-2 min-h-[33px] px-2 py-1.5 bg-transparent border-none cursor-pointer text-left text-inherit"
      >
        <span className={`shrink-0 flex ${isAcademic ? 'text-parchment/70 group-hover:text-ember' : 'text-[#6f6a62] group-hover:text-ember'}`}><Svg name={icon} size={15} /></span>
        <span className="min-w-0 flex-1 truncate" style={{ fontSize: 'calc(12px * var(--echo-font-scale, 1))' }}>{title}</span>
        {meta && <span className={`shrink-0 max-w-[96px] truncate transition-opacity group-hover:opacity-0 group-focus-within:opacity-0 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`} style={{ fontSize: 'calc(11px * var(--echo-font-scale, 1))' }}>{meta}</span>}
      </button>
      <span
        className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-events-none group-hover:pointer-events-auto group-focus-within:pointer-events-auto pl-2 transition-opacity"
        style={{ background: isAcademic ? 'rgba(27,20,15,0.97)' : '#f4f0e8' }}
      >
        {actionLabel && onAction && (
          <button type="button" onClick={e => { e.stopPropagation(); onAction() }} className={`h-6 px-1.5 rounded-md border-none cursor-pointer text-[11px] ${isAcademic ? 'bg-transparent text-parchment/85 hover:text-ember' : 'bg-transparent text-[#5f5348]'}`}>{actionLabel}</button>
        )}
        <span className="w-5 h-6 flex items-center justify-center text-[#d97757]"><Svg name="chevron" size={12} /></span>
      </span>
    </div>
  )
}

export function EchoSidePanel() {
  const target = useEchoTeamStore(s => s.activeTarget)
  const agents = useEchoTeamStore(s => s.agents)
  const tabMap = useEchoTeamStore(s => s.sideTabsByTarget)
  const openTab = useEchoTeamStore(s => s.openSideTab)
  const newTab = useEchoTeamStore(s => s.openNewSideTab)
  const activateTab = useEchoTeamStore(s => s.activateSideTab)
  const closeTab = useEchoTeamStore(s => s.closeSideTab)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const currentAgent = target !== 'room' ? agents.find(a => a.id === target) : (agents.find(a => a.isMain) || agents[0])

  const tabSet = getTargetTabSet(tabMap, target)
  const activeTab = tabSet.tabs.find(t => t.key === tabSet.activeKey) || tabSet.tabs[0]
  const tabsRef = useRef<HTMLDivElement | null>(null)
  const tabsHeaderRef = useRef<HTMLDivElement | null>(null)
  const [panelWidth, setPanelWidth] = useState(initSidePanelWidth)
  const [overflowOpen, setOverflowOpen] = useState(false)
  const [tabsOverflow, setTabsOverflow] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const overflowRef = useRef<HTMLDivElement | null>(null)
  const overflowBtnRef = useRef<HTMLButtonElement | null>(null)
  const overflowMenuRef = useRef<HTMLDivElement | null>(null)
  const widthRef = useRef(panelWidth)
  const focusTimerRef = useRef<number | null>(null)

  const scheduleFocusFallback = (task: () => void) => {
    if (focusTimerRef.current != null) window.clearTimeout(focusTimerRef.current)
    focusTimerRef.current = window.setTimeout(() => {
      focusTimerRef.current = null
      const active = document.activeElement
      if (active === document.body || !active || !active.isConnected) task()
    }, 0)
  }

  useEffect(() => () => {
    if (focusTimerRef.current != null) window.clearTimeout(focusTimerRef.current)
  }, [])

  const updatePanelWidth = (w: number) => {
    const clamped = clampEchoSidePanelWidth(w)
    widthRef.current = clamped
    setPanelWidth(clamped)
  }
  const persistPanelWidth = () => {
    try { localStorage.setItem(SIDE_WIDTH_KEY, String(widthRef.current)) } catch { /* ignore */ }
  }
  const onHandlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const startX = e.clientX
    const startWidth = widthRef.current
    setIsDragging(true)
    const onMove = (ev: PointerEvent) => updatePanelWidth(startWidth + (startX - ev.clientX))
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      persistPanelWidth()
      setIsDragging(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  useEffect(() => {
    const root = tabsRef.current
    const el = root?.querySelector('[data-active-tab="1"]') as HTMLElement | null
    if (!root || !el) return
    const r = root.getBoundingClientRect(), er = el.getBoundingClientRect()
    if (er.left < r.left) root.scrollLeft -= (r.left - er.left) - 4
    else if (er.right > r.right) root.scrollLeft += (er.right - r.right) + 4
    el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [activeTab.key, tabSet.tabs.length, tabsOverflow, panelWidth])

  useEffect(() => {
    if (!overflowOpen) return
    const items = overflowMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]')
    items?.[0]?.focus()
  }, [overflowOpen])

  const onOverflowKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      if (!overflowOpen) return
      e.preventDefault()
      e.stopPropagation()
      setOverflowOpen(false)
      overflowBtnRef.current?.focus()
      return
    }
    if (e.key === 'Tab' && overflowOpen) {
      e.preventDefault()
      setOverflowOpen(false)
      const newTabBtn = overflowBtnRef.current?.parentElement?.parentElement?.querySelector<HTMLButtonElement>('[data-testid="echo-side-panel-new-tab"]') || null
      const target = e.shiftKey ? overflowBtnRef.current : (newTabBtn || overflowBtnRef.current)
      target?.focus()
      return
    }
    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && overflowOpen) {
      const activeEl = document.activeElement as HTMLElement | null
      const row = activeEl?.closest('[data-overflow-row="1"]') as HTMLElement | null
      if (row && overflowMenuRef.current?.contains(row)) {
        e.preventDefault()
        const itemBtn = row.querySelector<HTMLButtonElement>('[role="menuitem"]')
        const closeBtn = row.querySelector<HTMLButtonElement>('[data-overflow-close="1"]')
        if (e.key === 'ArrowRight') closeBtn?.focus()
        else itemBtn?.focus()
      }
      return
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    if (!overflowOpen) {
      setOverflowOpen(true)
      return
    }
    const items = Array.from(overflowMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') || [])
    if (!items.length) return
    const currentIdx = items.indexOf(document.activeElement as HTMLElement)
    const nextIdx = e.key === 'ArrowDown'
      ? (currentIdx < 0 ? 0 : (currentIdx + 1) % items.length)
      : (currentIdx < 0 ? items.length - 1 : (currentIdx - 1 + items.length) % items.length)
    items[nextIdx]?.focus()
  }

  useEffect(() => {
    if (!overflowOpen) return
    const onDown = (e: MouseEvent) => {
      if (overflowRef.current && !overflowRef.current.contains(e.target as Node)) setOverflowOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [overflowOpen])

  useEffect(() => {
    if (!tabsOverflow && overflowOpen) {
      const focusInside = Boolean(overflowMenuRef.current && overflowMenuRef.current.contains(document.activeElement))
      setOverflowOpen(false)
      if (focusInside) scheduleFocusFallback(() => focusStripTab(activeTab.key))
    }
  }, [tabsOverflow, overflowOpen, activeTab.key])

  function focusStripTab(key: string) {
    const header = tabsHeaderRef.current
    const btn = header
      ? Array.from(header.querySelectorAll<HTMLButtonElement>('button[data-testid]')).find(b => b.dataset.testid === `echo-side-tab-${key}`)
      : undefined
    if (btn) { btn.focus(); return }
    const fallback = header?.querySelector<HTMLButtonElement>('[data-testid="echo-side-panel-new-tab"]') || overflowBtnRef.current
    fallback?.focus()
  }

  useLayoutEffect(() => {
    const measure = () => {
      const el = tabsRef.current
      if (!el) return
      const nextOverflow = el.scrollWidth > el.clientWidth + 1
      const focusInside = !nextOverflow && Boolean(overflowMenuRef.current?.contains(document.activeElement))
      setTabsOverflow(nextOverflow)
      if (!nextOverflow) {
        setOverflowOpen(false)
        if (focusInside) {
          scheduleFocusFallback(() => {
            const st = useEchoTeamStore.getState()
            focusStripTab(getTargetTabSet(st.sideTabsByTarget, st.activeTarget).activeKey)
          })
        }
      }
    }
    measure()
    window.addEventListener('resize', measure)
    const el = tabsRef.current
    if (el && typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure)
      ro.observe(el)
      return () => { window.removeEventListener('resize', measure); ro.disconnect() }
    }
    return () => window.removeEventListener('resize', measure)
  }, [tabSet.tabs.length, panelWidth])

  const openArtifactSide = useCallback((agentId: string, name: string) => {
    openTab(target, { key: `artifact:${agentId}:${name}`, kind: 'artifact', title: name, refId: name, meta: { agentId } })
  }, [openTab, target])

  const openMemorySide = useCallback((agentId: string, name: string, isIndex = false) => {
    openTab(target, {
      key: `memory:${agentId}:${isIndex ? 'MEMORY.md' : name}`, kind: 'memory',
      title: isIndex ? 'MEMORY' : name.replace(/\.md$/, ''), refId: isIndex ? 'MEMORY.md' : name, meta: { agentId, isIndex },
    })
  }, [openTab, target])

  const openSpecial = useCallback((kind: EchoSideTabKind, title?: string, refId?: string, meta?: Record<string, unknown>) => {
    const key = kind === 'search-result'
        ? `search-result:${String(meta?.filePath || refId || Date.now())}`
        : `special:${kind}${refId ? `:${refId}` : ''}`
    openTab(target, { key, kind, title: title || SHORT_SPECIAL_TITLES[kind] || '标签页', refId, meta })
  }, [openTab, target])

  const openToolOption = (opt: { kind: EchoSideTabKind; label: string }) => {
    if (opt.kind === 'home') { activateTab(target, 'home'); return }
    openSpecial(opt.kind)
  }

  const newtabToolOptions: ToolOption[] = HOME_SPACE_TOOLS.map(o => ({ ...o, testId: `echo-side-newtab-tool-${o.kind}` }))

  const body = (() => {
    if (activeTab.kind === 'home') {
      return (
        <div className="flex-1 min-h-0 flex flex-col" data-testid="echo-side-home">
          <SessionTasksView target={target} isAcademic={isAcademic} openSpecial={openSpecial} />
        </div>
      )
    }
    if (activeTab.kind === 'newtab') {
      return (
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4" data-testid="echo-side-newtab-page">
          <ToolOptionList options={newtabToolOptions} onOpen={openToolOption} isAcademic={isAcademic} testId="echo-side-newtab-tool-list" />
        </div>
      )
    }
    return <SideTabContent tab={activeTab} target={target} currentAgent={currentAgent} isAcademic={isAcademic} openArtifact={openArtifactSide} openMemory={openMemorySide} openSpecial={openSpecial}  />
  })()

  const pinned = tabSet.tabs.filter(t => t.pinned)
  const normalTabs = tabSet.tabs.filter(t => !t.pinned)
  const panelBg = isAcademic ? '#1e1712' : '#fbf8f2'
  const hairlineColor = isAcademic ? 'rgba(232,213,183,0.10)' : 'rgba(42,31,26,0.10)'
  const renderTab = (tab: EchoSideTab) => {
    const active = tab.key === activeTab.key
    const label = tab.kind === 'home' ? '任务与事项' : tab.kind === 'workspace' ? '工作区' : tab.title
    return (
      <div
        key={tab.key} data-tab-key={tab.key} data-active-tab={active ? '1' : '0'}
        role="presentation"
        className={`group relative flex items-center h-[38px] rounded-t-[10px] border border-b-0 shrink-0 -mb-px z-[1] ${active ? (isAcademic ? 'text-[#f1e7d7]' : 'text-[#2d261f]') : (isAcademic ? 'text-[#a89882] hover:text-[#e8dcc8] hover:bg-white/[0.035]' : 'text-[#857768] hover:text-[#3d3329] hover:bg-black/[0.03]')}`}
        style={{
          flex: '0 0 auto',
          background: active ? panelBg : undefined,
          borderColor: active ? hairlineColor : 'transparent',
        }}
      >
        <button type="button" role="tab" aria-selected={active} data-testid={`echo-side-tab-${tab.key}`} title={label} onClick={() => activateTab(target, tab.key)} className={`h-full bg-transparent border-none cursor-pointer flex items-center gap-1 pl-2 ${tab.pinned ? 'pr-2' : 'pr-4'} text-left text-[12.5px] leading-none font-medium text-inherit shrink-0`}>
          <span className={`inline-flex shrink-0 ${active ? 'text-[#e07c58]' : 'opacity-85'}`}><Svg name={KIND_ICONS[tab.kind]} size={14} /></span><span className="truncate whitespace-nowrap">{label}</span>
        </button>
        {!tab.pinned && (
          <button
            type="button" aria-label={`关闭标签 ${tab.title}`}
            onClick={e => {
              e.stopPropagation()
              closeTab(target, tab.key)
              const nextActiveKey = getTargetTabSet(useEchoTeamStore.getState().sideTabsByTarget, target).activeKey
              focusStripTab(nextActiveKey)
              scheduleFocusFallback(() => focusStripTab(nextActiveKey))
            }}
            className={`absolute right-0 top-1/2 -translate-y-1/2 flex w-[18px] h-[18px] items-center justify-center rounded-md border-none bg-transparent cursor-pointer text-inherit hover:bg-black/10 ${active ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto focus-visible:opacity-100'}`}><Svg name="close" size={11} /></button>
        )}
      </div>
    )
  }

  return (
    <aside
      data-testid="echo-side-panel"
      className={`echo-side-panel-root shrink-0 relative flex font-sans rounded-xl ${isAcademic ? 'text-[#f1e7d7]' : 'text-[#2d261f]'}`}
      style={{ width: panelWidth, flexBasis: panelWidth, fontFamily: SIDE_PANEL_FONT_FAMILY, '--echo-font-scale': '1' } as CSSProperties}
    >
      <div
        data-testid="echo-side-panel-surface"
        className="flex-1 min-w-0 flex flex-col rounded-xl overflow-hidden"
        style={{
          background: panelBg,
          backdropFilter: isAcademic ? 'blur(20px)' : undefined,
          border: `1px solid ${hairlineColor}`,
          boxShadow: isAcademic ? '0 18px 44px rgba(0,0,0,0.38), 0 2px 6px rgba(0,0,0,0.25)' : '0 18px 40px rgba(64,45,25,0.12), 0 2px 6px rgba(64,45,25,0.06)',
        }}
      >
        <div
          ref={tabsHeaderRef}
          className={`flex items-end gap-[2px] pl-2 pr-2.5 shrink-0 relative ${isAcademic ? 'bg-black/[0.12]' : 'bg-[#2a1f1a]/[0.025]'}`}
          style={{ height: 48, paddingTop: 6, borderBottom: `1px solid ${isAcademic ? 'rgba(232,213,183,0.085)' : 'rgba(42,31,26,0.085)'}` }}
        >
          <div role="tablist" aria-label="固定标签" className="flex items-end gap-[2px] shrink-0">
            {pinned.map(renderTab)}
          </div>
          <div ref={tabsRef} role="tablist" aria-label="聊天标签" className="flex items-end gap-[2px] overflow-x-auto min-w-0 [&::-webkit-scrollbar]:hidden" style={{ flex: '0 1 auto', scrollbarWidth: 'none' }}>
            {normalTabs.map(renderTab)}
          </div>
          <button type="button" data-testid="echo-side-panel-new-tab" aria-label="新标签页" title="新标签页" onClick={() => newTab(target)} className={`app-no-drag ml-0 mb-1 w-[30px] h-[30px] rounded-lg flex items-center justify-center border-none cursor-pointer shrink-0 ${isAcademic ? 'bg-transparent text-[#cbbba4] hover:bg-white/[0.07] hover:text-[#f1e7d7]' : 'bg-transparent text-[#5d5145] hover:bg-black/[0.05] hover:text-[#2d261f]'}`}><Svg name="plus" size={16} /></button>
          <div className="flex-1 min-w-0 self-stretch" aria-hidden="true" />
          {tabsOverflow && normalTabs.length > 0 && (
            <div ref={overflowRef} className="relative shrink-0 mb-1 mr-[2px]" onKeyDown={onOverflowKeyDown}>
              <button
                ref={overflowBtnRef}
                type="button" data-testid="echo-side-tab-overflow" aria-label="全部标签列表" title="全部标签列表"
                aria-expanded={overflowOpen && tabsOverflow} onClick={() => setOverflowOpen(v => !v)}
                className={`w-7 h-7 min-w-7 shrink-0 flex items-center justify-center rounded-md border-none cursor-pointer text-xs ${isAcademic ? 'bg-transparent text-[#cbbba4] hover:bg-white/10' : 'bg-transparent text-[#5f5348] hover:bg-black/5'}`}
              ><span aria-hidden="true">▾</span></button>
              {overflowOpen && tabsOverflow && (
                <div
                  ref={overflowMenuRef}
                  role="menu" data-testid="echo-side-tab-overflow-menu"
                  className={`absolute right-0 top-9 z-50 w-64 max-h-64 overflow-y-auto rounded-xl border p-1 shadow-xl ${isAcademic ? 'bg-[#211811] border-parchment/15 text-parchment' : 'bg-white border-black/10 text-[#2d261f]'}`}
                >
                  {normalTabs.map(tab => (
                    <div key={tab.key} data-overflow-row="1" className={`flex items-center gap-0.5 rounded-lg pr-1 ${isAcademic ? 'hover:bg-white/10' : 'hover:bg-black/5'}`}>
                      <button
                        type="button" role="menuitem" data-testid={`echo-side-tab-overflow-item-${tab.key}`}
                        title={tab.title} onClick={() => {
                          activateTab(target, tab.key)
                          setOverflowOpen(false)
                          focusStripTab(tab.key)
                          scheduleFocusFallback(() => focusStripTab(tab.key))
                        }}
                        className={`flex-1 min-w-0 text-left px-2.5 py-1.5 rounded-lg text-xs bg-transparent border-none cursor-pointer truncate ${tab.key === activeTab.key ? 'font-semibold' : ''}`}
                      >{tab.title}</button>
                      <button
                        type="button" aria-label={`关闭标签 ${tab.title}`} title={`关闭标签 ${tab.title}`}
                        data-overflow-close="1" tabIndex={-1}
                        onClick={e => {
                          e.stopPropagation()
                          const rowEl = (e.currentTarget as HTMLElement).closest('[data-overflow-row]')
                          const allRows = Array.from(overflowMenuRef.current?.querySelectorAll('[data-overflow-row]') || [])
                          const rowIdx = Math.max(0, rowEl ? allRows.indexOf(rowEl) : -1)
                          closeTab(target, tab.key)
                          const activeBtn = tabsRef.current?.querySelector('[data-active-tab="1"] button') as HTMLButtonElement | null
                          if (overflowBtnRef.current) overflowBtnRef.current.focus()
                          else activeBtn?.focus()
                          window.setTimeout(() => {
                            const items = Array.from(overflowMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') || [])
                            if (items.length) items[Math.min(rowIdx, items.length - 1)]?.focus()
                          }, 0)
                          scheduleFocusFallback(() => {
                            const activeBtn = tabsRef.current?.querySelector('[data-active-tab="1"] button') as HTMLButtonElement | null
                            ;(overflowBtnRef.current || activeBtn)?.focus()
                          })
                        }}
                        className="w-6 h-6 shrink-0 flex items-center justify-center rounded bg-transparent border-none cursor-pointer text-inherit hover:bg-black/10"
                      >×</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <button
            type="button" data-testid="echo-side-panel-toggle" aria-label="收起侧栏" aria-expanded={true} title="收起侧栏"
            onClick={() => useEchoTeamStore.getState().setSidePanelOpen(false)}
            className={`app-no-drag mb-1 w-[30px] h-[30px] rounded-lg flex items-center justify-center border-none cursor-pointer shrink-0 ${isAcademic ? 'bg-transparent text-[#cbbba4] hover:bg-white/[0.07] hover:text-[#f1e7d7]' : 'bg-transparent text-[#5d5145] hover:bg-black/[0.05] hover:text-[#2d261f]'}`}
          ><Svg name="panel" size={17} /></button>
        </div>
        <div className="flex-1 min-h-0 flex flex-col">{body}</div>
      </div>
      <div
        data-testid="echo-side-resize-handle" role="separator" aria-orientation="vertical" aria-label="调整侧栏宽度" tabIndex={0}
        onPointerDown={onHandlePointerDown}
        onDoubleClick={() => { updatePanelWidth(SIDE_WIDTH_DEFAULT); persistPanelWidth() }}
        onKeyDown={e => {
          if (e.key === 'ArrowLeft') { e.preventDefault(); updatePanelWidth(widthRef.current + 24); persistPanelWidth() }
          else if (e.key === 'ArrowRight') { e.preventDefault(); updatePanelWidth(widthRef.current - 24); persistPanelWidth() }
        }}
        className="group/resize absolute -left-2.5 top-0 bottom-0 w-5 z-40 cursor-col-resize flex items-center justify-center focus:outline-none touch-none"
      >
        <span className={`absolute top-2 bottom-2 left-1/2 -translate-x-1/2 w-[2px] rounded-full transition-colors ${isDragging ? 'bg-[#e07c58]' : 'bg-transparent group-hover/resize:bg-[#e07c58] group-focus/resize:bg-[#e07c58]'}`} />
        <span className={`relative z-10 w-1 rounded-full transition-all ${isDragging ? 'h-14 bg-[#e07c58]' : (isAcademic ? 'h-8 bg-[#e8d5b7]/25 group-hover/resize:h-14 group-hover/resize:bg-[#e07c58]' : 'h-8 bg-[#2d261f]/20 group-hover/resize:h-14 group-hover/resize:bg-[#e07c58]')}`} />
      </div>
    </aside>
  )
}

type ContentProps = {
  tab: EchoSideTab
  target: string
  currentAgent?: EchoAgentProfile
  isAcademic: boolean
  openArtifact: (agentId: string, name: string) => void
  openMemory: (agentId: string, name: string, isIndex?: boolean) => void
  openSpecial: (kind: EchoSideTabKind, title?: string, refId?: string, meta?: Record<string, unknown>) => void
}

function SideTabContent(props: ContentProps) {
  const { tab } = props
  if (tab.kind === 'artifact' || tab.kind === 'memory') {
    const agentId = String(tab.meta?.agentId || props.currentAgent?.id || 'main-assistant')
    const isIndex = Boolean(tab.meta?.isIndex)
    const subdir = tab.kind === 'artifact' ? 'artifacts' : (isIndex ? 'root' : 'memory')
    const name = tab.kind === 'memory' && isIndex ? 'MEMORY.md' : (tab.refId || tab.title)
    return <ReadSpaceFileView key={`${subdir}:${agentId}:${name}`} agentId={agentId} subdir={subdir} name={name} label={tab.kind === 'artifact' ? '产物' : '记忆'} isAcademic={props.isAcademic} />
  }
  if (tab.kind === 'material') return <MaterialDetailView tab={tab} isAcademic={props.isAcademic} openSpecial={props.openSpecial} />
  if (tab.kind === 'work') return <WorkView tab={tab} target={props.target} isAcademic={props.isAcademic} openArtifact={props.openArtifact} />
  if (tab.kind === 'plan') return <PlanView target={props.target} isRoom={props.target === 'room'} isAcademic={props.isAcademic} />
  if (tab.kind === 'workspace') return <WorkspaceFilesToolView key={props.target} target={props.target} currentAgent={props.currentAgent} isAcademic={props.isAcademic} initialAgentId={typeof tab.meta?.agentId === 'string' ? tab.meta.agentId : undefined} />
  if (tab.kind === 'events') return <RecordingsEventsView isAcademic={props.isAcademic} openSpecial={props.openSpecial} />
  if (tab.kind === 'browser') return (
    <div data-testid="echo-side-browser-tab" className="flex-1 min-h-0 flex flex-col overflow-hidden">
      <BrowserPanel theme={props.isAcademic ? 'academic' : 'newspaper'} />
    </div>
  )
  if (tab.kind === 'search') return <SideLocalSearchView isAcademic={props.isAcademic} openResult={(it, query) => props.openSpecial('search-result', it.title.slice(0, 12), it.key, { filePath: it.filePath, source: it.source, title: it.title, snippet: it.snippet, query })} />
  if (tab.kind === 'search-result') return <SearchResultPreviewView tab={tab} isAcademic={props.isAcademic} />
  return null
}

function PageHead({ badge, title, isAcademic, right }: { badge: string; title?: string; isAcademic: boolean; right?: ReactNode }) {
  return (
    <div className="px-3.5 pt-1.5 pb-2.5 flex items-center justify-between gap-2 shrink-0">
      <span className={`text-xs font-medium shrink-0 ${isAcademic ? 'text-[#e8a68c]' : 'text-[#9c3f1e]'}`}>{badge}</span>
      {title && <span className={`text-xs truncate flex-1 text-center ${isAcademic ? 'text-parchment/80' : 'text-[#5f5348]'}`}>{title}</span>}
      {right}
    </div>
  )
}

function ReadSpaceFileView({ agentId, subdir, name, label, isAcademic }: { agentId: string; subdir: 'artifacts' | 'memory' | 'root'; name: string; label: string; isAcademic: boolean }) {
  const [state, setState] = useState<{ loading: boolean; content: string; error: string | null }>({ loading: true, content: '', error: null })
  const load = useCallback(async () => {
    if (typeof ipc.echoTeamReadFile !== 'function') { setState({ loading: false, content: '', error: null }); return }
    setState(s => ({ ...s, loading: true, error: null }))
    try {
      const r = await ipc.echoTeamReadFile({ agentId, subdir, name })
      setState({ loading: false, content: r?.content ?? '', error: null })
    } catch (e) { setState({ loading: false, content: '', error: (e as Error)?.message || '读取失败' }) }
  }, [agentId, subdir, name])
  useEffect(() => { void load() }, [load])
  const openDirSubdir = subdir === 'root' ? 'memory' : subdir
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <PageHead badge={label} isAcademic={isAcademic} right={<button type="button" title="在文件夹中打开" aria-label="在文件夹中打开" onClick={() => void ipc.echoTeamOpenDir?.({ agentId, subdir: openDirSubdir })} className={`w-7 h-7 rounded-lg flex items-center justify-center border-none cursor-pointer ${isAcademic ? 'bg-transparent text-parchment/75 hover:bg-white/10' : 'bg-transparent text-[#5f5348] hover:bg-black/[0.06]'}`}><Svg name="external" size={15} /></button>} />
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pb-6" data-testid="echo-side-file-content">
        <div className={`text-[11px] font-mono break-all mb-3 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>{subdir === 'root' ? `agents/${agentId}/MEMORY.md` : `agents/${agentId}/${subdir}/${name}`}</div>
        {state.loading && <div className={`text-xs ${isAcademic ? 'text-parchment/75' : 'text-[#6f6a62]'}`}>读取中…</div>}
        {state.error && <div className="text-xs text-[#d97757]">{state.error}</div>}
        {!state.loading && !state.error && (state.content
          ? <div className={`text-[13px] leading-relaxed ${isAcademic ? 'echo-side-markdown-dark' : 'text-[#2d261f]'}`} style={{ fontSize: 'calc(13px * var(--echo-font-scale, 1))' }}><EchoMarkdown content={state.content} /></div>
          : <div className={`text-xs ${isAcademic ? 'text-parchment/75' : 'text-[#6f6a62]'}`}>文件为空</div>)}
      </div>
    </div>
  )
}

const MATERIAL_STATUS_LABEL: Record<MaterialStatus, string> = {
  queued: '排队中', transcoding: '转码中', transcribing: '转写中', summarizing: '总结中',
  ready: '已完成', failed: '失败', canceled: '已取消',
}

const MATERIAL_ACTIVE_STATUSES: MaterialStatus[] = ['queued', 'transcoding', 'transcribing', 'summarizing']
const AGENT_EVENT_STATUS_LABEL: Record<NonNullable<import('@shared/echo').RecordingMaterial['agentEventStatus']>, string> = {
  queued: '主助理处理排队中',
  running: '主助理正在分析',
  done: '主助理已完成研判',
  error: '主助理研判投递/执行失败',
}

function formatAudioClock(sec?: number): string {
  const n = Math.max(0, Math.floor(sec || 0))
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`
}

function MaterialDetailView({ tab, isAcademic, openSpecial }: {
  tab: EchoSideTab
  isAcademic: boolean
  openSpecial: (kind: EchoSideTabKind, title?: string, refId?: string, meta?: Record<string, unknown>) => void
}) {
  const [tr, setTr] = useState<TranscriptData | null>(null)
  const materials = useEchoStore(s => s.materials)
  const activeTarget = useEchoTeamStore(s => s.activeTarget)
  const agents = useEchoTeamStore(s => s.agents)
  const m = materials.find(x => x.id === tab.refId)
  const targetLabel = !activeTarget || activeTarget === 'room' ? '主群聊' : (agents.find(a => a.id === activeTarget)?.name ?? activeTarget)
  const mountable = Boolean(m && m.status === 'ready' && tab.refId)
  const [retryAsr, setRetryAsr] = useState<'' | 'dashscope' | 'local'>('')
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [actionMsg, setActionMsg] = useState<{ text: string; error?: boolean } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    let alive = true
    if (tab.refId && typeof ipc.echoGetTranscript === 'function') void ipc.echoGetTranscript(tab.refId).then(r => { if (alive) setTr(r) }).catch(() => {})
    return () => { alive = false }
  }, [tab.refId])

  const isActive = Boolean(m && MATERIAL_ACTIVE_STATUSES.includes(m.status))
  const channelLabel = !m ? '' : (m.sourceType === 'text' || m.provider === 'text' ? '文字导入' : m.asrProvider === 'local' ? '本地离线' : '阿里云百炼')
  const insightsLabel = !m ? '' : m.audioInsightsStatus === 'pending'
    ? '听感报告：后台生成中'
    : m.audioInsightsStatus === 'ready'
      ? '听感报告：已就绪'
      : m.audioInsightsStatus === 'failed'
        ? `听感报告：生成失败${m.audioInsightsError ? `（${m.audioInsightsError.slice(0, 60)}）` : ''}`
        : '听感报告：未生成'
  const agentLabel = !m ? '' : m.agentEventStatus
    ? AGENT_EVENT_STATUS_LABEL[m.agentEventStatus]
    : m.status === 'ready' ? '尚未推送主助理' : '主助理事件：转写就绪后触发'

  const runAction = async (key: string, fn: () => Promise<void>) => {
    if (busyKey) return
    setBusyKey(key)
    try { await fn() }
    catch (e) { setActionMsg({ text: (e as Error)?.message || '操作失败，请稍后重试', error: true }) }
    finally { setBusyKey(null) }
  }

  const secondaryBtn = `px-2.5 py-1.5 rounded-lg text-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${isAcademic ? 'bg-white/[0.08] text-parchment/90 hover:bg-white/[0.14]' : 'bg-[#efeae2] text-[#3f3932] hover:bg-[#e7e0d5]'}`
  const selectCls = `text-xs rounded-lg px-1.5 py-1.5 ${isAcademic ? 'bg-[#2b2018] text-parchment border border-parchment/20' : 'bg-white text-[#3f3932] border border-black/15'}`

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pb-6" data-testid="echo-side-material-detail">
      <PageHead badge="录音素材" isAcademic={isAcademic} />
      <h3 className={`text-sm font-semibold mt-1 mb-3 break-words ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>{m?.title || tab.title}</h3>

      {m && (
        <div
          data-testid="echo-material-status-card"
          className={`rounded-xl px-3 py-2.5 mb-3 space-y-1 text-[11px] leading-relaxed ${isAcademic ? 'bg-white/[0.05] text-parchment/85' : 'bg-white text-[#4a4238] border border-black/10'}`}
        >
          <div>
            <span>解析状态：{MATERIAL_STATUS_LABEL[m.status] || m.status}</span>
            <span> · 通道：{channelLabel}</span>
            {m.model && channelLabel !== '文字导入' ? <span>（{m.model}）</span> : null}
            <span> · 时长：{formatAudioClock(m.durationSec)}</span>
          </div>
          <div>{insightsLabel}</div>
          <div>{agentLabel}</div>
          {m.status === 'failed' && (
            <div className={`mt-2 rounded-lg px-2.5 py-2 text-xs ${isAcademic ? 'bg-[#e07c58]/15 text-[#ffb4a2] border border-[#e07c58]/35' : 'bg-[#fdf0ec] text-[#a53d24] border border-[#e5b4a4]'}`}>
              <div className="break-words">{m.errorMessage || m.progressText || '解析失败'}</div>
              {m.errorDetail && (
                <details className="mt-1">
                  <summary className="cursor-pointer select-none text-[11px] opacity-90">查看错误详情</summary>
                  <div className="mt-1 whitespace-pre-wrap break-words text-[11px] opacity-85">{m.errorDetail}</div>
                </details>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {m && (
          <>
            <button
              type="button" data-testid="echo-material-retry-btn"
              disabled={isActive || busyKey !== null}
              onClick={() => { void runAction('retry', async () => {
                await useEchoStore.getState().retryMaterial(m.id, retryAsr || undefined)
                setActionMsg({ text: '已重新加入转写队列' })
              }) }}
              className={m.status === 'ready' ? secondaryBtn : 'px-3 py-1.5 rounded-lg border-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed bg-[#a84627] text-white text-xs'}
            >重试解析</button>
            <select aria-label="重试通道" data-testid="echo-material-retry-asr" value={retryAsr} onChange={e => setRetryAsr(e.target.value as '' | 'dashscope' | 'local')} className={selectCls}>
              <option value="">默认通道</option>
              <option value="dashscope">阿里云百炼</option>
              <option value="local">本地离线</option>
            </select>
          </>
        )}
        {m && isActive && (
          <button
            type="button" data-testid="echo-material-cancel-btn"
            disabled={busyKey !== null}
            onClick={() => { void runAction('cancel', async () => {
              await useEchoStore.getState().cancelMaterial(m.id)
              setActionMsg({ text: '已取消该任务' })
            }) }}
            className={secondaryBtn}
          >取消任务</button>
        )}
        {m?.status === 'ready' && (
          <button
            type="button" data-testid="echo-material-notify-agent-btn"
            disabled={busyKey !== null}
            onClick={() => { void runAction('notify', async () => {
              const r = await ipc.echoTeamRetryMaterialEvent(m.id)
              if (r?.ok) {
                setActionMsg({ text: '已交给主助理，请到主群聊查看研判进展' })
                try { await useEchoStore.getState().refreshMaterials() } catch { /* ignore */ }
              } else {
                setActionMsg({ text: r?.error || '让主助理分析失败，请稍后重试', error: true })
              }
            }) }}
            className={secondaryBtn}
          >{busyKey === 'notify' ? '正在交给主助理…' : '让主助理分析这段录音'}</button>
        )}
        <button
          type="button" disabled={!mountable}
          title={mountable ? `挂载到：${targetLabel}` : '素材不存在或尚未转写完成'}
          onClick={() => {
            if (mountable && tab.refId) {
              useEchoStore.getState().mountMaterial?.(tab.refId)
              setActionMsg({ text: '已挂载到主对话输入框上方，发送消息时主助理即可读取' })
            }
          }}
          className={mountable ? 'px-3 py-1.5 rounded-lg border-none cursor-pointer bg-[#a84627] text-white text-xs hover:brightness-105' : secondaryBtn + ' opacity-50 cursor-not-allowed'}
        >挂载到当前对话</button>
        {m && (
          confirmDelete ? (
            <span className={`inline-flex items-center gap-1.5 text-xs ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>
              <span>确认删除？</span>
              <button
                type="button" data-testid="echo-material-delete-confirm"
                disabled={busyKey !== null}
                onClick={() => { void runAction('delete', async () => {
                  const st = useEchoStore.getState()
                  const r = st.deleteMaterial
                    ? await st.deleteMaterial(m.id)
                    : await ipc.echoDeleteMaterial(m.id)
                  if (!r || r.ok === false) {
                    setConfirmDelete(false)
                    setActionMsg({ text: r?.error || '删除失败，请稍后重试', error: true })
                    return
                  }
                  try { await useEchoStore.getState().refreshMaterials() } catch { /* ignore */ }
                  setConfirmDelete(false)
                  openSpecial('events', '录音与事件')
                }) }}
                className="px-2.5 py-1.5 rounded-lg border-none cursor-pointer bg-[#b04a3a] text-white text-xs disabled:opacity-50"
              >确认删除</button>
              <button type="button" data-testid="echo-material-delete-cancel" onClick={() => setConfirmDelete(false)} className={secondaryBtn}>取消</button>
            </span>
          ) : (
            <button type="button" data-testid="echo-material-delete-btn" onClick={() => { setConfirmDelete(true); setActionMsg(null) }} className={secondaryBtn}>删除记录</button>
          )
        )}
      </div>
      {actionMsg && (
        <div
          data-testid="echo-material-action-msg" role="status"
          className={`mt-2 text-[11px] leading-relaxed ${actionMsg.error ? (isAcademic ? 'text-[#ff9d8a]' : 'text-[#b04a3a]') : (isAcademic ? 'text-[#9ed1b1]' : 'text-[#4d7f62]')}`}
        >{actionMsg.text}</div>
      )}

      {tab.refId && <MaterialTopicSection materialId={tab.refId} isAcademic={isAcademic} />}

      {tr && <div className={`mt-4 text-[11px] ${isAcademic ? 'text-parchment/75' : 'text-[#6f6a62]'}`}>共 {(tr.segments || []).length} 句</div>}
      <div className="mt-4 space-y-2">
        {(tr?.segments || []).map(seg => (
          <div key={seg.index} className={`leading-relaxed p-2 rounded-lg ${isAcademic ? 'bg-white/[0.04] text-parchment/90' : 'bg-white text-[#3f3932]'}`} style={{ fontSize: 'calc(12px * var(--echo-font-scale, 1))' }}>
            <span className={`text-[11px] mr-2 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>{Math.floor(seg.startSec / 60)}:{String(Math.floor(seg.startSec % 60)).padStart(2, '0')}</span>{seg.text}
          </div>
        ))}
        {!tr && <div className={`text-xs ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>逐字稿读取中或尚未生成</div>}
      </div>
    </div>
  )
}

function WorkView({ tab, target, isAcademic, openArtifact }: { tab: EchoSideTab; target: string; isAcademic: boolean; openArtifact: (agentId: string, name: string) => void }) {
  const roomItems = useEchoTeamStore(s => s.roomItems)
  const agents = useEchoTeamStore(s => s.agents)
  const item = tab.refId ? roomItems.find(i => i.id === tab.refId) : undefined
  if (!item) {
    const list = roomItems.filter(i => i.kind === 'delegation' || i.kind === 'agent').slice().reverse()
    return (
      <div className="flex-1 min-h-0 overflow-y-auto px-2.5 pb-6" data-testid="echo-private-work-tab">
        <PageHead badge="工作记录" isAcademic={isAcademic} />
        {list.slice(0, 30).map(w => <SideRow key={w.id} icon="clock" title={w.task || w.text || ''} meta={w.authorName} onOpen={() => useEchoTeamStore.getState().openSideTab(target, { key: `work:${w.id}`, kind: 'work', title: (w.task || w.text || '').trim() || '协作记录', refId: w.id })} isAcademic={isAcademic} />)}
      </div>
    )
  }
  const agentId = item.targetAgentId || item.authorId || currentAgentId(agents)
  const names = agents.map(a => a.name)
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pb-6" data-testid="echo-private-work-tab">
      <PageHead badge="协作与工作记录" isAcademic={isAcademic} />
      <h3 className={`font-serif text-[15px] font-semibold mt-1 mb-2 ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>{item.task || item.text || '协作任务'}</h3>
      <div className={`text-[11px] mb-3 ${isAcademic ? 'text-parchment/75' : 'text-[#5f5348]'}`}>{item.status === 'running' ? '● 正在处理' : item.status === 'error' ? '出错' : '✓ 已完成'} · {item.targetAgentName || item.authorName}</div>
      {item.childTurn && <div className="mb-3"><ToolTraceSummary turn={item.childTurn} dark={isAcademic} /></div>}
      {(item.text || item.errorMessage) && (
        <div className={`rounded-xl p-3 mb-3 ${isAcademic ? 'bg-white/[0.05]' : 'bg-white'}`}>
          <div className={`text-[11px] mb-1.5 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>结果摘要</div>
          <div data-testid="echo-delegation-answer" className={`text-xs leading-relaxed ${isAcademic ? 'text-parchment/90' : 'text-[#2d261f]'}`}>
            {item.text ? <MentionMarkdown text={item.text} names={names} dark={isAcademic} /> : item.errorMessage}
          </div>
        </div>
      )}
      {item.artifactNames && item.artifactNames.length > 0 && (
        <div className="space-y-1">
          {item.artifactNames.map(n => <SideRow key={n} icon="file" title={n} meta="产物" onOpen={() => openArtifact(agentId, n)} isAcademic={isAcademic} />)}
        </div>
      )}
    </div>
  )
}
function currentAgentId(agents: EchoAgentProfile[]) { return agents.find(a => a.isMain)?.id || agents[0]?.id || 'main-assistant' }

function PlanView({ target, isRoom, isAcademic }: { target: string; isRoom: boolean; isAcademic: boolean }) {
  const threads = useEchoTeamStore(s => s.privateThreads)
  const items = collectTeamPlanItems(isRoom, target, threads)
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pb-6" data-testid="echo-side-plan-tab">
      <PageHead badge="任务清单" isAcademic={isAcademic} />
      {items.length === 0 && <div className={`text-xs py-6 text-center ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>当前还没有任务清单</div>}
      {items.map(it => (
        <div key={it.id} className={`flex items-start gap-2 p-2.5 rounded-xl mb-1.5 text-xs ${isAcademic ? 'bg-white/[0.05] text-parchment/85' : 'bg-white text-[#2d261f]'}`}>
          <span className={it.status === 'completed' ? (isAcademic ? 'text-[#8ec29c]' : 'text-[#2f6a44]') : it.status === 'in_progress' ? 'text-[#e07c58]' : (isAcademic ? 'text-parchment/60' : 'text-[#6f6a62]')}>{it.status === 'completed' ? '✓' : it.status === 'in_progress' ? '●' : '○'}</span>
          <span className="leading-relaxed">{it.text}</span>
        </div>
      ))}
    </div>
  )
}

export type SessionTaskItem = { id: string; text: string; status: EchoPlanItem['status']; agentId: string; agentName: string; avatarId: string }

export function collectSessionTasks(
  threads: Record<string, EchoTeamThreadView>,
  roomItems: TeamRoomItem[],
  targetKey: string,
  agents: EchoAgentProfile[] = useEchoTeamStore.getState().agents,
): SessionTaskItem[] {
  const delegations: SessionTaskItem[] = []
  if (targetKey === 'room') {
    const items = roomItems
      .filter(i => i.kind === 'delegation')
      .slice()
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    for (const i of items) {
      const owner = agents.find(a => a.id === i.targetAgentId)
        || (i.targetAgentName ? agents.find(a => a.name === i.targetAgentName) : undefined)
        || agents.find(a => a.id === 'main-assistant')
      delegations.push({
        id: `dlg-${i.id}`,
        text: i.task || i.text || '委派事项',
        status: i.status === 'done' ? 'completed' : 'in_progress',
        agentId: owner?.id || i.targetAgentId || 'main-assistant',
        agentName: i.targetAgentName || owner?.name || '主助理',
        avatarId: owner?.avatarId || 'dengdeng',
      })
    }
  }
  const matched = Object.values(threads)
    .filter(t => targetKey === 'room' ? t.scope === 'room' : (t.scope === 'private' && t.agentId === targetKey))
    .sort((a, b) => (Date.parse(b.updatedAt) || b.plan?.updatedAt || 0) - (Date.parse(a.updatedAt) || a.plan?.updatedAt || 0))
  const out: SessionTaskItem[] = []
  const seen = new Set<string>()
  for (const t of matched) {
    const owner = agents.find(a => a.id === t.agentId)
    for (const it of t.plan?.items || []) {
      const key = `${it.id}:${it.status}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({
        id: it.id, text: it.text, status: it.status, agentId: t.agentId,
        agentName: owner?.name || '主助理', avatarId: owner?.avatarId || 'dengdeng',
      })
    }
  }
  return [...delegations, ...out]
}

function TaskStatusGlyph({ status, isAcademic }: { status: EchoPlanItem['status']; isAcademic: boolean }) {
  const sage = isAcademic ? '#8ec29c' : '#3f7d54'
  const accent = isAcademic ? '#e07c58' : '#c96445'
  const muted = isAcademic ? '#9c8c77' : '#857768'
  if (status === 'completed') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={sage} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" /><path d="m8.5 12 2.5 2.5 4.5-5" />
      </svg>
    )
  }
  if (status === 'in_progress') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" fill="none" stroke={accent} strokeWidth="1.8" opacity="0.38" />
        <path d="M12 3.5a8.5 8.5 0 0 1 8.5 8.5" fill="none" stroke={accent} strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="12" cy="12" r="3" fill={accent} />
      </svg>
    )
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" stroke={muted} strokeWidth="1.6" />
    </svg>
  )
}

function SessionTasksView({ target, isAcademic, openSpecial }: {
  target: string
  isAcademic: boolean
  openSpecial: (kind: EchoSideTabKind) => void
}) {
  const threads = useEchoTeamStore(s => s.privateThreads)
  const roomItems = useEchoTeamStore(s => s.roomItems)
  const agents = useEchoTeamStore(s => s.agents)
  const tasks = useMemo(() => collectSessionTasks(threads, roomItems, target, agents), [threads, roomItems, target, agents])
  const sessionName = target === 'room' ? '主群聊' : (agents.find(a => a.id === target)?.name || target)
  const doneCount = tasks.filter(t => t.status === 'completed').length
  const ownerCount = new Set(tasks.map(t => t.agentId)).size
  const empty = tasks.length === 0
  const trackBg = isAcademic ? 'bg-[#fff5e6]/[0.05]' : 'bg-[#2a1f1a]/[0.045]'
  const subText = isAcademic ? 'text-[#9c8c77]' : 'text-[#857768]'
  const ghostBtn = `inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-[12px] font-normal cursor-pointer transition-colors ${isAcademic ? 'bg-[#fff5e6]/[0.05] border-parchment/[0.10] text-[#cbbba4] hover:bg-white/[0.08] hover:text-[#f1e7d7]' : 'bg-[#2a1f1a]/[0.04] border-black/[0.10] text-[#5d5145] hover:bg-black/[0.07] hover:text-[#2d261f]'}`
  return (
    <div className="flex-1 min-h-0 flex flex-col" data-testid="echo-side-session-tasks">
      <div className="h-[54px] shrink-0 flex items-center justify-between px-[18px] gap-2.5">
        <div className="min-w-0 flex items-center gap-2">
          <span className={`text-[15px] font-semibold shrink-0 ${isAcademic ? 'text-[#f1e7d7]' : 'text-[#2d261f]'}`}>任务与事项</span>
          <span className={`text-[11.5px] px-2 py-0.5 rounded-md whitespace-nowrap truncate ${trackBg} ${subText}`}>{sessionName}</span>
        </div>
        <span className={`inline-flex items-center gap-[7px] text-[12px] shrink-0 px-2.5 py-1 rounded-full font-normal tabular-nums ${trackBg} ${isAcademic ? 'text-[#cbbba4]' : 'text-[#5d5145]'}`} data-testid="echo-side-task-count">
          {tasks.length > 0 && (
            <span className={`w-8 h-1 rounded-sm overflow-hidden block ${isAcademic ? 'bg-[#e8d5b7]/15' : 'bg-black/10'}`} aria-hidden="true">
              <span className="block h-full rounded-sm bg-[#8ec29c]" style={{ width: `${Math.round((doneCount / tasks.length) * 100)}%` }} />
            </span>
          )}
          <span>{doneCount}/{tasks.length}</span>
        </span>
      </div>
      {empty ? (
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center px-6 pb-12 text-center">
          <div
            className={`w-[88px] h-[88px] rounded-[26px] mb-5 flex items-center justify-center border ${isAcademic ? 'border-[#e07c58]/15' : 'border-[#c96445]/15'}`}
            style={{ background: isAcademic ? 'radial-gradient(circle at 50% 38%, rgba(224,124,88,0.15), rgba(224,124,88,0.03) 70%)' : 'radial-gradient(circle at 50% 38%, rgba(201,100,69,0.12), rgba(201,100,69,0.03) 70%)', color: isAcademic ? '#cbbba4' : '#7a6d5e' }}
            aria-hidden="true"
          >
            <svg width="46" height="46" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="10" y="9" width="28" height="32" rx="6" fill={isAcademic ? 'rgba(224,124,88,0.06)' : 'rgba(201,100,69,0.05)'} />
              <rect x="18" y="5.5" width="12" height="6" rx="2.5" fill={isAcademic ? '#2a2018' : '#fbf8f2'} stroke="currentColor" />
              <path d="m17 24 3.5 3.5 6.5-6.5" stroke={isAcademic ? '#e07c58' : '#c96445'} strokeWidth="2" />
              <path d="M17 34h14" strokeOpacity="0.55" />
              <path d="M36 12l.9 2.4 2.4.9-2.4.9L36 18.6l-.9-2.4-2.4-.9 2.4-.9z" stroke={isAcademic ? '#e07c58' : '#c96445'} strokeWidth="1.2" />
            </svg>
          </div>
          <div className={`text-[14.5px] font-medium leading-normal mb-2 ${isAcademic ? 'text-[#f1e7d7]' : 'text-[#2d261f]'}`}>当前会话暂无任务与事项</div>
          <div className={`text-[12.5px] leading-[1.7] font-normal max-w-[264px] ${subText}`}>在对话中让成员拆解计划或委派任务后，会自动汇总到这里。</div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 mt-6">
            <button type="button" data-testid="echo-side-empty-open-events" onClick={() => openSpecial('events')} className={ghostBtn}><Svg name="mic" size={14} />录音与事件</button>
            <button type="button" data-testid="echo-side-empty-open-workspace" onClick={() => openSpecial('workspace')} className={ghostBtn}><Svg name="folder" size={14} />工作区</button>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto px-2 pt-1 pb-3">
          {tasks.map(task => {
            const isDone = task.status === 'completed'
            const isDelegation = task.id.startsWith('dlg-')
            return (
              <div key={`${task.agentId}-${task.id}-${task.status}`} data-testid={`echo-side-task-item-${task.id}`} className={`flex items-start gap-[11px] px-3 py-2.5 mb-0.5 rounded-[11px] ${isAcademic ? 'hover:bg-white/[0.05]' : 'hover:bg-black/[0.035]'}`}>
                <span className="mt-[1px] shrink-0 w-[18px] h-[18px] inline-flex items-center justify-center">
                  <TaskStatusGlyph status={task.status} isAcademic={isAcademic} />
                  <span className="sr-only">{isDone ? '已完成' : task.status === 'in_progress' ? '进行中' : '待处理'}</span>
                </span>
                <div className="flex-1 min-w-0">
                  <div data-task-title="1" style={{ fontSize: '13.5px', lineHeight: 1.5, fontWeight: isDone ? 400 : 450 }} className={isDone ? subText : (isAcademic ? 'text-[#f1e7d7]' : 'text-[#2d261f]')}>{task.text}</div>
                  <div className={`mt-1.5 flex items-center gap-1.5 text-[11.5px] ${subText}`}>
                    <span data-testid={`echo-side-task-owner-${task.id}`} title={task.agentName} className="inline-flex items-center gap-1.5 min-w-0">
                      <EchoAvatar id={task.avatarId} size={18} animated={false} />
                      <span className="truncate">{task.agentName}</span>
                    </span>
                    <span className="opacity-45 shrink-0" aria-hidden="true">·</span>
                    <span className={`shrink-0 px-1.5 py-0.5 rounded text-[10.5px] leading-tight ${isDelegation ? (isAcademic ? 'bg-[#e07c58]/[0.14] text-[#e07c58]' : 'bg-[#c96445]/[0.11] text-[#b14e2f]') : trackBg}`}>{isDelegation ? '委派' : '计划'}</span>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
      <div className={`shrink-0 px-[18px] py-2.5 border-t flex items-center justify-between text-[11.5px] ${isAcademic ? 'border-parchment/[0.08] text-[#9c8c77]' : 'border-black/[0.08] text-[#857768]'}`}>
        <span>{empty ? '统计范围：当前会话' : `${sessionName} · 会话任务`}</span>
        {!empty && <span>{ownerCount} 位成员参与</span>}
      </div>
    </div>
  )
}

function RecordingsEventsView({ isAcademic, openSpecial }: {
  isAcademic: boolean
  openSpecial: (kind: EchoSideTabKind, title?: string, refId?: string, meta?: Record<string, unknown>) => void
}) {
  const materials = useEchoStore(s => s.materials)
  const settings = useEchoStore(s => s.settings)
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set())
  const sorted = materials.slice().sort((a, b) => (Date.parse(b.createdAt) || Number(b.createdAt) || 0) - (Date.parse(a.createdAt) || Number(a.createdAt) || 0))
  const mutedText = isAcademic ? 'text-parchment/65' : 'text-[#6f6a62]'
  const briefingChecked = settings?.briefingDailyTriggerEnabled !== false
  const recordingChecked = settings?.recordingEventTriggerEnabled !== false

  const saveTrigger = async (patch: Partial<EchoSettings>) => {
    if (typeof ipc.echoSettingsSave !== 'function') return
    const next = await ipc.echoSettingsSave(patch)
    useEchoStore.setState({ settings: next })
  }
  const renderSwitch = (checked: boolean, testId: string, label: string, onToggle: () => void) => (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label} data-testid={testId} onClick={onToggle}
      className={`w-9 h-[21px] rounded-full relative transition-colors border-none cursor-pointer shrink-0 p-0 ${checked ? (isAcademic ? 'bg-[#7fb38e]' : 'bg-[#5c9a70]') : (isAcademic ? 'bg-[#e8d5b7]/[0.18]' : 'bg-black/15')}`}
    >
      <span className={`absolute top-[2.5px] left-[2.5px] w-4 h-4 rounded-full bg-[#f7f1e6] shadow-[0_1px_3px_rgba(0,0,0,0.3)] transition-transform ${checked ? 'translate-x-[15px]' : 'translate-x-0'}`} />
    </button>
  )
  const formatDuration = (sec?: number) => {
    const n = Math.max(0, Math.floor(sec || 0))
    return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`
  }
  const pillTone = (status: MaterialStatus) => {
    if (MATERIAL_ACTIVE_STATUSES.includes(status)) return isAcademic ? 'text-[#e07c58] bg-[#e07c58]/[0.14]' : 'text-[#b14e2f] bg-[#c96445]/[0.12]'
    if (status === 'ready') return isAcademic ? 'text-[#8ec29c] bg-[#8ec29c]/[0.11]' : 'text-[#2f6a44] bg-[#3f7d54]/[0.11]'
    if (status === 'failed') return 'text-[#e07c58] bg-[#e07c58]/10'
    return `${mutedText} ${isAcademic ? 'bg-[#fff5e6]/[0.06]' : 'bg-black/[0.05]'}`
  }

  const rowActionBtn = `shrink-0 text-[11px] px-2 py-1 rounded-md cursor-pointer disabled:opacity-50 ${isAcademic ? 'bg-white/[0.08] text-parchment/90 hover:bg-white/[0.14]' : 'bg-[#efeae2] text-[#3f3932] hover:bg-[#e7e0d5]'}`

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-6 space-y-5" data-testid="echo-recordings-events-view">
      <section className="pt-3">
        <div className="flex items-center justify-between px-0.5 pb-2.5 text-[11.5px] font-medium tracking-[0.03em]">
          <span className={mutedText}>录音导入与解析记录</span>
          <span className={`font-normal tabular-nums ${mutedText}`}>{sorted.length} 条</span>
        </div>
        {sorted.length === 0 ? (
          <div className={`text-[12px] px-1 py-4 ${mutedText}`}>暂无录音导入与解析记录</div>
        ) : sorted.map(m => {
          const active = MATERIAL_ACTIVE_STATUSES.includes(m.status)
          const rowBusy = busyIds.has(m.id)
          const runRowAction = (fn: () => Promise<unknown>) => {
            if (rowBusy) return
            setBusyIds(prev => new Set(prev).add(m.id))
            Promise.resolve()
              .then(fn)
              .catch(() => {})
              .finally(async () => {
                try { await useEchoStore.getState().refreshMaterials() } catch { /* ignore */ }
                setBusyIds(prev => { const next = new Set(prev); next.delete(m.id); return next })
              })
          }
          return (
            <div key={m.id} className={`w-full flex items-center gap-1.5 px-2.5 py-2 mb-0.5 rounded-xl ${isAcademic ? 'hover:bg-white/[0.05]' : 'hover:bg-black/[0.035]'}`}>
              <button
                type="button" data-testid={`echo-events-material-${m.id}`}
                onClick={() => openSpecial('material', m.title || m.fileName, m.id)}
                title={m.status === 'failed' ? m.errorMessage : undefined}
                className={`min-w-0 flex-1 flex gap-3 border-none bg-transparent cursor-pointer text-left p-0 ${m.status === 'failed' ? 'items-start' : 'items-center'} ${isAcademic ? 'text-[#f1e7d7]' : 'text-[#2d261f]'}`}
              >
                <span className={`w-9 h-9 rounded-[10px] shrink-0 flex items-center justify-center border ${isAcademic ? 'bg-[#e07c58]/[0.13] text-[#e07c58] border-[#e07c58]/15' : 'bg-[#c96445]/[0.11] text-[#c96445] border-[#c96445]/15'}`}><Svg name="mic" size={17} /></span>
                <span className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <span className="text-[13px] font-medium leading-[1.4] truncate">{m.title || m.fileName}</span>
                  <span className={`text-[11.5px] tabular-nums truncate ${mutedText}`} title={active && m.progressText ? m.progressText : undefined}>{formatDuration(m.durationSec)}{(m.createdAt || '').slice(0, 10) ? ` · ${(m.createdAt || '').slice(0, 10)}` : ''}{active && m.progressText ? ` · ${m.progressText}` : ''}</span>
                  {m.status === 'failed' && (m.errorMessage || m.progressText) && (
                    <span className={`text-[11px] leading-snug break-words ${isAcademic ? 'text-[#ff9d8a]' : 'text-[#b04a3a]'}`}>{m.errorMessage || m.progressText}</span>
                  )}
                </span>
                <span className={`shrink-0 self-start text-[11px] font-medium px-2 py-[3px] rounded-full leading-tight ${pillTone(m.status)}`}>
                  {MATERIAL_STATUS_LABEL[m.status] || m.status}
                </span>
              </button>
              {(m.status === 'failed' || m.status === 'canceled') && (
                <button
                  type="button" data-testid={`echo-events-retry-${m.id}`} disabled={rowBusy}
                  onClick={e => { e.stopPropagation(); runRowAction(() => useEchoStore.getState().retryMaterial(m.id)) }}
                  className={rowActionBtn}
                >{rowBusy ? '处理中…' : '重试'}</button>
              )}
              {active && (
                <button
                  type="button" data-testid={`echo-events-cancel-${m.id}`} disabled={rowBusy}
                  onClick={e => { e.stopPropagation(); runRowAction(() => useEchoStore.getState().cancelMaterial(m.id)) }}
                  className={rowActionBtn}
                >{rowBusy ? '处理中…' : '取消'}</button>
              )}
            </div>
          )
        })}
      </section>
      <section className="pt-0.5">
        <div className={`px-0.5 pb-2.5 text-[11.5px] font-medium tracking-[0.03em] ${mutedText}`}>主动触发事件源</div>
        <div className={`rounded-[14px] border px-3.5 ${isAcademic ? 'bg-[#271e17] border-parchment/[0.08]' : 'bg-[#f5f0e7] border-black/[0.07]'}`}>
          <div className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <div className={`text-[12.5px] font-medium ${isAcademic ? 'text-[#f1e7d7]' : 'text-[#2d261f]'}`}>简报轮询有变更 → 主群聊</div>
              <div className={`text-[11px] leading-[1.45] mt-1 ${mutedText}`}>简报轮询发现新内容时自动通知主群聊</div>
            </div>
            {renderSwitch(briefingChecked, 'echo-event-source-briefing-switch', '简报轮询事件开关', () => { void saveTrigger({ briefingDailyTriggerEnabled: !briefingChecked }) })}
          </div>
          <div className={`flex items-center justify-between gap-3 py-3 border-t ${isAcademic ? 'border-parchment/[0.07]' : 'border-black/[0.06]'}`}>
            <div className="min-w-0">
              <div className={`text-[12.5px] font-medium ${isAcademic ? 'text-[#f1e7d7]' : 'text-[#2d261f]'}`}>录音解析就绪 → 主群聊</div>
              <div className={`text-[11px] leading-[1.45] mt-1 ${mutedText}`}>录音解析完成就绪后自动通知主群聊</div>
            </div>
            {renderSwitch(recordingChecked, 'echo-event-source-recording-switch', '录音事件开关', () => { void saveTrigger({ recordingEventTriggerEnabled: !recordingChecked }) })}
          </div>
        </div>
      </section>
    </div>
  )
}

function WorkspaceDirNode({ node, depth, isAcademic, onOpenFile }: {
  node: EchoWorkspaceTreeNode; depth: number; isAcademic: boolean; onOpenFile: (n: EchoWorkspaceTreeNode) => void
}) {
  const [open, setOpen] = useState(depth === 0)
  return (
    <div>
      <button
        type="button" data-testid={`echo-ws-node-${node.relPath}`} aria-expanded={open}
        onClick={() => setOpen(v => !v)}
        style={{ paddingLeft: 8 + depth * 14, fontSize: '12.5px' }}
        className={`w-full flex items-center gap-1.5 pr-2 py-1 rounded-md border-none bg-transparent cursor-pointer text-left ${isAcademic ? 'text-parchment/90 hover:bg-white/[0.06]' : 'text-[#2d261f] hover:bg-black/[0.04]'}`}
      >
        <span className="w-3.5 shrink-0 text-[10px] text-center">{open ? '▾' : '>'}</span>
        <span className={`shrink-0 flex ${isAcademic ? 'text-[#e8a68c]' : 'text-[#b07942]'}`}><Svg name="folder" size={14} /></span>
        <span className="truncate">{node.name}</span>
      </button>
      {open && node.children && node.children.length > 0 && (
        <WorkspaceTreeNodes nodes={node.children} depth={depth + 1} isAcademic={isAcademic} onOpenFile={onOpenFile} />
      )}
    </div>
  )
}

function WorkspaceTreeNodes({ nodes, depth, isAcademic, onOpenFile }: {
  nodes: EchoWorkspaceTreeNode[]; depth: number; isAcademic: boolean; onOpenFile: (n: EchoWorkspaceTreeNode) => void
}) {
  return (
    <div>
      {nodes.map(node => node.type === 'dir' ? (
        <WorkspaceDirNode key={node.relPath} node={node} depth={depth} isAcademic={isAcademic} onOpenFile={onOpenFile} />
      ) : (
        <button
          key={node.relPath} type="button" data-testid={`echo-ws-node-${node.relPath}`}
          onClick={() => onOpenFile(node)}
          style={{ paddingLeft: 8 + depth * 14, fontSize: '12.5px' }}
          className={`w-full flex items-center gap-1.5 pr-2 py-1 rounded-md border-none bg-transparent cursor-pointer text-left ${isAcademic ? 'text-parchment/85 hover:bg-white/[0.06]' : 'text-[#3f3932] hover:bg-black/[0.04]'}`}
        >
          <span className="w-3.5 shrink-0" />
          <span className="shrink-0 flex opacity-70"><Svg name="file" size={13} /></span>
          <span className="truncate">{node.name}</span>
        </button>
      ))}
    </div>
  )
}

function WorkspaceFilesToolView({ target, currentAgent, isAcademic, initialAgentId }: {
  target: string; currentAgent?: EchoAgentProfile; isAcademic: boolean; initialAgentId?: string
}) {
  const agents = useEchoTeamStore(s => s.agents)
  const defaultAgentId = initialAgentId || (target === 'room'
    ? (agents.find(a => a.id === 'main-assistant')?.id || currentAgent?.id || 'main-assistant')
    : target)
  const [agentId, setAgentId] = useState(defaultAgentId)
  useEffect(() => { if (initialAgentId) setAgentId(initialAgentId) }, [initialAgentId])
  const [tree, setTree] = useState<EchoWorkspaceTreeNode[] | null>(null)
  const [unsupported, setUnsupported] = useState(false)
  const [preview, setPreview] = useState<{ relPath: string; loading: boolean; content?: string; error?: string } | null>(null)
  const mutedText = isAcademic ? 'text-parchment/60' : 'text-[#6f6a62]'

  useEffect(() => {
    let alive = true
    setPreview(null)
    if (typeof ipc.echoTeamListWorkspace !== 'function') {
      setUnsupported(true)
      setTree([])
      return
    }
    setUnsupported(false)
    setTree(null)
    ipc.echoTeamListWorkspace({ agentId })
      .then(nodes => { if (alive) setTree(nodes || []) })
      .catch(() => { if (alive) setTree([]) })
    return () => { alive = false }
  }, [agentId])

  const openFile = (node: EchoWorkspaceTreeNode) => {
    setPreview({ relPath: node.relPath, loading: true })
    if (typeof ipc.echoTeamReadFile !== 'function') {
      setPreview({ relPath: node.relPath, loading: false, error: '文件读取不可用' })
      return
    }
    ipc.echoTeamReadFile({ agentId, subdir: 'workspace', name: `agents/${agentId}/${node.relPath}` })
      .then(r => setPreview({ relPath: node.relPath, loading: false, content: r?.content ?? '' }))
      .catch(e => setPreview({ relPath: node.relPath, loading: false, error: (e as Error)?.message || '读取失败' }))
  }
  const openWorkspaceDir = () => {
    if (typeof ipc.echoTeamOpenDir === 'function') void ipc.echoTeamOpenDir({ agentId, subdir: 'root' })
  }
  const selectClass = `flex-1 min-w-0 max-w-[180px] rounded-md px-2 py-1 text-[12px] border outline-none ${isAcademic ? 'bg-[#211913] text-parchment border-parchment/20' : 'bg-white text-[#2d261f] border-black/15'}`
  const agent = agents.find(a => a.id === agentId)

  if (preview) {
    return (
      <div className="flex-1 min-h-0 flex flex-col" data-testid="echo-side-workspace-preview">
        <div className={`px-3 py-2 flex items-center justify-between gap-2 border-b shrink-0 ${isAcademic ? 'border-parchment/10' : 'border-black/10'}`}>
          <button type="button" onClick={() => setPreview(null)} className={`bg-transparent border-none cursor-pointer p-0 text-[11px] shrink-0 ${isAcademic ? 'text-parchment/80 hover:text-ember' : 'text-[#5f5348] hover:text-ember'}`}>← 返回目录</button>
          <span className="min-w-0 flex-1 truncate text-xs text-center">{preview.relPath}</span>
          <button type="button" onClick={openWorkspaceDir} className={`bg-transparent border-none cursor-pointer p-0 text-[11px] shrink-0 ${mutedText} hover:text-ember`}>打开所在目录</button>
        </div>
        <div className="flex-1 min-h-0 overflow-auto p-3">
          {preview.loading && <div className="text-xs">读取中…</div>}
          {preview.error && <div className="text-xs text-[#e07c58]">{preview.error}</div>}
          {!preview.loading && !preview.error && (
            <pre className={`m-0 font-mono whitespace-pre-wrap break-all leading-relaxed ${isAcademic ? 'text-parchment/90' : 'text-[#2d261f]'}`} style={{ fontSize: '12px' }}>{preview.content || '（空文件）'}</pre>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col" data-testid="echo-side-workspace-tab">
      <div className="px-3 pt-1 pb-2 flex items-center justify-between gap-2 shrink-0">
        <select aria-label="选择成员" data-testid="echo-side-workspace-agent-select" value={agentId} onChange={e => setAgentId(e.target.value)} className={selectClass}>
          {!agents.some(a => a.id === agentId) && <option value={agentId}>{agentId}</option>}
          {agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <button
          type="button" data-testid="echo-side-open-workspace-dir" aria-label="打开 Agent 空间目录" title="打开 Agent 空间目录" onClick={openWorkspaceDir}
          className={`w-7 h-7 rounded-md flex items-center justify-center border-none cursor-pointer shrink-0 ${isAcademic ? 'bg-transparent text-parchment/80 hover:bg-white/10' : 'bg-transparent text-[#5f5348] hover:bg-black/5'}`}
        ><Svg name="folder" size={15} /></button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-3">
        <div className="px-2 pb-1 font-semibold" data-testid="echo-side-workspace-root-title" style={{ fontSize: '12.5px' }}>{agent?.name || agentId}</div>
        {unsupported ? (
          <div className={`text-[11px] px-2 py-4 text-center ${mutedText}`}>重启应用后加载 Agent 工作区目录</div>
        ) : tree === null ? (
          <div className={`text-[11px] px-2 py-4 text-center ${mutedText}`}>读取中…</div>
        ) : tree.length === 0 ? (
          <div className={`text-[11px] px-2 py-4 text-center ${mutedText}`}>该成员空间暂无文件</div>
        ) : (
          <WorkspaceTreeNodes key={agentId} nodes={tree} depth={0} isAcademic={isAcademic} onOpenFile={openFile} />
        )}
      </div>
    </div>
  )
}

function SideLocalSearchView({ isAcademic, openResult }: { isAcademic: boolean; openResult: (it: EchoLocalSearchResultItem, query: string) => void }) {
  const [query, setQuery] = useState('')
  const [sources, setSources] = useState<EchoLocalSearchSource[]>(['codex', 'claude', 'dsh', 'pi'])
  const [includeSubagents, setIncludeSubagents] = useState(false)
  const [items, setItems] = useState<EchoLocalSearchResultItem[]>([])
  const [searching, setSearching] = useState(false)
  const [meta, setMeta] = useState<number | null>(null)
  const [hasSearched, setHasSearched] = useState(false)
  const searchSeqRef = useRef(0)
  const run = useCallback(async (refresh = false) => {
    if (typeof ipc.echoLocalSearch !== 'function') return
    const seq = ++searchSeqRef.current
    const q = query.trim()
    setSearching(true)
    try {
      const r = await ipc.echoLocalSearch({ query: q, sources, includeSubagents, refresh, limit: 30 })
      if (seq !== searchSeqRef.current) return
      setItems(r?.items || [])
      setMeta(r?.indexedFiles ?? 0)
      setHasSearched(Boolean(q))
    } catch {
      if (seq === searchSeqRef.current) setItems([])
    } finally {
      if (seq === searchSeqRef.current) setSearching(false)
    }
  }, [query, sources, includeSubagents])
  useEffect(() => {
    if (typeof ipc.echoLocalSearch === 'function') void run()
    return () => { searchSeqRef.current += 1 }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="flex-1 min-h-0 flex flex-col px-3 pb-4" data-testid="echo-side-search-tab">
      <PageHead badge="本机历史检索" isAcademic={isAcademic} />
      <div className={`text-[11px] mb-2.5 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>只读检索 Codex / Claude / DSH / Pi，不接管原会话。</div>
      <div className="flex gap-1.5 mb-2">
        <input data-testid="echo-local-search-input" aria-label="本机历史检索关键词" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void run() }} placeholder="输入关键词…" className={`flex-1 min-w-0 rounded-lg px-2.5 py-1.5 text-xs border outline-none focus-visible:ring-2 focus-visible:ring-[#c96445]/70 ${isAcademic ? 'bg-black/25 border-parchment/10 text-parchment' : 'bg-white border-black/10 text-[#2d261f]'}`} />
        <button type="button" data-testid="echo-local-search-run" disabled={searching} onClick={() => void run()} className="px-2.5 rounded-lg border-none bg-[#a84627] text-white text-xs cursor-pointer">{searching ? '…' : '搜索'}</button>
      </div>
      <div className="flex flex-wrap gap-1 mb-2">
        {(['codex', 'claude', 'dsh', 'pi'] as EchoLocalSearchSource[]).map(k => (
          <button key={k} type="button" aria-pressed={sources.includes(k)} onClick={() => setSources(s => s.includes(k) ? (s.length > 1 ? s.filter(x => x !== k) : s) : [...s, k])} className={`px-2 py-0.5 rounded-full text-[11px] border cursor-pointer ${sources.includes(k) ? (isAcademic ? 'border-[#d97757]/40 text-[#f0a082] bg-[#d97757]/10' : 'border-[#c96445]/40 text-[#9c3f1e] bg-[#fbece5]') : (isAcademic ? 'border-parchment/15 bg-transparent text-parchment/70' : 'border-black/10 bg-transparent text-[#6f6a62]')}`}>{SOURCE_LABEL[k]}</button>
        ))}
      </div>
      <label className={`flex items-center gap-1.5 text-[11px] mb-1.5 cursor-pointer ${isAcademic ? 'text-parchment/75' : 'text-[#5f5348]'}`}><input data-testid="echo-local-search-subagent" type="checkbox" checked={includeSubagents} onChange={e => setIncludeSubagents(e.target.checked)} />包含子代理会话</label>
      <div aria-live="polite" className={`text-[11px] mb-1 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>{meta !== null ? `已索引 ${meta} 个会话文件，匹配 ${items.length} 条` : ''}</div>
      <div className="flex-1 min-h-0 overflow-y-auto" data-testid="echo-local-search-results">
        {items.map(it => (
          <button key={it.key} type="button" data-testid="echo-local-search-result" onClick={() => openResult(it, query.trim())} className={`w-full text-left border-none rounded-xl p-2.5 mb-1.5 cursor-pointer ${isAcademic ? 'bg-white/[0.05] hover:bg-white/[0.08]' : 'bg-white hover:bg-white'}`}>
            <div className="flex items-center gap-1.5 mb-1"><span className={`text-[11px] font-semibold ${isAcademic ? 'text-[#f0a082]' : 'text-[#9c3f1e]'}`}>{SOURCE_LABEL[it.source]}</span>{it.updatedAt && <span className={`text-[11px] ml-auto ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>{it.updatedAt.slice(0, 10)}</span>}</div>
            <div className={`text-xs font-semibold truncate ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`} title={it.title}>{it.title}</div>
            {(() => {
              const normTitle = String(it.title || '').replace(/\s+/g, '')
              const normSnippet = String(it.snippet || '').replace(/\s+/g, '')
              const dup = !normSnippet || normSnippet === normTitle || (normTitle.length >= 4 && normSnippet.includes(normTitle))
              return dup ? null : <div className={`text-[11px] line-clamp-2 mt-0.5 leading-relaxed ${isAcademic ? 'text-parchment/75' : 'text-[#5f5348]'}`}>{it.snippet}</div>
            })()}
          </button>
        ))}
        {!searching && items.length === 0 && (hasSearched
          ? <div data-testid="echo-local-search-no-results" className={`text-center text-xs py-8 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>没有找到匹配关键词的历史，试试缩短关键词或切换来源</div>
          : <div className={`text-center text-xs py-8 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>输入关键词搜索，或点击「搜索」刷新</div>)}
      </div>
    </div>
  )
}

function SearchResultPreviewView({ tab, isAcademic }: { tab: EchoSideTab; isAcademic: boolean }) {
  const [preview, setPreview] = useState<{ title: string; messages: EchoLocalSearchPreviewMessage[]; hitIndex?: number } | null>(null)
  const activeTarget = useEchoTeamStore(s => s.activeTarget)
  const activeQuotedRefs = useEchoTeamStore(s => s.quotedRefsByTarget[s.activeTarget])
  const qList = activeQuotedRefs || EMPTY_QUOTED_REFS
  const hitRef = useRef<HTMLDivElement | null>(null)
  const snippet = String(tab.meta?.snippet || '')
  const query = String(tab.meta?.query || '')
  useEffect(() => {
    let alive = true
    const filePath = String(tab.meta?.filePath || ''), source = (tab.meta?.source || 'codex') as EchoLocalSearchSource
    const q = String(tab.meta?.query || '').trim()
    if (filePath && typeof ipc.echoLocalSearchPreview === 'function') {
      void ipc.echoLocalSearchPreview({ filePath, source, ...(q ? { query: q } : {}) }).then(r => {
        if (alive) {
          setPreview({ title: r.title, messages: r.messages, ...(r.hitIndex !== undefined ? { hitIndex: r.hitIndex } : {}) })
        }
      }).catch(() => {})
    }
    return () => { alive = false }
  }, [tab.key, tab.meta])
  const hitIdx = preview ? resolveEchoSearchHitIndex(preview.messages, { hitIndex: preview.hitIndex, snippet, query }) : -1
  const src = (tab.meta?.source || 'codex') as EchoLocalSearchSource
  const sourceLabel = SOURCE_LABEL[src] || String(tab.meta?.source || '').toUpperCase()
  const candidateQuote = preview
    ? buildEchoSearchQuote(preview.messages, { hitIndex: preview.hitIndex, snippet, query, title: preview.title, sourceLabel })
    : ''
  const alreadyQuoted = Boolean(candidateQuote) && qList.some(q => q.trim() === candidateQuote.trim())
  useEffect(() => {
    try { hitRef.current?.scrollIntoView?.({ block: 'center' }) } catch { /* ignore jsdom scroll */ }
  }, [preview, hitIdx])
  const quote = () => {
    if (!candidateQuote) return
    const store = useEchoTeamStore.getState()
    if (alreadyQuoted) {
      const list = store.quotedRefsByTarget[activeTarget] || []
      const matchIdxs: number[] = []
      list.forEach((q, i) => { if (q.trim() === candidateQuote.trim()) matchIdxs.push(i) })
      for (let i = matchIdxs.length - 1; i >= 0; i--) store.removeQuotedReference(activeTarget, matchIdxs[i])
    } else {
      store.insertQuotedReference(candidateQuote)
    }
  }
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pb-6" data-testid="echo-side-search-preview">
      <div className={`sticky top-0 z-10 flex items-center justify-between gap-2 px-2 py-2 rounded-b-lg backdrop-blur ${isAcademic ? 'bg-[#1b140e]/95 border-b border-white/10 text-parchment' : 'bg-[#f7f4ee] border-b border-black/10 text-[#262421]'}`}>
        <span className="text-xs">原话命中预览</span>
        <button type="button" data-testid="echo-local-search-quote-side" onClick={quote} className="px-3 py-1.5 rounded-lg border-none bg-[#a84627] text-white text-xs cursor-pointer">{alreadyQuoted ? '✓ 已引用（点击取消）' : '引用到当前对话'}</button>
      </div>
      <PageHead badge="只读会话预览" isAcademic={isAcademic} />
      <div className={`text-xs font-semibold mb-3 ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>{preview?.title || tab.title}</div>
      <div className="space-y-2 mb-3">
        {(preview?.messages || []).map((m, i) => m.role === 'tool' ? null : (
          <div
            key={i} ref={i === hitIdx ? hitRef : undefined}
            data-hit={i === hitIdx ? '1' : undefined}
            data-testid={i === hitIdx ? 'echo-search-hit-message' : undefined}
            className={`rounded-lg p-2.5 text-xs leading-relaxed ${i === hitIdx ? (isAcademic ? 'bg-[#d97757]/15 border border-[#f0a082]/40 ring-1 ring-[#f0a082]/30 text-parchment' : 'bg-[#fff7f2] border border-[#a84627]/40 ring-1 ring-[#a84627]/20 text-[#2d261f]') : (isAcademic ? 'bg-white/[0.05] text-parchment/85' : 'bg-white text-[#2d261f]')}`}
          >
            <div className={`text-[11px] mb-1 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>{m.role === 'user' ? '用户' : '助手'}</div>{m.text}
          </div>
        ))}
      </div>
    </div>
  )
}


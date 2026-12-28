import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type {
  EchoAgentProfile, EchoLocalSearchPreviewMessage, EchoLocalSearchResultItem, EchoLocalSearchSource,
  EchoPlanItem, TeamRoomItem, TranscriptData,
} from '@shared/echo'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { getTargetTabSet, type EchoSideTab, type EchoSideTabKind } from '@/lib/echo-side-tabs'
import { formatAttribution } from '@/lib/paintings'
import { EchoAvatar, ECHO_AVATARS } from '../EchoAvatar'
import { EchoMarkdown } from '../EchoMarkdown'
import { MentionMarkdown } from './MentionText'
import { ToolTraceSummary } from './TraceBlocksView'
import { BrowserPanel } from '../../article-assistant/BrowserPanel'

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
  palette: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M3 9h18M9 9v12"/>',
  spark: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6"/>',
}
function Svg({ name, size = 15 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: PANEL_SVG[name] || PANEL_SVG.file }} />
}

const KIND_ICONS: Record<EchoSideTabKind, string> = {
  home: 'grid', newtab: 'spark', artifact: 'file', memory: 'brain', work: 'clock', plan: 'check',
  workspace: 'folder', members: 'settings', 'agent-edit': 'settings', search: 'search',
  'search-result': 'search', exhibit: 'palette', runtime: 'spark', service: 'mic', material: 'mic', browser: 'globe',
}
const SHORT_SPECIAL_TITLES: Partial<Record<EchoSideTabKind, string>> = {
  plan: '任务清单', workspace: '文件', members: '成员列表', search: '历史检索', browser: '浏览器',
  exhibit: '今日展品', runtime: '运行状态', service: '模型语音',
}

type ToolOption = { kind: EchoSideTabKind; label: string; desc: string; meta: string; icon: string; testId: string }

const HOME_SPACE_TOOLS: Omit<ToolOption, 'testId'>[] = [
  { kind: 'workspace', label: '文件', desc: '浏览产物与记忆文件，打开工作区目录', meta: '目录', icon: 'folder' },
  { kind: 'browser', label: '浏览器', desc: '内置网页浏览与收藏，与夜航简报同源', meta: '网页', icon: 'globe' },
]

function ToolOptionList({ options, onOpen, isAcademic, testId }: {
  options: ToolOption[]; onOpen: (opt: ToolOption) => void; isAcademic: boolean; testId?: string
}) {
  return (
    <div data-testid={testId} className="flex flex-col gap-1.5">
      {options.map(opt => (
        <button
          key={opt.kind}
          type="button"
          data-testid={opt.testId}
          onClick={() => onOpen(opt)}
          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl border-none cursor-pointer text-left transition-colors ${isAcademic ? 'bg-white/[0.04] text-parchment hover:bg-white/[0.09]' : 'bg-white/80 text-[#2d261f] hover:bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]'}`}
        >
          <span className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${isAcademic ? 'bg-white/[0.06] text-[#e8a68c]' : 'bg-[#f0e9de] text-[#9c3f1e]'}`}><Svg name={opt.icon} size={15} /></span>
          <span className="min-w-0 flex-1 flex flex-col gap-0.5">
            <span className="text-xs font-medium leading-tight truncate">{opt.label}</span>
            <span className={`text-[11px] leading-tight truncate ${isAcademic ? 'text-parchment/60' : 'text-[#6f6a62]'}`}>{opt.desc}</span>
          </span>
          <span className={`text-[11px] shrink-0 ${isAcademic ? 'text-parchment/60' : 'text-[#6f6a62]'}`}>{opt.meta}</span>
          <span className={`shrink-0 ${isAcademic ? 'text-parchment/45' : 'text-[#9a8f84]'}`}><Svg name="chevron" size={11} /></span>
        </button>
      ))}
    </div>
  )
}
const SOURCE_LABEL: Record<EchoLocalSearchSource, string> = { codex: 'Codex', claude: 'Claude', dsh: 'DSH', pi: 'Pi' }
const EFFORT_LABELS: Record<string, string> = { low: '低（low）', medium: '中（medium）', high: '高（high）', max: '极高（max）' }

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
const EMPTY_QUOTED_REFS: string[] = []
export function clampEchoSidePanelWidth(w: number): number {
  if (!Number.isFinite(w)) return 312
  return Math.min(640, Math.max(260, Math.round(w)))
}
function initSidePanelWidth(): number {
  try {
    const raw = localStorage.getItem(SIDE_WIDTH_KEY)
    if (raw !== null) return clampEchoSidePanelWidth(Number(raw))
  } catch { /* ignore storage errors */ }
  return 312
}

type InlineDraft = { name: string; avatarId: string; specialty: string; soul: string; model: string; reasoningEffort: string }
const inlineDraftCache = new Map<string, InlineDraft>()
function baseInlineDraft(cur: EchoAgentProfile | null): InlineDraft {
  return {
    name: cur?.name || '', avatarId: cur?.avatarId || 'bubu', specialty: cur?.specialty || '',
    soul: cur?.soul || '', model: cur?.model || '', reasoningEffort: cur?.reasoningEffort || '',
  }
}
function isInlineDraftDirty(d: InlineDraft, cur: EchoAgentProfile | null): boolean {
  const b = baseInlineDraft(cur)
  return d.name !== b.name || d.avatarId !== b.avatarId || d.specialty !== b.specialty || d.soul !== b.soul || d.model !== b.model || d.reasoningEffort !== b.reasoningEffort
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

function SideGroup({ label, open, onToggle, right, children, testId }: {
  label: string; open: boolean; onToggle: () => void; right?: ReactNode; children: ReactNode; testId?: string
}) {
  return (
    <div className="mb-3" data-testid={testId}>
      <div className="flex items-center justify-between px-1.5 pt-1.5 pb-1 text-[11px] text-inherit">
        <button type="button" onClick={onToggle} className="bg-transparent border-none cursor-pointer text-inherit font-medium flex items-center gap-1 p-0">
          <span className="inline-flex transition-transform" style={{ transform: open ? 'rotate(90deg)' : undefined }}><Svg name="chevron" size={10} /></span>
          <span>{label}</span>
        </button>
        {right}
      </div>
      {open && children}
    </div>
  )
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
        <span className="min-w-0 flex-1 text-xs truncate">{title}</span>
        {meta && <span className={`text-[11px] shrink-0 max-w-[96px] truncate transition-opacity group-hover:opacity-0 group-focus-within:opacity-0 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>{meta}</span>}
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
  const roomItems = useEchoTeamStore(s => s.roomItems)
  const privateThreads = useEchoTeamStore(s => s.privateThreads)
  const artifacts = useEchoTeamStore(s => s.artifacts)
  const memoryFiles = useEchoTeamStore(s => s.memoryFiles)
  const tabMap = useEchoTeamStore(s => s.sideTabsByTarget)
  const openTab = useEchoTeamStore(s => s.openSideTab)
  const newTab = useEchoTeamStore(s => s.openNewSideTab)
  const activateTab = useEchoTeamStore(s => s.activateSideTab)
  const closeTab = useEchoTeamStore(s => s.closeSideTab)
  const setSideOpen = useEchoTeamStore(s => s.setSidePanelOpen)
  const materials = useEchoStore(s => s.materials)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const isRoom = target === 'room'
  const targetAgentName = !isRoom ? agents.find(a => a.id === target)?.name : undefined
  const currentAgent = isRoom ? (agents.find(a => a.isMain) || agents[0]) : agents.find(a => a.id === target)

  const tabSet = getTargetTabSet(tabMap, target)
  const activeTab = tabSet.tabs.find(t => t.key === tabSet.activeKey) || tabSet.tabs[0]
  const tabsRef = useRef<HTMLDivElement | null>(null)
  const tabsHeaderRef = useRef<HTMLDivElement | null>(null)
  const [groupOpen, setGroupOpen] = useState<Record<string, boolean>>({ todo: true, work: true, artifacts: true, memory: true, context: true })
  const [moreArtifacts, setMoreArtifacts] = useState(false)
  const [scopeAll, setScopeAll] = useState(false)
  const [inlineNotice, setInlineNotice] = useState('')
  const [panelWidth, setPanelWidth] = useState(initSidePanelWidth)
  const [overflowOpen, setOverflowOpen] = useState(false)
  const [tabsOverflow, setTabsOverflow] = useState(false)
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
    const onMove = (ev: PointerEvent) => updatePanelWidth(startWidth + (startX - ev.clientX))
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      persistPanelWidth()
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
    const key = kind === 'agent-edit'
      ? `agent-edit:${refId || 'new'}`
      : kind === 'search-result'
        ? `search-result:${String(meta?.filePath || refId || Date.now())}`
        : `special:${kind}${refId ? `:${refId}` : ''}`
    openTab(target, { key, kind, title: title || SHORT_SPECIAL_TITLES[kind] || '标签页', refId, meta })
  }, [openTab, target])

  const openWork = useCallback((item: TeamRoomItem) => {
    openTab(target, { key: `work:${item.id}`, kind: 'work', title: (item.task || item.text || '').trim() || '协作记录', refId: item.id })
  }, [openTab, target])

  const planItems = collectTeamPlanItems(isRoom, target, privateThreads)
  const donePlanCount = planItems.filter(i => i.status === 'completed').length
  const workItems = roomItems.filter(i => isRoom ? i.kind === 'delegation' : (i.kind === 'delegation' || i.kind === 'agent') && (i.targetAgentId === target || i.authorId === target)).slice().reverse()
  const artifactEntries = useMemo(() => {
    const ids = scopeAll ? Object.keys(artifacts) : (currentAgent ? [currentAgent.id] : [])
    return ids.flatMap(id => (artifacts[id] || []).map(a => ({ ...a, ownerId: id, ownerName: agents.find(x => x.id === id)?.name || '成员' })))
  }, [artifacts, scopeAll, currentAgent, agents])
  const memoryOwnerId = currentAgent?.id || 'main-assistant'
  const memoryNames = memoryFiles[memoryOwnerId] || []
  const readyMaterials = materials.filter(m => m.status === 'ready')

  const toggleGroup = (k: string) => setGroupOpen(s => ({ ...s, [k]: s[k] === false }))
  const smallLink = `bg-transparent border-none cursor-pointer text-[11px] ${isAcademic ? 'text-parchment/70 hover:text-ember' : 'text-[#6f6a62] hover:text-[#262421]'}`
  const mutedText = isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'

  const openToolOption = (opt: { kind: EchoSideTabKind; label: string }) => {
    openSpecial(opt.kind, opt.label)
  }

  const newtabToolOptions: ToolOption[] = HOME_SPACE_TOOLS.map(o => ({ ...o, testId: `echo-side-newtab-tool-${o.kind}` }))
  const homeToolOptions: ToolOption[] = HOME_SPACE_TOOLS.map(o => ({ ...o, testId: `echo-side-tool-${o.kind}` }))

  const body = (() => {
    if (activeTab.kind === 'home') {
      return (
        <div className="flex-1 min-h-0 flex flex-col" data-testid="echo-side-home">
          <div className="flex items-center justify-between px-3 pt-1 pb-2">
            <button type="button" onClick={() => setScopeAll(v => !v)} className={`bg-transparent border-none cursor-pointer text-[11px] flex items-center gap-1 px-1 py-1 rounded ${isAcademic ? 'text-parchment/80' : 'text-[#5f5348]'}`} data-testid="echo-side-scope">
              <Svg name="folder" size={11} /><span>产物：{scopeAll ? '全部成员' : (isRoom ? '当前群聊' : `与 ${targetAgentName || '成员'} 私聊`)}</span><span aria-hidden="true">▾</span>
            </button>
            <button type="button" onClick={() => newTab(target)} aria-label="打开工具与文件列表" title="打开工具与文件列表" className={smallLink}><Svg name="grid" size={13} /></button>
          </div>
          <div className={`flex-1 min-h-0 overflow-y-auto px-2.5 pb-4 ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>
            <SideGroup label="任务清单" open={groupOpen.todo} onToggle={() => toggleGroup('todo')} right={<button type="button" className={smallLink} onClick={() => openSpecial('plan')} data-testid="echo-side-group-plan-link">{donePlanCount}/{planItems.length} ›</button>} testId="echo-side-group-plan">
              {planItems.length === 0 ? <div className={`text-[11px] px-2 py-1.5 ${mutedText}`}>暂无任务清单</div> : planItems.slice(0, 3).map(p => (
                <div key={p.id} onClick={() => openSpecial('plan')} className={`flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer text-xs ${isAcademic ? 'hover:bg-white/5' : 'hover:bg-black/5'}`}>
                  <span className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[9px] shrink-0 ${p.status === 'completed' ? 'bg-[#8ec29c] text-[#183021]' : p.status === 'in_progress' ? 'border border-[#e07c58] text-[#e07c58]' : 'border border-current opacity-50'}`}>{p.status === 'completed' ? '✓' : ''}</span>
                  <span className="truncate flex-1">{p.text}</span>
                </div>
              ))}
            </SideGroup>

            <SideGroup label="协作与工作记录" open={groupOpen.work} onToggle={() => toggleGroup('work')} right={<button type="button" className={smallLink} onClick={() => openSpecial('work', '工作记录')}>全部 ›</button>} testId="echo-side-group-work">
              {workItems.length === 0 ? <div className={`text-[11px] px-2 py-1.5 ${mutedText}`}>还没有成员委派或协作记录</div> : workItems.slice(0, 3).map(w => (
                <SideRow key={w.id} icon="clock" title={`${w.kind === 'delegation' ? `${w.targetAgentName || w.authorName} · ` : ''}${w.task || w.text || ''}`} meta={w.status === 'running' ? '进行中' : w.status === 'error' ? '出错' : '已完成'} onOpen={() => openWork(w)} isAcademic={isAcademic} testId={`echo-side-work-row-${w.id}`} />
              ))}
            </SideGroup>

            <SideGroup label="产物" open={groupOpen.artifacts} onToggle={() => toggleGroup('artifacts')} right={artifactEntries.length > 3 ? <button type="button" className={smallLink} onClick={() => setMoreArtifacts(v => !v)}>{moreArtifacts ? '收起' : '全部'}</button> : undefined} testId="echo-side-group-artifacts">
              {artifactEntries.length === 0 ? <div className={`text-[11px] px-2 py-1.5 ${mutedText}`}>产物空间还没有文件</div> : artifactEntries.slice(0, moreArtifacts ? undefined : 3).map(a => (
                <SideRow key={`${a.ownerId}-${a.name}`} icon="file" title={a.name} meta={scopeAll ? a.ownerName : `${Math.max(1, Math.round(a.size / 1024))} KB`} onOpen={() => openArtifactSide(a.ownerId, a.name)} isAcademic={isAcademic} testId={`echo-side-artifact-${a.name}`} />
              ))}
            </SideGroup>

            <SideGroup label="记忆" open={groupOpen.memory} onToggle={() => toggleGroup('memory')} testId="echo-side-group-memory">
              <SideRow icon="brain" title="MEMORY.md" meta="长期索引" onOpen={() => openMemorySide(memoryOwnerId, 'MEMORY.md', true)} isAcademic={isAcademic} testId="echo-side-memory-index" />
              {memoryNames.slice(0, 3).map(n => <SideRow key={n} icon="brain" title={n} onOpen={() => openMemorySide(memoryOwnerId, n)} isAcademic={isAcademic} testId={`echo-side-memory-${n}`} />)}
            </SideGroup>

            <SideGroup label="录音与引用" open={groupOpen.context} onToggle={() => toggleGroup('context')} right={<button type="button" aria-label="添加录音素材" title="去素材页添加或选择录音" className={smallLink} onClick={() => { useEchoStore.getState().setTab('materials'); if (useStore.getState().currentPage === 'settings') void useStore.getState().goto('echo') }}>＋</button>} testId="echo-side-group-context">
              {readyMaterials.length === 0 ? <div className={`text-[11px] px-2 py-1.5 ${mutedText}`}>已转写录音会出现在这里，可查看或挂载</div> : readyMaterials.slice(0, 3).map(m => (
                <SideRow key={m.id} icon="mic" title={m.title} meta="录音" actionLabel="挂载" onAction={() => useEchoStore.getState().mountMaterial?.(m.id)} onOpen={() => openTab(target, { key: `material:${m.id}`, kind: 'material', title: m.title, refId: m.id })} isAcademic={isAcademic} testId={`echo-side-material-${m.id}`} />
              ))}
            </SideGroup>

            <div className="mt-1">
              <div className={`px-1.5 pb-1.5 text-[11px] ${mutedText}`}>空间与工具</div>
              <ToolOptionList options={homeToolOptions} onOpen={openToolOption} isAcademic={isAcademic} testId="echo-side-home-tool-list" />
            </div>
          </div>
        </div>
      )
    }
    if (activeTab.kind === 'newtab') {
      return (
        <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3.5 space-y-4" data-testid="echo-side-newtab-page">
          <div className="px-1">
            <div className={`font-semibold text-xs ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>工具与文件</div>
            <div className={`text-[11px] mt-0.5 ${mutedText}`}>点选后在当前标签页打开</div>
          </div>
          <div>
            <div className={`px-1 pb-1.5 text-[11px] ${mutedText}`}>侧栏工具</div>
            <ToolOptionList options={newtabToolOptions} onOpen={openToolOption} isAcademic={isAcademic} testId="echo-side-newtab-tool-list" />
          </div>
          <div>
            <div className={`px-1 pb-1 text-[11px] ${mutedText}`}>常用文件与记忆</div>
            <div className="flex flex-col">
              <SideRow icon="brain" title="MEMORY.md" meta="长期记忆" onOpen={() => openMemorySide(memoryOwnerId, 'MEMORY.md', true)} isAcademic={isAcademic} testId="echo-side-newtab-memory-index" />
              {memoryNames.slice(0, 3).map(n => (
                <SideRow key={`nt-mem-${n}`} icon="brain" title={n} meta="记忆" onOpen={() => openMemorySide(memoryOwnerId, n)} isAcademic={isAcademic} testId={`echo-side-newtab-memory-${n}`} />
              ))}
              {artifactEntries.slice(0, 5).map(a => (
                <SideRow
                  key={`nt-asset-${a.ownerId}-${a.name}`}
                  icon="file" title={a.name} meta={a.ownerName}
                  onOpen={() => openArtifactSide(a.ownerId, a.name)}
                  isAcademic={isAcademic}
                  testId={`echo-side-newtab-artifact-${a.name}`}
                />
              ))}
            </div>
          </div>
        </div>
      )
    }
    return <SideTabContent tab={activeTab} target={target} currentAgent={currentAgent} isAcademic={isAcademic} openArtifact={openArtifactSide} openMemory={openMemorySide} openSpecial={openSpecial} inlineNotice={inlineNotice} setInlineNotice={setInlineNotice} />
  })()

  const pinned = tabSet.tabs.filter(t => t.pinned)
  const normalTabs = tabSet.tabs.filter(t => !t.pinned)
  const renderTab = (tab: EchoSideTab) => {
    const active = tab.key === activeTab.key
    return (
      <div
        key={tab.key} data-tab-key={tab.key} data-active-tab={active ? '1' : '0'}
        role="presentation"
        className={`group relative flex items-center h-8 rounded-lg ${tab.pinned ? 'shrink-0' : 'shrink'} ${active ? (isAcademic ? 'bg-white/[0.1] text-parchment' : 'bg-black/[0.08] text-[#2d261f]') : (isAcademic ? 'text-parchment/80 hover:bg-white/[0.05]' : 'text-[#5f5348] hover:bg-black/[0.04]')}`}
        style={{ flex: tab.pinned ? '0 0 56px' : '0 1 128px', minWidth: tab.pinned ? 56 : 104, maxWidth: tab.pinned ? 56 : 152 }}
      >
        <button type="button" role="tab" aria-selected={active} data-testid={`echo-side-tab-${tab.key}`} title={tab.title} onClick={() => activateTab(target, tab.key)} className={`flex-1 min-w-0 h-full bg-transparent border-none cursor-pointer flex items-center gap-1.5 pl-2 ${tab.pinned ? 'pr-2' : active ? 'pr-6' : 'pr-1 group-hover:pr-6 group-focus-within:pr-6'} text-left text-[11px] text-inherit`}>
          <Svg name={KIND_ICONS[tab.kind]} size={12} /><span className="truncate">{tab.title}</span>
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
            title={tab.kind === 'agent-edit' ? `关闭标签 ${tab.title}（暂存草稿，重开可恢复）` : undefined}
            className={`absolute right-0.5 top-1/2 -translate-y-1/2 flex w-6 h-6 min-w-6 min-h-6 items-center justify-center rounded border-none bg-transparent cursor-pointer text-inherit ${active ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto focus-visible:opacity-100'}`}
          >×</button>
        )}
      </div>
    )
  }

  return (
    <aside
      data-testid="echo-side-panel"
      className={`shrink-0 relative rounded-2xl flex flex-col overflow-hidden ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}
      style={{
        width: panelWidth, flexBasis: panelWidth,
        background: isAcademic ? 'rgba(22,17,13,0.78)' : '#f4f0e8',
        backdropFilter: isAcademic ? 'blur(22px)' : undefined,
        boxShadow: '0 16px 40px rgba(0,0,0,0.16)',
      }}
    >
      <div
        data-testid="echo-side-resize-handle" role="separator" aria-orientation="vertical" aria-label="调整侧栏宽度" tabIndex={0}
        onPointerDown={onHandlePointerDown}
        onKeyDown={e => {
          if (e.key === 'ArrowLeft') { e.preventDefault(); updatePanelWidth(widthRef.current + 24); persistPanelWidth() }
          else if (e.key === 'ArrowRight') { e.preventDefault(); updatePanelWidth(widthRef.current - 24); persistPanelWidth() }
        }}
        className={`absolute left-0 top-0 bottom-0 w-1.5 z-30 cursor-col-resize focus:outline-none ${isAcademic ? 'hover:bg-[#d97757]/40 focus:bg-[#d97757]/50' : 'hover:bg-[#c96445]/30 focus:bg-[#c96445]/40'}`}
      />
      <div ref={tabsHeaderRef} className="flex items-center gap-1 px-2.5 shrink-0 relative" style={{ height: 52 }}>
        <div role="tablist" aria-label="固定标签" className="flex items-center gap-1 shrink-0">
          {pinned.map(renderTab)}
        </div>
        <div ref={tabsRef} role="tablist" aria-label="聊天标签" className="flex items-center gap-1 overflow-x-auto min-w-0 [&::-webkit-scrollbar]:hidden" style={{ flex: '0 1 auto', scrollbarWidth: 'none' }}>
          {normalTabs.map(renderTab)}
        </div>
        {tabsOverflow && normalTabs.length > 0 && (
          <div ref={overflowRef} className="relative shrink-0" onKeyDown={onOverflowKeyDown}>
            <button
              ref={overflowBtnRef}
              type="button" data-testid="echo-side-tab-overflow" aria-label="全部标签列表" title="全部标签列表"
              aria-expanded={overflowOpen && tabsOverflow} onClick={() => setOverflowOpen(v => !v)}
              className={`w-7 h-7 min-w-7 shrink-0 flex items-center justify-center rounded-md border-none cursor-pointer text-xs ${isAcademic ? 'bg-transparent text-parchment/80 hover:bg-white/10' : 'bg-transparent text-[#5f5348] hover:bg-black/5'}`}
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
        <button type="button" data-testid="echo-side-panel-new-tab" aria-label="新标签页" title="新标签页" onClick={() => newTab(target)} className={`w-7 h-7 rounded-lg flex items-center justify-center border-none cursor-pointer shrink-0 ${isAcademic ? 'bg-transparent text-parchment/80 hover:bg-white/10 hover:text-parchment' : 'bg-transparent text-[#5f5348] hover:bg-black/5'}`}><Svg name="plus" size={16} /></button>
        <button type="button" data-testid="echo-side-panel-toggle" aria-label="收起侧栏" title="收起侧栏" onClick={() => setSideOpen(false)} className={`ml-auto w-7 h-7 rounded-lg flex items-center justify-center border-none cursor-pointer shrink-0 ${isAcademic ? 'bg-transparent text-parchment/80 hover:bg-white/10' : 'bg-transparent text-[#5f5348] hover:bg-black/5'}`}><Svg name="panel" size={16} /></button>
      </div>
      {body}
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
  inlineNotice: string
  setInlineNotice: (s: string) => void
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
  if (tab.kind === 'material') return <MaterialDetailView tab={tab} isAcademic={props.isAcademic} />
  if (tab.kind === 'work') return <WorkView tab={tab} target={props.target} isAcademic={props.isAcademic} openArtifact={props.openArtifact} />
  if (tab.kind === 'plan') return <PlanView target={props.target} isRoom={props.target === 'room'} isAcademic={props.isAcademic} />
  if (tab.kind === 'workspace') return <WorkspaceFilesToolView key={props.target} target={props.target} currentAgent={props.currentAgent} isAcademic={props.isAcademic} openArtifact={props.openArtifact} openMemory={props.openMemory} />
  if (tab.kind === 'browser') return (
    <div data-testid="echo-side-browser-tab" className="flex-1 min-h-0 flex flex-col overflow-hidden">
      <BrowserPanel theme={props.isAcademic ? 'academic' : 'newspaper'} />
    </div>
  )
  if (tab.kind === 'members') return <MembersHomeView isAcademic={props.isAcademic} openSpecial={props.openSpecial} />
  if (tab.kind === 'agent-edit') return <AgentInlineFormView key={tab.key} tab={tab} isAcademic={props.isAcademic} />
  if (tab.kind === 'search') return <SideLocalSearchView isAcademic={props.isAcademic} openResult={(it, query) => props.openSpecial('search-result', it.title.slice(0, 12), it.key, { filePath: it.filePath, source: it.source, title: it.title, snippet: it.snippet, query })} />
  if (tab.kind === 'search-result') return <SearchResultPreviewView tab={tab} isAcademic={props.isAcademic} />
  if (tab.kind === 'exhibit') return <ExhibitView isAcademic={props.isAcademic} />
  if (tab.kind === 'runtime') return <RuntimeStatusView isAcademic={props.isAcademic} />
  if (tab.kind === 'service') return <ServiceLinksView isAcademic={props.isAcademic} />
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

function MaterialDetailView({ tab, isAcademic }: { tab: EchoSideTab; isAcademic: boolean }) {
  const [tr, setTr] = useState<TranscriptData | null>(null)
  const materials = useEchoStore(s => s.materials)
  const activeTarget = useEchoTeamStore(s => s.activeTarget)
  const agents = useEchoTeamStore(s => s.agents)
  const m = materials.find(x => x.id === tab.refId)
  const targetLabel = !activeTarget || activeTarget === 'room' ? '主群聊' : (agents.find(a => a.id === activeTarget)?.name ?? activeTarget)
  const mountable = Boolean(m && m.status === 'ready' && tab.refId)
  useEffect(() => {
    let alive = true
    if (tab.refId && typeof ipc.echoGetTranscript === 'function') void ipc.echoGetTranscript(tab.refId).then(r => { if (alive) setTr(r) }).catch(() => {})
    return () => { alive = false }
  }, [tab.refId])
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pb-6" data-testid="echo-side-material-detail">
      <PageHead badge="录音素材" isAcademic={isAcademic} />
      <h3 className={`text-sm font-semibold mt-1 mb-3 ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>{m?.title || tab.title}</h3>
      <button
        type="button" disabled={!mountable}
        title={mountable ? `挂载到：${targetLabel}` : '素材不存在或尚未转写完成'}
        onClick={() => { if (mountable && tab.refId) useEchoStore.getState().mountMaterial?.(tab.refId) }}
        className="px-3 py-1.5 rounded-lg border-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed bg-[#a84627] text-white text-xs"
      >挂载到当前对话</button>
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

function WorkspaceFilesToolView({ target, currentAgent, isAcademic, openArtifact, openMemory }: {
  target: string; currentAgent?: EchoAgentProfile; isAcademic: boolean
  openArtifact: (agentId: string, name: string) => void
  openMemory: (agentId: string, name: string, isIndex?: boolean) => void
}) {
  const agents = useEchoTeamStore(s => s.agents)
  const artifacts = useEchoTeamStore(s => s.artifacts)
  const memoryFiles = useEchoTeamStore(s => s.memoryFiles)
  const isRoom = target === 'room'
  const defaultAgentId = currentAgent?.id || (isRoom ? 'main-assistant' : target)
  const [section, setSection] = useState<'artifacts' | 'memory'>('artifacts')
  const [artifactOwner, setArtifactOwner] = useState<string>(isRoom ? 'all' : defaultAgentId)
  const [memoryAgentId, setMemoryAgentId] = useState(defaultAgentId)
  const mutedText = isAcademic ? 'text-parchment/60' : 'text-[#6f6a62]'
  const dirAgentId = section === 'memory' ? memoryAgentId : (artifactOwner === 'all' ? defaultAgentId : artifactOwner)

  const artifactRows = Object.entries(artifacts)
    .filter(([id]) => artifactOwner === 'all' || id === artifactOwner)
    .flatMap(([ownerId, list]) => (list || []).map(a => ({ ...a, ownerId, ownerName: agents.find(x => x.id === ownerId)?.name || '成员' })))
    .sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0))
  const memoryNames = memoryFiles[memoryAgentId] || []
  const selectClass = `max-w-[132px] rounded-md px-1.5 py-1 text-[11px] border outline-none ${isAcademic ? 'bg-[#211913] text-parchment border-parchment/20' : 'bg-white text-[#2d261f] border-black/15'}`
  const segBtn = (active: boolean) => `px-2.5 py-1 rounded-lg text-xs border-none cursor-pointer ${active ? (isAcademic ? 'bg-white/15 text-parchment font-semibold' : 'bg-white text-[#262421] font-semibold shadow-sm') : (isAcademic ? 'bg-transparent text-parchment/65 hover:text-parchment' : 'bg-transparent text-[#6f6a62] hover:text-[#2d261f]')}`
  const openDir = (subdir: 'workspace' | 'artifacts' | 'memory') => { if (typeof ipc.echoTeamOpenDir === 'function') void ipc.echoTeamOpenDir({ agentId: dirAgentId, subdir }) }

  return (
    <div className="flex-1 min-h-0 flex flex-col" data-testid="echo-side-workspace-tab">
      <div className="px-3 pt-1 pb-2.5 flex items-center justify-between gap-2 shrink-0">
        <div className={`flex items-center gap-0.5 p-0.5 rounded-xl ${isAcademic ? 'bg-white/[0.06]' : 'bg-black/[0.05]'}`}>
          <button type="button" data-testid="echo-side-files-tab-artifacts" aria-pressed={section === 'artifacts'} onClick={() => setSection('artifacts')} className={segBtn(section === 'artifacts')}>产物</button>
          <button type="button" data-testid="echo-side-files-tab-memory" aria-pressed={section === 'memory'} onClick={() => setSection('memory')} className={segBtn(section === 'memory')}>记忆</button>
        </div>
        {section === 'artifacts' ? (
          <select aria-label="产物成员筛选" data-testid="echo-side-files-artifact-owner" value={artifactOwner} onChange={e => setArtifactOwner(e.target.value)} className={selectClass}>
            <option value="all">全部成员</option>
            {agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        ) : (
          <select aria-label="记忆所属成员" data-testid="echo-side-files-memory-owner" value={memoryAgentId} onChange={e => setMemoryAgentId(e.target.value)} className={selectClass}>
            {agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-2.5 pb-3">
        {section === 'artifacts' ? (
          artifactRows.length === 0
            ? <div className={`text-[11px] px-2 py-6 text-center ${mutedText}`}>产物空间还没有文件</div>
            : artifactRows.map(a => (
              <SideRow key={`${a.ownerId}-${a.name}`} icon="file" title={a.name} meta={artifactOwner === 'all' ? a.ownerName : `${Math.max(1, Math.round(a.size / 1024))} KB`} onOpen={() => openArtifact(a.ownerId, a.name)} isAcademic={isAcademic} testId={`echo-side-files-artifact-${a.ownerId}-${a.name}`} />
            ))
        ) : (
          <>
            <SideRow icon="brain" title="MEMORY.md" meta="长期记忆索引" onOpen={() => openMemory(memoryAgentId, 'MEMORY.md', true)} isAcademic={isAcademic} testId="echo-side-files-memory-index" />
            {memoryNames.map(n => <SideRow key={n} icon="brain" title={n} meta="记忆" onOpen={() => openMemory(memoryAgentId, n)} isAcademic={isAcademic} testId={`echo-side-files-memory-${n}`} />)}
          </>
        )}
      </div>
      <div className={`px-3 py-2.5 border-t flex items-center justify-between gap-2 text-[11px] shrink-0 ${isAcademic ? 'border-parchment/10' : 'border-black/10'}`}>
        <button type="button" data-testid="echo-side-open-artifacts-dir" onClick={() => openDir('artifacts')} className={`bg-transparent border-none cursor-pointer p-0 ${mutedText} hover:text-ember`}>打开产物文件夹</button>
        <button type="button" data-testid="echo-side-open-workspace-dir" onClick={() => openDir('workspace')} className={`bg-transparent border-none cursor-pointer p-0 ${mutedText} hover:text-ember`}>打开工作区目录</button>
      </div>
    </div>
  )
}

function MembersHomeView({ isAcademic, openSpecial }: { isAcademic: boolean; openSpecial: ContentProps['openSpecial'] }) {
  const agents = useEchoTeamStore(s => s.agents)
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-6" data-testid="echo-side-members-tab">
      <PageHead badge="成员与主助理" isAcademic={isAcademic} />
      {agents.map(a => (
        <div key={a.id} className={`flex items-center gap-2.5 p-2.5 rounded-xl mb-1.5 ${isAcademic ? 'bg-white/[0.05]' : 'bg-white'}`}>
          <EchoAvatar id={a.avatarId} size={30} />
          <div className="flex-1 min-w-0">
            <div className={`text-xs font-semibold truncate ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>{a.isMain ? `${a.name} · 掌管` : a.name}</div>
            <div className={`text-[11px] truncate ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>{a.specialty}</div>
          </div>
          <button type="button" aria-label={`编辑 ${a.name || '成员设置'}`} onClick={() => openSpecial('agent-edit', a.name || '成员设置', a.id)} className={`px-2 py-1 rounded-lg border-none cursor-pointer text-[11px] ${isAcademic ? 'bg-[#d97757]/20 text-[#f0a082]' : 'bg-[#fbece5] text-[#9c3f1e]'}`}>编辑</button>
        </div>
      ))}
      <button type="button" data-testid="echo-side-add-agent" onClick={() => openSpecial('agent-edit', '新增成员', undefined, { isNew: true })} className={`mt-2 w-full py-2 rounded-xl border-none cursor-pointer text-xs ${isAcademic ? 'bg-[#d97757]/20 text-[#f0a082]' : 'bg-[#fbece5] text-[#9c3f1e]'}`}>＋ 新增成员</button>
    </div>
  )
}

type TeamModelOption = { id: string; label: string; efforts: string[]; defaultEffort?: string }

function AgentInlineFormView({ tab, isAcademic }: { tab: EchoSideTab; isAcademic: boolean }) {
  const agents = useEchoTeamStore(s => s.agents)
  const upsert = useEchoTeamStore(s => s.upsertAgent)
  const cur = tab.meta?.isNew ? null : (agents.find(a => a.id === tab.refId) || null)
  const isMain = Boolean(cur?.isMain)
  const [initial] = useState<InlineDraft>(() => inlineDraftCache.get(tab.key) || baseInlineDraft(cur))
  const restoredRef = useRef(inlineDraftCache.has(tab.key))
  const savedRef = useRef(false)
  const [name, setName] = useState(initial.name)
  const [avatarId, setAvatarId] = useState(initial.avatarId)
  const [specialty, setSpecialty] = useState(initial.specialty)
  const [soul, setSoul] = useState(initial.soul)
  const [model, setModel] = useState(initial.model)
  const [effort, setEffort] = useState(initial.reasoningEffort)
  const [models, setModels] = useState<TeamModelOption[]>([])
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const agentErrorRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!err) return
    try { agentErrorRef.current?.scrollIntoView?.({ block: 'nearest' }) } catch { /* ignore */ }
  }, [err])
  const target = useEchoTeamStore(s => s.activeTarget)

  useEffect(() => {
    let alive = true
    void Promise.resolve(typeof ipc.echoTeamModels === 'function' ? ipc.echoTeamModels() : { models: [] })
      .then(r => { if (alive) setModels(r?.models || []) }).catch(() => {})
    return () => { alive = false }
  }, [])

  useEffect(() => {
    if (savedRef.current) return
    const d = { name, avatarId, specialty, soul, model, reasoningEffort: effort }
    if (isInlineDraftDirty(d, cur)) inlineDraftCache.set(tab.key, d)
    else inlineDraftCache.delete(tab.key)
  }, [name, avatarId, specialty, soul, model, effort, tab.key, cur])

  const dirty = isInlineDraftDirty({ name, avatarId, specialty, soul, model, reasoningEffort: effort }, cur)
  const clearDraft = () => {
    const b = baseInlineDraft(cur)
    setName(b.name); setAvatarId(b.avatarId); setSpecialty(b.specialty); setSoul(b.soul); setModel(b.model); setEffort(b.reasoningEffort)
    inlineDraftCache.delete(tab.key)
    restoredRef.current = false
  }

  const save = async () => {
    if (!name.trim()) { setErr('请填写成员名字'); return }
    setSaving(true); setErr('')
    const ok = await upsert({
      ...(cur?.id ? { id: cur.id } : {}), ...(isMain ? { isMain: true } : {}),
      name: name.trim(), avatarId, specialty: specialty.trim(), soul,
      harness: 'codex', model: model.trim() || null, reasoningEffort: effort.trim() || null,
      permissionPreset: cur?.permissionPreset || 'workspace',
      includeGlobalProfile: cur?.includeGlobalProfile ?? isMain,
      skillNames: cur ? [...cur.skillNames] : ['parlor-notes', 'parlor-books'],
    })
    if (ok) { savedRef.current = true; inlineDraftCache.delete(tab.key) }
    setSaving(false)
    if (!ok) { setErr(useEchoTeamStore.getState().lastAgentError || '保存失败'); return }
    useEchoTeamStore.getState().clearError()
    useEchoTeamStore.getState().closeSideTab(target, tab.key)
    useEchoTeamStore.getState().openSideTab(target, { key: 'special:members', kind: 'members', title: '成员列表' })
  }
  const inputCls = `w-full rounded-lg px-2.5 py-1.5 text-xs border outline-none mt-1 ${isAcademic ? 'bg-black/25 border-parchment/10 text-parchment' : 'bg-white border-black/10 text-[#2d261f]'}`
  const labelCls = `block text-[11px] mb-2.5 ${isAcademic ? 'text-parchment/80' : 'text-[#5f5348]'}`
  const selectedModel = models.find(m => m.id === model.trim())
  const baseEfforts = selectedModel?.efforts?.length ? selectedModel.efforts : ['low', 'medium', 'high']
  const effortOpts = Array.from(new Set([...baseEfforts, ...(effort && !baseEfforts.includes(effort) ? [effort] : [])]))
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pb-6" data-testid="echo-side-agent-form">
      <PageHead badge={cur ? '编辑成员' : '新增成员'} title={cur?.name} isAcademic={isAcademic} />
      <p className={`text-[11px] mt-0 mb-2.5 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>常用设置 · 完整配置可点高级设置</p>
      {dirty && restoredRef.current && (
        <div data-testid="echo-inline-draft-restored" className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg mb-2.5 text-[11px] ${isAcademic ? 'bg-white/[0.06] text-parchment/85' : 'bg-white border border-black/10 text-[#5f5348]'}`}>
          <span>恢复上次未保存草稿</span>
          <button type="button" onClick={clearDraft} className={`bg-transparent border-none cursor-pointer text-[11px] underline p-0 ${isAcademic ? 'text-[#f0a082]' : 'text-[#9c3f1e]'}`}>点此清除草稿</button>
        </div>
      )}
      <label className={labelCls}>名字
        <input data-testid="echo-side-agent-name" value={name} disabled={isMain} onChange={e => setName(e.target.value)} className={`${inputCls} disabled:opacity-50`} />
      </label>
      <div className={`text-[11px] mb-1.5 ${isAcademic ? 'text-parchment/80' : 'text-[#5f5348]'}`}>头像</div>
      <div className="flex gap-1.5 flex-wrap mb-2">
        {ECHO_AVATARS.map(a => <button key={a.id} type="button" onClick={() => setAvatarId(a.id)} aria-label={`头像 ${a.label}`} aria-pressed={avatarId === a.id} title={a.label} className={`rounded-full p-0.5 border-2 bg-transparent cursor-pointer ${avatarId === a.id ? 'border-[#d97757]' : 'border-transparent'}`}><EchoAvatar id={a.id} size={26} /></button>)}
      </div>
      <label className={labelCls}>专长描述
        <input data-testid="echo-side-agent-specialty" value={specialty} onChange={e => setSpecialty(e.target.value)} className={inputCls} />
      </label>
      <label className={labelCls}>成员模型
        <select data-testid="echo-side-agent-model" value={model} onChange={e => setModel(e.target.value)} className={inputCls}>
          <option value="">跟随团队/默认模型</option>
          {model && !models.some(m => m.id === model) && <option value={model}>{model}</option>}
          {models.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </label>
      <label className={labelCls}>思考强度
        <select data-testid="echo-side-agent-effort" value={effort} onChange={e => setEffort(e.target.value)} className={inputCls}>
          <option value="">跟随模型默认</option>
          {effortOpts.map(v => <option key={v} value={v}>{EFFORT_LABELS[v] || v}</option>)}
        </select>
      </label>
      <label className={labelCls}>人设与工作准则
        <textarea rows={4} value={soul} onChange={e => setSoul(e.target.value)} className={inputCls} />
      </label>
      {err && <div ref={agentErrorRef} role="alert" data-testid="echo-side-agent-error" className={`text-xs mb-2 ${isAcademic ? 'text-[#ff9d8a]' : 'text-[#9c3f1e]'}`}>{err}</div>}
      <div className="flex items-center gap-2 flex-wrap">
        <button type="button" data-testid="echo-side-agent-save" disabled={saving} onClick={() => void save()} className="px-3 py-1.5 rounded-lg border-none bg-[#a84627] text-white text-xs cursor-pointer disabled:opacity-50">{saving ? '保存中…' : '保存'}</button>
        <button
          type="button" aria-label="放弃未保存修改并关闭" title="放弃未保存修改并关闭"
          onClick={() => {
            savedRef.current = true
            inlineDraftCache.delete(tab.key)
            restoredRef.current = false
            useEchoTeamStore.getState().closeSideTab(target, tab.key)
          }}
          className={`px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${isAcademic ? 'border-parchment/15 bg-white/10 text-inherit' : 'border-black/10 bg-white text-[#5f5348]'}`}
        >取消</button>
        <button type="button" onClick={() => useEchoTeamStore.getState().openEditor(cur, { name, avatarId, specialty, soul, model, reasoningEffort: effort })} className={`border px-2.5 py-1 rounded-lg text-[11px] cursor-pointer ${isAcademic ? 'text-parchment/80 border-parchment/25 bg-transparent hover:bg-white/10' : 'text-[#5f5348] border-black/20 bg-white hover:bg-black/5'}`}>高级设置</button>
      </div>
      <p data-testid="echo-inline-draft-rule-hint" className={`text-[11px] mt-2 mb-0 ${isAcademic ? 'text-parchment/60' : 'text-[#6f6a62]'}`}>草稿规则：关闭标签（×）会暂存草稿、重开可恢复；点「取消」放弃本次未保存修改。</p>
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

function ExhibitView({ isAcademic }: { isAcademic: boolean }) {
  const painting = useStore(s => s.currentPaintings.briefing)
  const swap = useStore(s => s.swapPainting)
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pb-6" data-testid="echo-side-exhibit-tab">
      <PageHead badge="今日展品" isAcademic={isAcademic} />
      <p className={`text-[11px] leading-relaxed mb-3 ${isAcademic ? 'text-parchment/75' : 'text-[#5f5348]'}`}>今晚画室推荐的这幅画，换一幅只换背景，不影响聊天。</p>
      {painting ? (
        <figure className="m-0 p-2 bg-[#1c130d] border border-parchment/15 shadow-xl rounded-sm">
          <div className="aspect-[4/3] max-h-[260px] w-full overflow-hidden bg-[#1c130d] flex items-center justify-center"><img src={painting.url} alt={painting.title} className="w-full h-full object-contain" style={{ filter: 'brightness(1.08) saturate(1.05)' }} /></div>
          <figcaption className="mt-1.5 flex justify-between gap-2 text-[11px] text-parchment/80"><span className="truncate" title={formatAttribution(painting)}>{formatAttribution(painting)}</span><span className="shrink-0">今日展品</span></figcaption>
        </figure>
      ) : <div className={`text-xs py-6 text-center ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>画作加载中…</div>}
      <button type="button" onClick={() => void swap('briefing')} className={`mt-3 px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${isAcademic ? 'border-parchment/15 bg-white/10 text-inherit' : 'border-black/15 bg-white text-[#5f5348]'}`}>换一幅展品</button>
    </div>
  )
}

function RuntimeStatusView({ isAcademic }: { isAcademic: boolean }) {
  const [info, setInfo] = useState<{ installed: boolean; version?: string; resolvedCommand?: string; codexHome?: string; authPresent: boolean; error?: string } | null>(null)
  const [checking, setChecking] = useState(false)
  const check = useCallback(async () => {
    if (typeof ipc.echoTeamCodexStatus !== 'function') return
    setChecking(true)
    try { setInfo(await ipc.echoTeamCodexStatus()) } finally { setChecking(false) }
  }, [])
  useEffect(() => { void check() }, [check])
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pb-6" data-testid="echo-side-runtime-tab">
      <PageHead badge="运行环境" isAcademic={isAcademic} />
      <div className={`rounded-xl p-3 mb-3 text-xs ${info?.installed && info.authPresent ? (isAcademic ? 'bg-[#86b894]/10 text-[#9ed0ab]' : 'bg-[#e8f3ec] text-[#2f6a44]') : (isAcademic ? 'bg-[#d97757]/15 text-[#f0a082]' : 'bg-[#fbece5] text-[#9c3f1e]')}`}>
        {checking ? '正在检测 Codex harness…' : info ? (info.installed ? (info.authPresent ? '✓ Codex harness 已就绪（登录凭证有效）' : '⚠ 已找到 Codex CLI，但缺少登录凭证 auth.json') : '✗ 未检测到可用的 Codex CLI') : '尚未检测'}
      </div>
      {info && <div className={`text-[11px] space-y-2 font-mono break-all ${isAcademic ? 'text-parchment/75' : 'text-[#5f5348]'}`}>
        {info.resolvedCommand && <div>命令：{info.resolvedCommand}</div>}
        {info.version && <div>版本：{info.version}</div>}
        {info.codexHome && <div>CODEX_HOME：{info.codexHome}</div>}
        {info.error && <div className={isAcademic ? 'text-[#f0a082]' : 'text-[#9c3f1e]'}>{info.error}</div>}
      </div>}
      <button type="button" data-testid="echo-side-recheck-runtime" onClick={() => void check()} className={`mt-4 px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${isAcademic ? 'border-parchment/15 bg-white/10 text-inherit' : 'border-black/15 bg-white text-[#5f5348]'}`}>重新检测</button>
    </div>
  )
}

function ServiceLinksView({ isAcademic }: { isAcademic: boolean }) {
  const setTab = useEchoStore(s => s.setTab)
  const setConfigSubTab = useEchoStore(s => s.setConfigSubTab)
  const gotoSettingsSection = useEchoStore(s => s.gotoSettingsSection)
  const agents = useEchoTeamStore(s => s.agents)
  const target = useEchoTeamStore(s => s.activeTarget)
  const curAgent = target !== 'room' ? (agents.find(a => a.id === target) || agents[0]) : (agents.find(a => a.isMain) || agents[0])
  const openCurrentModelSettings = () => {
    useEchoTeamStore.getState().openSideTab(target, {
      key: `agent-edit:${curAgent?.id || 'new'}`, kind: 'agent-edit',
      title: curAgent ? `模型与成员设置 · ${curAgent.name}` : '模型与成员设置',
      refId: curAgent?.id,
    })
  }
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pb-6 space-y-2.5" data-testid="echo-side-service-tab">
      <PageHead badge="模型与语音" isAcademic={isAcademic} />
      <p className={`text-xs leading-relaxed ${isAcademic ? 'text-parchment/75' : 'text-[#5f5348]'}`}>在这里直接设置成员模型与思考强度；运行参数与语音识别服务在配置中心管理。</p>
      <button type="button" onClick={openCurrentModelSettings} className={`w-full text-left px-3 py-2.5 rounded-xl border-none cursor-pointer text-xs ${isAcademic ? 'bg-[#d97757]/20 text-[#f0a082]' : 'bg-[#fbece5] text-[#9c3f1e]'}`}>模型与成员设置 ›</button>
      <button type="button" onClick={() => { setConfigSubTab('team'); setTab('config') }} className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs cursor-pointer ${isAcademic ? 'border-parchment/15 bg-white/10 text-inherit' : 'border-black/10 bg-white text-[#5f5348]'}`}>Agent 团队运行参数 ›</button>
      <button type="button" onClick={() => void gotoSettingsSection('service')} className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs cursor-pointer ${isAcademic ? 'border-parchment/15 bg-white/10 text-inherit' : 'border-black/10 bg-white text-[#5f5348]'}`}>语音识别与全局模型服务 ›</button>
    </div>
  )
}

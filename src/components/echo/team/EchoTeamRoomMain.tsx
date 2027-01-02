import { Fragment, lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { EchoTurn, TeamRoomItem } from '@shared/echo'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { ipc } from '@/lib/ipc'
import { EchoAvatar } from '../EchoAvatar'
import { useEchoDollLiveState } from '../useEchoDollLiveState'
import { companionDollLabel } from '@/lib/echo-doll-state'
import { resolveCompanionStage } from '@/lib/echo-companion-stage'
import { AgentProposalCard } from './AgentProposalCard'
import { MentionText, MentionMarkdown } from './MentionText'
import { ClarifyInline, ToolTraceSummary } from './TraceBlocksView'
import { EchoHoverControls } from './EchoHoverControls'
import { EchoCardEntryChip, getResultCardId } from './EchoCardEntryChip'
import { OnboardingAvatarCard } from '../OnboardingAvatarCard'
import { resolveOnboardingAvatarCardMode } from '@/lib/echo-onboarding-avatar-card'
import { formatTimeDivider, shouldShowTimeDivider } from '@/lib/echo-time-divider'
import { preloadAgentEditorModal, preloadEchoAgentConfigPage } from '@/lib/page-preload'

const EchoSidePanel = lazy(() => import('./EchoSidePanel').then(m => ({ default: m.EchoSidePanel })))

function textOfBlocks(turn: EchoTurn): string {
  return turn.blocks.filter(b => b.kind === 'assistant_text').map(b => (b as Extract<typeof b, { kind: 'assistant_text' }>).text).join('')
}
function shortWorkTitle(item: TeamRoomItem): string {
  return (item.task || item.text || '协作记录').replace(/\s+/g, ' ').trim() || '协作记录'
}
function quotedExcerpt(raw: string): string {
  let body = (raw.split(/\s*（(?:来源|上文参考)：/)[0] ?? raw).trim()
  if (body.startsWith('引用：')) body = body.slice(3).trim()
  if (/^\[引自/.test(body)) {
    const lines = body.split('\n')
    body = (lines.slice(1).join('\n') || lines[0] || '').trim()
  }
  body = body.replace(/\s+/g, ' ').trim()
  if (!body || /^\[引自/.test(body)) body = raw.replace(/\s+/g, ' ').trim()
  return body.length > 56 ? `${body.slice(0, 56)}…` : body
}
const FILE_ICON = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>
)
const WAVE_ICON = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0"><path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 10v4"/></svg>
)
const AT_SIGN_ICON = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/></svg>
)
const CHEVRON_RIGHT_ICON = (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
)
const FOLDER_ICON = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>
)
const ROW_PLUS_ICON = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
)
const CHECK_ICON = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>
)
const CHIP_X_ICON = (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
)

function formatTime(ts?: number): string {
  if (!ts) return ''
  try { return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) } catch { return '' }
}
function fmtDurText(sec?: number): string {
  return sec !== undefined && Number.isFinite(sec) && sec > 0
    ? `${Math.floor(sec / 60)}分${String(Math.round(sec % 60)).padStart(2, '0')}秒`
    : ''
}

export function EchoTeamRoomMain({ leadingControl }: { leadingControl?: ReactNode; leftSidebarCollapsed?: boolean } = {}) {
  const activeTarget = useEchoTeamStore(s => s.activeTarget)
  const agents = useEchoTeamStore(s => s.agents)
  const roomItems = useEchoTeamStore(s => s.roomItems)
  const teamInitialized = useEchoTeamStore(s => s.initialized)
  // 精确订阅当前目标切片：其他私聊 thread / running / draft 更新不触发群聊主区重渲染。
  const activePrivateThread = useEchoTeamStore(s => s.privateThreads[s.activeTarget])
  const running = useEchoTeamStore(s => Boolean(s.runningByKey[activeTarget === 'room' ? 'room' : `private:${activeTarget}`]))
  const draft = useEchoTeamStore(s => s.draftsByTarget[s.activeTarget] ?? '')
  const mentionIdsSlice = useEchoTeamStore(s => s.mentionsByTarget[s.activeTarget])
  const quotedRefsSlice = useEchoTeamStore(s => s.quotedRefsByTarget[s.activeTarget])
  const error = useEchoTeamStore(s => s.error)
  const sidePanelOpen = useEchoTeamStore(s => s.sidePanelOpen)
  const openSideTab = useEchoTeamStore(s => s.openSideTab)
  const materials = useEchoStore(s => s.materials)
  const cards = useEchoStore(s => s.cards)
  const currentTab = useEchoStore(s => s.tab)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')

  const [plusOpen, setPlusOpen] = useState(false)
  const [plusPage, setPlusPage] = useState<'root' | 'mention' | 'material'>('root')
  const [menuIndex, setMenuIndex] = useState(0)
  const [memberMenuOpen, setMemberMenuOpen] = useState(false)
  const [mentionQuery, setMentionQuery] = useState<{ start: number; query: string } | null>(null)
  const [sendBusyHint, setSendBusyHint] = useState<string | null>(null)
  const [expandedQuotes, setExpandedQuotes] = useState<Record<string, boolean>>({})
  const [codexInfo, setCodexInfo] = useState<{ installed: boolean; authPresent?: boolean; error?: string } | null>(
    () => useEchoTeamStore.getState().codexStatusCache?.value ?? null,
  )
  const [eventDiffs, setEventDiffs] = useState<Record<string, string>>({})
  const codexMissing = codexInfo ? !codexInfo.installed : false
  const streamRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const plusTriggerRef = useRef<HTMLButtonElement | null>(null)
  const composerPopoverRef = useRef<HTMLDivElement | null>(null)
  const stickToBottomRef = useRef(true)
  const wasRunningRef = useRef(false)
  const pendingCaretRef = useRef<number | null>(null)

  const isRoom = activeTarget === 'room'
  const currentAgent = isRoom ? (agents.find(a => a.isMain) || agents[0]) : agents.find(a => a.id === activeTarget)
  const activeDollState = useEchoDollLiveState(isRoom ? 'room' : `private:${activeTarget}`)
  const hasActiveIngest = materials.some(m => ['queued', 'transcoding', 'transcribing', 'summarizing'].includes(m.status))
  const hasActiveRecordingEvent = roomItems.some(i => i.kind === 'event' && i.event?.type === 'recording.ready' && (i.eventStatus === 'queued' || i.eventStatus === 'running'))
  const companionStage = resolveCompanionStage({
    baseLabel: companionDollLabel(activeDollState),
    baseState: activeDollState,
    hasActiveIngest,
    hasActiveRecordingEvent,
  })
  const mentionIds = mentionIdsSlice ?? []
  const quotedRefs = quotedRefsSlice ?? []
  const hasSendableContent = Boolean(draft.trim() || mentionIds.length || quotedRefs.length)
  const mountedMaterialId = useEchoStore(s => s.mountedMaterialId)
  const onboardingDone = useEchoStore(s => s.onboardingStatus === 'completed')
  const onboardingSnapshot = useEchoStore(s => s.onboardingSnapshot)
  const avatarCardMode = resolveOnboardingAvatarCardMode(onboardingSnapshot)
  const [avatarCardAnchorId, setAvatarCardAnchorId] = useState<string | null>(null)
  const mountedMaterialTitle = useEchoStore(s => s.mountedMaterialTitle)
  const mountedDurationText = fmtDurText(materials.find(m => m.id === mountedMaterialId)?.durationSec)
  const allNames = useMemo(() => [...agents.map(a => a.name), '所有人'], [agents])
  const mainAgent = agents.find(a => a.isMain) || agents[0]
  const clusterMembers = mainAgent ? [mainAgent, ...agents.filter(a => a.id !== mainAgent.id)].slice(0, 4) : agents.slice(0, 4)
  const overflowCount = Math.max(0, agents.length - clusterMembers.length)

  const refreshCodexStatus = (force = false) => {
    void useEchoTeamStore.getState().refreshCodexStatus(force).then(r => { if (r) setCodexInfo(r) })
  }
  useEffect(() => {
    if (currentTab !== 'chat') return
    let alive = true
    // 首次自动检测推迟到首帧与首轮数据挂载之后，避免 Codex app-server spawn 抢占切页关键路径；
    // 结果按 TTL 在 store 缓存，重进 Echo 不重复拉起临时 app-server；手动「重新检测」立即 force。
    const timer = window.setTimeout(() => {
      void useEchoTeamStore.getState().refreshCodexStatus(false).then(r => { if (alive && r) setCodexInfo(r) })
    }, 200)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [currentTab])

  useEffect(() => {
    if (!isRoom || !teamInitialized || onboardingDone || typeof ipc.echoEnsureOnboardingOpening !== 'function') return
    void ipc.echoEnsureOnboardingOpening().catch(() => {})
  }, [isRoom, teamInitialized, onboardingDone])
  const lastRoomAgentItemId = useMemo(() => {
    for (let i = roomItems.length - 1; i >= 0; i--) {
      const it = roomItems[i]
      if (it.kind === 'agent' && !it.agentProposal) return it.id
    }
    return null
  }, [roomItems])
  useEffect(() => {
    if (avatarCardMode === 'hidden') { setAvatarCardAnchorId(null); return }
    if (avatarCardMode === 'active' && avatarCardAnchorId === null) setAvatarCardAnchorId(lastRoomAgentItemId)
  }, [avatarCardMode, avatarCardAnchorId, lastRoomAgentItemId])
  const effectiveAvatarCardAnchorId = avatarCardAnchorId ?? lastRoomAgentItemId
  useEffect(() => {
    setPlusOpen(false)
    setPlusPage('root')
    setMemberMenuOpen(false)
    setMentionQuery(null)
    setSendBusyHint(null)
  }, [activeTarget])
  useEffect(() => {
    if (wasRunningRef.current && !running) setSendBusyHint(null)
    wasRunningRef.current = running
  }, [running, activeTarget])
  useEffect(() => {
    if (!plusOpen && !memberMenuOpen) return
    const onPointer = (e: PointerEvent) => {
      const path = typeof e.composedPath === 'function' ? e.composedPath() : []
      const targetNode = e.target as Node | null
      const popEl = composerPopoverRef.current
      const trigEl = plusTriggerRef.current
      const insideComposer = Boolean(
        (popEl && (path.includes(popEl) || (targetNode && popEl.contains(targetNode)))) ||
        (trigEl && (path.includes(trigEl) || (targetNode && trigEl.contains(targetNode))))
      )
      const insideMember = path.some(n => n instanceof Element && (
        n.getAttribute('data-echo-member-popover') === '1' || n.getAttribute('data-testid') === 'echo-room-member-cluster'
      )) || Boolean(targetNode && (targetNode as Element).closest?.('[data-echo-member-popover], [data-testid="echo-room-member-cluster"]'))
      if (!insideComposer) {
        setPlusOpen(false)
        setPlusPage('root')
        setMentionQuery(null)
      }
      if (!insideMember) setMemberMenuOpen(false)
    }
    const onWindowKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (plusOpen) {
        e.preventDefault()
        if (mentionQuery || plusPage === 'root') closeComposerMenus()
        else { setPlusPage('root'); setMenuIndex(0) }
      } else if (memberMenuOpen) {
        setMemberMenuOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointer)
    window.addEventListener('keydown', onWindowKey)
    return () => { document.removeEventListener('pointerdown', onPointer); window.removeEventListener('keydown', onWindowKey) }
  }, [plusOpen, plusPage, mentionQuery, memberMenuOpen])

  useEffect(() => {
    const el = streamRef.current
    if (!el) return
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 260) {
      el.scrollTop = el.scrollHeight
      stickToBottomRef.current = true
    }
  }, [roomItems, activePrivateThread, activeTarget, quotedRefs.length, mountedMaterialId, sendBusyHint])

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return
    const el = streamRef.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      if (stickToBottomRef.current) el.scrollTop = el.scrollHeight
    })
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    return () => observer.disconnect()
  }, [])

  const closeComposerMenus = () => {
    setPlusOpen(false)
    setPlusPage('root')
    setMenuIndex(0)
    setMentionQuery(null)
  }
  const focusComposerNow = () => {
    const el = textareaRef.current
    if (!el) return
    el.focus()
    try { el.setSelectionRange(el.value.length, el.value.length) } catch { /* ignore */ }
  }
  useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(Math.max(el.scrollHeight || 24, 24), 160) + 'px'
  }, [draft, activeTarget])
  useLayoutEffect(() => {
    const pos = pendingCaretRef.current
    if (pos == null) return
    pendingCaretRef.current = null
    const el = textareaRef.current
    if (el) {
      el.focus()
      try { el.setSelectionRange(pos, pos) } catch { /* ignore */ }
    }
  }, [draft])

  const doSend = async () => {
    if (!hasSendableContent) return
    const busyText = '当前回复尚未结束，草稿已保留'
    if (running) {
      setSendBusyHint(busyText)
      return
    }
    const st = useEchoTeamStore.getState()
    const sendTarget = st.activeTarget || 'room'
    const sentMaterialId = useEchoStore.getState().mountedMaterialId
    const ok: unknown = await st.send({ ...(sentMaterialId ? { materialId: sentMaterialId } : {}) })
    if (ok === false) {
      setSendBusyHint('发送未成功，草稿已保留，请稍后重试')
      return
    }
    setSendBusyHint(null)
    closeComposerMenus()
    if (sentMaterialId && !useEchoTeamStore.getState().error) useEchoStore.getState().unmountMaterial?.(sendTarget, sentMaterialId)
  }

  // 手动 + 子页（mentionQuery 为空）：多选候选；正文 @query 触发：按 query 过滤候选并沿用单选插入
  const mentionMenuAgents = mentionQuery
    ? agents
      .filter(a => isRoom || a.id !== activeTarget)
      .filter(a => {
        const q = mentionQuery.query.toLowerCase()
        return !q || a.name.toLowerCase().includes(q) || (a.specialty || '').toLowerCase().includes(q)
      })
    : agents
  const readyMaterials = materials.filter(m => m.status === 'ready')

  const pickMentionMember = (id: string) => {
    const agent = agents.find(a => a.id === id)
    if (mentionQuery && agent) {
      const tail = draft.slice(mentionQuery.start)
      const matched = tail.match(/^@[^\s@]* */)
      const endOffset = mentionQuery.start + (matched ? matched[0].length : 1)
      const replacement = '@' + agent.name + ' '
      const nextDraft = draft.slice(0, mentionQuery.start) + replacement + draft.slice(endOffset)
      pendingCaretRef.current = mentionQuery.start + replacement.length
      useEchoTeamStore.getState().setDraft(activeTarget, nextDraft)
      const curMentions = useEchoTeamStore.getState().mentionsByTarget[activeTarget] ?? []
      if (!curMentions.includes(id)) useEchoTeamStore.getState().toggleMention(activeTarget, id)
      closeComposerMenus()
      return
    }
    useEchoTeamStore.getState().toggleMention(activeTarget, id)
  }
  const removeMentionChip = (id: string) => {
    const curMentions = useEchoTeamStore.getState().mentionsByTarget[activeTarget] ?? []
    if (curMentions.includes(id)) useEchoTeamStore.getState().toggleMention(activeTarget, id)
    const name = agents.find(a => a.id === id)?.name
    if (name) {
      const token = `@${name}`
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const m = new RegExp(`(?<![\\w@])${escaped}(?=$|[\\s\\p{P}])`, 'u').exec(draft)
      if (m) {
        const idx = m.index
        let next = (draft.slice(0, idx) + draft.slice(idx + token.length)).replace(/ {2,}/g, ' ')
        if (!next.trim()) next = ''
        else if (idx === 0) next = next.replace(/^\s+/, '')
        useEchoTeamStore.getState().setDraft(activeTarget, next)
      }
    }
    focusComposerNow()
  }
  const mountMaterialById = (id: string) => {
    useEchoStore.getState().mountMaterial?.(id)
    closeComposerMenus()
    focusComposerNow()
  }
  const runUploadAudio = () => {
    if (!onboardingDone) return
    closeComposerMenus()
    void useEchoStore.getState().importAudioFromSidebar?.()
  }
  const rootMenuActions = [
    ...(isRoom ? [{ key: 'mention', testId: 'echo-composer-plus-mention-entry', label: '点名成员', icon: AT_SIGN_ICON, right: 'chevron', run: () => { setMentionQuery(null); setPlusPage('mention'); setMenuIndex(0) } }] : []),
  { key: 'material', testId: 'echo-composer-plus-material-entry', label: '挂载已有录音转写', icon: WAVE_ICON, right: 'chevron', run: () => { setPlusPage('material'); setMenuIndex(0) } },
  { key: 'upload', testId: 'echo-composer-plus-upload', label: '上传音频文件…', icon: FOLDER_ICON, right: 'local', run: runUploadAudio, disabled: !onboardingDone, hint: onboardingDone ? undefined : '请完成 onboarding 后导入' },
  ]

  const handleComposerMenuKeyDown = (e: React.KeyboardEvent, opts?: { openFromClosed?: boolean }): boolean => {
    if (e.nativeEvent.isComposing) return false
    if (!plusOpen) {
      if (opts?.openFromClosed && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault()
        e.stopPropagation()
        setMentionQuery(null)
        setPlusPage('root')
        setMenuIndex(0)
        setPlusOpen(true)
        return true
      }
      return false
    }
    const count = plusPage === 'root' ? rootMenuActions.length : plusPage === 'mention' ? mentionMenuAgents.length : readyMaterials.length
    const idx = count > 0 ? Math.min(Math.max(0, menuIndex), count - 1) : 0
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      e.stopPropagation()
      if (count > 0) setMenuIndex(prev => (prev + (e.key === 'ArrowDown' ? 1 : -1) + count) % count)
      return true
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      e.stopPropagation()
      if (count > 0) {
        if (plusPage === 'root') { const item = rootMenuActions[idx]; if (item && !('disabled' in item && item.disabled)) item.run() }
        else if (plusPage === 'mention') { const t = mentionMenuAgents[idx]; if (t) pickMentionMember(t.id) }
        else { const m = readyMaterials[idx]; if (m) mountMaterialById(m.id) }
      }
      return true
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (mentionQuery) { closeComposerMenus(); textareaRef.current?.focus() }
      else if (plusPage === 'root') { closeComposerMenus(); plusTriggerRef.current?.focus() }
      else { setPlusPage('root'); setMenuIndex(0); plusTriggerRef.current?.focus() }
      return true
    }
    return false
  }

  const openWorkInSide = (item: TeamRoomItem) => {
    openSideTab(activeTarget, { key: `work:${item.id}`, kind: 'work', title: shortWorkTitle(item), refId: item.id })
  }
  const openArtifactInSide = (agentId: string, name: string) => {
    openSideTab(activeTarget, { key: `artifact:${agentId}:${name}`, kind: 'artifact', title: name, refId: name, meta: { agentId } })
  }

  const bubbleStyle = (): React.CSSProperties => isAcademic ? {
    backgroundColor: 'rgba(27,20,14,0.56)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)',
    border: '1px solid rgba(245,226,199,0.07)', color: '#f3e7d3',
    borderRadius: '5px 16px 16px 16px', boxShadow: '0 4px 14px rgba(0,0,0,0.10)',
  } : {
    backgroundColor: '#fffdf9', border: '1px solid rgba(74,52,32,0.07)', color: '#29231d',
    borderRadius: '6px 16px 16px 16px', boxShadow: '0 3px 12px rgba(64,45,25,0.04)',
  }
  const userBubbleStyle = (): React.CSSProperties => isAcademic ? {
    backgroundColor: 'rgba(217,119,87,0.28)', border: '1px solid rgba(232,145,112,0.26)', color: '#fbf0e2',
    borderRadius: '18px 18px 5px 18px', backdropFilter: 'blur(10px)',
  } : { backgroundColor: '#ead9cb', border: '1px solid rgba(160,90,60,0.12)', color: '#2e241d', borderRadius: '18px 18px 5px 18px' }

  const renderBubble = (content: React.ReactNode, key: string) => (
    <div key={key} data-testid="echo-agent-bubble" className="self-start w-fit max-w-[86%] min-w-0 px-4 py-3 leading-relaxed font-normal" style={{ ...bubbleStyle(), fontSize: 'calc(14px * var(--echo-body-scale, 1))' }}>{content}</div>
  )
  const renderTurnContent = (turn: EchoTurn | undefined, fallbackText: string, keyPrefix: string) => {
    if (!turn) return fallbackText ? renderBubble(<MentionMarkdown text={fallbackText} names={allNames} dark={isAcademic} className="!text-[length:inherit]" />, `${keyPrefix}-fb`) : null
    const blocks = turn.blocks || []
    const nodes: React.ReactNode[] = []
    // 方案 A：同一 turn 的思考与工具合并为唯一一条默认收起的轨迹，不再因交替而拆成多组
    const traceBlocks = turn.status === 'running' ? blocks.filter(b => b.kind === 'reasoning' || b.kind === 'tool_group') : []
    let traceRendered = false
    blocks.forEach((b, i) => {
      if (b.kind === 'reasoning' || b.kind === 'tool_group') {
        if (!traceRendered && traceBlocks.length > 0) {
          traceRendered = true
          nodes.push(<div key={`${keyPrefix}-trace`} className="self-start w-full max-w-[86%]"><ToolTraceSummary turn={{ ...turn, blocks: traceBlocks }} dark={isAcademic} /></div>)
        }
        return
      }
      if (b.kind === 'assistant_text') {
        if (b.text.trim()) {
          nodes.push(renderBubble(<MentionMarkdown text={b.text} names={allNames} dark={isAcademic} className="!text-[length:inherit]" />, `${keyPrefix}-txt-${i}`))
        }
        return
      }
      if (b.kind === 'clarify') {
        nodes.push(<div key={`${keyPrefix}-clarify-${b.id}`} className="self-start w-full max-w-[86%]"><ClarifyInline b={b} dark={isAcademic} /></div>)
        return
      }
    })
    if (!nodes.length && fallbackText) nodes.push(renderBubble(<MentionMarkdown text={fallbackText} names={allNames} dark={isAcademic} className="!text-[length:inherit]" />, `${keyPrefix}-fallback`))
    return nodes
  }

  const renderTimeDivider = (ts: number) => (
    <div data-testid="echo-time-divider" className={`text-center text-[11px] my-3 select-none ${isAcademic ? 'text-[#8e7f6d]' : 'text-[#8a7f73]'}`}>{formatTimeDivider(ts)}</div>
  )

  const renderUserItem = (item: TeamRoomItem) => (
    <div key={item.id} className="group flex flex-col items-end gap-1" data-testid={`echo-room-item-${item.id}`}>
      <div data-testid="echo-room-item-time" className={`text-[11px] pr-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity ${isAcademic ? 'text-parchment/85' : 'text-[#6f6a62]'}`}>{formatTime(item.createdAt)}</div>
      <div className="max-w-[68%] px-4 py-2.5 leading-relaxed" style={{ ...userBubbleStyle(), fontSize: 'calc(14px * var(--echo-body-scale, 1))' }}><MentionText text={item.text || ''} names={allNames} /></div>
    </div>
  )
  const renderDelegationItem = (item: TeamRoomItem) => (
    <div key={item.id} className="pl-[42px]" data-testid="echo-team-delegation-card" data-item-id={item.id}>
      <button type="button" onClick={() => openWorkInSide(item)} data-testid={`echo-delegation-open-${item.id}`} title="在右侧侧栏查看任务、工具轨迹与完整结果" className={`max-w-full inline-flex items-center gap-2 rounded-md py-1 px-1.5 text-xs bg-transparent border-none cursor-pointer text-left ${isAcademic ? 'text-parchment/75 hover:bg-white/[0.06] hover:text-parchment' : 'text-[#5f5348] hover:bg-black/[0.04]'}`}>
        <span className={`shrink-0 ${isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}`}>↳</span>
        <span className="truncate">{mainAgent?.name || '主助理'}请 <span data-testid={`echo-delegation-mention-${item.id}`} className={`font-semibold ${isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}`}>@{item.targetAgentName || item.authorName}</span> · {(item.task || '').slice(0, 24)}</span>
        <span className={`shrink-0 ${item.status === 'done' ? (isAcademic ? 'text-[#91c49f]' : 'text-[#356346]') : (isAcademic ? 'text-[#f0a082]' : 'text-[#8a4a2e]')}`}>{item.status === 'running' ? '正在处理' : item.status === 'error' ? '出错' : '已完成'}</span>
        <span className={`shrink-0 ${isAcademic ? 'text-[#f2a487]' : 'text-[#8a4a2e]'}`}>详情 ›</span>
      </button>
    </div>
  )
  const renderAgentItem = (item: TeamRoomItem) => {
    const isRunning = item.status === 'running'
    const senderAgent = agents.find(a => a.id === item.authorId)
    return (
      <div key={item.id} className="group flex items-start gap-3" data-testid={`echo-room-item-${item.id}`}>
        <div className="pt-0.5 shrink-0" data-testid="echo-sender-avatar">
          <EchoAvatar id={senderAgent?.avatarId || item.authorAvatarId || mainAgent?.avatarId} avatarPath={senderAgent?.avatarPath} size={36} animated={false} state="idle" />
        </div>
        <div className="flex-1 min-w-0 flex flex-col items-start gap-1.5">
          <div className="flex items-center gap-2 px-1">
            <span className={`text-[12.5px] font-semibold ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>{item.authorName}</span>
            <span data-testid="echo-room-item-time" className={`text-[11px] opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity ${isAcademic ? 'text-parchment/85' : 'text-[#6f6a62]'}`}>{formatTime(item.createdAt)}</span>
            {isRunning && <span className="text-[11px] text-[#e07c58] animate-pulse">正在回复…</span>}
          </div>
          <div className="min-w-0 w-full flex flex-col items-start gap-2">
            {renderTurnContent(item.childTurn, item.text || '', item.id)}
            {item.id === effectiveAvatarCardAnchorId && avatarCardMode !== 'hidden' && (
              <OnboardingAvatarCard isAcademic={isAcademic} />
            )}
            <EchoCardEntryChip item={item} isAcademic={isAcademic} variant="bubble" />
            {item.errorMessage && <div className="text-xs text-[#e8917d]">{item.errorMessage}</div>}
            {item.artifactNames && item.artifactNames.length > 0 && (
              <div className="flex flex-wrap gap-1.5 px-1">
                {item.artifactNames.map(n => (
                  <button key={n} type="button" onClick={() => openArtifactInSide(item.authorId || mainAgent?.id || '', n)} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border-none cursor-pointer text-[11px] ${isAcademic ? 'bg-[#d97757]/15 text-[#f5c5ab]' : 'bg-[#c96445]/10 text-[#9e4226]'}`}>{FILE_ICON} {n}</button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    )
  }
  const renderEventItem = (item: TeamRoomItem) => {
    const ev = item.event
    if (!ev) return null
    const isBriefing = ev.type === 'briefing.poll.changed'
    const statusLabel = item.eventStatus === 'running' ? '主助理处理中…' : item.eventStatus === 'error' ? '处理出错' : item.eventStatus === 'queued' ? '排队待处理' : '已回应'
    const resultCardId = getResultCardId(item)
    const resultCard = resultCardId ? (cards || []).find(c => c.id === resultCardId) : undefined
    const cardOneLiner = resultCard?.brief?.oneLiner?.trim() || ''
    const inlineSummary = cardOneLiner || (ev.summary && ev.summary !== ev.title && (!resultCardId || ev.summary.trim().length >= 18) ? ev.summary : '')
    const recMaterial = ev.type === 'recording.ready' && ev.materialId ? materials.find(m => m.id === ev.materialId) : undefined
    const stageText = ev.type !== 'recording.ready' ? ''
      : recMaterial && recMaterial.status !== 'ready'
        ? `解析中 · ${recMaterial.progressText || recMaterial.status}`
        : item.eventStatus === 'running'
          ? '主助理正在阅读原文与整理话题…'
          : item.eventStatus === 'queued'
            ? '排队等待主助理接手（当前对话结束后自动开始）'
            : ''
    const inlineText = inlineSummary || (!resultCardId && !stageText && ev.type === 'recording.ready' ? '转写完成 · 主助理整理中…' : '')
    const insightsPending = ev.type === 'recording.ready' && recMaterial?.audioInsightsStatus === 'pending'
    return (
      <details key={item.id} data-testid="echo-room-event-card" data-item-id={item.id} className={`group w-full border-b ${isAcademic ? 'border-white/10' : 'border-black/[0.08]'}`}>
        <summary className={`cursor-pointer list-none [&::-webkit-details-marker]:hidden flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-2 py-2 rounded-lg text-xs select-none ${isAcademic ? 'hover:bg-white/[0.05]' : 'hover:bg-black/[0.03]'}`}>
          <span className={`shrink-0 text-[11.5px] font-semibold ${isAcademic ? 'text-[#f2a487]' : 'text-[#9e4226]'}`}>{isBriefing ? '↻ 学习库轮询事件' : '◉ 录音文件事件'}</span>
          <span className={`font-medium truncate min-w-0 ${isAcademic ? 'text-parchment/90' : 'text-[#2d261f]'}`} title={ev.title}>{ev.title}</span>
          {inlineText && <span className={`truncate hidden md:inline min-w-0 ${isAcademic ? 'text-parchment/55' : 'text-[#7c746a]'}`}>{inlineText}</span>}
          <span className="ml-auto shrink-0 flex items-center gap-1.5">
            <span data-testid="echo-room-event-status" className={`text-[11px] ${item.eventStatus === 'error' ? (isAcademic ? 'text-[#e8917d]' : 'text-[#b04a3a]') : isAcademic ? 'text-[#91c49f]' : 'text-[#356346]'}`}>{statusLabel}</span>
            <span className={`text-[12px] group-open:rotate-90 transition-transform inline-block ${isAcademic ? 'text-parchment/60' : 'text-[#8b857c]'}`}>›</span>
          </span>
          {(stageText || insightsPending) && (
            <span data-testid={`echo-recording-event-stage-${item.id}`} className={`basis-full w-full mt-1 pl-1 text-[11px] leading-4 font-normal ${isAcademic ? 'text-parchment/65' : 'text-[#6f6256]'}`}>
              {stageText && <span className="block">{stageText}</span>}
              {insightsPending && <span className={`block ${isAcademic ? 'text-parchment/50' : 'text-[#8a8178]'}`}>听感报告后台生成中，不影响研判</span>}
            </span>
          )}
        </summary>
        <div className="px-3 pb-3 pt-1 space-y-2">
          <EchoCardEntryChip item={item} isAcademic={isAcademic} variant="event" />
          {!resultCardId && ev.summary?.trim() && <div className={`text-xs leading-relaxed ${isAcademic ? 'text-parchment/80' : 'text-[#4b4741]'}`}>{ev.summary}</div>}
          {item.eventStatus === 'error' && (
            <div className="space-y-1">
              {item.errorMessage && <div className={`text-[11px] ${isAcademic ? 'text-[#f2a487]' : 'text-[#b04a3a]'}`}>{item.errorMessage.slice(0, 220)}</div>}
              <button
                type="button"
                data-testid={`echo-event-retry-${item.id}`}
                onClick={() => { if (typeof ipc.echoTeamRetryEvent === 'function') void ipc.echoTeamRetryEvent(item.id) }}
                className={`text-xs px-2.5 py-1 rounded-full border-none cursor-pointer ${isAcademic ? 'bg-white/15 text-parchment' : 'bg-[#c96445]/10 text-[#9e4226]'}`}
              >重试助理研判</button>
            </div>
          )}
          {ev.changes && ev.changes.length > 0 && (
            <div className={`flex flex-wrap gap-1.5 text-[11px] ${isAcademic ? 'text-parchment/65' : 'text-[#7c766d]'}`}>
              {ev.changes.slice(0, 6).map(c => (
                <span key={c.eventId} className={`px-2 py-0.5 rounded-md ${isAcademic ? 'bg-white/10' : 'bg-white'}`}>{c.changeType === 'added' ? '+' : c.changeType === 'removed' ? '−' : '~'} {c.title}</span>
              ))}
              {ev.changes.length > 6 && <span>…共 {ev.changes.length} 项</span>}
            </div>
          )}
          {isBriefing && (
            <div>
              <button
                type="button"
                data-testid="echo-event-diff-toggle"
                onClick={async () => {
                  if (eventDiffs[item.id] !== undefined) {
                    setEventDiffs(s => { const n = { ...s }; delete n[item.id]; return n })
                    return
                  }
                  const ids = (ev.changes ?? []).map(c => c.eventId).slice(0, 8)
                  const r = typeof ipc.echoBriefingDiff === 'function' ? await ipc.echoBriefingDiff({ eventIds: ids, maxChars: 16000 }) : { items: [] }
                  const text = r.items.map(i => `《${i.title}》\n${i.diff}`).join('\n\n') || '暂无可展示的前后 diff（可在对话里让主助理调用 get_briefing_diff 查询）'
                  setEventDiffs(s => ({ ...s, [item.id]: text }))
                }}
                className={`text-[11px] bg-transparent border-none cursor-pointer p-0 ${isAcademic ? 'text-parchment/75 hover:text-ember' : 'text-[#9e4226]'}`}
              >{eventDiffs[item.id] !== undefined ? '收起前后 diff' : '查看修改前后 diff ›'}</button>
              {eventDiffs[item.id] !== undefined && (
                <pre data-testid="echo-event-diff-box" className={`mt-2 max-h-64 overflow-auto rounded-xl p-3 text-[11px] leading-relaxed whitespace-pre-wrap ${isAcademic ? 'bg-black/25 text-parchment/85' : 'bg-white text-[#4b4741]'}`}>{eventDiffs[item.id]}</pre>
              )}
            </div>
          )}
        </div>
      </details>
    )
  }
  const renderPrivateChat = () => {
    const turns = currentAgent ? (activePrivateThread?.turns || []) : []
    return (
      <div className="space-y-5" data-testid="echo-private-chat-stream">
        {turns.length === 0 && !teamInitialized && (
          <div data-testid="echo-room-loading-skeleton" aria-busy="true" className="space-y-5 pt-4">
            {[0, 1].map(i => (
              <div key={i} className={`rounded-2xl h-20 ${isAcademic ? 'bg-white/[0.06]' : 'bg-black/[0.04]'}`} />
            ))}
          </div>
        )}
        {turns.length === 0 && teamInitialized && (
          <div className={`text-center py-14 text-xs ${isAcademic ? 'text-parchment/50' : 'text-[#8b7b6b]'}`}>还没有和「{currentAgent?.name}」的私聊。在这里单独交代任务，不会刷进群聊。</div>
        )}
        {turns.map((turn, idx) => (
          <Fragment key={turn.id}>
            {idx > 0 && shouldShowTimeDivider(turns[idx - 1].startedAt, turn.startedAt) && renderTimeDivider(turn.startedAt)}
            <div className="space-y-3" data-testid={`echo-private-turn-${turn.id}`}>
              <div className="flex justify-end"><div className="max-w-[68%] px-4 py-2.5 leading-relaxed whitespace-pre-wrap" style={{ ...userBubbleStyle(), fontSize: 'calc(14px * var(--echo-body-scale, 1))' }}>{turn.userMessage}</div></div>
              <div className="flex items-start gap-3">
                <div className="pt-0.5 shrink-0" data-testid="echo-sender-avatar">
                  <EchoAvatar id={currentAgent?.avatarId} avatarPath={currentAgent?.avatarPath} size={36} animated={false} state="idle" />
                </div>
                <div className="flex-1 min-w-0 flex flex-col items-start gap-1.5">
                  <div className={`text-[12px] font-semibold px-1 ${isAcademic ? 'text-parchment/90' : 'text-[#3f3932]'}`}>{currentAgent?.name || '成员'}</div>
                  <div className="min-w-0 w-full flex flex-col items-start gap-2">
                    {renderTurnContent(turn, textOfBlocks(turn), turn.id)}
                    {turn.errorMessage && <div className="text-xs text-[#e8917d]">{turn.errorMessage}</div>}
                  </div>
                </div>
              </div>
            </div>
          </Fragment>
        ))}
      </div>
    )
  }

  return (
    <div className={`flex-1 min-h-0 min-w-0 flex overflow-hidden ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`} data-testid={isRoom ? 'echo-team-room-main' : 'echo-team-agent-main'}>
      <div className="flex-1 min-w-0 min-h-0 flex flex-col relative">
        <header
          data-testid="echo-main-topbar"
          className="app-drag-region px-4 flex items-center justify-between gap-4 absolute top-0 inset-x-0 z-30 bg-transparent"
          style={{
            height: 48,
            paddingLeft: 16,
            paddingRight: 16,
            ...(isAcademic ? { textShadow: '0 1px 10px rgba(0,0,0,0.55)' } : {}),
          }}
        >
          <div className="flex items-center gap-2 min-w-0">{leadingControl}</div>

          <div className="ml-auto mr-10 flex items-center gap-2.5 shrink-0 whitespace-nowrap app-no-drag">
            <EchoHoverControls />
            {isRoom && (
              <button
                type="button" data-testid="echo-room-member-cluster" aria-label="群聊成员" aria-expanded={memberMenuOpen}
                onMouseEnter={() => { void preloadAgentEditorModal() }}
                onFocus={() => { void preloadAgentEditorModal() }}
                onClick={() => { void preloadAgentEditorModal(); setMemberMenuOpen(v => !v) }}
                className={`relative z-20 flex items-center rounded-full px-2 py-1 border-none cursor-pointer ${memberMenuOpen ? 'bg-white/10' : 'bg-transparent hover:bg-white/[0.06]'}`}
              >
                {clusterMembers.map((a, idx) => (
                  <span key={a.id} className="relative inline-flex rounded-full" style={{ marginLeft: idx === 0 ? 0 : -6, zIndex: idx === 0 ? 5 : 4 - idx, boxShadow: `0 0 0 2px ${isAcademic ? '#2a2018' : '#f5f1e9'}`, ...(idx === 0 ? { outline: '1.5px solid rgba(224,124,88,0.85)', outlineOffset: 1 } : {}) }} title={a.name}>
                    <EchoAvatar id={a.avatarId} avatarPath={a.avatarPath} size={36} animated={false} state="idle" />
                  </span>
                ))}
                {overflowCount > 0 && <span className={`min-w-[28px] h-[28px] -ml-2 rounded-full text-xs flex items-center justify-center font-semibold z-10 ${isAcademic ? 'bg-[#3b2d22] text-[#f3e7d3]' : 'bg-[#e3d8c9] text-[#4a3b2e]'}`}>+{overflowCount}</span>}
                <svg className={`ml-1.5 ${isAcademic ? 'text-parchment/55' : 'text-[#7c7064]'}`} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6"/></svg>
              </button>
            )}
          </div>

          {memberMenuOpen && (
            <div data-echo-member-popover="1" data-testid="echo-room-member-popover" className={`app-no-drag absolute right-4 top-full mt-1 w-[300px] rounded-2xl p-3 z-40 shadow-2xl font-sans ${isAcademic ? 'text-parchment' : 'bg-[#fbf8f2] text-[#2d261f]'}`} style={isAcademic ? { background: 'rgba(27,20,15,0.94)', backdropFilter: 'blur(22px)', border: '1px solid rgba(245,226,199,0.08)' } : { border: '1px solid rgba(74,52,32,0.1)' }}>
              <div className="flex items-center justify-between px-1.5 pb-2">
                <span className="text-xs font-semibold font-sans">群聊成员 <span className={`font-normal ml-1 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>{agents.length} 位</span></span>
                <button type="button" data-testid="echo-member-popover-add" onMouseEnter={() => { void preloadAgentEditorModal() }} onFocus={() => { void preloadAgentEditorModal() }} onClick={() => { setMemberMenuOpen(false); useEchoTeamStore.getState().openEditor(null) }} className={`text-[11px] font-sans bg-transparent border-none cursor-pointer ${isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}`}>＋ 新增成员</button>
              </div>
              {agents.map(a => (
                <button
                  key={a.id} type="button"
                  aria-label={`设置 ${a.name}`}
                  data-testid={`echo-member-popover-settings-${a.id}`}
                  onMouseEnter={() => { void preloadAgentEditorModal() }}
                  onFocus={() => { void preloadAgentEditorModal() }}
                  onClick={() => { setMemberMenuOpen(false); useEchoTeamStore.getState().openEditor(a) }}
                  className={`w-full flex items-center gap-2.5 px-2 py-2 rounded-xl text-left border-none cursor-pointer font-sans ${isAcademic ? 'bg-transparent text-parchment hover:bg-white/[0.06]' : 'bg-transparent text-[#2d261f] hover:bg-black/[0.04]'}`}
                >
                  <EchoAvatar id={a.avatarId} avatarPath={a.avatarPath} size={30} />
                  <span className="flex-1 min-w-0 block">
                    <span className="block text-xs font-semibold truncate font-sans">{a.name}{a.isMain && <span className="ml-1.5 text-[10px] font-normal text-[#f0a082]">掌管</span>}</span>
                    <span className={`block text-[11px] font-normal truncate font-sans ${isAcademic ? 'text-parchment/65' : 'text-[#6f6a62]'}`}>{a.specialty}</span>
                  </span>
                  <span className={`shrink-0 text-[11.5px] font-sans ${isAcademic ? 'text-parchment/70' : 'text-[#6f6256]'}`}>设置</span>
                </button>
              ))}
            </div>
          )}
        </header>
        <button
          type="button"
          data-testid="echo-doll-open-config"
          title={`打开「${isRoom ? (mainAgent?.name || '主助理') : (currentAgent?.name || '成员')}」的配置页`}
          aria-label={`打开「${isRoom ? (mainAgent?.name || '主助理') : (currentAgent?.name || '成员')}」的配置页`}
          onMouseEnter={() => { void preloadEchoAgentConfigPage() }}
          onFocus={() => { void preloadEchoAgentConfigPage() }}
          onClick={() => {
            const st = useEchoTeamStore.getState()
            const targetAgentId = isRoom ? (mainAgent?.id || currentAgent?.id || 'main-assistant') : (currentAgent?.id || activeTarget)
            st.openAgentConfigPage(targetAgentId, st.activeTarget)
          }}
          className={`app-no-drag absolute left-1/2 -translate-x-1/2 z-40 flex flex-col items-center rounded-xl p-0 border-none cursor-pointer select-none bg-transparent transition-colors ${isAcademic ? 'hover:bg-white/[0.04]' : 'hover:bg-black/[0.04]'}`}
          style={{ top: 10, textShadow: isAcademic ? '0 1px 8px rgba(0,0,0,0.9), 0 0 16px rgba(0,0,0,0.75)' : '0 1px 8px rgba(255,250,240,0.95), 0 0 14px rgba(255,250,240,0.9)' }}
        >
          <div data-testid="echo-doll-companion-resident" className="flex flex-col items-center select-none z-20" title="当前助理实时陪伴状态">
            <EchoAvatar id={isRoom ? (mainAgent?.avatarId || currentAgent?.avatarId) : currentAgent?.avatarId} avatarPath={isRoom ? (mainAgent?.avatarPath || currentAgent?.avatarPath) : currentAgent?.avatarPath} size={56} state={companionStage.dollState} />
            <span data-testid="echo-doll-companion-label" className={`mt-0.5 text-[12px] font-semibold leading-4 ${isAcademic ? 'text-[#f2a487]' : 'text-[#c2522f]'}`}>{companionStage.label}</span>
            <span data-testid="echo-doll-companion-name" className={`text-[12px] font-semibold leading-4 ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>{isRoom ? (mainAgent?.name || '主助理') : (currentAgent?.name || '成员')}</span>
          </div>
        </button>

        {codexMissing && (
          <div data-testid="echo-team-codex-warning" className={`mx-5 mt-1 mb-1 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11.5px] ${isAcademic ? 'bg-[#d97757]/15 text-[#f3c4ae]' : 'bg-[#fff6e8] text-[#8a6224]'}`}>
            <span>未检测到可用的 Codex CLI，请检查命令路径或登录状态。</span>
            <div className="flex items-center gap-2 shrink-0">
              <button type="button" data-testid="echo-team-recheck-codex" onClick={() => { void refreshCodexStatus(true) }} className="px-2 py-1 rounded-md border-none bg-white/10 text-inherit cursor-pointer">重新检测</button>
              <button type="button" onClick={() => openSpecialRuntime()} className="bg-transparent border-none text-ember cursor-pointer">详情</button>
            </div>
          </div>
        )}

        <div
          ref={streamRef}
          onScroll={e => { const el = e.currentTarget; stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120 }}
          className="flex-1 min-h-0 overflow-y-auto px-6 pb-4 pt-[140px] bg-transparent"
          style={{
            WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,0) 0px, rgba(0,0,0,0) 104px, rgba(0,0,0,0.38) 120px, rgba(0,0,0,1) 138px)',
            maskImage: 'linear-gradient(to bottom, rgba(0,0,0,0) 0px, rgba(0,0,0,0) 104px, rgba(0,0,0,0.38) 120px, rgba(0,0,0,1) 138px)',
          }}
          data-testid={isRoom ? 'echo-team-stream' : undefined}
        >
          {isRoom ? (
            <div className="max-w-[860px] mx-auto space-y-6">
              {roomItems.length === 0 && !teamInitialized && (
                <div data-testid="echo-room-loading-skeleton" aria-busy="true" className="space-y-5 pt-2">
                  {[0, 1, 2].map(i => (
                    <div key={i} className={`flex ${i === 1 ? 'justify-end' : 'justify-start'}`}>
                      <div className={`rounded-2xl ${isAcademic ? 'bg-white/[0.06] border border-parchment/[0.06]' : 'bg-[#fffdf9] border border-black/[0.05]'}`} style={{ width: i === 1 ? '58%' : '46%', height: i === 2 ? 84 : 64 }} />
                    </div>
                  ))}
                </div>
              )}
              {roomItems.length === 0 && teamInitialized && (
                <div className={`text-center py-20 px-4 ${isAcademic ? 'text-parchment/65' : 'text-[#7c7064]'}`} data-testid="echo-room-empty-hint">
                  <div className={`text-lg font-serif mb-2 ${isAcademic ? 'text-parchment/90' : 'text-[#2d261f]'}`}>今晚想聊点什么？</div>
                  <div className="text-xs">直接说话默认主助理答，或用输入框旁的 <code className="text-ember">@</code> 点名成员。</div>
                </div>
              )}
              {roomItems.map((item, idx) => (
                <Fragment key={item.id}>
                  {idx > 0 && shouldShowTimeDivider(roomItems[idx - 1].createdAt, item.createdAt) && renderTimeDivider(item.createdAt)}
                  {item.agentProposal ? <AgentProposalCard item={item} isAcademic={isAcademic} /> : item.kind === 'user' ? renderUserItem(item) : item.kind === 'delegation' ? renderDelegationItem(item) : item.kind === 'agent' ? renderAgentItem(item) : item.kind === 'event' ? renderEventItem(item) : (
                    <div className={`text-center text-xs ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>{item.text}</div>
                  )}
                </Fragment>
              ))}
              {effectiveAvatarCardAnchorId === null && avatarCardMode !== 'hidden' && (
                <div className="pl-[48px]"><OnboardingAvatarCard isAcademic={isAcademic} /></div>
              )}
            </div>
          ) : (
            <div className="max-w-[860px] mx-auto">{renderPrivateChat()}</div>
          )}
        </div>

        <div className="px-5 pt-1.5 pb-4 relative shrink-0">
          {error && (
            <div data-testid="echo-team-error" className="max-w-[860px] mx-auto mb-2 rounded-xl bg-[#c96445]/15 text-[#f2b09c] text-xs px-3 py-2 flex justify-between items-center">
              <span>{error}</span>
              <button type="button" onClick={() => useEchoTeamStore.getState().clearError()} className="bg-transparent border-none text-inherit cursor-pointer">✕</button>
            </div>
          )}
          {sendBusyHint && (
            <div data-testid="echo-send-busy-hint" role="status" className={`max-w-[860px] mx-auto mb-2 rounded-xl text-xs px-3 py-2 ${isAcademic ? 'bg-[#d97757]/15 text-[#f3c4ae]' : 'bg-[#fff3e8] text-[#8a3b22]'}`}>
              {sendBusyHint}
            </div>
          )}
          {!onboardingDone && (
            <div data-testid="echo-composer-onboarding-hint" className={`max-w-[860px] mx-auto mb-2 px-1 text-[11.5px] font-sans ${isAcademic ? 'text-parchment/70' : 'text-[#6f6256]'}`}>完成开灯设置后即可导入录音 · 直接在下面跟我聊就行</div>
          )}
          <div
            data-testid="echo-team-composer-capsule"
            className={`max-w-[860px] mx-auto relative flex flex-col gap-1.5 px-[10px] py-[9px] min-h-[48px] rounded-[24px] focus-within:rounded-[20px] transition-[border-color,border-radius] duration-150 border border-solid ${isAcademic ? 'border-[rgba(245,226,199,0.11)] focus-within:border-[rgba(245,226,199,0.24)]' : 'border-[rgba(74,52,32,0.12)] focus-within:border-[rgba(74,52,32,0.28)]'}`}
            style={isAcademic
              ? { backgroundColor: 'rgba(34,27,21,0.96)', boxShadow: '0 6px 24px rgba(0,0,0,0.24)' }
              : { backgroundColor: '#fffdf9', boxShadow: '0 6px 24px rgba(64,45,25,0.08)' }}
          >
          {(mentionIds.length > 0 || mountedMaterialId || quotedRefs.length > 0) && (
            <div className={`w-full flex flex-wrap items-center gap-1.5 font-sans ${isAcademic ? 'text-parchment/85' : 'text-[#4a3b2e]'}`}>
              {quotedRefs.map((q, qi) => (
                <span key={`qr-${qi}`} data-testid={`echo-quoted-ref-chip-${qi}`} title={q} className={`inline-flex items-center gap-1 h-6 pl-2.5 pr-1 rounded-[8px] text-[11.5px] font-normal leading-none border max-w-[420px] ${isAcademic ? 'bg-white/[0.06] border-white/10' : 'bg-[#efe7db] border-black/10'}`}>
                  <button
                    type="button"
                    data-testid={`echo-quoted-ref-toggle-${qi}`}
                    aria-expanded={Boolean(expandedQuotes[`${activeTarget}:${qi}`])}
                    aria-label={expandedQuotes[`${activeTarget}:${qi}`] ? '收起引用全文' : '展开引用全文'}
                    onClick={() => setExpandedQuotes(prev => ({ ...prev, [`${activeTarget}:${qi}`]: !prev[`${activeTarget}:${qi}`] }))}
                    className="min-w-0 flex-1 text-left bg-transparent border-none text-inherit cursor-pointer p-0 font-sans text-[11.5px]"
                  >
                    <span className="truncate block">{quotedExcerpt(q)}</span>
                  </button>
                  <button type="button" data-testid={`echo-quoted-ref-remove-${qi}`} aria-label="移除引用" onClick={() => useEchoTeamStore.getState().removeQuotedReference(activeTarget, qi)} className="shrink-0 w-5 h-5 min-w-[20px] min-h-[20px] rounded flex items-center justify-center bg-transparent border-none text-inherit cursor-pointer">{CHIP_X_ICON}</button>
                </span>
              ))}
              {mentionIds.map(id => {
                const a = agents.find(x => x.id === id)
                if (!a) return null
                return (
                  <span key={id} data-testid={`echo-composer-mention-chip-${id}`} className={`inline-flex items-center gap-1 h-6 pl-2.5 pr-1 rounded-[8px] text-[11.5px] font-normal border ${isAcademic ? 'bg-[#d97757]/[0.12] border-[#e07c58]/25 text-[#f2c4ae]' : 'bg-[#fbece5] border-[#b44e2d]/20 text-[#8a3b22]'}`}>
                    @{a.name}
                    <button type="button" aria-label={`移除 @${a.name}`} onClick={() => removeMentionChip(id)} className="shrink-0 w-5 h-5 min-w-[20px] min-h-[20px] -mr-0.5 rounded flex items-center justify-center bg-transparent border-none text-inherit cursor-pointer">{CHIP_X_ICON}</button>
                  </span>
                )
              })}
              {mountedMaterialId && (
                <span data-testid="echo-mounted-line" title={mountedDurationText ? `时长 ${mountedDurationText}` : undefined} className={`inline-flex items-center gap-1.5 h-6 pl-2.5 pr-1 rounded-[8px] text-[11.5px] font-normal border ${isAcademic ? 'bg-white/[0.06] border-white/10 text-parchment/85' : 'bg-[#efe7db] border-black/10 text-[#4a3b2e]'}`}>
                  {WAVE_ICON}
                  <span>正在聊《{mountedMaterialTitle || materials.find(m => m.id === mountedMaterialId)?.title || '这段录音'}》</span>
                  <button type="button" aria-label="取消挂载" onClick={() => useEchoStore.getState().unmountMaterial?.()} className="shrink-0 w-5 h-5 min-w-[20px] min-h-[20px] rounded flex items-center justify-center bg-transparent border-none text-inherit cursor-pointer">{CHIP_X_ICON}</button>
                </span>
              )}
            </div>
          )}
          {quotedRefs.some((_, qi) => expandedQuotes[`${activeTarget}:${qi}`]) && (
            <div className="w-full space-y-1.5">
              {quotedRefs.map((q, qi) => expandedQuotes[`${activeTarget}:${qi}`] ? (
                <div key={`qrf-${qi}`} data-testid={`echo-quoted-ref-full-${qi}`} className={`rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words ${isAcademic ? 'bg-white/[0.07] text-parchment/90 border border-white/10' : 'bg-[#f7f2ea] text-[#4a3b2e] border border-black/10'}`}>{q}</div>
              ) : null)}
            </div>
          )}

            <div className="flex items-end gap-2">
              <div className="relative shrink-0" onKeyDown={e => { handleComposerMenuKeyDown(e, { openFromClosed: true }) }}>
                <button
                  ref={plusTriggerRef} type="button"
                  data-testid="echo-team-mount-material-btn"
                  aria-label="添加与上下文：点名成员或挂载素材"
                  title="添加与上下文：点名成员或挂载素材"
                  aria-haspopup="menu"
                  aria-expanded={plusOpen}
                  onClick={() => {
                    if (plusOpen) closeComposerMenus()
                    else { setMemberMenuOpen(false); setMentionQuery(null); setPlusPage('root'); setMenuIndex(0); setPlusOpen(true) }
                  }}
                  className={`w-7 h-7 rounded-full flex items-center justify-center border-none cursor-pointer transition-colors ${isAcademic ? 'text-parchment/60 hover:text-parchment' : 'text-[#6f6256] hover:text-[#2d261f]'} ${plusOpen ? (isAcademic ? 'bg-white/10 text-parchment' : 'bg-black/[0.06] text-[#2d261f]') : 'bg-transparent'}`}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                </button>

                {plusOpen && (
                  <div
                    ref={composerPopoverRef}
                    data-echo-composer-popover="1"
                    data-testid="echo-team-plus-menu"
                    onKeyDown={e => { handleComposerMenuKeyDown(e) }}
                    style={{ bottom: (mentionIds.length > 0 || quotedRefs.length > 0 || mountedMaterialId) ? 76 : 40 }}
                    className={`absolute left-0 w-[264px] rounded-2xl p-1.5 z-30 font-sans border shadow-[0_12px_32px_rgba(0,0,0,0.32)] ${isAcademic ? 'bg-[#221B15] text-parchment border-[rgba(245,226,199,0.12)]' : 'bg-[#fffdf9] text-[#2d261f] border-[rgba(74,52,32,0.12)]'}`}
                  >
                    {plusPage === 'root' && (
                      <div role="menu" aria-label="添加与上下文">
                        <div className={`px-2.5 pt-1.5 pb-1.5 text-[11px] font-sans ${isAcademic ? 'text-parchment/55' : 'text-[#8b7f72]'}`}>添加与上下文</div>
                        <div className="space-y-0.5">
                          {rootMenuActions.map((item, idx) => {
                            const active = menuIndex === idx
                            return (
                              <button
                                key={item.key} type="button" role="menuitem" tabIndex={-1}
                                data-testid={item.testId}
                                data-highlighted={active ? 'true' : undefined}
                                onMouseEnter={() => setMenuIndex(idx)}
                                onMouseDown={e => e.preventDefault()}
                                disabled={'disabled' in item ? item.disabled : undefined}
                                onClick={() => { if (!('disabled' in item && item.disabled)) item.run() }}
                                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[12.5px] font-sans text-left border-none ${'disabled' in item && item.disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'} ${active ? (isAcademic ? 'bg-white/[0.11] text-parchment' : 'bg-[#f5ede3] text-[#262421]') : (isAcademic ? 'bg-transparent text-parchment/90' : 'bg-transparent text-[#3f3932]')}`}
                              >
                                <span className={`w-4 flex justify-center ${isAcademic ? 'text-parchment/70' : 'text-[#7c7064]'}`}>{item.icon}</span>
                                <span className="flex-1 min-w-0 text-left">
                                  <span className="block">{item.label}</span>
                                  {'hint' in item && item.hint && <span data-testid="echo-plus-upload-onboarding-hint" className={`block text-[10.5px] leading-4 ${isAcademic ? 'text-parchment/60' : 'text-[#7c7064]'}`}>{item.hint}</span>}
                                </span>
                                {item.right === 'local'
                                  ? <span className={`shrink-0 text-[10.5px] font-sans px-1.5 py-0.5 rounded ${isAcademic ? 'bg-white/[0.06] text-parchment/55' : 'bg-black/[0.05] text-[#8b7f72]'}`}>本地</span>
                                  : <span className={`shrink-0 ${isAcademic ? 'text-parchment/45' : 'text-[#8b7f72]'}`}>{CHEVRON_RIGHT_ICON}</span>}
                              </button>
                            )
                          })}
                        </div>
                        {isRoom && <div className={`mt-1.5 pt-2 pb-1 px-2.5 border-t text-[11px] font-sans ${isAcademic ? 'border-white/[0.08] text-parchment/45' : 'border-black/[0.08] text-[#8b7f72]'}`}>在输入框里直接敲 @ 也能快速点名</div>}
                      </div>
                    )}

                    {plusPage === 'mention' && (
                      <div data-testid="echo-team-mention-menu" role="menu" aria-label="点名成员">
                        <div className={`flex items-center justify-between px-1 pb-1.5 mb-1 border-b font-sans ${isAcademic ? 'border-white/[0.08]' : 'border-black/[0.08]'}`}>
                          <button type="button" data-testid="echo-composer-plus-back" onClick={() => { setPlusPage('root'); setMenuIndex(0); setMentionQuery(null) }} className={`px-1.5 py-1 rounded-md text-[11.5px] font-sans bg-transparent border-none cursor-pointer ${isAcademic ? 'text-parchment/75 hover:bg-white/10' : 'text-[#6f6256] hover:bg-black/5'}`}>‹ 返回</button>
                          <span className={`text-[11.5px] font-sans ${isAcademic ? 'text-parchment/85' : 'text-[#3f3932]'}`}>{mentionQuery ? '点名成员' : '点名成员（可多选）'}</span>
                          <button type="button" data-testid="echo-composer-plus-done" onClick={() => { closeComposerMenus(); focusComposerNow() }} className={`px-1.5 py-1 rounded-md text-[11.5px] font-sans bg-transparent border-none cursor-pointer ${isAcademic ? 'text-[#f2a487] hover:bg-white/10' : 'text-[#a84627] hover:bg-black/5'}`}>完成</button>
                        </div>
                        <div className="max-h-[248px] overflow-y-auto space-y-0.5">
                          {mentionMenuAgents.map((a, idx) => {
                            const active = menuIndex === idx
                            const selected = mentionIds.includes(a.id)
                            return (
                              <button
                                key={a.id} type="button" role="menuitem"
                                data-testid={`echo-team-mention-pick-${a.id}`}
                                aria-pressed={selected}
                                data-highlighted={active ? 'true' : undefined}
                                onMouseEnter={() => setMenuIndex(idx)}
                                onMouseDown={e => e.preventDefault()}
                                onClick={() => pickMentionMember(a.id)}
                                className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-xl text-left border-none cursor-pointer font-sans ${active ? (isAcademic ? 'bg-white/[0.11] text-parchment' : 'bg-[#f5ede3] text-[#262421]') : (isAcademic ? 'bg-transparent text-parchment' : 'bg-transparent text-[#262421]')}`}
                              >
                              <EchoAvatar id={a.avatarId} avatarPath={a.avatarPath} size={28} animated={false} />
                                <span className="flex-1 min-w-0 block">
                                  <span className="block text-[12.5px] font-semibold leading-4 truncate font-sans">{mentionQuery ? '@' + a.name : a.name}</span>
                                  <span className={`block text-[11px] font-normal leading-4 truncate font-sans mt-0.5 ${isAcademic ? 'text-parchment/55' : 'text-[#7c7064]'}`}>{a.specialty}</span>
                                </span>
                                <span className={selected ? 'shrink-0 text-[#f2a487]' : `shrink-0 ${isAcademic ? 'text-parchment/50' : 'text-[#8b7f72]'}`}>{selected ? CHECK_ICON : ROW_PLUS_ICON}</span>
                              </button>
                            )
                          })}
                          {mentionMenuAgents.length === 0 && (
                            <div className={`px-2.5 py-3 text-[12px] font-sans ${isAcademic ? 'text-parchment/60' : 'text-[#6f6a62]'}`}>无匹配成员</div>
                          )}
                        </div>
                      </div>
                    )}

                    {plusPage === 'material' && (
                      <div data-testid="echo-team-material-menu" role="menu" aria-label="挂载已有录音转写">
                        <div className={`flex items-center gap-2 px-1 pb-1.5 mb-1 border-b font-sans ${isAcademic ? 'border-white/[0.08]' : 'border-black/[0.08]'}`}>
                          <button type="button" data-testid="echo-composer-plus-back" onClick={() => { setPlusPage('root'); setMenuIndex(0) }} className={`px-1.5 py-1 rounded-md text-[11.5px] font-sans bg-transparent border-none cursor-pointer ${isAcademic ? 'text-parchment/75 hover:bg-white/10' : 'text-[#6f6256] hover:bg-black/5'}`}>‹ 返回</button>
                          <span className={`text-[11.5px] font-sans ${isAcademic ? 'text-parchment/85' : 'text-[#3f3932]'}`}>挂载已有录音转写</span>
                        </div>
                        <div className="max-h-[220px] overflow-y-auto space-y-0.5">
                          {readyMaterials.map((m, idx) => {
                            const active = menuIndex === idx
                            const durationText = fmtDurText(m.durationSec)
                            return (
                              <button
                                key={m.id} type="button" role="menuitem" tabIndex={-1}
                                data-testid={`echo-team-material-mount-${m.id}`}
                                data-highlighted={active ? 'true' : undefined}
                                onMouseEnter={() => setMenuIndex(idx)}
                                onMouseDown={e => e.preventDefault()}
                                onClick={() => mountMaterialById(m.id)}
                                className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-left text-[12px] font-sans border-none cursor-pointer ${active ? (isAcademic ? 'bg-white/[0.11] text-parchment' : 'bg-[#f5ede3] text-[#262421]') : (isAcademic ? 'bg-transparent text-parchment/90' : 'bg-transparent text-[#262421]')}`}
                              >
                                {WAVE_ICON}
                                <span className="truncate">挂载转写：{m.title}</span>
                                {durationText && <span className={`ml-auto shrink-0 text-[11px] ${isAcademic ? 'text-parchment/55' : 'text-[#8b7f72]'}`}>{durationText}</span>}
                              </button>
                            )
                          })}
                          {readyMaterials.length === 0 && (
                            <div data-testid="echo-composer-material-empty" className={`px-2.5 py-3 text-[12px] font-sans ${isAcademic ? 'text-parchment/60' : 'text-[#6f6a62]'}`}>还没有已转写完成的录音素材</div>
                          )}
                        </div>
                        <div className={`mt-1 pt-1 border-t ${isAcademic ? 'border-white/[0.08]' : 'border-black/[0.08]'}`}>
                          <button
                            type="button" data-testid="echo-composer-material-upload"
                            disabled={!onboardingDone}
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => { if (onboardingDone) runUploadAudio() }}
                            className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[12px] font-sans text-left border-none bg-transparent ${!onboardingDone ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'} ${isAcademic ? 'text-[#f2a487] hover:bg-white/[0.08]' : 'text-[#a84627] hover:bg-black/[0.04]'}`}
                          >{FOLDER_ICON}<span className="flex flex-col"><span>上传本地音频文件…</span>{!onboardingDone && <span className={`text-[10.5px] ${isAcademic ? 'text-parchment/55' : 'text-[#8b7f72]'}`}>请完成 onboarding 后导入</span>}</span></button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <textarea
                ref={textareaRef}
                rows={1}
                data-testid="echo-team-composer-input"
                value={draft}
                onChange={e => {
                  const val = e.target.value
                  useEchoTeamStore.getState().setDraft(activeTarget, val)
                  if (isRoom && !(e.nativeEvent as InputEvent).isComposing) {
                    const caret = e.target.selectionStart ?? val.length
                    const match = val.slice(0, caret).match(/(?:^|[\s\p{Script=Han}，。、：；（）「」『』])@([^\s@]{0,20})$/u)
                    if (match) {
                      const q = match[1]
                      setMentionQuery({ start: caret - q.length - 1, query: q })
                      setPlusOpen(true)
                      setPlusPage('mention')
                      setMenuIndex(0)
                    } else {
                      setMentionQuery(null)
                      if (plusOpen && plusPage === 'mention') { setPlusOpen(false); setPlusPage('root'); setMenuIndex(0) }
                    }
                  }
                }}
                onSelect={e => {
                  if (!mentionQuery) return
                  const sel = e.currentTarget.selectionStart
                  if (sel < mentionQuery.start || sel > mentionQuery.start + mentionQuery.query.length + 1) {
                    setMentionQuery(null)
                    if (plusOpen && plusPage === 'mention') setPlusOpen(false)
                  }
                }}
                onKeyDown={e => {
                  if (handleComposerMenuKeyDown(e)) return
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void doSend() }
                }}
                placeholder={isRoom ? '发消息给团队，@ 点名成员…' : `给 ${currentAgent?.name || '成员'} 发消息…`}
                title="Enter 发送，Shift+Enter 换行"
                style={{ fontSize: '14px', lineHeight: '24px', height: 24, maxHeight: 160 }}
                className={`flex-1 min-w-0 my-[2px] bg-transparent border-none outline-none focus-visible:outline-none resize-none font-sans ${isAcademic ? 'text-[#f3e7d3] placeholder:text-parchment/70' : 'text-[#262421] placeholder:text-[#6f6a62]'}`}
              />
              {running ? (
                <button type="button" data-testid="echo-team-stop" aria-label="停止本轮" title="停止本轮" onClick={() => void useEchoTeamStore.getState().stop()} className="w-7 h-7 rounded-full border-none cursor-pointer bg-[#b04a3a] text-white flex items-center justify-center shrink-0">
                  <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor"/></svg>
                </button>
              ) : (
                <button
                  type="button" data-testid="echo-team-send" aria-label="发送" title="发送（Enter 发送，Shift+Enter 换行）"
                  disabled={!hasSendableContent} onClick={() => void doSend()}
                  className={`w-7 h-7 rounded-full border-none flex items-center justify-center shrink-0 transition-colors ${hasSendableContent
                    ? `cursor-pointer ${isAcademic ? 'bg-[#F3E7D3] text-[#211A14]' : 'bg-[#2D261F] text-[#FFFDF9]'}`
                    : `cursor-default ${isAcademic ? 'bg-[rgba(245,231,211,0.09)] text-[rgba(243,231,211,0.38)]' : 'bg-[rgba(45,38,31,0.08)] text-[rgba(45,38,31,0.38)]'}`}`}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {sidePanelOpen && (
        <Suspense fallback={null}>
          <div className="pl-2 pr-2 pb-2 shrink-0 flex min-h-0"><EchoSidePanel /></div>
        </Suspense>
      )}
    </div>
  )

  function openSpecialRuntime() {
    const st = useEchoStore.getState()
    st.setConfigSubTab('team')
    st.setTab('config')
  }
}

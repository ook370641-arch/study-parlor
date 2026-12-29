import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { EchoTurn, TeamRoomItem } from '@shared/echo'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { ipc } from '@/lib/ipc'
import { EchoAvatar } from '../EchoAvatar'
import { useEchoDollLiveState } from '../useEchoDollLiveState'
import { dollStateLabel } from '@/lib/echo-doll-state'
import { MentionText, MentionMarkdown } from './MentionText'
import { ClarifyInline, ToolTraceSummary } from './TraceBlocksView'
import { EchoHoverControls } from './EchoHoverControls'
import { EchoSidePanel } from './EchoSidePanel'
import { ECHO_SCHEME_A_BAR_HEIGHT } from '@/lib/echo-topbar'
import { formatTimeDivider, shouldShowTimeDivider } from '@/lib/echo-time-divider'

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
function formatTime(ts?: number): string {
  if (!ts) return ''
  try { return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) } catch { return '' }
}
function fmtDurText(sec?: number): string {
  return sec !== undefined && Number.isFinite(sec) && sec > 0
    ? `${Math.floor(sec / 60)}分${String(Math.round(sec % 60)).padStart(2, '0')}秒`
    : ''
}

export function EchoTeamRoomMain({ leadingControl, leftSidebarCollapsed = false }: { leadingControl?: ReactNode; leftSidebarCollapsed?: boolean } = {}) {
  const activeTarget = useEchoTeamStore(s => s.activeTarget)
  const agents = useEchoTeamStore(s => s.agents)
  const roomItems = useEchoTeamStore(s => s.roomItems)
  const privateThreads = useEchoTeamStore(s => s.privateThreads)
  const runningByKey = useEchoTeamStore(s => s.runningByKey)
  const draftsByTarget = useEchoTeamStore(s => s.draftsByTarget)
  const quotedRefsByTarget = useEchoTeamStore(s => s.quotedRefsByTarget)
  const mentionsByTarget = useEchoTeamStore(s => s.mentionsByTarget)
  const error = useEchoTeamStore(s => s.error)
  const sidePanelOpen = useEchoTeamStore(s => s.sidePanelOpen)
  const setSidePanelOpen = useEchoTeamStore(s => s.setSidePanelOpen)
  const openSideTab = useEchoTeamStore(s => s.openSideTab)
  const materials = useEchoStore(s => s.materials)
  const currentTab = useEchoStore(s => s.tab)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')

  const [mentionMenuOpen, setMentionMenuOpen] = useState(false)
  const [materialMenuOpen, setMaterialMenuOpen] = useState(false)
  const [memberMenuOpen, setMemberMenuOpen] = useState(false)
  const [mentionMenuIndex, setMentionMenuIndex] = useState(0)
  const [materialMenuIndex, setMaterialMenuIndex] = useState(0)
  const [mentionQuery, setMentionQuery] = useState<{ start: number; query: string } | null>(null)
  const [sendBusyHint, setSendBusyHint] = useState<string | null>(null)
  const [expandedQuotes, setExpandedQuotes] = useState<Record<string, boolean>>({})
  const [codexInfo, setCodexInfo] = useState<{ installed: boolean; authPresent?: boolean; error?: string } | null>(null)
  const [eventDiffs, setEventDiffs] = useState<Record<string, string>>({})
  const codexMissing = codexInfo ? !codexInfo.installed : false
  const streamRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const materialTriggerRef = useRef<HTMLButtonElement | null>(null)
  const mentionTriggerRef = useRef<HTMLButtonElement | null>(null)
  const stickToBottomRef = useRef(true)
  const wasRunningRef = useRef(false)
  const pendingCaretRef = useRef<number | null>(null)

  const isRoom = activeTarget === 'room'
  const currentAgent = isRoom ? (agents.find(a => a.isMain) || agents[0]) : agents.find(a => a.id === activeTarget)
  const activeDollState = useEchoDollLiveState(isRoom ? 'room' : `private:${activeTarget}`)
  const running = isRoom ? Boolean(runningByKey.room) : Boolean(runningByKey[`private:${activeTarget}`])
  const draft = draftsByTarget[activeTarget] ?? ''
  const mentionIds = mentionsByTarget[activeTarget] ?? []
  const quotedRefs = quotedRefsByTarget[activeTarget] ?? []
  const hasSendableContent = Boolean(draft.trim() || mentionIds.length || quotedRefs.length)
  const mountedMaterialId = useEchoStore(s => s.mountedMaterialId)
  const mountedMaterialTitle = useEchoStore(s => s.mountedMaterialTitle)
  const mountedDurationText = fmtDurText(materials.find(m => m.id === mountedMaterialId)?.durationSec)
  const allNames = useMemo(() => [...agents.map(a => a.name), '所有人'], [agents])
  const mainAgent = agents.find(a => a.isMain) || agents[0]
  const nonMainCount = mainAgent ? agents.filter(a => a.id !== mainAgent.id).length : agents.length
  const clusterMembers = mainAgent ? [mainAgent, ...agents.filter(a => a.id !== mainAgent.id)].slice(0, 4) : agents.slice(0, 4)
  const overflowCount = Math.max(0, agents.length - clusterMembers.length)

  const refreshCodexStatus = () => {
    if (typeof ipc.echoTeamCodexStatus !== 'function') return
    void ipc.echoTeamCodexStatus().then(r => setCodexInfo(r)).catch(e => setCodexInfo({ installed: false, error: (e as Error)?.message || String(e) }))
  }
  useEffect(() => { if (currentTab === 'chat') refreshCodexStatus() }, [currentTab])

  useEffect(() => {
    setMentionMenuOpen(false); setMaterialMenuOpen(false); setMemberMenuOpen(false)
    setMentionQuery(null)
    setSendBusyHint(null)
  }, [activeTarget])
  useEffect(() => {
    if (wasRunningRef.current && !running) setSendBusyHint(null)
    wasRunningRef.current = running
  }, [running, activeTarget])
  useEffect(() => {
    if (!mentionMenuOpen && !materialMenuOpen && !memberMenuOpen) return
    const onPointer = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null
      if (t?.closest('[data-echo-composer-popover], [data-testid="echo-team-mention-btn"], [data-testid="echo-team-mount-material-btn"]')) return
      if (t?.closest('[data-echo-member-popover], [data-testid="echo-room-member-cluster"]')) return
      setMentionMenuOpen(false); setMaterialMenuOpen(false); setMemberMenuOpen(false)
      setMentionQuery(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setMentionMenuOpen(false); setMaterialMenuOpen(false); setMemberMenuOpen(false); setMentionQuery(null) }
    }
    document.addEventListener('pointerdown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onPointer); window.removeEventListener('keydown', onKey) }
  }, [mentionMenuOpen, materialMenuOpen, memberMenuOpen])

  useEffect(() => {
    const el = streamRef.current
    if (!el) return
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 260) {
      el.scrollTop = el.scrollHeight
      stickToBottomRef.current = true
    }
  }, [roomItems, privateThreads, activeTarget, quotedRefs.length, mountedMaterialId, sendBusyHint])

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
    setMentionMenuOpen(false)
    setMaterialMenuOpen(false)
    setMentionMenuIndex(0)
    setMaterialMenuIndex(0)
    setMentionQuery(null)
  }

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

  const mentionMenuAgents = agents
    .filter(a => isRoom || a.id !== activeTarget)
    .filter(a => {
      if (!mentionQuery) return true
      const q = mentionQuery.query.toLowerCase()
      return !q || a.name.toLowerCase().includes(q) || (a.specialty || '').toLowerCase().includes(q)
    })
  const readyMaterials = materials.filter(m => m.status === 'ready')
  const focusTextareaWhenIdle = () => {
    window.setTimeout(() => {
      const el = textareaRef.current
      const active = document.activeElement
      if (el && (!active || active === document.body || !active.isConnected)) {
        el.focus()
        try { el.setSelectionRange(el.value.length, el.value.length) } catch { /* ignore */ }
      }
    }, 0)
  }
  const pickMentionMember = (id: string) => {
    const agent = agents.find(a => a.id === id)
    if (mentionQuery && agent) {
      const tail = draft.slice(mentionQuery.start)
      const matched = tail.match(/^@[^\s@]* */)
      const endOffset = mentionQuery.start + (matched ? matched[0].length : 1)
      const replacement = `@${agent.name} `
      const nextDraft = draft.slice(0, mentionQuery.start) + replacement + draft.slice(endOffset)
      const nextCaret = mentionQuery.start + replacement.length
      pendingCaretRef.current = nextCaret
      useEchoTeamStore.getState().setDraft(activeTarget, nextDraft)
      const curMentions = useEchoTeamStore.getState().mentionsByTarget[activeTarget] ?? []
      if (!curMentions.includes(id)) useEchoTeamStore.getState().toggleMention(activeTarget, id)
      closeComposerMenus()
      return
    }
    useEchoTeamStore.getState().toggleMention(activeTarget, id)
    closeComposerMenus()
    focusTextareaWhenIdle()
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
    focusTextareaWhenIdle()
  }
  const mountMaterialById = (id: string) => {
    useEchoStore.getState().mountMaterial?.(id)
    closeComposerMenus()
  }
  const openMaterialTextImport = () => {
    useEchoStore.getState().setTab('materials')
    try { sessionStorage.setItem('sp.echo.openTextImport', '1') } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent('echo:open-material-text-import'))
    closeComposerMenus()
  }
  const materialActions = [
    { key: 'upload', label: '上传音频文件', run: () => { void useEchoStore.getState().pickAudio(); closeComposerMenus() } },
    { key: 'record', label: '去素材页录一段录音', run: () => { useEchoStore.getState().setTab('materials'); closeComposerMenus() } },
    { key: 'text', label: '去素材页粘贴转写文字', run: openMaterialTextImport },
  ]
  const runMaterialIndex = (idx: number) => {
    if (idx < readyMaterials.length) mountMaterialById(readyMaterials[idx].id)
    else materialActions[idx - readyMaterials.length]?.run()
  }
  const handleMenuKeyDown = (e: React.KeyboardEvent, kind: 'mention' | 'material', opts?: { returnFocus?: boolean; openFromClosed?: boolean }): boolean => {
    if (e.nativeEvent.isComposing) return false
    const open = kind === 'mention' ? mentionMenuOpen : materialMenuOpen
    if (!open) {
      if (opts?.openFromClosed && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault()
        e.stopPropagation()
        setMentionQuery(null)
        if (kind === 'mention') {
          setMentionMenuIndex(0); setMentionMenuOpen(true); setMaterialMenuOpen(false)
        } else {
          setMaterialMenuIndex(0); setMaterialMenuOpen(true); setMentionMenuOpen(false)
        }
        return true
      }
      return false
    }
    const count = kind === 'mention' ? mentionMenuAgents.length : readyMaterials.length + materialActions.length
    const index = kind === 'mention' ? mentionMenuIndex : materialMenuIndex
    const setIndex = kind === 'mention' ? setMentionMenuIndex : setMaterialMenuIndex
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      e.stopPropagation()
      if (count > 0) setIndex(prev => (prev + (e.key === 'ArrowDown' ? 1 : -1) + count) % count)
      return true
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      e.stopPropagation()
      if (index >= 0 && count > 0) {
        if (kind === 'mention') { const target = mentionMenuAgents[index]; if (target) pickMentionMember(target.id) }
        else runMaterialIndex(index)
      }
      return true
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      closeComposerMenus()
      if (opts?.returnFocus !== false) {
        const trigger = kind === 'mention' ? mentionTriggerRef.current : materialTriggerRef.current
        trigger?.focus()
      }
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
  const openAgentEditInSide = (agentId?: string, isNew = false) => {
    openSideTab(activeTarget, { key: `agent-edit:${isNew ? 'new' : agentId}`, kind: 'agent-edit', title: isNew ? '新增成员' : (agents.find(a => a.id === agentId)?.name || '成员设置'), ...(agentId ? { refId: agentId } : {}), ...(isNew ? { meta: { isNew: true } } : {}) })
    setMemberMenuOpen(false)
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
    <div key={key} data-testid="echo-agent-bubble" className="self-start w-fit max-w-[86%] min-w-0 px-4 py-3 leading-relaxed font-normal" style={{ ...bubbleStyle(), fontSize: 'calc(14px * var(--echo-font-scale, 1))' }}>{content}</div>
  )
  const renderTurnContent = (turn: EchoTurn | undefined, fallbackText: string, keyPrefix: string) => {
    if (!turn) return fallbackText ? renderBubble(<MentionMarkdown text={fallbackText} names={allNames} dark={isAcademic} className="!text-[length:inherit]" />, `${keyPrefix}-fb`) : null
    const blocks = turn.blocks || []
    const nodes: React.ReactNode[] = []
    // 方案 A：同一 turn 的思考与工具合并为唯一一条默认收起的轨迹，不再因交替而拆成多组
    const traceBlocks = blocks.filter(b => b.kind === 'reasoning' || b.kind === 'tool_group')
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
      <div className="max-w-[68%] px-4 py-2.5 leading-relaxed" style={{ ...userBubbleStyle(), fontSize: 'calc(14px * var(--echo-font-scale, 1))' }}><MentionText text={item.text || ''} names={allNames} /></div>
    </div>
  )
  const renderDelegationItem = (item: TeamRoomItem) => (
    <div key={item.id} className="pl-[42px]" data-testid="echo-team-delegation-card" data-item-id={item.id}>
      <button type="button" onClick={() => openWorkInSide(item)} data-testid={`echo-delegation-open-${item.id}`} title="在右侧侧栏查看任务、工具轨迹与完整结果" className={`max-w-full inline-flex items-center gap-2 rounded-md py-1 px-1.5 text-xs bg-transparent border-none cursor-pointer text-left ${isAcademic ? 'text-parchment/75 hover:bg-white/[0.06] hover:text-parchment' : 'text-[#5f5348] hover:bg-black/[0.04]'}`}>
        <span className={`shrink-0 ${isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}`}>↳</span>
        <span className="truncate">主助理请 <span data-testid={`echo-delegation-mention-${item.id}`} className={`font-semibold ${isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}`}>@{item.targetAgentName || item.authorName}</span> · {(item.task || '').slice(0, 24)}</span>
        <span className={`shrink-0 ${item.status === 'done' ? (isAcademic ? 'text-[#91c49f]' : 'text-[#356346]') : (isAcademic ? 'text-[#f0a082]' : 'text-[#8a4a2e]')}`}>{item.status === 'running' ? '正在处理' : item.status === 'error' ? '出错' : '已完成'}</span>
        <span className={`shrink-0 ${isAcademic ? 'text-[#f2a487]' : 'text-[#8a4a2e]'}`}>详情 ›</span>
      </button>
    </div>
  )
  const renderAgentItem = (item: TeamRoomItem) => (
    <div key={item.id} className="group flex gap-3 items-start" data-testid={`echo-room-item-${item.id}`}>
      <div className="pt-1 shrink-0">
        <EchoAvatar id={item.authorAvatarId || mainAgent?.avatarId} size={30} animated={item.status !== 'running'} state={item.status === 'running' ? activeDollState : 'idle'} />
      </div>
      <div className="flex-1 min-w-0 flex flex-col gap-2">
        <div className="flex items-center gap-2 px-1">
          <span className={`text-[12.5px] font-semibold ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>{item.authorName}</span>
          <span data-testid="echo-room-item-time" className={`text-[11px] opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity ${isAcademic ? 'text-parchment/85' : 'text-[#6f6a62]'}`}>{formatTime(item.createdAt)}</span>
          {item.status === 'running' && <span className="text-[11px] text-[#e07c58] animate-pulse">正在回复…</span>}
        </div>
        {renderTurnContent(item.childTurn, item.text || '', item.id)}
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
  )
  const renderEventItem = (item: TeamRoomItem) => {
    const ev = item.event
    if (!ev) return null
    const isBriefing = ev.type === 'briefing.poll.changed'
    const statusLabel = item.eventStatus === 'running' ? '主助理处理中…' : item.eventStatus === 'error' ? '处理出错' : item.eventStatus === 'queued' ? '排队待处理' : '已回应'
    const inlineSummary = ev.summary && ev.summary !== ev.title ? ev.summary : ''
    return (
      <details key={item.id} data-testid="echo-room-event-card" data-item-id={item.id} className={`group w-full border-b ${isAcademic ? 'border-white/10' : 'border-black/[0.08]'}`}>
        <summary className={`cursor-pointer list-none [&::-webkit-details-marker]:hidden flex items-center gap-2.5 px-2 py-2 rounded-lg text-xs select-none ${isAcademic ? 'hover:bg-white/[0.05]' : 'hover:bg-black/[0.03]'}`}>
          <span className={`shrink-0 text-[11.5px] font-semibold ${isAcademic ? 'text-[#f2a487]' : 'text-[#9e4226]'}`}>{isBriefing ? '↻ 学习库轮询事件' : '◉ 录音文件事件'}</span>
          <span className={`font-medium truncate min-w-0 ${isAcademic ? 'text-parchment/90' : 'text-[#2d261f]'}`} title={ev.title}>{ev.title}</span>
          {inlineSummary && <span className={`truncate hidden md:inline min-w-0 ${isAcademic ? 'text-parchment/55' : 'text-[#7c746a]'}`}>{inlineSummary}</span>}
          <span className="ml-auto shrink-0 flex items-center gap-1.5">
            <span data-testid="echo-room-event-status" className={`text-[11px] ${item.eventStatus === 'error' ? (isAcademic ? 'text-[#e8917d]' : 'text-[#b04a3a]') : isAcademic ? 'text-[#91c49f]' : 'text-[#356346]'}`}>{statusLabel}</span>
            <span className={`text-[12px] group-open:rotate-90 transition-transform inline-block ${isAcademic ? 'text-parchment/60' : 'text-[#8b857c]'}`}>›</span>
          </span>
        </summary>
        <div className="px-3 pb-3 pt-1 space-y-2">
          <div className={`text-xs leading-relaxed ${isAcademic ? 'text-parchment/80' : 'text-[#4b4741]'}`}>{ev.summary}</div>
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
    const turns = currentAgent ? (privateThreads[currentAgent.id]?.turns || []) : []
    return (
      <div className="space-y-5" data-testid="echo-private-chat-stream">
        {turns.length === 0 && (
          <div className={`text-center py-14 text-xs ${isAcademic ? 'text-parchment/50' : 'text-[#8b7b6b]'}`}>还没有和「{currentAgent?.name}」的私聊。在这里单独交代任务，不会刷进群聊。</div>
        )}
        {turns.map((turn, idx) => (
          <Fragment key={turn.id}>
            {idx > 0 && shouldShowTimeDivider(turns[idx - 1].startedAt, turn.startedAt) && renderTimeDivider(turn.startedAt)}
            <div className="space-y-3" data-testid={`echo-private-turn-${turn.id}`}>
              <div className="flex justify-end"><div className="max-w-[68%] px-4 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap" style={userBubbleStyle()}>{turn.userMessage}</div></div>
              <div className="flex gap-3 items-start">
                <div className="pt-1 shrink-0">
                  <EchoAvatar id={currentAgent?.avatarId} size={30} animated={turn.status === 'running'} state={turn.status === 'running' ? activeDollState : 'idle'} />
                </div>
                <div className="flex-1 min-w-0 flex flex-col gap-2">
                  <div className={`text-[12.5px] font-semibold px-1 ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>{currentAgent?.name}{turn.status === 'running' && <span className="ml-2 text-[11px] font-normal text-[#e07c58]">正在工作…</span>}</div>
                  {renderTurnContent(turn, textOfBlocks(turn), turn.id)}
                  {turn.errorMessage && <div className="text-xs text-[#e8917d]">{turn.errorMessage}</div>}
                </div>
              </div>
            </div>
          </Fragment>
        ))}
      </div>
    )
  }

  const panelIcon = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M15 4v16"/></svg>

  return (
    <div className={`flex-1 min-h-0 min-w-0 flex overflow-hidden ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`} data-testid={isRoom ? 'echo-team-room-main' : 'echo-team-agent-main'}>
      <div className="flex-1 min-w-0 min-h-0 flex flex-col relative">
        <header
          className="echo-hover-zone h-10 px-4 flex items-center justify-between gap-3 shrink-0 relative bg-transparent"
          style={{
            height: ECHO_SCHEME_A_BAR_HEIGHT,
            paddingLeft: leftSidebarCollapsed ? 56 : 16,
            paddingRight: sidePanelOpen ? 16 : 140,
            ...(isAcademic ? { textShadow: '0 1px 10px rgba(0,0,0,0.55)' } : {}),
          }}
        >
          <div className="flex items-center gap-2 min-w-0 overflow-hidden">
            {leadingControl}
            {isRoom ? (
              <div className="flex items-baseline gap-2.5 min-w-0 overflow-hidden">
                <span className={`text-[15px] font-serif font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#d97757" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3c.6 3-2.5 4.5-2.5 7.5a2.5 2.5 0 0 0 5 0c0-1.3.9-2.8 1.5-3.5 1 1.5 2 3 2 5a6 6 0 0 1-12 .8C5.6 9.8 9.5 7.6 12 3Z"/></svg>主群聊
                </span>
                <span data-testid="echo-room-member-count" className={`text-[11px] truncate ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>主助理 + {nonMainCount} 位成员</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 min-w-0 overflow-hidden text-xs">
                <button type="button" onClick={() => useEchoTeamStore.getState().selectTarget('room')} className={`whitespace-nowrap shrink-0 bg-transparent border-none cursor-pointer px-1.5 py-1 rounded ${isAcademic ? 'text-parchment/55 hover:text-parchment' : 'text-[#7c7064]'}`}>主群聊</button>
                <span className={`whitespace-nowrap shrink-0 ${isAcademic ? 'text-parchment/30' : 'text-[#b0a79c]'}`}>/</span>
                <span className="shrink-0 inline-flex"><EchoAvatar id={currentAgent?.avatarId} size={22} state={activeDollState} /></span>
                <span className={`font-semibold truncate ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>{currentAgent?.name || '成员'}</span>
              </div>
            )}
            </div>

          <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
            {currentAgent && (
              <div
                data-testid="echo-doll-companion-capsule"
                title={`${currentAgent.name} · ${dollStateLabel(activeDollState) || '陪伴中'}`}
                className={`flex items-center gap-1.5 px-2 py-0 rounded-full text-[11px] leading-none ${isAcademic ? 'bg-white/[0.06] text-parchment/85' : 'bg-[#f3ece1] text-[#5f4b3b]'}`}
              >
                <EchoAvatar id={currentAgent.avatarId} size={36} state={activeDollState} />
                <span className="max-w-[88px] truncate font-medium">{currentAgent.name}</span>
                <span data-testid="echo-doll-companion-label" className={isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}>{dollStateLabel(activeDollState) || '陪伴中'}</span>
              </div>
            )}
            <EchoHoverControls />
            {isRoom && (
              <button
                type="button" data-testid="echo-room-member-cluster" aria-label="群聊成员" aria-expanded={memberMenuOpen}
                onClick={() => setMemberMenuOpen(v => !v)}
                className={`flex items-center rounded-full px-1.5 py-1 border-none cursor-pointer ${memberMenuOpen ? 'bg-white/10' : 'bg-transparent hover:bg-white/[0.06]'}`}
              >
                {clusterMembers.map((a, idx) => (
                  <span key={a.id} className="relative inline-flex rounded-full" style={{ marginLeft: idx === 0 ? 0 : -3, zIndex: idx === 0 ? 5 : 4 - idx, boxShadow: `0 0 0 2px ${isAcademic ? '#2a2018' : '#f5f1e9'}`, ...(idx === 0 ? { outline: '1.5px solid rgba(224,124,88,0.85)', outlineOffset: 1 } : {}) }} title={a.name}>
                    <EchoAvatar id={a.avatarId} size={26} />
                  </span>
                ))}
                {overflowCount > 0 && <span className={`min-w-[22px] h-[22px] -ml-1.5 rounded-full text-[11px] flex items-center justify-center font-semibold z-10 ${isAcademic ? 'bg-[#3b2d22] text-[#f3e7d3]' : 'bg-[#e3d8c9] text-[#4a3b2e]'}`}>+{overflowCount}</span>}
                <svg className={`ml-1.5 ${isAcademic ? 'text-parchment/55' : 'text-[#7c7064]'}`} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6"/></svg>
              </button>
            )}
            {!sidePanelOpen && (
              <button type="button" data-testid="echo-side-panel-toggle" aria-label="展开侧栏" title="展开侧栏" onClick={() => setSidePanelOpen(true)} className={`w-8 h-8 shrink-0 whitespace-nowrap rounded-lg flex items-center justify-center border-none cursor-pointer ${isAcademic ? 'bg-transparent text-parchment/80 hover:bg-white/10' : 'bg-transparent text-[#5f5348] hover:bg-black/5'}`}>{panelIcon}</button>
            )}
          </div>

          {memberMenuOpen && (
            <div data-echo-member-popover="1" data-testid="echo-room-member-popover" className={`absolute right-14 top-12 w-[300px] rounded-2xl p-3 z-40 shadow-2xl ${isAcademic ? 'text-parchment' : 'bg-[#fbf8f2] text-[#2d261f]'}`} style={isAcademic ? { background: 'rgba(27,20,15,0.94)', backdropFilter: 'blur(22px)', border: '1px solid rgba(245,226,199,0.08)' } : { border: '1px solid rgba(74,52,32,0.1)' }}>
              <div className="flex items-center justify-between px-1.5 pb-2">
                <span className="text-xs font-semibold">群聊成员 <span className={`font-normal ml-1 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>{agents.length} 位</span></span>
                <button type="button" onClick={() => openAgentEditInSide(undefined, true)} className={`text-[11px] bg-transparent border-none cursor-pointer ${isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}`}>＋ 新增成员</button>
              </div>
              {agents.map(a => (
                <div key={a.id} className={`flex items-center gap-2.5 px-1.5 py-2 rounded-xl ${isAcademic ? 'hover:bg-white/[0.05]' : 'hover:bg-black/[0.04]'}`}>
                  <EchoAvatar id={a.avatarId} size={30} />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold truncate">{a.name}{a.isMain && <span className="ml-1.5 text-[10px] font-normal text-[#f0a082]">掌管</span>}</div>
                    <div className={`text-[11px] truncate ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>{a.specialty}</div>
                  </div>
                  {a.isMain
                    ? <button type="button" aria-label={`设置 ${a.name}`} onClick={() => openAgentEditInSide(a.id)} className={`px-2 py-1 rounded-md text-[11px] border-none cursor-pointer bg-transparent ${isAcademic ? 'text-parchment/70 hover:bg-white/10' : 'text-[#6f6256]'}`}>设置</button>
                    : <><button type="button" aria-label={`私聊 ${a.name}`} data-testid={`echo-member-popover-private-${a.id}`} onClick={() => { useEchoTeamStore.getState().selectTarget(a.id); setMemberMenuOpen(false) }} className="px-2 py-1 rounded-md text-[11px] border-none cursor-pointer bg-transparent text-ember">私聊</button><button type="button" aria-label={`编辑 ${a.name}`} onClick={() => openAgentEditInSide(a.id)} className={`px-1.5 py-1 rounded-md text-[11px] border-none cursor-pointer bg-transparent ${isAcademic ? 'text-parchment/75 hover:bg-white/10' : 'text-[#7c7064]'}`}>编辑</button></>}
                </div>
              ))}
            </div>
          )}
        </header>

        {codexMissing && (
          <div data-testid="echo-team-codex-warning" className={`mx-5 mt-1 mb-1 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11.5px] ${isAcademic ? 'bg-[#d97757]/15 text-[#f3c4ae]' : 'bg-[#fff6e8] text-[#8a6224]'}`}>
            <span>未检测到可用的 Codex CLI，请检查命令路径或登录状态。</span>
            <div className="flex items-center gap-2 shrink-0">
              <button type="button" data-testid="echo-team-recheck-codex" onClick={refreshCodexStatus} className="px-2 py-1 rounded-md border-none bg-white/10 text-inherit cursor-pointer">重新检测</button>
              <button type="button" onClick={() => openSpecialRuntime()} className="bg-transparent border-none text-ember cursor-pointer">详情</button>
            </div>
          </div>
        )}

        <div
          ref={streamRef}
          onScroll={e => { const el = e.currentTarget; stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120 }}
          className="flex-1 min-h-0 overflow-y-auto px-6 py-4 bg-transparent"
          data-testid={isRoom ? 'echo-team-stream' : undefined}
        >
          {isRoom ? (
            <div className="max-w-[860px] mx-auto space-y-6">
              {roomItems.length === 0 && (
                <div className={`text-center py-20 px-4 ${isAcademic ? 'text-parchment/65' : 'text-[#7c7064]'}`} data-testid="echo-room-empty-hint">
                  <div className={`text-lg font-serif mb-2 ${isAcademic ? 'text-parchment/90' : 'text-[#2d261f]'}`}>今晚想聊点什么？</div>
                  <div className="text-xs">直接说话默认主助理答，或用输入框旁的 <code className="text-ember">@</code> 点名成员。</div>
                  <div className="mt-2">
                    <button
                      type="button"
                      data-testid="echo-open-onboarding"
                      onClick={() => useEchoStore.getState().setOnboardingOpen(true)}
                      className="text-xs text-ember bg-transparent border-none cursor-pointer hover:underline p-0"
                    >新手三步</button>
                  </div>
                </div>
              )}
              {roomItems.map((item, idx) => (
                <Fragment key={item.id}>
                  {idx > 0 && shouldShowTimeDivider(roomItems[idx - 1].createdAt, item.createdAt) && renderTimeDivider(item.createdAt)}
                  {item.kind === 'user' ? renderUserItem(item) : item.kind === 'delegation' ? renderDelegationItem(item) : item.kind === 'agent' ? renderAgentItem(item) : item.kind === 'event' ? renderEventItem(item) : (
                    <div className={`text-center text-xs ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>{item.text}</div>
                  )}
                </Fragment>
              ))}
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
          {(mentionIds.length > 0 || mountedMaterialId || quotedRefs.length > 0) && (
            <div className="max-w-[860px] mx-auto mb-2 flex flex-wrap gap-2">
              {quotedRefs.map((q, qi) => (
                <span key={`qr-${qi}`} data-testid={`echo-quoted-ref-chip-${qi}`} title={q} className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs max-w-[420px] ${isAcademic ? 'bg-white/10 text-parchment/80' : 'bg-[#efe7db] text-[#5f4a3c]'}`}>
                  <button
                    type="button"
                    data-testid={`echo-quoted-ref-toggle-${qi}`}
                    aria-expanded={Boolean(expandedQuotes[`${activeTarget}:${qi}`])}
                    aria-label={expandedQuotes[`${activeTarget}:${qi}`] ? '收起引用全文' : '展开引用全文'}
                    onClick={() => setExpandedQuotes(prev => ({ ...prev, [`${activeTarget}:${qi}`]: !prev[`${activeTarget}:${qi}`] }))}
                    className="min-w-0 flex-1 text-left bg-transparent border-none text-inherit cursor-pointer p-0"
                  >
                    <span className="truncate block">{quotedExcerpt(q)}</span>
                  </button>
                  <button type="button" data-testid={`echo-quoted-ref-remove-${qi}`} aria-label="移除引用" onClick={() => useEchoTeamStore.getState().removeQuotedReference(activeTarget, qi)} className="shrink-0 bg-transparent border-none text-inherit cursor-pointer leading-none">×</button>
                </span>
              ))}
              {mentionIds.map(id => {
                const a = agents.find(x => x.id === id)
                if (!a) return null
                return (
                  <span key={id} data-testid={`echo-composer-mention-chip-${id}`} className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#a84627] text-white text-xs font-semibold">
                    @{a.name}<button type="button" aria-label={`移除 @${a.name}`} onClick={() => removeMentionChip(id)} className="px-1.5 -mr-1 min-w-[20px] min-h-[20px] inline-flex items-center justify-center bg-transparent border-none text-white cursor-pointer leading-none">×</button>
                  </span>
                )
              })}
              {mountedMaterialId && (
                <span data-testid="echo-mounted-line" title={mountedDurationText ? `时长 ${mountedDurationText}` : undefined} className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs ${isAcademic ? 'bg-[#d97757]/20 text-[#f5b79c]' : 'bg-[#fbece5] text-[#b44e2d]'}`}>
                  {WAVE_ICON} <span>正在聊《{mountedMaterialTitle || materials.find(m => m.id === mountedMaterialId)?.title || '这段录音'}》</span>
                  <button type="button" aria-label="取消挂载" onClick={() => useEchoStore.getState().unmountMaterial?.()} className="bg-transparent border-none text-inherit cursor-pointer leading-none">×</button>
                </span>
              )}
            </div>
          )}
          {quotedRefs.some((_, qi) => expandedQuotes[`${activeTarget}:${qi}`]) && (
            <div className="max-w-[860px] mx-auto mb-2 space-y-1.5">
              {quotedRefs.map((q, qi) => expandedQuotes[`${activeTarget}:${qi}`] ? (
                <div key={`qrf-${qi}`} data-testid={`echo-quoted-ref-full-${qi}`} className={`rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words ${isAcademic ? 'bg-white/[0.07] text-parchment/90 border border-white/10' : 'bg-[#f7f2ea] text-[#4a3b2e] border border-black/10'}`}>{q}</div>
              ) : null)}
            </div>
          )}

          <div className="max-w-[860px] mx-auto rounded-2xl p-3 transition-colors relative" style={isAcademic ? { backgroundColor: 'rgba(24,18,13,0.80)', backdropFilter: 'blur(20px)', border: '1px solid rgba(245,226,199,0.09)', boxShadow: '0 16px 40px rgba(0,0,0,0.24)' } : { backgroundColor: '#fffdf9', border: '1px solid rgba(74,52,32,0.12)', boxShadow: '0 12px 28px rgba(64,45,25,0.09)' }}>
            <textarea
              ref={textareaRef}
              data-testid="echo-team-composer-input" value={draft} onChange={e => {
                const val = e.target.value
                useEchoTeamStore.getState().setDraft(activeTarget, val)
                if (isRoom && !(e.nativeEvent as InputEvent).isComposing) {
                  const caret = e.target.selectionStart ?? val.length
                  const match = val.slice(0, caret).match(/(?:^|[\s\p{Script=Han}，。、：；（）「」『』])@([^\s@]{0,20})$/u)
                  if (match) {
                    const q = match[1]
                    setMentionQuery({ start: caret - q.length - 1, query: q })
                    setMentionMenuOpen(true)
                    setMaterialMenuOpen(false)
                    setMentionMenuIndex(0)
                  } else {
                    setMentionQuery(null)
                    if (mentionMenuOpen) setMentionMenuOpen(false)
                  }
                }
              }}
              onSelect={e => {
                if (!mentionQuery) return
                const sel = e.currentTarget.selectionStart
                if (sel < mentionQuery.start || sel > mentionQuery.start + mentionQuery.query.length + 1) {
                  setMentionQuery(null)
                  setMentionMenuOpen(false)
                }
              }}
              onKeyDown={e => {
                if (handleMenuKeyDown(e, 'mention', { returnFocus: false }) || handleMenuKeyDown(e, 'material', { returnFocus: false })) return
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void doSend() }
              }}
              rows={3} placeholder={isRoom ? '在群里说话，输入 @名字 直接点名成员…' : `给 ${currentAgent?.name || '成员'} 发私聊…（Enter 发送，Shift+Enter 换行）`}
              style={{ fontSize: 'calc(14px * var(--echo-font-scale, 1))' }}
              className={`w-full bg-transparent border-none outline-none resize-none rounded-lg focus-visible:ring-0 leading-relaxed ${isAcademic ? 'text-[#f3e7d3] placeholder:text-parchment/70' : 'text-[#262421] placeholder:text-[#6f6a62]'}`}
            />
            <div className="flex items-center justify-between mt-1.5 relative">
              <div className="flex items-center gap-1.5 relative">
                <div className="relative" onKeyDown={e => { handleMenuKeyDown(e, 'material', { openFromClosed: true }) }}>
                  <button ref={materialTriggerRef} type="button" data-testid="echo-team-mount-material-btn" aria-label="挂载已有录音转写" title="挂载已有录音转写" aria-haspopup="menu" aria-expanded={materialMenuOpen} onClick={() => { setMaterialMenuOpen(v => !v); setMentionMenuOpen(false); setMentionQuery(null); setMaterialMenuIndex(0) }} className={`w-7 h-7 rounded-full flex items-center justify-center border-none cursor-pointer ${isAcademic ? 'bg-transparent text-parchment/80 hover:bg-white/10' : 'bg-transparent text-[#6f6256] hover:bg-black/5'}`}>
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>
                  </button>
                  {materialMenuOpen && (
                    <div
                      data-echo-composer-popover="1"
                      data-testid="echo-team-material-menu"
                      role="menu"
                      aria-label="素材与添加材料"
                      className={`absolute bottom-10 left-0 w-72 rounded-xl shadow-xl p-2 z-30 max-h-64 overflow-y-auto ${isAcademic ? 'bg-[#251d16] text-parchment' : 'bg-white text-[#262421]'}`}
                    >
                      {readyMaterials.length === 0 && <div className={`text-xs p-2 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>还没有已转写完成的录音素材</div>}
                      {readyMaterials.map((m, idx) => {
                        const active = materialMenuIndex === idx
                        const durationText = fmtDurText(m.durationSec)
                        return (
                          <button
                            key={m.id}
                            id={`echo-material-opt-${idx}`}
                            type="button"
                            role="menuitem"
                            tabIndex={-1}
                            data-testid={`echo-team-material-mount-${m.id}`}
                            data-highlighted={active ? 'true' : undefined}
                            onMouseEnter={() => setMaterialMenuIndex(idx)}
                            onClick={() => mountMaterialById(m.id)}
                            className={`w-full flex items-center gap-2 text-left px-2.5 py-1.5 rounded-lg text-xs border-none cursor-pointer ${active ? (isAcademic ? 'bg-white/[0.14] text-parchment' : 'bg-[#f7efe7] text-[#262421]') : `bg-transparent ${isAcademic ? 'text-parchment hover:bg-white/10' : 'text-[#262421] hover:bg-[#f7f4ee]'}`}`}
                          >
                            {WAVE_ICON}<span className="truncate">挂载转写：{m.title}</span>
                            {durationText && <span className={`ml-auto shrink-0 text-[11px] ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>{durationText}</span>}
                          </button>
                        )
                      })}
                      <div className={`px-2.5 pt-2 pb-1 mt-1 border-t text-[11px] font-medium ${isAcademic ? 'border-white/10 text-parchment/60' : 'border-black/10 text-[#6f6a62]'}`}>添加新材料</div>
                      {materialActions.map((action, actionIdx) => {
                        const idx = readyMaterials.length + actionIdx
                        const active = materialMenuIndex === idx
                        return (
                          <button
                            key={action.key}
                            id={`echo-material-opt-${idx}`}
                            role="menuitem"
                            type="button"
                            tabIndex={-1}
                            data-testid={`echo-material-action-${action.key}`}
                            data-highlighted={active ? 'true' : undefined}
                            onMouseEnter={() => setMaterialMenuIndex(idx)}
                            onClick={action.run}
                            className={`w-full flex items-center gap-2 text-left px-2.5 py-1.5 rounded-lg text-xs border-none cursor-pointer ${active ? (isAcademic ? 'bg-white/[0.14] text-parchment' : 'bg-[#f7efe7] text-[#262421]') : `bg-transparent ${isAcademic ? 'text-parchment hover:bg-white/10' : 'text-[#262421] hover:bg-[#f7f4ee]'}`}`}
                          >
                            {action.key === 'upload' ? FILE_ICON : WAVE_ICON}
                            <span>{action.label}</span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
                {isRoom && (
                  <div className="relative" onKeyDown={e => { handleMenuKeyDown(e, 'mention', { openFromClosed: true }) }}>
                    <button ref={mentionTriggerRef} type="button" data-testid="echo-team-mention-btn" aria-label="@ 成员" title="点名成员" aria-haspopup="menu" aria-expanded={mentionMenuOpen} onClick={() => { setMentionMenuOpen(v => !v); setMentionQuery(null); setMaterialMenuOpen(false); setMentionMenuIndex(0) }} className={`w-7 h-7 rounded-full flex items-center justify-center border-none cursor-pointer text-sm font-semibold ${isAcademic ? 'bg-transparent text-[#f2a487] hover:bg-white/10' : 'bg-transparent text-[#b44e2d] hover:bg-black/5'}`}>@</button>
                    {mentionMenuOpen && (
                      <div
                        data-echo-composer-popover="1"
                        data-testid="echo-team-mention-menu"
                        role="menu"
                        aria-label="点名成员"
                        className={`absolute bottom-10 left-0 w-72 rounded-xl shadow-xl p-2 z-30 space-y-0.5 ${isAcademic ? 'bg-[#251d16] text-parchment' : 'bg-white text-[#262421]'}`}
                      >
                        {mentionMenuAgents.map((a, idx) => {
                          const active = mentionMenuIndex === idx
                          return (
                            <button
                              key={a.id}
                              id={`echo-mention-opt-${a.id}`}
                              role="menuitem"
                              type="button"
                              tabIndex={-1}
                              data-testid={`echo-team-mention-pick-${a.id}`}
                              data-highlighted={active ? 'true' : undefined}
                              onMouseEnter={() => setMentionMenuIndex(idx)}
                              onClick={() => pickMentionMember(a.id)}
                              className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs border-none cursor-pointer text-left ${active ? (isAcademic ? 'bg-white/[0.14] text-parchment' : 'bg-[#f7efe7] text-[#262421]') : `bg-transparent ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`}`}
                            >
                              <span className="shrink-0 whitespace-nowrap font-medium">@{a.name}</span><span className={`truncate ml-auto min-w-0 text-[11px] ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>{a.specialty}</span>
                            </button>
                          )
                        })}
                        {mentionMenuAgents.length === 0 && (
                          <div className={`px-2.5 py-2 text-xs ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>无匹配成员</div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
              {running ? (
                <button type="button" data-testid="echo-team-stop" aria-label="停止本轮" onClick={() => void useEchoTeamStore.getState().stop()} className="w-8 h-8 rounded-full border-none cursor-pointer bg-[#b04a3a] text-white flex items-center justify-center text-xs">■</button>
              ) : (
                <button type="button" data-testid="echo-team-send" aria-label="发送" title="发送" disabled={!hasSendableContent} onClick={() => void doSend()} className={`w-8 h-8 rounded-full border-none flex items-center justify-center text-sm cursor-pointer disabled:opacity-40 ${hasSendableContent ? 'bg-[#a84627] text-white' : isAcademic ? 'bg-white/10 text-parchment/60' : 'bg-black/10 text-[#6f6256]'}`}>↑</button>
              )}
            </div>
          </div>
        </div>
      </div>

      {sidePanelOpen && <div className="pl-2 pr-2 pb-2 shrink-0 flex min-h-0"><EchoSidePanel /></div>}
    </div>
  )

  function openSpecialRuntime() {
    const st = useEchoStore.getState()
    st.setConfigSubTab('team')
    st.setTab('config')
  }
}

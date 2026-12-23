import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useEchoStore } from '@/store/echo'
import type { EchoSession, EchoTurn, TraceBlock } from '@shared/echo'
import { formatTokenCount } from '@/lib/echo-context'
import { TraceGroupView } from './TraceGroupView'
import { EchoComposer } from './EchoComposer'
import { EchoOrganizePicker, prefillEchoIdea } from './EchoOrganizePicker'
import { Quote } from '@/components/Quote'
import { PaintingPlate } from '@/components/briefing/PaintingPlate'
import { EchoAvatar, ECHO_AVATARS, getEchoAvatar } from './EchoAvatar'
import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'
import { WRITING_UI_STYLES } from '@/lib/briefing-font-size'

type EchoPrefsPatch = { echoAvatarId?: string; echoAssistantName?: string | null }

function patchEchoPrefs(p: EchoPrefsPatch) {
  try {
    if (typeof ipc.patchState === 'function') void ipc.patchState(p as Parameters<typeof ipc.patchState>[0]).catch(() => {})
  } catch { /* 测试或未就绪环境下静默降级 */ }
}

function RunningIndicator({ startedAt, label = '正在工作中' }: { startedAt: number; label?: string }) {
  const [sec, setSec] = useState(() => Math.max(0, Math.floor((Date.now() - startedAt) / 1000)))
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  useEffect(() => {
    const id = window.setInterval(() => setSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000))), 1000)
    return () => window.clearInterval(id)
  }, [startedAt])
  return <div data-testid="echo-running-indicator" className={`text-xs flex items-center gap-2 my-2 ${isAcademic ? 'text-parchment/70' : 'text-[#8b857c]'}`}><span className="w-1.5 h-1.5 rounded-full bg-[#c96445] animate-pulse" />{label} · {sec}s</div>
}

function formatWorkedDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 1) return '<1s'
  if (s < 60) return `${s}s`
  return `${Math.floor(s / 60)}m ${s % 60}s`
}

function ClarifyCard({ b, disabled }: { b: Extract<TraceBlock, { kind: 'clarify' }>; disabled: boolean }) {
  const answerClarify = useEchoStore(s => s.answerClarify)
  const [free, setFree] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')

  const submit = async (answer: string) => {
    const clean = answer.trim()
    if (!clean || submitting || disabled || b.answered !== undefined) return
    setSubmitting(true)
    setSubmitError('')
    const ok = await answerClarify(b.callId, clean)
    setSubmitting(false)
    if (ok) setFree('')
    else setSubmitError('回答未能送达：该问题可能已取消或超时。请重试，或停止本轮后重新提问。')
  }

  return (
    <div data-testid="echo-clarify-card" className="my-3 rounded-xl bg-white/90 border border-black/10 p-4 shadow-sm max-w-[560px]">
      <div className="text-sm font-semibold text-[#262421] mb-3">{b.question}</div>
      {b.answered !== undefined ? (
        <div data-testid="echo-clarify-answered" className="text-xs text-[#6d9c7e]">已收到你的回答：{b.answered}</div>
      ) : b.canceled || disabled ? (
        <div data-testid="echo-clarify-canceled" className="text-xs text-[#a49e94]">该问题已随本轮结束而取消，可直接继续发消息。</div>
      ) : (
        <>
          {b.options.length > 0 && (
            <div className="space-y-2 mb-3">
              {b.options.map((o, i) => (
                <button
                  key={i}
                  type="button"
                  data-testid={`echo-clarify-option-${i}`}
                  disabled={submitting}
                  onClick={() => void submit(o.label)}
                  className="w-full text-left rounded-lg bg-[#f6f4ef] hover:bg-[#ece8e0] px-3 py-2 border-none cursor-pointer disabled:opacity-50 transition-colors"
                >
                  <div className="text-[13px] text-[#262421] font-medium">{o.label}</div>
                  {o.description && <div className="text-xs text-[#8b857c] mt-0.5">{o.description}</div>}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2">
            <input
              data-testid="echo-clarify-input"
              value={free}
              disabled={submitting}
              onChange={e => setFree(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  e.preventDefault()
                  void submit(free)
                }
              }}
              placeholder="或直接输入你的回答…"
              className="flex-1 text-xs border border-black/10 rounded-lg px-3 py-2 bg-white outline-none"
            />
            <button
              type="button"
              data-testid="echo-clarify-submit"
              disabled={submitting || !free.trim()}
              onClick={() => void submit(free)}
              className="text-xs px-3 py-2 rounded-lg bg-[#262421] text-white border-none cursor-pointer disabled:opacity-40"
            >{submitting ? '提交中…' : '回复'}</button>
          </div>
          {submitError && <div data-testid="echo-clarify-error" className="text-xs text-[#b04a3a] mt-2">{submitError}</div>}
        </>
      )}
    </div>
  )
}

function mergeAdjacentToolGroups(blocks: TraceBlock[]): TraceBlock[] {
  const merged: TraceBlock[] = []
  for (const b of blocks) {
    const prev = merged[merged.length - 1]
    if (b.kind === 'tool_group' && prev && prev.kind === 'tool_group') {
      merged[merged.length - 1] = { kind: 'tool_group', id: prev.id, items: [...prev.items, ...b.items] }
    } else merged.push(b)
  }
  return merged
}

export function splitTurnBlocks(turn: EchoTurn): { trace: TraceBlock[]; clarifies: TraceBlock[]; conclusion: TraceBlock[] } {
  const merged = mergeAdjacentToolGroups(turn.blocks)
  let lastProcessIdx = -1
  for (let i = 0; i < merged.length; i++) {
    const kind = merged[i].kind
    if (kind === 'tool_group' || kind === 'reasoning') lastProcessIdx = i
  }
  if (lastProcessIdx < 0) {
    return { trace: [], clarifies: merged.filter(b => b.kind === 'clarify'), conclusion: merged.filter(b => b.kind !== 'clarify') }
  }
  return {
    trace: merged.slice(0, lastProcessIdx + 1).filter(b => b.kind !== 'clarify'),
    clarifies: merged.filter(b => b.kind === 'clarify'),
    conclusion: merged.slice(lastProcessIdx + 1).filter(b => b.kind !== 'clarify'),
  }
}

function BlocksView({ blocks, prefix, disabledClarify = false }: { blocks: TraceBlock[]; prefix: string; disabledClarify?: boolean }) {
  return (
    <>
      {blocks.map((b, i) => {
        if (b.kind === 'tool_group') return <TraceGroupView key={`g-${b.id}-${i}`} group={b} />
        if (b.kind === 'clarify') return <ClarifyCard key={b.id} b={b} disabled={disabledClarify} />
        if (b.kind === 'reasoning') {
          return (
            <details key={`${prefix}-r-${i}`} className="my-2 text-xs opacity-80 border-l-2 border-current/20 pl-3">
              <summary className="cursor-pointer">思考过程</summary>
              <div className="whitespace-pre-wrap mt-1 leading-relaxed">{b.text}</div>
            </details>
          )
        }
        if (!b.text.trim()) return null
        return <div key={`${prefix}-t-${i}`} className="my-2 [&_p]:mb-2.5 [&_ul]:list-disc [&_ul]:pl-5 [&_strong]:font-semibold"><Markdown remarkPlugins={[remarkGfm]}>{b.text}</Markdown></div>
      })}
    </>
  )
}

function TurnView({ turn, materialId }: { turn: EchoSession['turns'][number]; materialId?: string }) {
  const openTranscriptSource = useEchoStore(s => s.openTranscriptSource)
  const writingUIFontSize = useStore(s => s.writingUIFontSize)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const bodyFontSize = WRITING_UI_STYLES[writingUIFontSize]
  const [manualExpanded, setManualExpanded] = useState<boolean | null>(null)
  const [copied, setCopied] = useState(false)

  const { trace, clarifies, conclusion } = splitTurnBlocks(turn)
  const hasProcess = trace.some(b => b.kind === 'tool_group' || b.kind === 'reasoning')
  const hasConclusionText = conclusion.some(b => b.kind === 'assistant_text' && b.text.trim().length > 0)
  const liveExpanded = turn.status === 'running' && !hasConclusionText
  const traceExpanded = manualExpanded ?? liveExpanded
  const waitingClarify = turn.status === 'running' && clarifies.some(b => b.kind === 'clarify' && b.answered === undefined && !b.canceled)
  const durationMs = turn.durationMs ?? (Date.now() - turn.startedAt)
  const allAnswerText = turn.blocks.filter(b => b.kind === 'assistant_text').map(b => b.text).join('\n\n').trim()

  const copyAnswer = async () => {
    try {
      await navigator.clipboard.writeText(hasConclusionText ? conclusion.filter(b => b.kind === 'assistant_text').map(b => b.text).join('\n\n') : allAnswerText)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch { /* 剪贴板不可用时忽略 */ }
  }

  return (
    <div className="mb-8" data-testid={`echo-turn-${turn.id}`}>
      {turn.userMessage && (
        <div data-testid={`echo-user-message-${turn.id}`} className={`ml-auto w-fit max-w-[78%] rounded-[20px] px-4 py-2.5 text-[14px] leading-relaxed mb-4 whitespace-pre-wrap ${isAcademic ? 'bg-white/15 text-parchment' : 'bg-[#edeae3] text-[#262421]'}`}>{turn.userMessage}</div>
      )}
      <div data-testid="echo-assistant-body" className={`leading-[1.8] space-y-1 ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`} style={{ fontSize: bodyFontSize }}>
        {hasProcess && trace.length > 0 && (
          <div className="my-1" data-testid={`echo-worked-wrap-${turn.id}`}>
            <button
              type="button"
              data-testid={`echo-worked-summary-${turn.id}`}
              aria-expanded={traceExpanded}
              onClick={() => setManualExpanded(!traceExpanded)}
              className={`flex items-center gap-2 text-xs bg-transparent border-none cursor-pointer py-1 px-0 ${isAcademic ? 'text-parchment/65 hover:text-parchment' : 'text-[#8b857c] hover:text-[#4b4741]'}`}
            >
              <span>{traceExpanded && turn.status === 'running' ? `工作过程（进行中 · ${formatWorkedDuration(durationMs)}）` : `已工作 ${formatWorkedDuration(durationMs)}`}</span>
              <span className={isAcademic ? 'text-parchment/40' : 'text-[#b8b2a8]'}>{traceExpanded ? '⌄' : '›'}</span>
            </button>
            {traceExpanded && (
              <div data-testid={`echo-worked-detail-${turn.id}`} className="mt-1">
                <BlocksView blocks={trace} prefix={`${turn.id}-trace`} />
              </div>
            )}
          </div>
        )}
        {clarifies.map(b => b.kind === 'clarify' ? <ClarifyCard key={b.id} b={b} disabled={turn.status !== 'running'} /> : null)}
        <BlocksView blocks={conclusion} prefix={`${turn.id}-final`} />
        {turn.status === 'running' && <RunningIndicator startedAt={turn.startedAt} label={waitingClarify ? '等待你的回答' : '正在工作中'} />}
        {turn.status === 'error' && <div data-testid={`echo-turn-error-${turn.id}`} className="text-xs text-[#e07a5f] my-1">本轮出错：{turn.errorMessage || '执行失败'}</div>}
        {turn.status === 'stopped' && <div data-testid={`echo-turn-stopped-${turn.id}`} className={`text-xs ${isAcademic ? 'text-parchment/55' : 'text-[#a49e94]'}`}>已停止本轮回答</div>}
        {turn.status !== 'running' && allAnswerText && (
          <div className={`pt-1 flex items-center gap-4 text-xs ${isAcademic ? 'text-parchment/50' : 'text-[#a49e94]'}`}>
            <button type="button" data-testid={`echo-copy-turn-${turn.id}`} onClick={() => void copyAnswer()} className={`bg-transparent border-none text-xs cursor-pointer p-0 ${isAcademic ? 'text-parchment/50 hover:text-parchment' : 'text-[#a49e94] hover:text-[#5f5952]'}`}>{copied ? '已复制' : '复制'}</button>
            {materialId && <span data-testid={`echo-source-open-${turn.id}`} className="underline decoration-current/20 underline-offset-4 cursor-pointer" onClick={() => void openTranscriptSource(materialId)}>录音原文出处</span>}
          </div>
        )}
      </div>
    </div>
  )
}

export function EchoChatPanel() {
  const session = useEchoStore(s => s.session)
  const error = useEchoStore(s => s.error)
  const dismissError = useEchoStore(s => s.dismissError)
  const compactingIds = useEchoStore(s => s.compactingSessionIds)
  const streaming = useEchoStore(s => s.streaming)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const bottomRef = useRef<HTMLDivElement>(null)
  const [organizeOpen, setOrganizeOpen] = useState(false)
  const nearBottomRef = useRef(true)
  const forceBottomRef = useRef(false)
  const prevTurnCountRef = useRef(0)
  const [showBackBottom, setShowBackBottom] = useState(false)

  const [avatarId, setAvatarId] = useState('yier')
  const [customName, setCustomName] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  const nameEditingRef = useRef(false)

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        if (typeof ipc.getState !== 'function') return
        const st = (await ipc.getState()) as unknown as Record<string, unknown>
        if (!alive) return
        if (typeof st.echoAvatarId === 'string') setAvatarId(getEchoAvatar(st.echoAvatarId).id)
        if (typeof st.echoAssistantName === 'string' && st.echoAssistantName.trim()) setCustomName(st.echoAssistantName.trim())
      } catch { /* 读取偏好失败时使用默认形象 */ }
    })()
    return () => { alive = false }
  }, [])

  useEffect(() => {
    if (!pickerOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPickerOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pickerOpen])

  const lastTurn = session?.turns[session.turns.length - 1]
  const streamSig = `${session?.id ?? ''}:${session?.turns.length ?? 0}:${lastTurn?.id ?? ''}:${lastTurn?.status ?? ''}:${(lastTurn?.blocks ?? []).reduce((n, b) => n + ('text' in b ? b.text.length : b.kind === 'tool_group' ? b.items.length : 0), 0)}`

  const scrollToBottom = () => {
    if (typeof bottomRef.current?.scrollIntoView === 'function') bottomRef.current.scrollIntoView({ block: 'end' })
    nearBottomRef.current = true
    setShowBackBottom(false)
  }

  useEffect(() => {
    const count = session?.turns.length ?? 0
    const prevCount = prevTurnCountRef.current
    prevTurnCountRef.current = count
    if (count > prevCount) forceBottomRef.current = true
  }, [session?.turns.length])

  useEffect(() => {
    if ((session?.turns.length ?? 0) === 0) return
    if (forceBottomRef.current || nearBottomRef.current) {
      scrollToBottom()
      forceBottomRef.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streamSig])

  const isEmpty = !session || session.turns.length === 0
  const matId = session?.materialIds?.[0] ?? session?.recordingId
  const compacting = session ? compactingIds.includes(session.id) : false
  const isRunning = Boolean(streaming || session?.turns.some(t => t.status === 'running'))
  const waitingClarify = Boolean(session?.turns.some(t => t.status === 'running' && t.blocks.some(b => b.kind === 'clarify' && b.answered === undefined && !b.canceled)))
  const headerStatus = compacting ? '正在压缩上下文' : waitingClarify ? '运行中 · 等你确认' : '运行中'
  const avatar = getEchoAvatar(avatarId)
  const displayName = customName ?? avatar.defaultName

  const startEditName = () => {
    nameEditingRef.current = true
    setNameDraft(displayName)
    setEditingName(true)
  }
  const commitName = (save: boolean) => {
    if (!nameEditingRef.current) return
    nameEditingRef.current = false
    setEditingName(false)
    if (!save) return
    const next = nameDraft.trim().slice(0, 16) || null
    setCustomName(next)
    patchEchoPrefs({ echoAssistantName: next })
  }

  const compactions = session?.compactions ?? []
  const divider = (c: EchoSession['compactions'] extends (infer T)[] | undefined ? T : never) => (
    <div key={c.id} data-testid="echo-compaction-divider" className={`my-5 flex items-center gap-3 text-[11px] ${isAcademic ? 'text-parchment/50' : 'text-[#a49e94]'}`}>
      <span className={`flex-1 h-px ${isAcademic ? 'bg-white/10' : 'bg-black/5'}`} />
      <span>上下文已压缩 · {formatTokenCount(c.beforeTokens)} → {formatTokenCount(c.afterTokens)} tokens</span>
      <span className={`flex-1 h-px ${isAcademic ? 'bg-white/10' : 'bg-black/5'}`} />
    </div>
  )

  return (
    <div className="flex-1 min-h-0 flex flex-col" data-testid="echo-chat-panel">
      <div className="text-center pt-2 pb-2 shrink-0 relative z-30">
        <div className={isEmpty ? '' : 'flex items-center justify-center gap-2'}>
          <div className="relative inline-block">
            <button
              type="button"
              data-testid="echo-avatar-btn"
              title="点击更换小玩偶头像"
              onClick={() => setPickerOpen(v => !v)}
              className={`mx-auto block rounded-full border-none bg-transparent p-0 cursor-pointer shadow-[0_4px_14px_rgba(0,0,0,0.14)] hover:scale-[1.04] transition-transform ${isEmpty ? '' : 'w-7 h-7 overflow-hidden'}`}
            >
              <EchoAvatar id={avatar.id} size={isEmpty ? 56 : 28} />
            </button>
          </div>
          <div className={`${isEmpty ? 'mt-1 min-h-[20px]' : ''} flex items-center justify-center`}>
            {editingName ? (
              <input
                data-testid="echo-name-input"
                autoFocus
                value={nameDraft}
                maxLength={16}
                onChange={e => setNameDraft(e.target.value)}
                onBlur={() => commitName(true)}
                onKeyDown={e => {
                  if (e.key === 'Enter') commitName(true)
                  else if (e.key === 'Escape') commitName(false)
                }}
                className="text-[13px] font-semibold text-center w-28 px-2 py-0.5 rounded-md border border-[#c96445]/50 bg-white text-[#262421] outline-none"
              />
            ) : (
              <button
                type="button"
                data-testid="echo-name-btn"
                title="点击修改名字（默认名字与头像绑定）"
                onClick={startEditName}
                className={`text-[13px] font-semibold bg-transparent border-none cursor-pointer px-2 py-0.5 rounded-md ${isAcademic ? 'text-parchment hover:bg-white/10' : 'text-[#262421] hover:bg-black/5'}`}
              >{displayName}</button>
            )}
          </div>
          {(isRunning || compacting) && (
            <div data-testid="echo-assistant-status" className={`${isEmpty ? 'mt-0.5 justify-center' : ''} text-[11px] flex items-center gap-1.5 ${isAcademic ? 'text-parchment/65' : 'text-[#a49e94]'}`}>
              <span className="w-1.5 h-1.5 rounded-full bg-[#c96445] animate-pulse" />{headerStatus}
            </div>
          )}
        </div>

        {pickerOpen && (
          <>
            <div className="fixed inset-0 z-20 cursor-default" onClick={() => setPickerOpen(false)} />
            <div data-testid="echo-avatar-picker" className="absolute left-1/2 -translate-x-1/2 top-full mt-1 w-[264px] rounded-2xl bg-white shadow-xl border border-black/10 p-3 z-30 text-left">
              <div className="text-[11px] text-[#8b857c] px-1 pb-2">选一个小玩偶（默认名字随头像切换）</div>
              <div className="grid grid-cols-3 gap-2">
                {ECHO_AVATARS.map(a => (
                  <button
                    key={a.id}
                    type="button"
                    data-testid={`echo-avatar-option-${a.id}`}
                    onClick={() => {
                      setAvatarId(a.id)
                      setPickerOpen(false)
                      patchEchoPrefs({ echoAvatarId: a.id })
                    }}
                    className={`flex flex-col items-center gap-1 py-2 rounded-xl border cursor-pointer transition-colors ${a.id === avatar.id ? 'border-[#c96445] bg-[#c96445]/10' : 'border-transparent bg-[#f7f5f0] hover:bg-[#efeae2]'}`}
                  >
                    <EchoAvatar id={a.id} size={42} />
                    <span className="text-xs text-[#3a342e] font-medium">{a.defaultName}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="relative flex-1 min-h-0 flex flex-col">
        <div
          data-testid="echo-transcript-scroll"
          onScroll={e => {
            const el = e.currentTarget
            const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80
            nearBottomRef.current = near
            setShowBackBottom(!near)
          }}
          className="flex-1 min-h-0 overflow-y-auto px-4"
        >
          <div className="max-w-[640px] mx-auto pt-4">
            {error && (
              <div className="text-xs text-[#b04a3a] bg-white/90 rounded-lg px-3 py-2 mb-3 flex items-start justify-between gap-3">
                <span>{error}</span>
                <button type="button" aria-label="关闭错误提示" onClick={dismissError} className="bg-transparent border-none text-[#b04a3a] cursor-pointer p-0">×</button>
              </div>
            )}
            {isEmpty ? (
              <div data-testid="echo-empty-state">
                <div data-testid="echo-quote-slot" className="mb-6" style={{ '--briefing-quote-size': '15px' } as React.CSSProperties}>
                  <Quote surface="briefing" />
                </div>
                <div className={`text-center text-[16px] mb-6 ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`}>把一段录音丢进来，或者直接问我点什么。</div>
                <div className={`divide-y border-t border-b mb-8 ${isAcademic ? 'divide-parchment/10 border-parchment/15' : 'divide-black/5 border-black/5'}`}>
                  {[
                    { icon: '▤', title: '整理一段今天的录音', desc: '帮你分清结论、负责人待办、待确认和灵感，附原话引用' },
                    { icon: '⌕', title: '找找我提过的某本书或观点', desc: '跨录音原话和你的夜航简报学习笔记一起找' },
                    { icon: '✎', title: '把这周聊过的事串成一页回顾', desc: '汇总本周的片段，写成一份克制的周报草稿' },
                  ].map((it, i) => (
                    <button
                      key={it.title}
                      type="button"
                      data-testid={`echo-idea-${i}`}
                      onClick={() => { if (i === 0) setOrganizeOpen(true); else prefillEchoIdea(i) }}
                      className={`w-full flex items-start gap-3 text-left py-3.5 bg-transparent border-none cursor-pointer px-2 rounded-lg ${isAcademic ? 'hover:bg-white/5' : 'hover:bg-white/40'}`}
                    >
                      <span className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs shrink-0 mt-0.5 ${isAcademic ? 'bg-white/10 text-parchment/75' : 'bg-[#f0ede7] text-[#8b857c]'}`}>{it.icon}</span>
                      <div>
                        <div className={`text-[14px] font-semibold ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`}>{it.title}</div>
                        <div className={`text-xs mt-0.5 ${isAcademic ? 'text-parchment/70' : 'text-[#8b857c]'}`}>{it.desc}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {session.turns.map((t, i) => (
                  <div key={t.id}>
                    <TurnView turn={t} materialId={matId} />
                    {compactions.filter(c => c.afterTurnIndex === i).map(c => divider(c))}
                  </div>
                ))}
                {compactions.filter(c => c.afterTurnIndex >= session.turns.length).map(c => divider(c))}
              </>
            )}
            {isAcademic && <PaintingPlate className="max-w-[560px] mb-6" />}
            <div ref={bottomRef} />
          </div>
        </div>
        {showBackBottom && (
          <button
            type="button"
            data-testid="echo-back-to-bottom"
            onClick={scrollToBottom}
            className="absolute bottom-3 right-6 rounded-full bg-white/95 border border-black/10 shadow px-3 py-1 text-xs text-[#5f5952] cursor-pointer"
          >↓ 回到底部</button>
        )}
      </div>
      <div className="px-6">
        <EchoComposer />
      </div>
      <EchoOrganizePicker open={organizeOpen} onClose={() => setOrganizeOpen(false)} />
    </div>
  )
}

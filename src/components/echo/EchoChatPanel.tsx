import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useEchoStore } from '@/store/echo'
import type { EchoSession, EchoTurn, TraceBlock } from '@shared/echo'
import { formatTokenCount } from '@/lib/echo-context'
import { TraceGroupView } from './TraceGroupView'
import { EchoComposer } from './EchoComposer'
import { Quote } from '@/components/Quote'
import { useStore } from '@/store'
import { WRITING_UI_STYLES } from '@/lib/briefing-font-size'

function RunningIndicator({ startedAt, label = '正在工作中' }: { startedAt: number; label?: string }) {
  const [sec, setSec] = useState(() => Math.max(0, Math.floor((Date.now() - startedAt) / 1000)))
  useEffect(() => {
    const id = window.setInterval(() => setSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000))), 1000)
    return () => window.clearInterval(id)
  }, [startedAt])
  return <div data-testid="echo-running-indicator" className="text-xs text-[#8b857c] flex items-center gap-2 my-2"><span className="w-1.5 h-1.5 rounded-full bg-[#c96445] animate-pulse" />{label} · {sec}s</div>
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

function BlocksView({ blocks, prefix }: { blocks: TraceBlock[]; prefix: string }) {
  return (
    <>
      {blocks.map((b, i) => {
        if (b.kind === 'tool_group') return <TraceGroupView key={`g-${b.id}-${i}`} group={b} />
        if (b.kind === 'clarify') return <ClarifyCard key={b.id} b={b} disabled={false} />
        if (b.kind === 'reasoning') {
          return (
            <details key={`${prefix}-r-${i}`} className="my-2 text-xs text-[#8b857c] border-l-2 border-black/10 pl-3">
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
        <div data-testid={`echo-user-message-${turn.id}`} className="ml-auto w-fit max-w-[78%] bg-[#edeae3] rounded-[20px] px-4 py-2.5 text-[14px] leading-relaxed text-[#262421] mb-4 whitespace-pre-wrap">{turn.userMessage}</div>
      )}
      <div data-testid="echo-assistant-body" className="leading-[1.8] text-[#262421] space-y-1" style={{ fontSize: bodyFontSize }}>
        {hasProcess && trace.length > 0 && (
          <div className="my-1" data-testid={`echo-worked-wrap-${turn.id}`}>
            <button
              type="button"
              data-testid={`echo-worked-summary-${turn.id}`}
              aria-expanded={traceExpanded}
              onClick={() => setManualExpanded(!traceExpanded)}
              className="flex items-center gap-2 text-xs text-[#8b857c] hover:text-[#4b4741] bg-transparent border-none cursor-pointer py-1 px-0"
            >
              <span>{traceExpanded && turn.status === 'running' ? `工作过程（进行中 · ${formatWorkedDuration(durationMs)}）` : `已工作 ${formatWorkedDuration(durationMs)}`}</span>
              <span className="text-[#b8b2a8]">{traceExpanded ? '⌄' : '›'}</span>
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
        {turn.status === 'error' && <div data-testid={`echo-turn-error-${turn.id}`} className="text-xs text-[#b04a3a] my-1">本轮出错：{turn.errorMessage || '执行失败'}</div>}
        {turn.status === 'stopped' && <div className="text-xs text-[#a49e94]">已停止本轮回答</div>}
        {turn.status !== 'running' && allAnswerText && (
          <div className="pt-1 flex items-center gap-4 text-xs text-[#a49e94]">
            <button type="button" data-testid={`echo-copy-turn-${turn.id}`} onClick={() => void copyAnswer()} className="bg-transparent border-none text-xs text-[#a49e94] hover:text-[#5f5952] cursor-pointer p-0">{copied ? '已复制' : '复制'}</button>
            {materialId && <span className="underline decoration-black/15 underline-offset-4 cursor-pointer hover:text-[#5f5952]" onClick={() => void openTranscriptSource(materialId)}>录音原文出处</span>}
          </div>
        )}
      </div>
    </div>
  )
}

export function EchoChatPanel() {
  const session = useEchoStore(s => s.session)
  const sendMessage = useEchoStore(s => s.sendMessage)
  const pickAudio = useEchoStore(s => s.pickAudio)
  const error = useEchoStore(s => s.error)
  const dismissError = useEchoStore(s => s.dismissError)
  const compactingIds = useEchoStore(s => s.compactingSessionIds)
  const bottomRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const nearBottomRef = useRef(true)
  const forceBottomRef = useRef(false)
  const prevTurnCountRef = useRef(0)
  const [showBackBottom, setShowBackBottom] = useState(false)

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
    if (forceBottomRef.current || nearBottomRef.current) {
      scrollToBottom()
      forceBottomRef.current = false
    }
    // 仅在会话切换或流式内容增长时判断是否贴底跟随
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streamSig])

  const isEmpty = !session || session.turns.length === 0
  const matId = session?.materialIds?.[0] ?? session?.recordingId
  const compacting = session ? compactingIds.includes(session.id) : false
  const liveStatus = (() => {
    if (compacting) return '正在压缩上下文…'
    if (!session) return '随时在'
    for (const t of [...session.turns].reverse()) {
      for (const b of t.blocks) {
        if (b.kind === 'clarify' && t.status === 'running' && b.answered === undefined && !b.canceled) return '等你确认后继续'
        if (b.kind === 'tool_group') {
          const r = b.items.find(i => i.phase === 'running')
          if (r) return `正在${r.label}…`
        }
      }
    }
    return session.turns.some(t => t.status === 'running') ? '正在想…' : '随时在'
  })()

  const compactions = session?.compactions ?? []
  const renderedCompactionIds = new Set<string>()
  const renderDividersAfter = (idx: number) => compactions.filter(c => c.afterTurnIndex === idx).map(c => {
    renderedCompactionIds.add(c.id)
    return (
      <div key={c.id} data-testid="echo-compaction-divider" className="my-5 flex items-center gap-3 text-[11px] text-[#a49e94]">
        <span className="flex-1 h-px bg-black/5" />
        <span>上下文已压缩 · {formatTokenCount(c.beforeTokens)} → {formatTokenCount(c.afterTokens)} tokens</span>
        <span className="flex-1 h-px bg-black/5" />
      </div>
    )
  })

  return (
    <div className="flex-1 min-h-0 flex flex-col" data-testid="echo-chat-panel">
      <div className="text-center pt-1 pb-1 shrink-0">
        <div className="mx-auto w-11 h-11 rounded-full bg-white/80 shadow-[0_2px_8px_rgba(0,0,0,0.06)] flex items-center justify-center mb-1">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#f6d4bf] via-[#e8946d] to-[#c96445] flex items-center justify-center text-white text-xs font-bold">灯</div>
        </div>
        <div className="text-[13px] font-semibold text-[#262421]">Echo</div>
        <div data-testid="echo-live-status" className="text-[11px] text-[#a49e94]">{liveStatus}</div>
      </div>

      <div className="relative flex-1 min-h-0 flex flex-col">
        <div
          ref={scrollRef}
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
              <div className="text-xs text-[#b04a3a] bg-white/80 rounded-lg px-3 py-2 mb-3 flex items-start justify-between gap-3">
                <span>{error}</span>
                <button type="button" aria-label="关闭错误提示" onClick={dismissError} className="bg-transparent border-none text-[#b04a3a] cursor-pointer p-0">×</button>
              </div>
            )}
            {isEmpty ? (
              <div data-testid="echo-empty-state" className="pt-3">
                <div className="text-center text-[16px] text-[#262421] mb-6">把一段录音丢进来，或者直接问我点什么。</div>
                <div className="divide-y divide-black/5 border-t border-b border-black/5 mb-8">
                  {[
                    { icon: '▤', title: '整理一段今天的录音', desc: '帮你分清结论、负责人待办、待确认和灵感，附原话引用' },
                    { icon: '⌕', title: '找找我提过的某本书或观点', desc: '跨录音原话和你的夜航简报学习笔记一起找' },
                    { icon: '✎', title: '把这周聊过的事串成一页回顾', desc: '汇总本周的片段，写成一份克制的周报草稿' },
                  ].map((it, i) => (
                    <button
                      key={it.title}
                      type="button"
                      data-testid={`echo-idea-${i}`}
                      onClick={() => { if (i === 0) void pickAudio(); else void sendMessage(it.title) }}
                      className="w-full flex items-start gap-3 text-left py-3.5 bg-transparent border-none cursor-pointer hover:bg-white/40 px-2 rounded-lg"
                    >
                      <span className="w-7 h-7 rounded-lg bg-[#f0ede7] flex items-center justify-center text-[#8b857c] text-xs shrink-0 mt-0.5">{it.icon}</span>
                      <div>
                        <div className="text-[14px] font-semibold text-[#262421]">{it.title}</div>
                        <div className="text-xs text-[#8b857c] mt-0.5">{it.desc}</div>
                      </div>
                    </button>
                  ))}
                </div>
                <div style={{ '--briefing-quote-size': '15px' } as React.CSSProperties}>
                  <div className="echo-quote-scope"><Quote surface="briefing" /></div>
                </div>
              </div>
            ) : (
              <>
                {session.turns.map((t, i) => <div key={t.id}><TurnView turn={t} materialId={matId} />{renderDividersAfter(i)}</div>)}
                {compactions.filter(c => c.afterTurnIndex >= session.turns.length && !renderedCompactionIds.has(c.id)).map(c => (
                  <div key={c.id} data-testid="echo-compaction-divider" className="my-5 flex items-center gap-3 text-[11px] text-[#a49e94]">
                    <span className="flex-1 h-px bg-black/5" />
                    <span>上下文已压缩 · {formatTokenCount(c.beforeTokens)} → {formatTokenCount(c.afterTokens)} tokens</span>
                    <span className="flex-1 h-px bg-black/5" />
                  </div>
                ))}
              </>
            )}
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
    </div>
  )
}

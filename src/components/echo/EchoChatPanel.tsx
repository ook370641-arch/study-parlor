import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useEchoStore } from '@/store/echo'
import type { EchoSession, TraceBlock } from '@shared/echo'
import { TraceGroupView } from './TraceGroupView'
import { EchoComposer } from './EchoComposer'
import { EchoOrganizePicker, prefillEchoIdea } from './EchoOrganizePicker'
import { Quote } from '@/components/Quote'
import { useStore } from '@/store'
import { WRITING_UI_STYLES } from '@/lib/briefing-font-size'

function RunningIndicator({ startedAt }: { startedAt: number }) {
  const [sec, setSec] = useState(() => Math.max(0, Math.floor((Date.now() - startedAt) / 1000)))
  useEffect(() => {
    const id = window.setInterval(() => setSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000))), 1000)
    return () => window.clearInterval(id)
  }, [startedAt])
  return <div data-testid="echo-running-indicator" className="text-xs text-[#8b857c] flex items-center gap-2 my-2"><span className="w-1.5 h-1.5 rounded-full bg-[#c96445] animate-pulse" />正在工作中 · {sec}s</div>
}

function ClarifyCard({ b }: { b: Extract<TraceBlock, { kind: 'clarify' }> }) {
  const answerClarify = useEchoStore(s => s.answerClarify)
  const [free, setFree] = useState('')
  return (
    <div data-testid="echo-clarify-card" className="my-3 rounded-xl bg-white/90 border border-black/10 p-4 shadow-sm max-w-[560px]">
      <div className="text-sm font-semibold text-[#262421] mb-3">{b.question}</div>
      {b.answered === undefined ? (
        <>
          {b.options.length > 0 && (
            <div className="space-y-2 mb-3">
              {b.options.map((o, i) => (
                <button
                  key={i}
                  type="button"
                  data-testid={`echo-clarify-option-${i}`}
                  onClick={() => void answerClarify(b.callId, o.label)}
                  className="w-full text-left rounded-lg bg-[#f6f4ef] hover:bg-[#ece8e0] px-3 py-2 border-none cursor-pointer transition-colors"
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
              onChange={e => setFree(e.target.value)}
              placeholder="或直接输入你的回答…"
              className="flex-1 text-xs border border-black/10 rounded-lg px-3 py-2 bg-white outline-none"
            />
            <button
              type="button"
              data-testid="echo-clarify-submit"
              disabled={!free.trim()}
              onClick={() => void answerClarify(b.callId, free)}
              className="text-xs px-3 py-2 rounded-lg bg-[#262421] text-white border-none cursor-pointer disabled:opacity-40"
            >回复</button>
          </div>
        </>
      ) : (
        <div data-testid="echo-clarify-answered" className="text-xs text-[#6d9c7e]">已收到你的回答：{b.answered}</div>
      )}
    </div>
  )
}

function TurnView({ turn, materialId }: { turn: EchoSession['turns'][number]; materialId?: string }) {
  const openTranscriptSource = useEchoStore(s => s.openTranscriptSource)
  const writingUIFontSize = useStore(s => s.writingUIFontSize)
  const bodyFontSize = WRITING_UI_STYLES[writingUIFontSize]
  return (
    <div className="mb-8" data-testid={`echo-turn-${turn.id}`}>
      {turn.userMessage && (
        <div className="ml-auto w-fit max-w-[78%] bg-[#edeae3] rounded-[20px] px-4 py-2.5 text-[14px] leading-relaxed text-[#262421] mb-4 whitespace-pre-wrap">{turn.userMessage}</div>
      )}
      <div data-testid="echo-assistant-body" className="leading-[1.8] text-[#262421] space-y-1" style={{ fontSize: bodyFontSize }}>
        {(() => {
          // 把相邻连续的工具组合并为一个显示组（Codex 式默认单行汇总）
          const merged: TraceBlock[] = []
          for (const b of turn.blocks) {
            const prev = merged[merged.length - 1]
            if (b.kind === 'tool_group' && prev && prev.kind === 'tool_group') {
              merged[merged.length - 1] = { kind: 'tool_group', id: prev.id, items: [...prev.items, ...b.items] }
            } else merged.push(b)
          }
          return merged
        })().map((b, i) => {
          if (b.kind === 'tool_group') return <TraceGroupView key={b.id} group={b} />
          if (b.kind === 'clarify') return <ClarifyCard key={b.id} b={b} />
          if (b.kind === 'reasoning') {
            return (
              <details key={`r-${i}`} className="my-2 text-xs text-[#8b857c] border-l-2 border-black/10 pl-3">
                <summary className="cursor-pointer">思考过程</summary>
                <div className="whitespace-pre-wrap mt-1 leading-relaxed">{b.text}</div>
              </details>
            )
          }
          if (!b.text.trim()) return null
          return <div key={`t-${i}`} className="my-2 [&_p]:mb-2.5 [&_ul]:list-disc [&_ul]:pl-5 [&_strong]:font-semibold"><Markdown remarkPlugins={[remarkGfm]}>{b.text}</Markdown></div>
        })}
        {turn.status === 'running' && <RunningIndicator startedAt={turn.startedAt} />}
        {turn.status === 'error' && turn.errorMessage && <div className="text-xs text-[#b04a3a]">{turn.errorMessage}</div>}
        {turn.status === 'stopped' && <div className="text-xs text-[#a49e94]">已停止本轮回答</div>}
        {materialId && turn.status !== 'running' && (
          <div className="pt-1 text-xs text-[#9a948b]">
            <span className="underline decoration-black/15 underline-offset-4 cursor-pointer hover:text-[#5f5952]" onClick={() => void openTranscriptSource(materialId)}>录音原文出处</span>
          </div>
        )}
      </div>
    </div>
  )
}

export function EchoChatPanel() {
  const session = useEchoStore(s => s.session)
  const error = useEchoStore(s => s.error)
  const bottomRef = useRef<HTMLDivElement>(null)
  const [organizeOpen, setOrganizeOpen] = useState(false)

  useEffect(() => { if (typeof bottomRef.current?.scrollIntoView === 'function') bottomRef.current.scrollIntoView({ block: 'end' }) }, [session?.turns.length, session?.turns[session.turns.length - 1]?.blocks.length])

  const isEmpty = !session || session.turns.length === 0
  const matId = session?.materialIds?.[0] ?? session?.recordingId
  const liveStatus = (() => {
    if (!session) return '随时在'
    for (const t of [...session.turns].reverse()) {
      for (const b of t.blocks) {
        if (b.kind === 'tool_group') {
          const r = b.items.find(i => i.phase === 'running')
          if (r) return `正在${r.label}…`
        }
      }
    }
    return session.turns.some(t => t.status === 'running') ? '正在想…' : '随时在'
  })()

  return (
    <div className="flex-1 min-h-0 flex flex-col" data-testid="echo-chat-panel">
      <div className="text-center pt-1 pb-1 shrink-0">
        <div className="mx-auto w-11 h-11 rounded-full bg-white/80 shadow-[0_2px_8px_rgba(0,0,0,0.06)] flex items-center justify-center mb-1">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#f6d4bf] via-[#e8946d] to-[#c96445] flex items-center justify-center text-white text-xs font-bold">灯</div>
        </div>
        <div className="text-[13px] font-semibold text-[#262421]">Echo</div>
        <div className="text-[11px] text-[#a49e94]">{liveStatus}</div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4">
        <div className="max-w-[640px] mx-auto pt-4">
          {error && <div className="text-xs text-[#b04a3a] bg-white/80 rounded-lg px-3 py-2 mb-3">{error}</div>}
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
                    onClick={() => { if (i === 0) setOrganizeOpen(true); else prefillEchoIdea(i) }}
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
            session.turns.map(t => <TurnView key={t.id} turn={t} materialId={matId} />)
          )}
          <div ref={bottomRef} />
        </div>
      </div>
      <div className="px-6">
        <EchoComposer />
      </div>
      <EchoOrganizePicker open={organizeOpen} onClose={() => setOrganizeOpen(false)} />
    </div>
  )
}

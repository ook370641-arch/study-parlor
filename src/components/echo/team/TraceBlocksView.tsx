import { useState } from 'react'
import type { EchoTurn, TraceBlock } from '@shared/echo'
import { ipc } from '@/lib/ipc'

function ClarifyInline({ b }: { b: Extract<TraceBlock, { kind: 'clarify' }> }) {
  const [free, setFree] = useState('')
  const [busy, setBusy] = useState(false)
  const done = b.answered !== undefined
  const disabled = done || b.canceled || busy

  const submit = async (ans: string) => {
    if (!ans.trim() || disabled) return
    setBusy(true)
    try { await ipc.echoAnswerClarify(b.callId, ans.trim()) } finally { setBusy(false) }
  }

  return (
    <div data-testid="echo-team-clarify-card" className="mt-2 rounded-xl border border-[#e7a58c]/70 bg-[#fffaf7] p-3 text-[#262421] shadow-sm">
      <div className="text-[12.5px] font-medium whitespace-pre-wrap leading-relaxed">{b.question}</div>
      {done ? (
        <div className="mt-2 text-xs text-[#4d7f62]">已回复：{b.answered}</div>
      ) : b.canceled ? (
        <div className="mt-2 text-xs text-[#a49e94]">已随本轮结束取消</div>
      ) : (
        <div className="mt-2.5 space-y-2">
          {b.options.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {b.options.map((o, i) => (
                <button
                  key={i}
                  type="button"
                  disabled={disabled}
                  data-testid={`echo-team-clarify-opt-${i}`}
                  onClick={() => void submit(o.label)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${i === 0 ? 'bg-[#c96445] text-white border-[#c96445] hover:bg-[#ad4f33]' : 'bg-white text-[#262421] border-black/15 hover:bg-[#f6f2ea]'}`}
                >{o.label}</button>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <input
              value={free}
              onChange={e => setFree(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit(free) }}
              placeholder={b.options.length ? '或输入补充说明…' : '输入你的回答…'}
              className="flex-1 text-xs px-2.5 py-1.5 rounded-lg border border-black/15 bg-white outline-none"
            />
            <button type="button" disabled={disabled || !free.trim()} onClick={() => void submit(free)} className="px-3 py-1 rounded-lg text-xs bg-[#262421] text-white border-none cursor-pointer disabled:opacity-40">回复</button>
          </div>
        </div>
      )}
    </div>
  )
}

export function ToolTraceSummary({ turn, defaultOpen = false, dark = false }: { turn: EchoTurn; defaultOpen?: boolean; dark?: boolean }) {
  const toolGroups = turn.blocks.filter(b => b.kind === 'tool_group') as Extract<TraceBlock, { kind: 'tool_group' }>[]
  const reasonings = turn.blocks.filter(b => b.kind === 'reasoning') as Extract<TraceBlock, { kind: 'reasoning' }>[]
  const clarifies = turn.blocks.filter(b => b.kind === 'clarify') as Extract<TraceBlock, { kind: 'clarify' }>[]
  const totalTools = toolGroups.reduce((n, g) => n + g.items.length, 0)
  const pendingTools = toolGroups.reduce((n, g) => n + g.items.filter(i => i.phase === 'running').length, 0)

  return (
    <div className={`text-xs ${dark ? 'tool-trace-dark text-parchment/75' : 'text-[#6f6a62]'} space-y-1.5`}>
      {reasonings.length > 0 && (
        <details className="bg-[#f7f4ee] rounded-lg px-2.5 py-1.5 border border-black/5">
          <summary className="cursor-pointer text-[11.5px] text-[#8b857c]">思考过程（{reasonings.length} 段）</summary>
          <div className="mt-1 whitespace-pre-wrap text-[11.5px] text-[#6f6a62] leading-relaxed max-h-48 overflow-y-auto">{reasonings.map(r => r.text).join('\n')}</div>
        </details>
      )}
      {totalTools > 0 && (
        <details
          open={defaultOpen || undefined}
          className="bg-[#f7f4ee] rounded-lg px-2.5 py-1.5 border border-black/5"
          onToggle={e => {
            const node = e.currentTarget
            if (node.open) window.setTimeout(() => node.scrollIntoView({ block: 'end', behavior: 'smooth' }), 60)
          }}
        >
          <summary className="cursor-pointer flex items-center gap-2 text-[11.5px]">
            <span className={`w-1.5 h-1.5 rounded-full ${pendingTools ? 'bg-[#c96445] animate-pulse' : 'bg-[#7fa68c]'}`} />
            <span>{pendingTools ? `正在执行工具（${totalTools} 项）` : `已调用 ${totalTools} 个工具步骤`}</span>
            <span className="text-[#a49e94] ml-auto">展开 ›</span>
          </summary>
          <div className="mt-2 space-y-2">
            {toolGroups.flatMap(g => g.items.map(it => (
              <div key={it.callId} className="bg-white rounded-md px-2 py-1.5 border border-black/5">
                <div className="flex items-center gap-2">
                  <span className={`w-1.5 h-1.5 rounded-full ${it.phase === 'running' ? 'bg-[#c96445]' : it.phase === 'error' ? 'bg-[#b04a3a]' : 'bg-[#7fa68c]'}`} />
                  <span className="font-medium text-[#4b4741]">{it.label || it.name}</span>
                  {it.durationMs !== undefined && <span className="text-[10.5px] text-[#a49e94]">{Math.round(it.durationMs)}ms</span>}
                </div>
                {it.modelText && <pre className="mt-1 font-sans text-[11px] text-[#6f6a62] whitespace-pre-wrap break-words max-h-28 overflow-y-auto m-0">{it.modelText.slice(0, 800)}</pre>}
              </div>
            )))}
          </div>
        </details>
      )}
      {clarifies.map(b => <ClarifyInline key={b.id} b={b} />)}
    </div>
  )
}

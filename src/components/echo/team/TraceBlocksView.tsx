import { useEffect, useRef, useState } from 'react'
import type { EchoTurn, ToolTraceItem, TraceBlock } from '@shared/echo'
import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'

type ClarifyBlock = Extract<TraceBlock, { kind: 'clarify' }>
type ApprovalDecision = 'accept' | 'acceptForSession' | 'decline' | 'cancel'

const APPROVAL_LABEL_TO_DECISION: Record<string, ApprovalDecision> = {
  本次允许: 'accept',
  本会话允许: 'acceptForSession',
  拒绝: 'decline',
  中止本轮: 'cancel',
}

function isApprovalBlock(b: ClarifyBlock): boolean {
  if (b.approval === true) return true
  if (b.approval !== undefined) return false
  const labels = b.options.map(o => o.label)
  return labels.includes('本次允许') && labels.includes('拒绝') && labels.every(l => l in APPROVAL_LABEL_TO_DECISION)
}

const APPROVAL_ACTIONS: { decision: ApprovalDecision; label: string; desc: string; pref: number }[] = [
  { decision: 'accept', label: '本次允许', desc: '仅放行这一次操作', pref: 0 },
  { decision: 'decline', label: '拒绝', desc: '不执行此操作但继续当前对话', pref: 2 },
  { decision: 'acceptForSession', label: '本会话允许', desc: '本轮会话内同类操作自动允许', pref: 1 },
  { decision: 'cancel', label: '中止本轮', desc: '立即停止当前这一轮回复', pref: 3 },
]

function compactPath(p: string): string {
  const trimmed = p.trim()
  if (trimmed.length <= 40) return trimmed
  const segs = trimmed.split(/[\\/]+/).filter(Boolean)
  if (segs.length <= 1) return trimmed
  return `…/${segs.slice(-2).join('/')}`
}

function ClarifyInline({ b, dark }: { b: ClarifyBlock; dark?: boolean }) {
  const themeAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const isAcademic = dark ?? themeAcademic
  const [free, setFree] = useState('')
  const [busy, setBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const cardRef = useRef<HTMLDivElement | null>(null)
  const done = b.answered !== undefined
  const canceled = Boolean(b.canceled)
  const disabled = done || canceled || busy
  const approval = isApprovalBlock(b)

  useEffect(() => {
    const el = cardRef.current
    if (!el || done || canceled) return
    if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' })
    // 仅在卡片首次挂载/出现时滚入视野一次，不抢占后续用户滚动
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const surfaceStyle: React.CSSProperties = isAcademic
    ? { backgroundColor: 'rgba(27,20,14,0.92)', color: '#f3e7d3', borderColor: 'rgba(217,119,87,0.38)' }
    : { backgroundColor: '#fffdf9', color: '#29231d', borderColor: 'rgba(231,165,140,0.65)' }
  const descColor = isAcademic ? 'text-[#f3e7d3]/80' : 'text-[#5f5952]'
  const errColor = isAcademic ? 'text-[#f4a283]' : 'text-[#a63a22]'
  const primaryBtn = 'bg-[#a84627] text-white border border-[#a84627] hover:bg-[#933c20] cursor-pointer disabled:opacity-50'
  const secondaryBtn = isAcademic
    ? 'bg-white/[0.06] text-[#f3e7d3] border border-white/25 hover:bg-white/[0.12] cursor-pointer disabled:opacity-50'
    : 'bg-white text-[#29231d] border border-black/20 hover:bg-[#f7efe7] cursor-pointer disabled:opacity-50'

  const submitClarify = async (ans: string) => {
    if (!ans.trim() || disabled) return
    setBusy(true)
    setErrorMsg(null)
    try {
      const r = await ipc.echoAnswerClarify(b.callId, ans.trim())
      if (r && r.ok === false) setErrorMsg('提交失败，请点击重试')
      else setFree('')
    } catch {
      setErrorMsg('提交失败，请点击重试')
    } finally {
      setBusy(false)
    }
  }

  const submitApproval = async (decision: ApprovalDecision) => {
    if (disabled) return
    setBusy(true)
    setErrorMsg(null)
    try {
      const r = await ipc.echoTeamApprovalRespond({ callId: b.callId, decision })
      if (!r || r.ok === false) setErrorMsg('提交失败，请点击重试')
    } catch {
      setErrorMsg('提交失败，请点击重试')
    } finally {
      setBusy(false)
    }
  }

  const usedIndices = new Set<number>()
  const actionTestId = (label: string, pref: number) => {
    const found = b.options.findIndex(o => o.label === label)
    let idx = found >= 0 && !usedIndices.has(found) ? found : -1
    if (idx < 0) {
      idx = pref
      while (usedIndices.has(idx)) idx++
    }
    usedIndices.add(idx)
    return `echo-team-clarify-opt-${idx}`
  }
  const actionIds = APPROVAL_ACTIONS.map(a => ({ ...a, testId: actionTestId(a.label, a.pref) }))

  const cleanQuestion = b.question.replace(/^(?:\u{1F510}|\u{1F4DD})\s*/u, '')
  const questionLines = cleanQuestion.split('\n')

  return (
    <div ref={cardRef} data-testid="echo-team-clarify-card" style={surfaceStyle} className="mt-2 rounded-xl border p-3 shadow-sm">
      <div className="text-[12.5px] font-medium leading-relaxed">
        {questionLines.map((line, i) => {
          const pathMatch = line.match(/^(目录|路径)[:：]\s*(.+)$/)
          if (pathMatch) {
            const fullPath = pathMatch[2].trim()
            const shortP = compactPath(fullPath)
            return (
              <div key={i} className={`mt-1 text-xs font-normal ${descColor}`}>
                <span title={fullPath}>{pathMatch[1]}：{shortP}</span>
                {shortP !== fullPath && (
                  <details className="mt-0.5">
                    <summary className={`cursor-pointer text-[11px] ${descColor}`}>查看完整路径</summary>
                    <div className={`mt-1 text-xs break-all ${descColor}`}>{fullPath}</div>
                  </details>
                )}
              </div>
            )
          }
          return <div key={i} className={`whitespace-pre-wrap break-words ${i === 0 ? '' : `mt-1 text-xs font-normal ${descColor}`}`}>{line}</div>
        })}
      </div>

      {done ? (
        <div className={`mt-2 text-xs ${isAcademic ? 'text-[#91c49f]' : 'text-[#3f7254]'}`}>已回复：{b.answered}</div>
      ) : canceled ? (
        <div className={`mt-2 text-xs ${descColor}`}>已随本轮结束取消</div>
      ) : approval ? (
        <div className="mt-2.5 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            {actionIds.slice(0, 2).map(a => (
              <div key={a.decision}>
                <button
                  type="button"
                  disabled={disabled}
                  data-testid={a.testId}
                  onClick={() => void submitApproval(a.decision)}
                  className={`w-full px-3 py-1.5 rounded-lg text-xs font-medium ${a.decision === 'accept' ? primaryBtn : isAcademic ? 'bg-white/[0.06] text-[#f3e7d3] border border-[#e7a58c]/45 hover:bg-white/[0.12] cursor-pointer disabled:opacity-50' : 'bg-white text-[#29231d] border border-[#a84627]/45 hover:bg-[#f7efe7] cursor-pointer disabled:opacity-50'}`}
                >{a.label}</button>
                <div className={`mt-1 text-[11px] leading-snug ${descColor}`}>{a.desc}</div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5">
            {actionIds.slice(2).map(a => (
              <div key={a.decision} className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={disabled}
                  data-testid={a.testId}
                  onClick={() => void submitApproval(a.decision)}
                  className={a.decision === 'cancel'
                    ? `bg-transparent border-none underline underline-offset-2 cursor-pointer text-xs px-0 py-0.5 disabled:opacity-50 ${isAcademic ? 'text-[#e7a58c]' : 'text-[#7c4a35]'}`
                    : `px-2.5 py-1 rounded-lg text-xs font-medium ${secondaryBtn}`}
                >{a.label}</button>
                <span className={`text-[11px] ${descColor}`}>{a.desc}</span>
              </div>
            ))}
          </div>
          {errorMsg && <div data-testid="echo-approval-error" role="alert" className={`text-xs ${errColor}`}>{errorMsg}</div>}
        </div>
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
                  onClick={() => void submitClarify(o.label)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${i === 0 ? primaryBtn : secondaryBtn}`}
                >{o.label}</button>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <input
              value={free}
              onChange={e => setFree(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submitClarify(free) }}
              placeholder={b.options.length ? '或输入补充说明…' : '输入你的回答…'}
              className={`flex-1 text-xs px-2.5 py-1.5 rounded-lg border outline-none ${isAcademic ? 'bg-black/25 text-[#f3e7d3] placeholder:text-[#f3e7d3]/70 border-white/20' : 'bg-white text-[#29231d] placeholder:text-[#6f6a62] border-black/20'}`}
            />
            <button type="button" disabled={disabled || !free.trim()} onClick={() => void submitClarify(free)} className={`px-3 py-1 rounded-lg text-xs border-none cursor-pointer disabled:opacity-40 ${primaryBtn}`}>回复</button>
          </div>
          {errorMsg && <div data-testid="echo-clarify-error" role="alert" className={`text-xs ${errColor}`}>{errorMsg}</div>}
        </div>
      )}
    </div>
  )
}

function toolActionInfo(it: ToolTraceItem): { kind: 'read' | 'search' | 'cmd' | 'other'; action: string; target: string } {
  const raw = `${it.name} ${it.label}`.toLowerCase()
  const args = it.args || {}
  const argStr = (k: string) => typeof args[k] === 'string' ? String(args[k]) : ''
  if (raw.includes('search') || raw.includes('搜索') || raw.includes('检索') || raw.includes('grep')) {
    return { kind: 'search', action: '搜索资料', target: argStr('query') || argStr('pattern') || it.humanSummary || it.label }
  }
  if (raw.includes('exec') || raw.includes('command') || raw.includes('shell') || raw.includes('bash') || raw.includes('命令')) {
    const cmd = argStr('command') || it.humanSummary || it.label
    return { kind: 'cmd', action: '运行命令', target: cmd.length > 90 ? `${cmd.slice(0, 90)}…` : cmd }
  }
  if (raw.includes('read') || raw.includes('读取') || raw.includes('查看')) {
    const p = argStr('file_path') || argStr('path') || argStr('file')
    const shortP = p ? p.split(/[\\/]+/).filter(Boolean).slice(-2).join('/') : ''
    return { kind: 'read', action: '读取文件', target: shortP || it.humanSummary || it.label }
  }
  return { kind: 'other', action: it.label || it.name || '工具调用', target: it.humanSummary || '' }
}

export function ToolTraceSummary({ turn, defaultOpen = false, dark }: { turn: EchoTurn; defaultOpen?: boolean; dark?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const themeAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const isDark = dark ?? themeAcademic
  const toolGroups = turn.blocks.filter(b => b.kind === 'tool_group') as Extract<TraceBlock, { kind: 'tool_group' }>[]
  const reasonings = turn.blocks.filter(b => b.kind === 'reasoning') as Extract<TraceBlock, { kind: 'reasoning' }>[]
  const clarifies = turn.blocks.filter(b => b.kind === 'clarify') as ClarifyBlock[]
  const allItems = toolGroups.flatMap(g => g.items)
  const totalTools = allItems.length
  const pendingTools = allItems.filter(i => i.phase === 'running').length
  const toolDurationSum = allItems.reduce((s, i) => s + (i.durationMs || 0), 0)
  const elapsedMs = toolDurationSum > 0 ? toolDurationSum : (!pendingTools ? turn.durationMs || 0 : 0)

  const infos = allItems.map(toolActionInfo)
  const readCount = infos.filter(i => i.kind === 'read').length
  const searchCount = infos.filter(i => i.kind === 'search').length
  const cmdCount = infos.filter(i => i.kind === 'cmd').length
  const parts: string[] = []
  if (readCount) parts.push(`读取 ${readCount} 处`)
  if (searchCount) parts.push(`搜索 ${searchCount} 处`)
  if (cmdCount) parts.push(`运行 ${cmdCount} 条命令`)
  const actionPhrase = parts.length ? parts.join(' · ') : `使用 ${totalTools} 个工具`
  const summaryLabel = pendingTools
    ? `正在执行工具（${totalTools} 项）`
    : elapsedMs > 0
      ? `已工作 ${Math.max(1, Math.round(elapsedMs / 1000))}s · ${actionPhrase}`
      : actionPhrase

  return (
    <div data-testid="echo-tool-trace-summary" className={`text-xs ${isDark ? 'tool-trace-dark text-parchment/80' : 'text-[#6f6a62]'} space-y-1.5`}>
      {reasonings.length > 0 && (
        <details className="bg-[#f7f4ee] rounded-lg px-2.5 py-1.5 border border-black/5">
          <summary className={`cursor-pointer text-[11.5px] ${isDark ? 'text-parchment/80' : 'text-[#6f6a62]'}`}>思考过程（{reasonings.length} 段）</summary>
          <div className={`mt-1 whitespace-pre-wrap text-[11.5px] leading-relaxed max-h-48 overflow-y-auto ${isDark ? 'text-parchment/80' : 'text-[#5f5952]'}`}>{reasonings.map(r => r.text).join('\n')}</div>
        </details>
      )}
      {totalTools > 0 && (
        <details
          open={open}
          className="bg-[#f7f4ee] rounded-lg px-2.5 py-1.5 border border-black/5"
          onToggle={e => {
            const node = e.currentTarget
            setOpen(node.open)
            if (node.open && typeof node.scrollIntoView === 'function') {
              window.setTimeout(() => node.scrollIntoView({ block: 'end', behavior: 'smooth' }), 60)
            }
          }}
        >
          <summary className="cursor-pointer flex items-center gap-2 text-[11.5px]">
            <span className={`w-1.5 h-1.5 rounded-full ${pendingTools ? 'bg-[#c96445] animate-pulse' : 'bg-[#7fa68c]'}`} />
            <span>{summaryLabel}</span>
            <span className={`ml-auto ${isDark ? 'text-parchment/80' : 'text-[#6f6a62]'}`}>{open ? '收起 ∧' : '展开 ›'}</span>
          </summary>
          <div className="mt-2 space-y-2">
            {allItems.map((it, idx) => {
              const info = infos[idx]
              return (
                <div key={it.callId || idx} className="bg-white rounded-md px-2.5 py-1.5 border border-black/5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`w-1.5 h-1.5 rounded-full ${it.phase === 'running' ? 'bg-[#c96445]' : it.phase === 'error' ? 'bg-[#b04a3a]' : 'bg-[#7fa68c]'}`} />
                    <span className={`font-medium ${isDark ? 'text-parchment' : 'text-[#3f3b35]'}`}>{info.action}</span>
                    {info.target && <span className={`text-[11.5px] truncate max-w-full ${isDark ? 'text-parchment/80' : 'text-[#5f5952]'}`} title={info.target}>{info.target}</span>}
                    {it.durationMs !== undefined && <span className={`text-[11px] ml-auto ${isDark ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>{it.durationMs >= 1000 ? `${(it.durationMs / 1000).toFixed(1)}s` : `${Math.round(it.durationMs)}ms`}</span>}
                  </div>
                  {(it.error || it.humanSummary) && <div className={`mt-1 text-[11.5px] ${isDark ? 'text-parchment/80' : 'text-[#5f5952]'}`}>{it.error || it.humanSummary}</div>}
                  {(it.modelText || Object.keys(it.args || {}).length > 0) && (
                    <details className="mt-1.5">
                      <summary className={`cursor-pointer text-[11px] ${isDark ? 'text-parchment/75' : 'text-[#6f6a62]'}`}>原始参数与输出</summary>
                      {Object.keys(it.args || {}).length > 0 && (
                        <pre className={`mt-1 font-mono text-[11px] whitespace-pre-wrap break-all max-h-24 overflow-y-auto m-0 ${isDark ? 'text-parchment/70' : 'text-[#5f5952]'}`}>{JSON.stringify(it.args, null, 2)}</pre>
                      )}
                      {it.modelText && <pre className={`mt-1 font-sans text-[11px] whitespace-pre-wrap break-words max-h-28 overflow-y-auto m-0 ${isDark ? 'text-parchment/70' : 'text-[#5f5952]'}`}>{it.modelText.slice(0, 800)}</pre>}
                    </details>
                  )}
                </div>
              )
            })}
          </div>
        </details>
      )}
      {clarifies.map(b => <ClarifyInline key={b.id} b={b} dark={isDark} />)}
    </div>
  )
}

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
  { decision: 'acceptForSession', label: '本会话允许', desc: '本轮会话内同类操作自动允许', pref: 1 },
  { decision: 'decline', label: '拒绝', desc: '不执行此操作但继续当前对话', pref: 2 },
  { decision: 'cancel', label: '中止本轮', desc: '立即停止当前这一轮回复', pref: 3 },
]

function compactPath(p: string): string {
  const trimmed = p.trim()
  if (trimmed.length <= 40) return trimmed
  const segs = trimmed.split(/[\\/]+/).filter(Boolean)
  if (segs.length <= 1) return trimmed
  return `…/${segs.slice(-2).join('/')}`
}

export function ClarifyInline({ b, dark }: { b: ClarifyBlock; dark?: boolean }) {
  const themeAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const isAcademic = dark ?? themeAcademic
  const [free, setFree] = useState('')
  const [busy, setBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const cardRef = useRef<HTMLDivElement | null>(null)
  const done = b.answered !== undefined
  const canceled = Boolean(b.canceled)
  const settled = done || canceled
  const disabled = done || canceled || busy
  const approval = isApprovalBlock(b)

  useEffect(() => {
    const el = cardRef.current
    if (!el || done || canceled) return
    if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' })
    // 仅在卡片首次挂载/出现时滚入视野一次，不抢占后续用户滚动
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const surfaceStyle: React.CSSProperties = settled
    ? isAcademic
      ? { backgroundColor: 'rgba(27,20,14,0.78)', color: '#d8c9b2', borderColor: 'rgba(245,226,199,0.08)' }
      : { backgroundColor: '#f7f4ee', color: '#5f5952', borderColor: 'rgba(74,52,32,0.12)' }
    : isAcademic
      ? { backgroundColor: 'rgba(27,20,14,0.92)', color: '#f3e7d3', borderColor: '#e07a52' }
      : { backgroundColor: '#fffdf9', color: '#29231d', borderColor: '#e07a52' }
  const descColor = settled
    ? (isAcademic ? 'text-[#d8c9b2]' : 'text-[#5f5952]')
    : (isAcademic ? 'text-[#f3e7d3]/80' : 'text-[#5f5952]')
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
    const exact = b.options.findIndex(o => o.label === label)
    const found = exact >= 0 ? exact : label === '本次允许' ? b.options.findIndex(o => o.label.includes('本次允许')) : -1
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
  const questionNode = (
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
  )
  const cancelAction = actionIds.find(a => a.decision === 'cancel')!

  return (
    <div
      ref={cardRef}
      data-testid="echo-team-clarify-card"
      style={surfaceStyle}
      className={settled
        ? 'mt-2 rounded-xl border p-3 shadow-none transition-colors'
        : 'mt-2 rounded-xl border-[1.5px] border-[#e07a52] p-3 shadow-md'}
    >
      {settled ? (
        <div>
          <div className={`flex items-center justify-between gap-2 text-[11px] font-medium ${descColor}`}>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 ${isAcademic ? 'bg-white/[0.06]' : 'bg-black/5'}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${done ? (isAcademic ? 'bg-[#91c49f]' : 'bg-[#3f7254]') : 'bg-[#8c8379]'}`} />
              {done ? '已处理' : '已关闭'}
            </span>
          </div>
          {done && <div className={`mt-1.5 text-xs font-semibold ${isAcademic ? 'text-[#b9d8c4]' : 'text-[#3f7254]'}`}>已回复：{b.answered}</div>}
          {canceled && (
            <div className={`mt-1.5 text-xs font-medium ${descColor}`}>
              {b.timeout ? (approval ? '超时未作答，已按拒绝处理' : '超时未作答，已跳过') : '已随本轮结束取消'}
            </div>
          )}
          <details className="mt-2 text-xs">
            <summary className={`cursor-pointer text-[11px] ${descColor}`}>查看问题与选项详情</summary>
            <div className={`mt-1.5 pt-1.5 border-t ${isAcademic ? 'border-white/10' : 'border-black/10'}`}>
              {questionNode}
              {b.options.length > 0 && <div className={`mt-1.5 text-[11px] ${descColor}`}>选项：{b.options.map(o => o.label).join(' / ')}</div>}
            </div>
          </details>
        </div>
      ) : (
        <>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span data-testid="echo-approval-pending-badge" className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${isAcademic ? 'bg-[#e07a52]/20 text-[#f5b092]' : 'bg-[#fbece5] text-[#9e3e20]'}`}>
              <span className="w-1.5 h-1.5 rounded-full bg-[#e07a52]" />
              待你决定{approval ? ' · 正在等待审批' : ''}
            </span>
          </div>
          {questionNode}
          {approval ? (
            <div className="mt-2.5 space-y-2">
              <div data-testid="echo-approval-grid" className="grid grid-cols-2 gap-2.5">
                {actionIds.slice(0, 3).map((a, cellIdx) => (
                  <div key={a.decision} className={`min-w-0 ${cellIdx === 2 ? 'col-span-2' : ''}`}>
                    <button
                      type="button"
                      disabled={disabled}
                      data-testid={a.testId}
                      aria-describedby={`${b.id}-desc-${a.decision}`}
                      onClick={() => void submitApproval(a.decision)}
                      className={`w-full min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium ${a.decision === 'accept' ? primaryBtn : secondaryBtn}`}
                    >{a.label}</button>
                    <div id={`${b.id}-desc-${a.decision}`} className={`mt-1 text-[11px] leading-snug ${descColor}`}>{a.desc}</div>
                  </div>
                ))}
              </div>
              <div data-testid="echo-approval-cancel-row" className={`flex items-center justify-between gap-3 border-t pt-2 mt-1 ${isAcademic ? 'border-white/10' : 'border-black/10'}`}>
                <span className={`text-[11px] leading-snug ${descColor}`}>{cancelAction.desc}</span>
                <button
                  type="button"
                  disabled={disabled}
                  data-testid={cancelAction.testId}
                  onClick={() => void submitApproval(cancelAction.decision)}
                  className={`min-h-[32px] px-2 py-1 inline-flex items-center rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50 ${isAcademic ? 'bg-white/[0.04] text-[#f2b09c] border border-white/20 hover:bg-white/[0.08]' : 'bg-transparent text-[#8c3b25] border border-black/15 hover:bg-black/[0.04]'}`}
                >{cancelAction.label}</button>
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
        </>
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
  const hasTrace = reasonings.some(r => r.text.trim().length > 0) || toolGroups.some(g => g.items.length > 0)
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
  const actionPhrase = parts.length ? parts.join(' · ') : (totalTools > 0 ? `使用 ${totalTools} 个工具` : '')
  const reasoningCount = reasonings.filter(r => r.text.trim().length > 0).length
  const summaryPieces: string[] = []
  if (pendingTools) summaryPieces.push('正在工作')
  else if (elapsedMs > 0) summaryPieces.push(`已工作 ${Math.max(1, Math.round(elapsedMs / 1000))}s`)
  if (reasoningCount > 0) summaryPieces.push(`思考 ${reasoningCount} 段`)
  if (actionPhrase) summaryPieces.push(actionPhrase)
  const summaryLabel = summaryPieces.join(' · ') || '思考过程'

  // 按 block 原顺序串成一条时间线，避免思考与工具交替时拆成多个折叠框
  const timeline: Array<{ key: string; reasoning?: string; tool?: ToolTraceItem; info?: ReturnType<typeof toolActionInfo> }> = []
  turn.blocks.forEach((b, bi) => {
    if (b.kind === 'reasoning') {
      if (b.text.trim()) timeline.push({ key: `r-${bi}`, reasoning: b.text })
      return
    }
    if (b.kind === 'tool_group') {
      b.items.forEach((it, ii) => timeline.push({ key: `t-${it.callId || `${bi}-${ii}`}`, tool: it, info: toolActionInfo(it) }))
    }
  })

  return (
    <div data-testid="echo-tool-trace-summary" className={`text-xs w-full max-w-full ${isDark ? 'tool-trace-dark text-parchment/80' : 'text-[#6f6a62]'} space-y-1.5`}>
      {hasTrace && (
        <details
          open={open}
          data-testid="echo-turn-trace-details"
          className={`w-fit open:w-full rounded-lg px-2 py-1 border transition-colors ${isDark ? 'border-transparent bg-transparent open:bg-white/[0.05] open:border-white/10' : 'border-transparent bg-transparent open:bg-[#f7f4ee] open:border-black/5'}`}
          onToggle={e => {
            const node = e.currentTarget
            setOpen(node.open)
          }}
        >
          <summary
            onClick={e => { e.preventDefault(); setOpen(o => !o) }}
            className={`cursor-pointer list-none [&::-webkit-details-marker]:hidden flex items-center gap-2 text-[11.5px] rounded-md select-none ${isDark ? 'text-[#f3e7d3]/80' : 'text-[#6f6a62]'}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${pendingTools ? 'bg-[#c96445] animate-pulse' : 'bg-[#7fa68c]'}`} />
            <span>{summaryLabel}</span>
            <span className={`ml-1 text-[11px] ${isDark ? 'text-parchment/60' : 'text-[#8d8479]'}`}>{open ? '收起 ›' : '展开 ›'}</span>
          </summary>
          <div className={`mt-2 ml-1 pl-3 border-l-2 space-y-2 ${isDark ? 'border-white/15' : 'border-black/10'}`}>
            {timeline.map(entry => {
              if (entry.reasoning !== undefined) {
                return (
                  <div key={entry.key} className={`whitespace-pre-wrap text-[11.5px] leading-relaxed ${isDark ? 'text-parchment/80' : 'text-[#5f5952]'}`}>
                    <span className={`font-medium mr-1.5 ${isDark ? 'text-[#f3e7d3]' : 'text-[#3f3b35]'}`}>思考</span>{entry.reasoning}
                  </div>
                )
              }
              const it = entry.tool!
              const info = entry.info!
              return (
                <div key={entry.key} data-testid="echo-trace-tool-item" className={`rounded-md px-2.5 py-1.5 border ${isDark ? 'bg-black/25 border-white/5' : 'bg-white border-black/5'}`}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`w-1.5 h-1.5 rounded-full ${it.phase === 'running' ? 'bg-[#c96445]' : it.phase === 'error' ? 'bg-[#b04a3a]' : 'bg-[#7fa68c]'}`} />
                    <span className={`font-medium ${isDark ? 'text-parchment' : 'text-[#3f3b35]'}`}>{info.action}</span>
                    {info.target && <span className={`text-[11.5px] truncate max-w-full ${isDark ? 'text-parchment/80' : 'text-[#5f5952]'}`} title={info.target}>{info.target}</span>}
                    {it.durationMs !== undefined && <span className={`text-[11px] ml-auto ${isDark ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>{it.durationMs >= 1000 ? `${(it.durationMs / 1000).toFixed(1)}s` : `${Math.round(it.durationMs)}ms`}</span>}
                  </div>
                  {(it.error || it.humanSummary) && <div className={`mt-1 text-[11.5px] ${isDark ? 'text-parchment/80' : 'text-[#5f5952]'}`}>{it.error || it.humanSummary}</div>}
                  {(it.modelText || Object.keys(it.args || {}).length > 0) && (
                    <details className="mt-1.5 rounded-md px-2.5 py-1.5">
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

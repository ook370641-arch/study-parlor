import { useState } from 'react'
import type { TraceBlock } from '@shared/echo'

type GroupBlock = Extract<TraceBlock, { kind: 'tool_group' }>

export function TraceGroupView({ group }: { group: GroupBlock }) {
  const [expanded, setExpanded] = useState(false)
  const [openParam, setOpenParam] = useState<string | null>(null)
  const items = group.items
  const running = items.filter(i => i.phase === 'running')
  const anyError = items.some(i => i.phase === 'error')

  const ACTION_PAST: Record<string, string> = {
    load_skill: '加载了技能规则', get_transcript: '查阅了录音原文', search_parlor_context: '检索了学习库', read_parlor_items: '阅读了学习笔记', save_event_card: '保存了整理卡', save_todos: '记录了待办', search_echo: '搜索了历史记录', web_search: '搜索了网页资料', update_plan: '更新了任务清单',
  }
  const pastLabels = [...new Set(items.map(i => ACTION_PAST[i.name] || i.label))]
  const labels = pastLabels
  const summary = running.length
    ? `正在${running[0].label}…`
    : items.length === 1
      ? `${items[0].label} · ${items[0].durationMs != null ? (items[0].durationMs < 100 ? `${items[0].durationMs}ms` : `${(items[0].durationMs / 1000).toFixed(1)}s`) : '完成'}`
      : labels.length === 1 ? labels[0] : labels.length === 2 ? labels.join('，') : `${labels[0]}、${labels[1]}等 ${items.length} 步操作`

  return (
    <div className="my-1.5" data-testid={`echo-trace-group-${group.id}`}>
      <button
        type="button"
        data-testid={`echo-trace-status-${group.id}`}
        onClick={() => setExpanded(v => !v)}
        className="flex items-center gap-2 text-xs text-[#8b857c] hover:text-[#4f4a43] bg-transparent border-none cursor-pointer py-1 px-0 text-left"
      >
        <span className="w-5 h-5 rounded bg-[#eeeae2] flex items-center justify-center text-[11px] text-[#8b857c] shrink-0">
          {running.length ? '…' : anyError ? '!' : '⌘'}
        </span>
        <span>{summary}</span>
        <span className="text-[#c5c0b8]">{expanded ? '▾' : '›'}</span>
      </button>

      {expanded && (
        <div className="ml-2.5 pl-4 border-l border-black/10 mt-1 mb-2 space-y-2.5" data-testid={`echo-trace-steps-${group.id}`}>
          {items.map(item => (
            <div key={item.callId} className="text-xs">
              <div className="flex items-center gap-2 flex-wrap text-[#4b4741]">
                <span className={item.phase === 'error' ? 'text-[#b04a3a]' : 'text-[#7ca98c]'}>{item.phase === 'error' ? '!' : item.phase === 'stopped' ? '⊘' : '✓'}</span>
                <span className="font-medium">{item.label}</span>
                {item.risk === 'write-own' && <span className="text-[11px] text-[#a58a62]">（写入点亮灯火目录）</span>}
                <button
                  type="button"
                  data-testid={`echo-trace-param-${item.callId}`}
                  onClick={() => setOpenParam(p => p === item.callId ? null : item.callId)}
                  className="text-[11px] text-[#a49e94] hover:text-[#4b4741] bg-transparent border-none cursor-pointer ml-1"
                >
                  {openParam === item.callId ? '收起详情' : '查看参数'}
                </button>
              </div>
              {item.humanSummary && (
                <div className="text-xs text-[#7c766d] mt-1 leading-relaxed">{item.humanSummary}</div>
              )}
              {openParam === item.callId && (
                <pre
                  data-testid={`echo-trace-detail-${item.callId}`}
                  className="mt-2 rounded-lg bg-[#efece5] px-3 py-2 font-mono text-[11px] text-[#5f5952] whitespace-pre-wrap break-all max-h-48 overflow-auto m-0"
                >
                  {`入参 ${JSON.stringify(item.args, null, 2)}\n返回 ${item.modelText ?? item.error ?? '（运行中）'}`}
                </pre>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

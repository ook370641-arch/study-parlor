import { useState } from 'react'
import type { EchoSessionPlan } from '@shared/echo'

export function EchoPlanPanel({ plan, running }: { plan?: EchoSessionPlan; running: boolean }) {
  const [manualCollapsed, setManualCollapsed] = useState<boolean | null>(null)
  if (!plan || !plan.items.length) return null
  const items = plan.items
  const done = items.filter(i => i.status === 'completed').length
  const allDone = done === items.length
  const collapsed = manualCollapsed ?? allDone
  const current = items.find(i => i.status === 'in_progress')

  return (
    <div data-testid="echo-plan-panel" className="mb-2 rounded-xl bg-white/90 border border-black/10 shadow-sm px-3 py-2">
      <button
        type="button"
        data-testid="echo-plan-toggle"
        onClick={() => setManualCollapsed(!collapsed)}
        className="w-full flex items-center justify-between gap-2 text-left bg-transparent border-none cursor-pointer p-0"
      >
        <span className="text-xs text-[#5f5952] font-medium">
          <span className="text-[#a49e94] mr-1.5">{collapsed ? '▸' : '▾'}</span>
          任务清单 <span className="text-[#8b857c] font-normal">({done}/{items.length})</span>
          {current && collapsed && <span className="ml-2 font-normal text-[#8b857c]">· {current.text}</span>}
        </span>
        <span className="text-[11px] text-[#a49e94] shrink-0">{!allDone && running ? '进行中' : allDone ? '已完成' : ''}</span>
      </button>
      {!collapsed && (
        <div data-testid="echo-plan-list" className="mt-1.5 space-y-1 pl-4">
          {plan.explanation && <div className="text-[11px] text-[#a49e94] italic mb-1">{plan.explanation}</div>}
          {items.map((it, i) => (
            <div
              key={it.id}
              data-testid={`echo-plan-item-${i}`}
              className={`flex items-start gap-2 text-xs leading-relaxed ${it.status === 'completed' ? 'text-[#a49e94] line-through' : it.status === 'in_progress' ? 'text-[#262421] font-medium' : 'text-[#6f6a62]'}`}
            >
              <span className={`w-3.5 shrink-0 no-underline ${it.status === 'in_progress' ? 'text-[#c96445]' : ''}`}>{it.status === 'completed' ? '✔' : it.status === 'in_progress' ? '●' : '○'}</span>
              <span>{it.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

import type { ReactNode } from 'react'
import type { EchoPermissionPreset } from '@shared/echo'
import { AGENT_FORM_SANS_FONT, PERMISSION_OPTIONS } from './agentDraft'

export function agentFormTheme(isAcademic: boolean) {
  return {
    isAcademic,
    text: isAcademic ? 'text-[#f3e7d3]' : 'text-[#2d261f]',
    sub: isAcademic ? 'text-parchment/80' : 'text-[#4b4036]',
    muted: isAcademic ? 'text-parchment/60' : 'text-[#6f6256]',
    label: isAcademic ? 'text-parchment/85' : 'text-[#3f342a]',
    card: isAcademic ? 'bg-white/[0.03] border border-parchment/[0.09]' : 'bg-[#fffdf9] border border-black/[0.09]',
    input: isAcademic
      ? 'bg-[#17110d] text-[#f3e7d3] border border-parchment/15 placeholder:text-parchment/40 focus:border-parchment/35'
      : 'bg-white text-[#262421] border border-black/15 placeholder:text-[#9a8f84] focus:border-black/35',
    segWrap: isAcademic ? 'bg-black/25 border border-parchment/10' : 'bg-[#efe9dd] border border-black/[0.08]',
    segActive: isAcademic ? 'bg-white/[0.15] text-[#f3e7d3]' : 'bg-white text-[#262421] shadow-sm',
  }
}

export type FormTheme = ReturnType<typeof agentFormTheme>

export const formFontStyle = { fontFamily: AGENT_FORM_SANS_FONT } as const

export function SectionHeader({ title, right, sub, theme }: { title: ReactNode; right?: ReactNode; sub?: ReactNode; theme: FormTheme }) {
  return (
    <div className="mb-4">
      <div className="flex items-center justify-between gap-3">
        <h4 className={`m-0 text-[13px] font-semibold leading-5 font-sans ${theme.text}`}>{title}</h4>
        {right && <div className="text-[11px] font-sans shrink-0 text-right">{right}</div>}
      </div>
      {sub && <p className={`m-0 mt-1 text-[11.5px] leading-4 font-sans ${theme.muted}`}>{sub}</p>}
    </div>
  )
}

export function FormSwitch({
  checked, disabled, onChange, label, testId, isAcademic,
}: {
  checked: boolean; disabled?: boolean; onChange: (next: boolean) => void; label: string; testId?: string; isAcademic: boolean
}) {
  return (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} data-testid={testId}
      onClick={e => { e.stopPropagation(); if (!disabled) onChange(!checked) }}
      className={`relative inline-flex items-center w-8 h-[18px] rounded-full border-none transition-colors shrink-0 p-0 font-sans ${
        disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'
      } ${checked ? 'bg-[#d97757]' : (isAcademic ? 'bg-white/20' : 'bg-black/20')}`}
    >
      <span className={`block w-3.5 h-3.5 rounded-full transition-transform ${checked ? 'translate-x-[14px]' : 'translate-x-[2px]'} bg-white`} />
    </button>
  )
}

export function PermissionCards({
  value, onChange, isAcademic, theme,
}: {
  value: EchoPermissionPreset; onChange: (p: EchoPermissionPreset) => void; isAcademic: boolean; theme: FormTheme
}) {
  return (
    <div className="grid grid-cols-3 gap-2.5" data-testid="echo-agent-permission-cards">
      {PERMISSION_OPTIONS.map(opt => {
        const selected = value === opt.value
        return (
          <button
            key={opt.value} type="button" aria-pressed={selected} data-testid={`echo-agent-permission-opt-${opt.value}`}
            onClick={() => onChange(opt.value)}
            style={formFontStyle}
            className={`font-sans text-left rounded-xl px-3 py-2.5 border transition-colors cursor-pointer ${
              selected
                ? (isAcademic ? 'border-[#e07c58]/70 bg-[#d97757]/[0.12] text-[#f3e7d3]' : 'border-[#b44e2d]/55 bg-[#fbece5] text-[#2d261f]')
                : `${theme.card} ${theme.sub} hover:bg-black/[0.02]`
            }`}
          >
            <div className="flex items-center gap-1.5 flex-wrap text-[12.5px] font-semibold leading-5">
              <span>{opt.title}</span>
              {opt.value === 'workspace' && <span className={`text-[10.5px] font-normal ${theme.muted}`}>（默认）</span>}
            </div>
            <div className={`mt-1 text-[11px] leading-4 font-sans ${theme.muted}`}>{opt.shortDesc}</div>
          </button>
        )
      })}
    </div>
  )
}

/** 轻量 SOUL 预览：只把受信任的纯文本映射成 React 节点（# / ## / ###、- 列表、段落），不用 innerHTML。 */
export function SoulPreview({ text, theme }: { text: string; theme: FormTheme }) {
  const lines = text.split('\n')
  const blocks: ReactNode[] = []
  let list: string[] = []
  const flushList = (key: string) => {
    if (!list.length) return
    const items = list
    list = []
    blocks.push(
      <ul key={key} className="my-2 pl-5 space-y-1 list-disc">
        {items.map((it, i) => <li key={i} className="text-[12px] leading-5">{it}</li>)}
      </ul>,
    )
  }
  lines.forEach((raw, idx) => {
    const line = raw.trimEnd()
    if (line.startsWith('- ')) { list.push(line.slice(2)); return }
    flushList(`ul-${idx}`)
    if (line.startsWith('### ')) blocks.push(<h4 key={idx} className="mt-3 mb-1.5 text-[12.5px] font-semibold">{line.slice(4)}</h4>)
    else if (line.startsWith('## ')) blocks.push(<h3 key={idx} className="mt-4 mb-1.5 text-[13px] font-semibold">{line.slice(3)}</h3>)
    else if (line.startsWith('# ')) blocks.push(<h2 key={idx} className="mt-1 mb-2 text-[14px] font-semibold">{line.slice(2)}</h2>)
    else if (line.trim() === '') blocks.push(<div key={idx} className="h-2" />)
    else blocks.push(<p key={idx} className="my-1 text-[12px] leading-5 whitespace-pre-wrap break-words">{line}</p>)
  })
  flushList('ul-tail')
  return <div data-testid="echo-agent-soul-preview" className={`${theme.sub} font-sans`} style={formFontStyle}>{blocks}</div>
}

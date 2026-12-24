import type { ReactNode } from 'react'
import { ECHO_AVATARS } from '../EchoAvatar'

function escapeRegExp(s: string): string { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }

export function avatarEmojiFor(avatarId?: string): string {
  const idx = ECHO_AVATARS.findIndex(a => a.id === avatarId)
  return ['🐼', '🧸', '🐰', '🦭', '🦆', '🕯️'][idx >= 0 ? idx : 0] || '🕯️'
}

/** 文本中的 @成员名 渲染成醒目暖色胶囊，纯字符串切片不用 innerHTML。 */
export function MentionText({ text, names, className = '' }: { text: string; names: string[]; className?: string }) {
  const cleanNames = names.filter(n => n.trim().length > 0).sort((a, b) => b.length - a.length)
  if (!text) return null
  if (!cleanNames.length) return <span className={`whitespace-pre-wrap ${className}`}>{text}</span>
  const re = new RegExp(`@(${cleanNames.map(escapeRegExp).join('|')})(?![a-zA-Z0-9_\\u4e00-\\u9fff])`, 'g')
  const out: ReactNode[] = []
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    out.push(
      <span
        key={`m-${m.index}-${m[1]}`}
        data-testid="echo-inline-mention"
        className="inline-flex items-center px-2 py-0.5 mx-0.5 rounded-full text-[0.92em] font-semibold bg-[#c96445] text-white shadow-sm align-baseline"
      >
        @{m[1]}
      </span>,
    )
    last = re.lastIndex
  }
  if (last < text.length) out.push(text.slice(last))
  return <span className={`whitespace-pre-wrap ${className}`}>{out}</span>
}

export function BigMentionBadge({ name, testId }: { name: string; testId?: string }) {
  return (
    <span
      data-testid={testId || 'echo-big-mention-badge'}
      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#c96445] text-white text-[14px] font-bold tracking-wide shadow-sm"
    >
      <span className="opacity-80 text-[12px] font-medium">@</span>{name}
    </span>
  )
}

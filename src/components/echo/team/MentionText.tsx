import { memo, useMemo, useRef, type ReactNode } from 'react'
import { EchoMarkdown, echoMarkdownComponents } from '../EchoMarkdown'
import type { Components } from 'react-markdown'
import { ECHO_AVATARS } from '../EchoAvatar'
import { BubbleSelectionQuote } from './BubbleSelectionQuote'

function escapeRegExp(s: string): string { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }

export function avatarEmojiFor(avatarId?: string): string {
  const idx = ECHO_AVATARS.findIndex(a => a.id === avatarId)
  return ['🐼', '🧸', '🐰', '🦭', '🦆', '🕯️', '🧁', '🐲'][idx >= 0 ? idx : 0] || '🕯️'
}

/** 文本中的 @成员名 渲染成醒目暖色胶囊，纯字符串切片不用 innerHTML。 */
function sameNames(a: string[], b: string[]): boolean {
  if (a === b) return true
  return a.length === b.length && a.join('\u0001') === b.join('\u0001')
}

export const MentionText = memo(function MentionText({ text, names, className = '' }: { text: string; names: string[]; className?: string }) {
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
        className="inline-flex items-center px-2 py-0.5 mx-0.5 rounded-full text-[0.92em] font-semibold bg-[#a84627] text-white shadow-sm align-baseline"
      >
        @{m[1]}
      </span>,
    )
    last = re.lastIndex
  }
  if (last < text.length) out.push(text.slice(last))
  return <span className={`whitespace-pre-wrap ${className}`}>{out}</span>
}, (prev, next) => prev.text === next.text && prev.className === next.className && sameNames(prev.names, next.names))

export function BigMentionBadge({ name, testId }: { name: string; testId?: string }) {
  return (
    <span
      data-testid={testId || 'echo-big-mention-badge'}
      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#a84627] text-white text-[14px] font-bold tracking-wide shadow-sm"
    >
      <span className="opacity-80 text-[12px] font-medium">@</span>{name}
    </span>
  )
}

/** 在保留 Markdown 标题/列表/加粗排版的同时，把行内 @成员名 渲染为醒目胶囊。 */
function highlightMentions(children: ReactNode, names: string[], keyPrefix: string): ReactNode {
  if (typeof children === 'string') {
    if (!names.length) return children
    const re = new RegExp(`@(${names.map(escapeRegExp).join('|')})(?![a-zA-Z0-9_\u4e00-\u9fff])`, 'g')
    const out: ReactNode[] = []
    let last = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(children))) {
      if (m.index > last) out.push(children.slice(last, m.index))
      out.push(
        <span key={`${keyPrefix}-m-${m.index}`} data-testid="echo-inline-mention" className="inline-flex items-center px-2 py-0.5 mx-0.5 rounded-full text-[0.88em] font-semibold bg-[#a84627] text-white shadow-sm align-baseline">
          @{m[1]}
        </span>,
      )
      last = re.lastIndex
    }
    if (!out.length) return children
    if (last < children.length) out.push(children.slice(last))
    return out
  }
  if (Array.isArray(children)) return children.map((c, i) => <span key={`${keyPrefix}-frag-${i}`} className="contents">{highlightMentions(c, names, `${keyPrefix}-${i}`)}</span>)
  return children
}

export const MentionMarkdown = memo(function MentionMarkdown({ text, names, className = '', dark = false, enableQuoteToChat = true }: { text: string; names: string[]; className?: string; dark?: boolean; enableQuoteToChat?: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const cleanNamesKey = names.filter(n => n.trim().length > 0).join('\u0001')
  // cleanNamesKey 已表达全部有效成员名内容，成员数组引用变化不重建 components
  const cleanNames = useMemo(() => cleanNamesKey.split('\u0001').filter(Boolean).sort((a, b) => b.length - a.length), [cleanNamesKey])
  const components: Components = useMemo(() => {
    const wrapInline = (Tag: 'p' | 'li' | 'blockquote') =>
      function InlineWrap({ children }: { children?: ReactNode }) {
        const content = highlightMentions(children, cleanNames, Tag) as ReactNode
        if (Tag === 'p') return <p className="m-0 mb-2 last:mb-0 leading-relaxed">{content}</p>
        if (Tag === 'li') return <li className="leading-relaxed [&>p]:mb-1">{content}</li>
        return <blockquote className="m-0 my-2 pl-3 border-l-2 border-[#c96445]/45 text-[#5f5952]">{content}</blockquote>
      }
    return {
      ...echoMarkdownComponents,
      p: wrapInline('p'),
      li: wrapInline('li'),
      blockquote: wrapInline('blockquote'),
      h1: ({ children }: { children?: ReactNode }) => <h3 className="text-[15px] font-bold text-[#262421] mt-2 mb-1.5 first:mt-0">{highlightMentions(children, cleanNames, 'h1')}</h3>,
      h2: ({ children }: { children?: ReactNode }) => <h4 className="text-[14px] font-bold text-[#262421] mt-2 mb-1 first:mt-0">{highlightMentions(children, cleanNames, 'h2')}</h4>,
      h3: ({ children }: { children?: ReactNode }) => <h5 className="text-[13.5px] font-semibold text-[#262421] mt-2 mb-1 first:mt-0">{highlightMentions(children, cleanNames, 'h3')}</h5>,
    }
  }, [cleanNames])
  return (
    <div ref={containerRef} className={`text-[13.5px] ${dark ? 'echo-markdown-dark text-[#f3e7d3]' : 'text-[#262421]'} ${className}`}>
      <EchoMarkdown content={text} components={components} />
      {enableQuoteToChat && <BubbleSelectionQuote containerRef={containerRef} dark={dark} />}
    </div>
  )
}, (prev, next) => prev.text === next.text && prev.className === next.className && prev.dark === next.dark && (prev.enableQuoteToChat ?? true) === (next.enableQuoteToChat ?? true) && sameNames(prev.names, next.names))

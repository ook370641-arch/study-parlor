import { memo } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Components } from 'react-markdown'
import { normalizeCjkEmphasis } from '@/lib/markdown-cjk-emphasis'

/** Echo 专用 Markdown 组件映射：项目未启用 @tailwindcss/typography，不依赖空 .prose 类名。 */
export const echoMarkdownComponents: Components = {
  h1: ({ children }) => <h3 className="text-[15px] font-bold text-[#262421] mt-3 mb-2 first:mt-0">{children}</h3>,
  h2: ({ children }) => <h4 className="text-[14px] font-bold text-[#262421] mt-3 mb-1.5 first:mt-0">{children}</h4>,
  h3: ({ children }) => <h5 className="text-[13.5px] font-semibold text-[#262421] mt-2.5 mb-1 first:mt-0">{children}</h5>,
  h4: ({ children }) => <h6 className="text-[13px] font-semibold text-[#262421] mt-2 mb-1 first:mt-0">{children}</h6>,
  p: ({ children }) => <p className="m-0 mb-2 last:mb-0 leading-relaxed">{children}</p>,
  ul: ({ children }) => <ul className="list-disc pl-5 my-1.5 space-y-1 last:mb-0">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal pl-5 my-1.5 space-y-1 last:mb-0">{children}</ol>,
  li: ({ children }) => <li className="leading-relaxed [&>p]:mb-1">{children}</li>,
  blockquote: ({ children }) => <blockquote className="m-0 my-2 pl-3 border-l-2 border-[#c96445]/45 text-[#5f5952]">{children}</blockquote>,
  strong: ({ children }) => <strong className="font-semibold text-[#1f1b17]">{children}</strong>,
  code: ({ className, children, ...props }) => {
    const isBlock = Boolean(className)
    if (isBlock) return <code className={`font-mono text-[12px] ${className || ''}`} {...props}>{children}</code>
    return <code className="font-mono text-[0.9em] bg-[#f1ece3] px-1.5 py-0.5 rounded text-[#8a3b22]" {...props}>{children}</code>
  },
  pre: ({ children }) => <pre className="bg-[#f4f0e9] rounded-lg p-3 overflow-x-auto text-xs my-2 leading-relaxed">{children}</pre>,
  a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer" className="text-[#b44e2d] underline underline-offset-2">{children}</a>,
  hr: () => <hr className="border-0 border-t border-black/10 my-3" />,
  table: ({ children }) => <div className="overflow-x-auto my-2"><table className="text-xs border-collapse w-full">{children}</table></div>,
  th: ({ children }) => <th className="border border-black/10 px-2 py-1 text-left bg-[#f5f1ea] font-semibold">{children}</th>,
  td: ({ children }) => <td className="border border-black/10 px-2 py-1 align-top">{children}</td>,
}

export const EchoMarkdown = memo(function EchoMarkdown({ content, components }: { content: string; components?: Components }) {
  return <Markdown remarkPlugins={[remarkGfm]} components={components || echoMarkdownComponents}>{normalizeCjkEmphasis(content)}</Markdown>
}, (prev, next) => prev.content === next.content && prev.components === next.components)

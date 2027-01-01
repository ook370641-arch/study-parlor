import type { CSSProperties } from 'react'
import type { Components } from 'react-markdown'
import { echoMarkdownComponents } from '../EchoMarkdown'

export function getEchoAssetColors(isAcademic: boolean) {
  return {
    titleCls: isAcademic ? 'text-[#f1e7d7]' : 'text-[#2d261f]',
    bodyCls: isAcademic ? 'text-[#e8dccb]' : 'text-[#3f3932]',
    subText: isAcademic ? 'text-[#a89882]' : 'text-[#857768]',
    mutedCls: isAcademic ? 'text-parchment/55' : 'text-[#7a6f63]',
    dividerCls: isAcademic ? 'border-white/[0.07]' : 'border-black/[0.07]',
    accentText: isAcademic ? 'text-[#f2a487]' : 'text-[#b04a27]',
    hoverRow: isAcademic ? 'hover:bg-white/[0.04]' : 'hover:bg-black/[0.035]',
    selectedRow: isAcademic ? 'bg-[#e07c58]/[0.12]' : 'bg-[#c96445]/[0.09]',
  }
}

function makeEchoMdComponents(isAcademic: boolean): Components {
  const strongCls = isAcademic ? 'font-semibold text-[#f6ead8]' : 'font-semibold text-[#2d261f]'
  const headingCls = isAcademic ? 'text-[#f1e7d7] font-semibold' : 'text-[#2d261f] font-semibold'
  const inlineCodeCls = isAcademic
    ? 'font-mono text-[0.9em] bg-white/[0.08] px-1 py-0.5 rounded text-[#f2a487]'
    : 'font-mono text-[0.9em] bg-black/[0.05] px-1 py-0.5 rounded text-[#9c3f1e]'
  return {
    ...echoMarkdownComponents,
    strong: ({ children }) => <strong className={strongCls}>{children}</strong>,
    h1: ({ children }) => <h3 className={`text-[14px] ${headingCls} mt-2 mb-1 first:mt-0`}>{children}</h3>,
    h2: ({ children }) => <h4 className={`text-[13.5px] ${headingCls} mt-2 mb-1 first:mt-0`}>{children}</h4>,
    h3: ({ children }) => <h5 className={`text-[13px] ${headingCls} mt-1.5 mb-0.5 first:mt-0`}>{children}</h5>,
    h4: ({ children }) => <h6 className={`text-[12.5px] ${headingCls} mt-1.5 mb-0.5 first:mt-0`}>{children}</h6>,
    p: ({ children }) => <p className="m-0 leading-[1.65] break-words">{children}</p>,
    ul: ({ children }) => <ul className="m-0 pl-4 list-disc space-y-1 last:mb-0">{children}</ul>,
    ol: ({ children }) => <ol className="m-0 pl-4 list-decimal space-y-1 last:mb-0">{children}</ol>,
    li: ({ children }) => <li className="leading-[1.65] break-words">{children}</li>,
    blockquote: ({ children }) => (
      <blockquote className={`m-0 pl-2.5 border-l-2 ${isAcademic ? 'border-[#e07c58]/40 text-parchment/80' : 'border-[#c96445]/40 text-[#5f5348]'}`}>{children}</blockquote>
    ),
    code: ({ className, children, ...props }) => className
      ? <code className={`font-mono text-[11.5px] ${className}`} {...props}>{children}</code>
      : <code className={inlineCodeCls} {...props}>{children}</code>,
    pre: ({ children }) => <pre className={`rounded-lg p-2.5 overflow-x-auto text-[11.5px] my-1.5 ${isAcademic ? 'bg-black/25 text-parchment/90' : 'bg-black/[0.04] text-[#3f3932]'}`}>{children}</pre>,
    a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer" className={`underline underline-offset-2 ${isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}`}>{children}</a>,
  }
}

const MD_DARK = makeEchoMdComponents(true)
const MD_LIGHT = makeEchoMdComponents(false)

/** 右栏浮卡/话题/研判专用 Markdown 映射：覆盖默认深色标题与 strong 写死色，保证深浅主题都清晰。引用恒定保证 memo 稳定。 */
export function getEchoAssetMdComponents(isAcademic: boolean): Components {
  return isAcademic ? MD_DARK : MD_LIGHT
}

export const ECHO_PANEL_FONT_FAMILY = '"Source Han Sans SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif'
export const echoNoScaleStyle: CSSProperties = { fontFamily: ECHO_PANEL_FONT_FAMILY, '--echo-font-scale': '1' } as CSSProperties

export function asArray<T>(v: readonly T[] | null | undefined): T[] {
  return Array.isArray(v) ? (v as T[]) : []
}

import { useEffect, useRef, useState } from 'react'
import { useStore } from '@/store'
import { guideProgressParts } from '@/lib/guide-progress'
import { GuideCompass } from './GuideCompass'
import { DemoInfoButton, DemoNotePopover } from '@/components/demo/DemoNotePopover'
import type { DemoNote } from '@/lib/demo-notes'

// 导读位于窄侧栏，字号随阅读字号温和缩放并设上下限，避免 6xl 正文把侧栏撑爆。
const GUIDE_BODY_SIZE = 'clamp(15px, calc(var(--briefing-body-size, 19px) * 0.62), 18px)'
const GUIDE_TERM_SIZE = 'clamp(13px, calc(var(--briefing-body-size, 19px) * 0.52), 15px)'

interface Props {
  theme?: 'academic' | 'newspaper'
  contextType?: string
  embeddedInTabs?: boolean
}

export function GuideSidebar({ theme = 'academic', contextType, embeddedInTabs = false }: Props) {
  const guide = useStore((s) => s.assistantSession?.guide ?? null)
  const sessionContextType = useStore((s) => s.assistantSession?.contextType)
  const guideLoading = useStore((s) => s.assistantSession?.guideLoading ?? false)
  const guideError = useStore((s) => s.assistantSession?.guideError ?? null)
  const guideProgress = useStore((s) => s.assistantSession?.guideProgress ?? null)
  const activeChunkIndex = useStore((s) => s.assistantSession?.activeChunkIndex ?? null)
  const setAssistantActiveChunk = useStore((s) => s.setAssistantActiveChunk)
  const guideScrollToChunkIndex = useStore((s) => s.guideScrollToChunkIndex)
  const setGuideScrollToChunk = useStore((s) => s.setGuideScrollToChunk)
  const generateAssistantGuide = useStore((s) => s.generateAssistantGuide)
  const cancelAssistantGuide = useStore((s) => s.cancelAssistantGuide)
  const isAcademic = theme !== 'newspaper'
  const resolvedContext = contextType ?? sessionContextType
  const isBlogContext = resolvedContext ? /^(anthropic|blog)/.test(resolvedContext) : false
  const emptyGuideText = isBlogContext ? '这篇文章还没有导读' : '这一章还没有导读'
  const accentText = isAcademic ? 'text-ember' : 'text-[#9a3b24]'
  const scrollRef = useRef<HTMLDivElement>(null)
  const [openNote, setOpenNote] = useState<DemoNote['id'] | null>(null)
  const guideInfoRef = useRef<HTMLSpanElement>(null)

  // Scroll guide sidebar to chunk when triggered by article body click
  useEffect(() => {
    if (guideScrollToChunkIndex === null) return
    const container = scrollRef.current
    if (!container) return
    const el = container.querySelector(`[data-chunk-index="${guideScrollToChunkIndex}"]`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
    // Clear after scrolling so the same index can be clicked again
    setGuideScrollToChunk(null)
  }, [guideScrollToChunkIndex, setGuideScrollToChunk])

  return (
    <div className={`relative flex h-full shrink-0 flex-col ${embeddedInTabs ? '' : 'border-l'} ${isAcademic ? 'border-parchment/10 bg-ink/40' : 'border-[#1a1a1a]/10 bg-[#f5f2ed]'}`}>
      <style>{`.guide-info-wrap button[data-testid="demo-info-guide"] { color: ${isAcademic ? '#e8d5b7' : '#4a4038'} !important; }`}</style>
      <div className={embeddedInTabs
        ? `flex h-8 shrink-0 items-center justify-end border-b px-3 ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`
        : `flex items-center justify-between gap-2 px-4 py-2 ${isAcademic ? 'text-parchment/80' : 'text-[#4f443b]'}`}>
        <span className={embeddedInTabs ? 'sr-only' : 'select-none text-xs tracking-widest'}>导读</span>
        <span ref={guideInfoRef} className="contents">
          <span className="guide-info-wrap pointer-events-auto contents">
            <DemoInfoButton
              noteId="guide"
              testId="demo-info-guide"
              size="icon"
              label="导读解决什么问题，它是怎么生成的"
              theme={theme}
              active={openNote === 'guide'}
              onClick={() => setOpenNote((v) => (v === 'guide' ? null : 'guide'))}
            />
          </span>
        </span>
      </div>
      <DemoNotePopover noteId={openNote} anchorRef={guideInfoRef} onClose={() => setOpenNote(null)} theme={theme} />
      {guideLoading && (() => {
          const parts = guideProgressParts(guideProgress)
          return (
        // 加载态独占整栏：罗盘（占据剩余空间）+ 居中状态行。
        // 画作与语录属于正文页（BookReader / AnthropicArticleReader / NoteBoard），
        // 不在这里——侧栏是工具区，不是阅读区。
        <div data-testid="guide-progress" className="flex-1 min-h-0 flex flex-col px-4 pb-5 overflow-y-auto">
          <div className="flex-1 min-h-0 mt-4 flex items-center justify-center">
            <GuideCompass progress={guideProgress} theme={isAcademic ? 'academic' : 'newspaper'} height="auto" />
          </div>
          <div
            role="status"
            aria-live="polite"
            style={{ fontSize: GUIDE_TERM_SIZE, fontVariantNumeric: 'tabular-nums' }}
          className={`mt-4 text-center ${isAcademic ? 'text-parchment/80' : 'text-[#5c5046]'}`}
          >
            <div className="font-serif tracking-[0.08em]">
              <span className={accentText}>{parts.label}</span>
              {parts.detail && <span className={`ml-1 ${isAcademic ? 'text-parchment/80' : 'text-[#5c5046]'}`}> {parts.detail}</span>}
            </div>
            <div className={`mt-1 text-[11px] tracking-[0.12em] ${isAcademic ? 'text-parchment/65' : 'text-[#5c5046]'}`}>
              READING · REMEMBERING
            </div>
            <button
              type="button"
              data-testid="guide-cancel"
              onClick={cancelAssistantGuide}
              className={`mx-auto mt-3 block min-h-7 rounded border px-3 py-1 text-[12px] tracking-normal transition-colors ${isAcademic ? 'border-parchment/25 text-parchment/80 hover:border-ember/60 hover:text-ember' : 'border-[#1a1a1a]/20 text-[#4f443b] hover:border-ember/60'}`}
            >取消</button>
          </div>
        </div>
        )})()}
      {guideError && !guide && (
        <div className={`px-4 text-sm ${accentText}`}>
          <span>未能生成导读，可继续阅读原文。</span>
          <button
            data-testid="guide-retry"
            onClick={() => generateAssistantGuide()}
            className={`mt-2 block min-h-7 rounded border px-3 py-1 text-xs hover:bg-ember/10 transition-colors ${isAcademic ? 'border-ember/40 text-ember' : 'border-[#9a3b24]/40 text-[#9a3b24]'}`}
          >
            重新生成导读
          </button>
        </div>
      )}
      {!guide && !guideLoading && !guideError && (
        <div data-testid="guide-empty" className="flex-1 min-h-0 flex flex-col items-center justify-center px-6 text-center">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" className={`mb-4 h-8 w-8 ${isAcademic ? 'text-parchment/60' : 'text-[#6b5d52]'}`}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 5.5A2.5 2.5 0 0 1 6.5 3H11v16H6.5A2.5 2.5 0 0 0 4 21.5v-16ZM20 5.5A2.5 2.5 0 0 0 17.5 3H13v16h4.5a2.5 2.5 0 0 1 2.5 2.5v-16Z" />
          </svg>
          <p className={`text-[15px] ${isAcademic ? 'text-parchment/85' : 'text-[#3f372f]'}`}>{emptyGuideText}</p>
          <button
            type="button"
            data-testid="guide-generate"
            onClick={() => generateAssistantGuide()}
            className={`mt-4 min-h-8 rounded border px-4 py-1.5 text-xs transition-colors hover:bg-ember/10 ${isAcademic ? 'border-ember/50 text-ember' : 'border-[#9a3b24]/50 text-[#9a3b24]'}`}
          >生成导读</button>
        </div>
      )}
      {guide && (
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 pb-4 space-y-4">
          <div style={{ fontSize: GUIDE_BODY_SIZE }} className={`rounded p-4 leading-relaxed ${isAcademic ? 'bg-ink/60 border border-parchment/10 text-parchment/90' : 'bg-white border border-[#1a1a1a]/10 text-[#1a1a1a]'}`}>
            <strong className={accentText}>背景</strong>：{guide.background}
          </div>
          {guide.chunks.map((chunk, i) => {
            const isActive = activeChunkIndex === i
            return (
              <div
                key={i}
                data-testid="guide-chunk"
                data-chunk-index={i}
                style={{ fontSize: GUIDE_BODY_SIZE }}
                className={`rounded p-4 cursor-default transition-colors ${
                  isAcademic
                    ? `bg-ink/60 border ${isActive ? 'border-ember' : 'border-parchment/10'}`
                    : `bg-white border ${isActive ? 'border-ember' : 'border-[#1a1a1a]/10'}`
                }`}
                onMouseEnter={() => setAssistantActiveChunk(i)}
                onMouseLeave={() => setAssistantActiveChunk(null)}
              >
                <div className={`mb-1 font-medium ${accentText}`}>§{i + 1} {chunk.heading}</div>
                <div className={`leading-relaxed mb-2 ${isAcademic ? 'text-parchment/80' : 'text-[#555]'}`}>{chunk.context ?? chunk.summary}</div>
                {chunk.terms.length > 0 && (
                  <div className={`space-y-1.5 mt-2 pt-2 border-t ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`}>
                    {chunk.terms.map((t, ti) => (
                      <div key={`${i}-${ti}`} data-testid="guide-term" style={{ fontSize: GUIDE_TERM_SIZE }} className={`leading-relaxed ${isAcademic ? 'text-parchment/85' : 'text-[#4f443b]'}`}>
                        <span className={`font-medium ${accentText}`}>{t.term}</span>
                        <span className={`mx-1 ${isAcademic ? 'text-parchment/70' : 'text-[#6b5d52]'}`}>·</span>
                        <span>{t.translation}</span>
                        {t.explanation && <div className={`mt-0.5 ${isAcademic ? 'text-parchment/80' : 'text-[#5c5046]'}`}>{t.explanation}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import { useStore } from '@/store'
import { ArticleDivider } from '@/components/article-assistant/ArticleDivider'
import { WritingAssistantMessages } from './WritingAssistantMessages'
import { WritingAssistantInput } from './WritingAssistantInput'
import { CompanionBoard } from '@/components/writing/CompanionBoard'
import { BrowserPanel } from '@/components/article-assistant/BrowserPanel'
import { BRIEFING_CONTRAST_TOKENS } from '@/lib/briefing-ui-contract'

export function WritingAssistantPanel() {
  const theme = useStore((s) => s.briefingTheme)
  const isAcademic = theme !== 'newspaper'
  const open = useStore((s) => s.writingAssistantOpen)
  const width = useStore((s) => s.writingAssistantWidth)
  const setOpen = useStore((s) => s.setWritingAssistantOpen)
  const setWidth = useStore((s) => s.setWritingAssistantWidth)
  const panelMode = useStore((s) => s.writingPanelMode)
  const setPanelMode = useStore((s) => s.setWritingPanelMode)
  const writingFile = useStore((s) => s.writingFile)
  const [closing, setClosing] = useState(false)
  const closeTimer = useRef<number | null>(null)

  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current) }, [])
  useEffect(() => { if (open) setClosing(false) }, [open])

  const requestClose = () => {
    if (closing) return
    setClosing(true)
    setOpen(false)
    closeTimer.current = window.setTimeout(() => setClosing(false), 200)
  }

  const handleTabListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const modes = (['assistant', 'companion', 'browser'] as const).filter(mode => mode !== 'companion' || Boolean(writingFile))
    const currentIndex = Math.max(0, modes.indexOf(panelMode))
    const nextMode = modes[(currentIndex + (e.key === 'ArrowRight' ? 1 : -1) + modes.length) % modes.length]
    setPanelMode(nextMode)
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-testid="writing-panel-tab-${nextMode}"]`)?.focus()
  }

  return (
    <div data-testid="writing-assistant-panel" className={`relative z-[5] flex h-full shrink-0 ${!open && !closing ? '' : (closing ? 'panel-depart' : 'panel-arise')}`}>
      <ArticleDivider
        collapsed={!open && !closing}
        onToggleCollapse={() => {
          if (open) {
            requestClose()
          } else {
            setOpen(true)
          }
        }}
        onResize={(w) => {
          const maxWidth = window.innerWidth * 0.45
          if (w < 40) {
            if (open) requestClose()
          } else {
            if (!open) setOpen(true)
            setWidth(Math.max(200, Math.min(w, maxWidth)))
          }
        }}
        theme={theme}
      />
      {(open || closing) && (
        <div data-testid="writing-assistant-panel-content" className="h-full overflow-hidden" style={{ width }}>
          <div className={`h-full flex flex-col min-w-0 border-l ${isAcademic ? 'border-parchment/20 bg-[#1a1512] text-parchment' : 'border-[#d8d0c4] text-[#1a1a1a]'}`} style={isAcademic ? undefined : { backgroundColor: BRIEFING_CONTRAST_TOKENS.assistantSurfaceNewspaper }}>
            <div className={`h-10 flex items-center justify-between px-3 border-b shrink-0 ${isAcademic ? 'border-parchment/10' : 'border-black/10'}`}>
              <div role="tablist" aria-label="写作助手面板" className="flex items-center gap-1" onKeyDown={handleTabListKeyDown}>
                <button
                  data-testid="writing-panel-tab-assistant"
                  role="tab"
                  aria-selected={panelMode === 'assistant'}
                  tabIndex={panelMode === 'assistant' ? 0 : -1}
                  className={`text-xs tracking-wider font-serif px-2 py-1 rounded transition-colors ${panelMode === 'assistant' ? (isAcademic ? 'text-ember bg-ember/20' : 'bg-[#8a3a22] text-[#fbeadd]') : (isAcademic ? 'text-parchment/80 hover:text-parchment' : 'text-[#5c5046] hover:text-[#2a1f1a]')}`}
                  onClick={() => setPanelMode('assistant')}
                >
                  助手
                </button>
                <button
                  data-testid="writing-panel-tab-companion"
                  role="tab"
                  aria-selected={panelMode === 'companion'}
                  tabIndex={panelMode === 'companion' ? 0 : -1}
                  className={`text-xs tracking-wider font-serif px-2 py-1 rounded transition-colors ${panelMode === 'companion' ? (isAcademic ? 'text-ember bg-ember/20' : 'bg-[#8a3a22] text-[#fbeadd]') : (isAcademic ? 'text-parchment/80 hover:text-parchment' : 'text-[#5c5046] hover:text-[#2a1f1a]')} disabled:opacity-40 disabled:cursor-not-allowed`}
                  onClick={() => setPanelMode('companion')}
                  disabled={!writingFile}
                >
                  对照
                </button>
                <button
                  data-testid="writing-panel-tab-browser"
                  role="tab"
                  aria-selected={panelMode === 'browser'}
                  tabIndex={panelMode === 'browser' ? 0 : -1}
                  className={`text-xs tracking-wider font-serif px-2 py-1 rounded transition-colors ${panelMode === 'browser' ? (isAcademic ? 'text-ember bg-ember/20' : 'bg-[#8a3a22] text-[#fbeadd]') : (isAcademic ? 'text-parchment/80 hover:text-parchment' : 'text-[#5c5046] hover:text-[#2a1f1a]')}`}
                  onClick={() => setPanelMode('browser')}
                >
                  浏览器
                </button>
              </div>
              <button
                data-testid="writing-assistant-close-btn"
                className={`min-h-7 min-w-7 flex items-center justify-center rounded text-sm leading-none ${isAcademic ? 'text-parchment/80 hover:text-ember' : 'text-[#5c5046] hover:text-[#8a3a22]'}`}
                onClick={() => requestClose()}
                aria-label="关闭"
              >
                ✕
              </button>
            </div>
            {panelMode === 'assistant' ? (
              <>
                <WritingAssistantMessages />
                <WritingAssistantInput />
              </>
            ) : panelMode === 'companion' ? (
              <CompanionBoard />
            ) : (
              <BrowserPanel />
            )}
          </div>
        </div>
      )}
    </div>
  )
}

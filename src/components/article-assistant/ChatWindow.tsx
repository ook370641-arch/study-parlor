import { useEffect, useRef, useState } from 'react'
import { useStore } from '@/store'
import { ANNOTATION_UI_SIZES } from '@/lib/briefing-font-size'
import { CHAT_RAIL_FONT_SCALE } from '@/lib/assistant-md-components'
import { DemoInfoButton, DemoNotePopover } from '@/components/demo/DemoNotePopover'
import type { DemoNote } from '@/lib/demo-notes'
import { ResizeHandles } from './ResizeHandles'
import { ChatMessageList } from './ChatMessageList'

const MIN_W = 260
const MIN_H = 180

export function ChatWindow() {
  const session = useStore((s) => s.assistantSession)
  const sendAssistantMessage = useStore((s) => s.sendAssistantMessage)
  const retryAssistantMessage = useStore((s) => s.retryAssistantMessage)
  const abortAssistantStream = useStore((s) => s.abortAssistantStream)
  const toggleAssistantOpen = useStore((s) => s.toggleAssistantOpen)
  const thinkingEffort = useStore((s) => s.assistantThinkingEffort)
  const cycleAssistantThinkingEffort = useStore((s) => s.cycleAssistantThinkingEffort)
  const placement = useStore((s) => s.assistantPlacement)
  const setAssistantPlacement = useStore((s) => s.setAssistantPlacement)
  const frame = useStore((s) => s.assistantFloatingFrame)
  const setAssistantFloatingFrame = useStore((s) => s.setAssistantFloatingFrame)
  const setAssistantSelection = useStore((s) => s.setAssistantSelection)
  const briefingFontSize = useStore((s) => s.briefingFontSize)
  const theme = useStore((s) => s.briefingTheme) === 'newspaper' ? 'newspaper' : 'academic'
  const isAcademic = theme === 'academic'
  const bodySize = CHAT_RAIL_FONT_SCALE.body
  const uiSmall = ANNOTATION_UI_SIZES[briefingFontSize].small

  const [input, setInput] = useState('')
  const [openNote, setOpenNote] = useState<DemoNote['id'] | null>(null)
  const annoInfoRef = useRef<HTMLSpanElement>(null)
  const searchError = session?.searchError ?? null
  const [searchErrorDismissed, setSearchErrorDismissed] = useState(false)
  useEffect(() => { if (searchError) setSearchErrorDismissed(false) }, [searchError])
  const dragging = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  if (!session || !session.isOpen) return null

  const handleSend = () => {
    const text = input.trim()
    if (!text && !session.pendingSelection) return
    sendAssistantMessage(text)
    setInput('')
    // scroll to bottom after render
    setTimeout(() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }), 50)
  }

  const handleDragStart = (e: React.PointerEvent) => {
    if (placement === 'sidebar' || (e.target as HTMLElement).closest('button')) return
    const el = (e.target as HTMLElement).closest('[data-chat-window]') as HTMLElement | null
    if (!el) return
    const rect = el.getBoundingClientRect()
    dragging.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
    }
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)

    // 拖拽期间只写 transform（不触发 React 重渲），松手时一次性提交 left/top。
    // clamp：标题栏不拖出视口（上 0 / 下 innerHeight-40 / 左右各留 80px 抓取区）。
    const clampPos = (x: number, y: number) => ({
      x: Math.max(-(rect.width - 80), Math.min(x, window.innerWidth - 80)),
      y: Math.max(0, Math.min(y, window.innerHeight - 40)),
    })
    const onMove = (ev: PointerEvent) => {
      if (!dragging.current) return
      const p = clampPos(
        dragging.current.originX + (ev.clientX - dragging.current.startX),
        dragging.current.originY + (ev.clientY - dragging.current.startY)
      )
      el.style.transform = `translate(${p.x - dragging.current.originX}px, ${p.y - dragging.current.originY}px)`
    }
    const onUp = (ev: PointerEvent) => {
      ;(e.target as HTMLElement).releasePointerCapture(e.pointerId)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      if (dragging.current) {
        const p = clampPos(
          dragging.current.originX + (ev.clientX - dragging.current.startX),
          dragging.current.originY + (ev.clientY - dragging.current.startY)
        )
        el.style.transform = ''
        setAssistantFloatingFrame({ ...frame, x: p.x, y: p.y })
      }
      dragging.current = null
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const hasMessages = session.messages.length > 0
  const lastMsg = session.messages.at(-1)
  const showError = session.chatError && !session.streaming && lastMsg?.role === 'assistant' && lastMsg.content.trim() === ''

  return (
    <div
      data-chat-window
      data-testid="article-assistant-chat-window"
      className={placement === 'sidebar'
        ? `chat-window-shell ${isAcademic ? 'bg-[#1a1512] text-parchment' : 'chat-window-newspaper bg-[#faf8f5] text-[#1a1a1a]'} relative flex h-full min-h-0 w-full flex-col`
        : `chat-window-shell ${isAcademic ? 'border-parchment/20 bg-[#1a1512] text-parchment' : 'chat-window-newspaper border-[#d8d0c4] bg-[#faf8f5] text-[#1a1a1a]'} fixed z-50 flex flex-col rounded-sm border shadow-2xl`}
      style={placement === 'sidebar' ? undefined : {
        width: Math.max(MIN_W, frame.width),
        height: Math.max(MIN_H, frame.height),
        right: frame.x === undefined ? 24 : undefined,
        bottom: frame.y === undefined ? 24 : undefined,
        left: frame.x,
        top: frame.y,
      }}
    >
      <style>{`
        .chat-window-shell button[data-testid="demo-info-annotation"] { color: ${isAcademic ? '#e8d5b7' : '#4a4038'} !important; }
        .chat-window-newspaper [class*="text-parchment"] { color: #2a2420 !important; }
        .chat-window-newspaper [class*="border-parchment"] { border-color: rgba(26,26,26,0.14) !important; }
        .chat-window-newspaper [class*="bg-parchment"] { background-color: rgba(26,26,26,0.05) !important; }
      `}</style>
      {/* Title bar - draggable */}
      <div
        className={`flex shrink-0 select-none items-center border-b ${placement === 'sidebar' ? 'h-8 justify-end px-3' : 'h-9 justify-between px-3'} ${isAcademic ? 'border-parchment/10' : 'border-[#d8d0c4]'} ${placement === 'floating' ? 'cursor-move' : ''}`}
        onPointerDown={placement === 'floating' ? handleDragStart : undefined}
      >
        <span data-testid="assistant-chat-title" className={placement === 'sidebar' ? 'sr-only' : `font-serif ${isAcademic ? 'text-parchment/85' : 'text-[#2a2420]'}`} style={{ fontSize: uiSmall }}>旁读</span>
        <div className="flex items-center gap-1">
          <span ref={annoInfoRef} className="contents">
            <DemoInfoButton
              noteId="annotation"
              testId="demo-info-annotation"
              size="icon"
              label="旁注和聊天框有什么不同，它怎么工作"
              theme={theme}
              active={openNote === 'annotation'}
              onClick={() => setOpenNote((v) => (v === 'annotation' ? null : 'annotation'))}
            />
          </span>
          <button
            type="button"
            data-testid="assistant-placement-toggle"
            className={`flex h-7 w-7 items-center justify-center rounded ${isAcademic ? 'text-parchment/80 hover:bg-parchment/10 hover:text-parchment' : 'text-[#3f372f] hover:bg-black/5 hover:text-[#1a1a1a]'}`}
            onClick={() => setAssistantPlacement(placement === 'floating' ? 'sidebar' : 'floating')}
            aria-label={placement === 'floating' ? '停靠到侧栏' : '弹出为浮窗'}
            title={placement === 'floating' ? '停靠到侧栏' : '弹出为浮窗'}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.4">
              {placement === 'floating' ? <path d="M3 4h14v12H3zM11 4v12" /> : <path d="M7 4H3v12h4M11 10h6m-2-2 2 2-2 2" />}
            </svg>
          </button>
          <button
            type="button"
            className={`flex h-7 w-7 items-center justify-center rounded text-sm leading-none ${isAcademic ? 'text-parchment/85 hover:bg-parchment/10 hover:text-ember' : 'text-[#3f372f] hover:bg-black/5 hover:text-[#8a3a3a]'}`}
            onClick={toggleAssistantOpen}
            aria-label="关闭"
          >
            ✕
          </button>
        </div>
      </div>

      <DemoNotePopover noteId={openNote} anchorRef={annoInfoRef} onClose={() => setOpenNote(null)} />

      {searchError && !searchErrorDismissed && (
        <div data-testid="assistant-search-error" className={`mx-2 mt-2 flex shrink-0 items-center gap-2 rounded border px-2 py-1 ${isAcademic ? 'border-ember/40 bg-ember/10 text-parchment/90' : 'border-[#a63f22]/35 bg-[#f7e8e1] text-[#5c2414]'}`} style={{ fontSize: uiSmall }}>
          <span className="flex-1">网络搜索失败，本次回复未联网</span>
          <button data-testid="assistant-search-error-dismiss" aria-label="关闭搜索失败提示" className={`flex h-6 w-6 items-center justify-center leading-none ${isAcademic ? 'text-parchment/80 hover:text-ember' : 'text-[#4f352b] hover:text-[#8a3a3a]'}`} onClick={() => setSearchErrorDismissed(true)}>✕</button>
        </div>
      )}

      {/* Messages area */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-3" style={{ fontSize: bodySize }}>
        {!hasMessages && (
          <div className={`mt-8 text-center ${isAcademic ? 'text-parchment/80' : 'text-[#4f463e]'}`} style={{ fontSize: uiSmall }}>
            直接提问即可；需要学习引导、最新资料或相关博客时，我会自动处理。
          </div>
        )}

        <ChatMessageList messages={session.messages} streaming={session.streaming} briefingFontSize={briefingFontSize} fontScale={CHAT_RAIL_FONT_SCALE} />

        {session.streaming && !session.searchLoading && (
          <div className={`animate-pulse ${isAcademic ? 'text-parchment/80' : 'text-[#4f463e]'}`} style={{ fontSize: uiSmall }}>思考中…</div>
        )}
        {session.searchLoading && session.streaming && (
          <div className={`animate-pulse ${isAcademic ? 'text-parchment/80' : 'text-[#4f463e]'}`} style={{ fontSize: uiSmall }}>搜索并思考中…</div>
        )}

        {showError && (
          <div className={isAcademic ? 'text-ember' : 'text-[#9a3b24]'} style={{ fontSize: uiSmall }}>
            回复失败
            <button
              className="ml-2 underline hover:text-ember"
              onClick={() => retryAssistantMessage()}
            >
              重试
            </button>
          </div>
        )}
      </div>

      {/* Pending selection chip — 挂在历史对话下方、输入框上方 */}
      {session.pendingSelection && (
        <div
          data-testid="pending-selection"
          title={session.pendingSelection}
          className={`relative mx-2 mb-1 max-h-24 shrink-0 overflow-y-auto rounded-r border-l-2 border-ember bg-ember/10 p-2 pr-7 ${isAcademic ? 'text-parchment/90' : 'text-[#2a2420]'}`}
          style={{ fontSize: uiSmall }}
        >
          <div className="opacity-60 mb-1">你选中了：</div>
          "{session.pendingSelection}"
          <button
            data-testid="selection-cancel-btn"
            aria-label="取消选中"
            className={`absolute right-1 top-1 flex h-5 w-5 items-center justify-center leading-none ${isAcademic ? 'text-parchment/80 hover:text-ember' : 'text-[#4f463e]'}`}
            onClick={() => setAssistantSelection('')}
          >
            ✕
          </button>
        </div>
      )}

      {/* Input area：工具行与输入行分离，避免窄栏里工具按钮挤压输入框。 */}
      <div
        data-testid="article-assistant-composer"
        className={`flex shrink-0 flex-col ${isAcademic ? 'border-parchment/10' : 'border-[#d8d0c4]'} border-t ${placement === 'sidebar' ? 'px-3 pt-2 pb-16' : 'py-2 pl-2 pr-14'}`}
      >
        <div className="mb-1.5 flex items-center gap-1">
          <div
            data-testid="assistant-extras"
            className={`items-center gap-1.5 ${placement === 'floating' && frame.width < 320 ? 'hidden' : 'flex'}`}
          >
            <button
              data-testid="article-assistant-thinking-btn"
              className={`relative flex h-8 min-w-8 items-center justify-center rounded px-1 text-sm transition-colors duration-200 disabled:opacity-40 disabled:cursor-not-allowed ${
                thinkingEffort !== 'off' ? (isAcademic ? 'text-sky-400' : 'text-sky-700') : (isAcademic ? 'text-parchment/80 hover:text-parchment' : 'text-[#4f463e] hover:text-[#1a1a1a]')
              }`}
              onClick={cycleAssistantThinkingEffort}
              disabled={session.streaming || session.searchLoading}
              aria-label={`深度思考：${thinkingEffort === 'off' ? '关闭' : thinkingEffort === 'high' ? '高' : '最高'}`}
              title={`深度思考：${thinkingEffort === 'off' ? '关闭' : thinkingEffort === 'high' ? '高' : '最高（MAX）'} — 点击切换`}
            >
              🧠
              {thinkingEffort === 'max' && (
                <span className="absolute -top-1 -right-1 text-[8px] leading-none font-bold">MAX</span>
              )}
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input
            data-testid="article-assistant-input"
            aria-label="旁读提问输入"
            className={`h-10 min-w-0 w-full flex-1 rounded border px-2 text-ellipsis outline-none ${isAcademic ? 'border-parchment/25 bg-[#0c0806] text-parchment placeholder:text-parchment/60 focus:border-ember' : 'border-[#c9c0b4] bg-white text-[#1a1a1a] placeholder:text-[#5c5046] focus:border-[#8a3a3a]'}`}
            style={{ fontSize: '15px', lineHeight: 'normal' }}
            placeholder="提问，或说“带我学懂这篇”……"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleSend()
              }
            }}
          />
          {session.streaming ? (
            <button
              data-testid="article-assistant-stop-btn"
              className={`min-h-8 shrink-0 whitespace-nowrap rounded px-1.5 ${isAcademic ? 'text-ember hover:text-ember/80' : 'text-[#9a3b24]'}`}
              style={{ fontSize: uiSmall }}
              onClick={abortAssistantStream}
            >
              停止
            </button>
          ) : (
            <button
              data-testid="article-assistant-send-btn"
              className={`min-h-8 min-w-11 shrink-0 whitespace-nowrap rounded px-1.5 font-medium ${isAcademic ? 'text-parchment hover:bg-ember/15 hover:text-ember' : 'text-[#2a2420] hover:bg-black/5 hover:text-[#8a3a3a]'}`}
              style={{ fontSize: uiSmall }}
              onClick={() => handleSend()}
            >
              发送
            </button>
          )}
        </div>
      </div>

      {placement === 'floating' && (
        <ResizeHandles
          minWidth={MIN_W}
          minHeight={MIN_H}
          onResize={(next) => {
            setAssistantFloatingFrame({ width: next.width, height: next.height, x: next.x, y: next.y })
          }}
        />
      )}
    </div>
  )
}

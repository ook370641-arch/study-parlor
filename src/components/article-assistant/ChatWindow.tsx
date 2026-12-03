import { useEffect, useRef, useState } from 'react'
import { useStore } from '@/store'
import { ANNOTATION_NOTE_SIZES, ANNOTATION_UI_SIZES } from '@/lib/briefing-font-size'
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
  const bodySize = ANNOTATION_NOTE_SIZES[briefingFontSize]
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
        ? 'relative flex h-full min-h-0 w-full flex-col bg-[#1a1512]'
        : 'fixed z-50 flex flex-col border border-parchment/20 bg-[#1a1512] shadow-2xl rounded-sm'}
      style={placement === 'sidebar' ? undefined : {
        width: Math.max(MIN_W, frame.width),
        height: Math.max(MIN_H, frame.height),
        right: frame.x === undefined ? 24 : undefined,
        bottom: frame.y === undefined ? 24 : undefined,
        left: frame.x,
        top: frame.y,
      }}
    >
      {/* Title bar - draggable */}
      <div
        className={`h-9 flex items-center justify-between px-3 border-b border-parchment/10 select-none shrink-0 ${placement === 'floating' ? 'cursor-move' : ''}`}
        onPointerDown={placement === 'floating' ? handleDragStart : undefined}
      >
        <span className="tracking-[0.2em] text-parchment/80 font-serif" style={{ fontSize: uiSmall }}>旁读 · MARGIN</span>
        <div className="flex items-center gap-1">
          <span ref={annoInfoRef} className="contents">
            <DemoInfoButton
              noteId="annotation"
              testId="demo-info-annotation"
              size="icon"
              label="旁注和聊天框有什么不同，它怎么工作"
              active={openNote === 'annotation'}
              onClick={() => setOpenNote((v) => (v === 'annotation' ? null : 'annotation'))}
            />
          </span>
          <button
            type="button"
            data-testid="assistant-placement-toggle"
            className="text-parchment/45 hover:text-parchment/80 px-1"
            onClick={() => setAssistantPlacement(placement === 'floating' ? 'sidebar' : 'floating')}
            aria-label={placement === 'floating' ? '停靠到侧栏' : '弹出为浮窗'}
            title={placement === 'floating' ? '停靠到侧栏' : '弹出为浮窗'}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.4">
              {placement === 'floating' ? <path d="M3 4h14v12H3zM11 4v12" /> : <path d="M7 4H3v12h4M11 10h6m-2-2 2 2-2 2" />}
            </svg>
          </button>
          <button
            className="text-parchment/60 hover:text-ember text-sm leading-none px-1"
            onClick={toggleAssistantOpen}
            aria-label="关闭"
          >
            ✕
          </button>
        </div>
      </div>

      <DemoNotePopover noteId={openNote} anchorRef={annoInfoRef} onClose={() => setOpenNote(null)} />

      {searchError && !searchErrorDismissed && (
        <div data-testid="assistant-search-error" className="mx-2 mt-2 flex items-center gap-2 rounded border border-ember/40 bg-ember/10 px-2 py-1 text-parchment/80 shrink-0" style={{ fontSize: uiSmall }}>
          <span className="flex-1">网络搜索失败，本次回复未联网</span>
          <button data-testid="assistant-search-error-dismiss" aria-label="关闭搜索失败提示" className="text-parchment/50 hover:text-ember leading-none" onClick={() => setSearchErrorDismissed(true)}>✕</button>
        </div>
      )}

      {/* Messages area */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-3" style={{ fontSize: bodySize }}>
        {!hasMessages && (
          <div className="text-parchment/40 text-center mt-8" style={{ fontSize: uiSmall }}>
            直接提问即可；需要学习引导、最新资料或相关博客时，我会自动处理。
          </div>
        )}

        <ChatMessageList messages={session.messages} streaming={session.streaming} briefingFontSize={briefingFontSize} />

        {session.streaming && !session.searchLoading && (
          <div className="text-parchment/50 animate-pulse" style={{ fontSize: uiSmall }}>思考中…</div>
        )}
        {session.searchLoading && session.streaming && (
          <div className="text-parchment/50 animate-pulse" style={{ fontSize: uiSmall }}>搜索并思考中…</div>
        )}

        {showError && (
          <div className="text-ember/80" style={{ fontSize: uiSmall }}>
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
          className="relative mx-2 mb-1 border-l-2 border-ember bg-ember/10 p-2 pr-6 text-parchment/80 rounded-r shrink-0"
          style={{ fontSize: uiSmall }}
        >
          <div className="opacity-60 mb-1">你选中了：</div>
          "{session.pendingSelection}"
          <button
            data-testid="selection-cancel-btn"
            aria-label="取消选中"
            className="absolute top-1 right-1 text-parchment/50 hover:text-ember leading-none"
            onClick={() => setAssistantSelection('')}
          >
            ✕
          </button>
        </div>
      )}

      {/* Input area：input(min-w-0) 可收缩，发送(shrink-0) 常驻。 */}
      <div className="p-2 border-t border-parchment/10 flex items-center gap-1.5 shrink-0">
        <input
          data-testid="article-assistant-input"
          className="flex-1 min-w-0 bg-[#0c0806] border border-parchment/20 rounded px-2 py-1 text-parchment/90 placeholder:text-parchment/40 outline-none focus:border-ember/50"
          style={{ fontSize: bodySize }}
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
        <div
          data-testid="assistant-extras"
          className={`items-center gap-1.5 ${placement === 'floating' && frame.width < 320 ? 'hidden' : 'flex'}`}
        >
          <button
            data-testid="article-assistant-thinking-btn"
            className={`relative px-1.5 py-1 rounded text-sm transition-colors duration-200 disabled:opacity-30 disabled:cursor-not-allowed ${
              thinkingEffort !== 'off' ? 'text-sky-400' : 'text-parchment/40 hover:text-parchment/70'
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
        {session.streaming ? (
          <button
            data-testid="article-assistant-stop-btn"
            className="shrink-0 text-ember hover:text-ember/80 whitespace-nowrap px-1"
            style={{ fontSize: uiSmall }}
            onClick={abortAssistantStream}
          >
            停止
          </button>
        ) : (
          <button
            data-testid="article-assistant-send-btn"
            className="shrink-0 text-parchment/80 hover:text-ember whitespace-nowrap px-1"
            style={{ fontSize: uiSmall }}
            onClick={() => handleSend()}
          >
            发送
          </button>
        )}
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

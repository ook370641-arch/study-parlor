import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import type { BrowserBounds, BrowserFindResult, BrowserViewState, BriefingTheme } from '@shared/index'

const EMPTY_STATE: BrowserViewState = {
  url: '', title: '', loading: false, canGoBack: false, canGoForward: false, error: null,
}

// 所有 BrowserPanel 共用同一个原生视图，恢复代次也必须跨组件实例共享。
let browserShowGeneration = 0

function boundsFor(element: HTMLElement): BrowserBounds {
  const rect = element.getBoundingClientRect()
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.max(1, Math.round(rect.width)),
    height: Math.max(1, Math.round(rect.height)),
  }
}

function IconButton({ label, testId, disabled, onClick, children, theme = 'academic', pressed, active }: {
  label: string
  testId: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
  theme?: BriefingTheme
  pressed?: boolean
  active?: boolean
}) {
  const isAcademic = theme !== 'newspaper'
  return (
    <button type="button" aria-label={label} title={label} data-testid={testId} disabled={disabled} onClick={onClick} aria-pressed={pressed}
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded text-sm transition-colors disabled:opacity-25 disabled:hover:bg-transparent ${isAcademic
        ? 'text-parchment/60 hover:bg-parchment/10 hover:text-parchment'
        : 'text-[#5e5148] hover:bg-[#1a1a1a]/[0.06] hover:text-[#2a1f1a]'} ${active ? isAcademic ? 'text-ember' : 'text-[#8a3a3a]' : ''}`}>
      {children}
    </button>
  )
}

function favoriteTitle(url: string, title: string): string {
  if (title.trim()) return title.trim()
  try { return new URL(url).hostname || url } catch { return url }
}

export function BrowserPanel({ theme = 'academic' }: { theme?: BriefingTheme }) {
  const browserLastUrl = useStore((state) => state.browserLastUrl)
  const browserFavorites = useStore((state) => state.browserFavorites)
  const toggleBrowserFavorite = useStore((state) => state.toggleBrowserFavorite)
  const removeBrowserFavorite = useStore((state) => state.removeBrowserFavorite)
  const placeholderRef = useRef<HTMLDivElement>(null)
  const addressFocusedRef = useRef(false)
  const [viewState, setViewState] = useState<BrowserViewState>(EMPTY_STATE)
  const [address, setAddress] = useState('')
  const findInputRef = useRef<HTMLInputElement>(null)
  const [findVisible, setFindVisible] = useState(false)
  const [findText, setFindText] = useState('')
  const [findResult, setFindResult] = useState<BrowserFindResult>({ activeMatchOrdinal: 0, matches: 0 })

  const openFind = () => {
    setFindVisible(true)
    requestAnimationFrame(() => {
      findInputRef.current?.focus()
      findInputRef.current?.select()
    })
  }

  const closeFind = () => {
    setFindVisible(false)
    setFindText('')
    setFindResult({ activeMatchOrdinal: 0, matches: 0 })
    void ipc.browserStopFind()
  }

  useEffect(() => {
    const element = placeholderRef.current
    if (!element) return
    let active = true
    const generation = ++browserShowGeneration
    const offState = ipc.onBrowserState((state) => {
      if (!active) return
      setViewState(state)
      if (!addressFocusedRef.current) setAddress(state.url)
    })
    const offFind = ipc.onBrowserFindResult(setFindResult)
    const offShortcut = ipc.onBrowserShortcut((shortcut) => {
      if (shortcut === 'find') openFind()
      else closeFind()
    })
    const updateBounds = () => {
      if (active) void ipc.browserSetBounds(boundsFor(element))
    }
    const observer = new ResizeObserver(updateBounds)
    observer.observe(element)
    window.addEventListener('resize', updateBounds)
    const show = () => {
      void ipc.browserShow({ bounds: boundsFor(element), restoreUrl: browserLastUrl }).then((state) => {
        if (!active) {
          // 仅真正卸载时补隐藏；若已有新 effect，旧回调不得覆盖新一轮恢复。
          if (generation === browserShowGeneration) void ipc.browserHide()
          return
        }
        setViewState(state)
        if (!addressFocusedRef.current) setAddress(state.url)
      }).catch(() => {
        if (active) setViewState((current) => ({ ...current, error: '浏览器启动失败' }))
      })
    }
    if (useStore.getState().notepadOpen) void ipc.browserHide()
    else show()
    const unsubscribe = useStore.subscribe((state, previous) => {
      if (state.notepadOpen === previous.notepadOpen) return
      if (state.notepadOpen) void ipc.browserHide()
      else show()
    })
    return () => {
      active = false
      unsubscribe()
      observer.disconnect()
      window.removeEventListener('resize', updateBounds)
      offState()
      offFind()
      offShortcut()
      void ipc.browserHide()
    }
  }, [])

  const navigate = async (value = address) => {
    if (!value.trim()) return
    const state = await ipc.browserNavigate(value)
    setViewState(state)
    if (!addressFocusedRef.current) setAddress(state.url)
  }

  const isAcademic = theme === 'academic'
  const canFavorite = /^https?:\/\//i.test(viewState.url)
  const favorited = browserFavorites.some(item => item.url === viewState.url)

  return (
    <div
      data-testid="browser-panel"
      className={`relative flex h-full min-h-0 flex-col ${isAcademic ? '' : 'bg-[#f5f2ed]'}`}
      onKeyDown={(event) => {
        if (event.ctrlKey && event.key.toLowerCase() === 'f') {
          event.preventDefault()
          openFind()
        }
      }}
    >
      <form
        className={`flex shrink-0 items-center gap-0.5 border-b p-2 ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`}
        onSubmit={(event) => {
          event.preventDefault()
          void navigate().catch(() => setViewState((current) => ({ ...current, error: '网页加载失败' })))
        }}
      >
        <IconButton theme={theme} label="后退" testId="browser-back" disabled={!viewState.canGoBack} onClick={() => void ipc.browserGoBack()}>←</IconButton>
        <IconButton theme={theme} label="前进" testId="browser-forward" disabled={!viewState.canGoForward} onClick={() => void ipc.browserGoForward()}>→</IconButton>
        <IconButton theme={theme} label="刷新" testId="browser-reload" onClick={() => void ipc.browserReload()}>↻</IconButton>
        <input
          data-testid="browser-address"
          aria-label="网址或搜索关键词"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          onFocus={() => { addressFocusedRef.current = true }}
          onBlur={() => {
            addressFocusedRef.current = false
            setAddress(viewState.url)
          }}
          placeholder="输入网址或搜索"
          spellCheck={false}
          className={`mx-1 h-7 min-w-0 flex-1 rounded border px-2 text-xs outline-none focus:border-ember/60 ${isAcademic ? 'border-parchment/15 bg-black/20 text-parchment/80 placeholder:text-parchment/30' : 'border-[#1a1a1a]/15 bg-white text-[#4b423b] placeholder:text-[#8a7d72]'}`}
        />
        <IconButton
          theme={theme}
          label={favorited ? '取消收藏' : '收藏当前网页'}
          testId="browser-favorite-toggle"
          disabled={!canFavorite}
          pressed={favorited}
          active={favorited}
          onClick={() => toggleBrowserFavorite({ url: viewState.url, title: favoriteTitle(viewState.url, viewState.title), addedAt: new Date().toISOString() })}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill={favorited ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6">
            <path strokeLinecap="round" strokeLinejoin="round" d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9Z" />
          </svg>
        </IconButton>
        {browserFavorites.length > 0 && (
          <div data-testid="browser-favorites-bar" className="flex min-w-0 max-w-[38%] items-center gap-1 overflow-x-auto">
            {browserFavorites.map((favorite, index) => (
              <div key={favorite.url} className={`group flex h-7 shrink-0 items-center rounded border ${isAcademic ? 'border-parchment/15' : 'border-[#1a1a1a]/15'}`}>
                <button
                  type="button"
                  data-testid={`browser-favorite-open-${index}`}
                  title={favorite.title}
                  className={`flex min-w-0 items-center gap-1 px-1.5 py-1 ${isAcademic ? 'text-parchment/65 hover:text-parchment' : 'text-[#5e5148] hover:text-[#2a1f1a]'}`}
                  onClick={() => { void navigate(favorite.url).catch(() => setViewState(current => ({ ...current, error: '网页加载失败' }))) }}
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" className={`h-3 w-3 shrink-0 ${isAcademic ? 'text-ember' : 'text-[#8a3a3a]'}`} fill="currentColor">
                    <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9Z" />
                  </svg>
                  <span className="max-w-20 truncate text-[11px]">{favorite.title}</span>
                </button>
                <button
                  type="button"
                  data-testid={`browser-favorite-delete-${index}`}
                  aria-label={`删除收藏 ${favorite.title}`}
                  title="删除收藏"
                  className={`mr-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded text-[10px] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 ${isAcademic ? 'text-parchment/35 hover:text-ember' : 'text-[#6b5d52] hover:text-[#8a3a3a]'}`}
                  onClick={() => removeBrowserFavorite(favorite.url)}
                >✕</button>
              </div>
            ))}
          </div>
        )}
        <IconButton theme={theme} label="网页内查找" testId="browser-find-open" onClick={openFind}>⌕</IconButton>
        <IconButton theme={theme} label="用系统浏览器打开" testId="browser-open-external" disabled={!viewState.url} onClick={() => void ipc.browserOpenExternal()}>↗</IconButton>
      </form>
      {findVisible && (
        <div className={`flex shrink-0 items-center gap-1 border-b px-2 py-1.5 text-xs ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`}>
          <input
            ref={findInputRef}
            data-testid="browser-find-input"
            aria-label="在网页中查找"
            value={findText}
            onChange={(event) => {
              const text = event.target.value
              setFindText(text)
              if (text) void ipc.browserFind({ text, forward: true, findNext: false })
              else void ipc.browserStopFind()
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                closeFind()
              } else if (event.key === 'Enter' && findText) {
                event.preventDefault()
                void ipc.browserFind({ text: findText, forward: !event.shiftKey, findNext: true })
              }
            }}
            placeholder="查找页面内容"
            className={`h-7 min-w-0 flex-1 rounded border px-2 outline-none focus:border-ember/60 ${isAcademic ? 'border-parchment/15 bg-black/20 text-parchment/80' : 'border-[#1a1a1a]/15 bg-white text-[#4b423b]'}`}
          />
          <span data-testid="browser-find-count" className={`w-12 shrink-0 text-center ${isAcademic ? 'text-parchment/45' : 'text-[#6b5d52]'}`}>
            {findResult.activeMatchOrdinal} / {findResult.matches}
          </span>
          <IconButton theme={theme} label="上一个匹配" testId="browser-find-previous" onClick={() => void ipc.browserFind({ text: findText, forward: false, findNext: true })}>↑</IconButton>
          <IconButton theme={theme} label="下一个匹配" testId="browser-find-next" onClick={() => void ipc.browserFind({ text: findText, forward: true, findNext: true })}>↓</IconButton>
          <IconButton theme={theme} label="关闭查找" testId="browser-find-close" onClick={closeFind}>×</IconButton>
        </div>
      )}
      {viewState.error && (
        <div className="flex shrink-0 items-center gap-2 bg-ember/10 px-3 py-2 text-xs text-ember">
          <span className="min-w-0 flex-1 truncate" title={viewState.error}>{viewState.error}</span>
          <button type="button" className="shrink-0 hover:underline" onClick={() => void navigate(viewState.url || address)}>重试</button>
        </div>
      )}
      <div ref={placeholderRef} data-testid="browser-view-placeholder" className={`min-h-0 flex-1 ${isAcademic ? 'bg-[#17110f]' : 'bg-white'}`} />
    </div>
  )
}

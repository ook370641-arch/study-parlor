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
  const [favoritesOpen, setFavoritesOpen] = useState(false)
  const favoritesButtonRef = useRef<HTMLSpanElement>(null)
  const favoritesPanelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!favoritesOpen) return
    const close = (event: MouseEvent) => {
      const target = event.target as Node
      if (favoritesButtonRef.current?.contains(target) || favoritesPanelRef.current?.contains(target)) return
      setFavoritesOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFavoritesOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [favoritesOpen])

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
    if (useStore.getState().notepadOpen || favoritesOpen) void ipc.browserHide()
    else show()
    const unsubscribe = useStore.subscribe((state, previous) => {
      if (state.notepadOpen === previous.notepadOpen) return
      if (state.notepadOpen || favoritesOpen) void ipc.browserHide()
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
  }, [favoritesOpen])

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
        <span ref={favoritesButtonRef} className="contents">
          <IconButton theme={theme} label="收藏列表" testId="browser-favorites-toggle" pressed={favoritesOpen} active={favoritesOpen} onClick={() => setFavoritesOpen(value => !value)}>
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path strokeLinecap="round" d="M8 6h12M8 12h12M8 18h12" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 4.5h1.5v5L3.75 8.5 3 9.5Z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 14.5h1.5v5L3.75 18.5 3 19.5Z" />
            </svg>
          </IconButton>
        </span>
        <IconButton theme={theme} label="网页内查找" testId="browser-find-open" onClick={openFind}>⌕</IconButton>
        <IconButton theme={theme} label="用系统浏览器打开" testId="browser-open-external" disabled={!viewState.url} onClick={() => void ipc.browserOpenExternal()}>↗</IconButton>
      </form>
      {favoritesOpen && (
        <div
          ref={favoritesPanelRef}
          data-testid="browser-favorites-panel"
          role="dialog"
          aria-label="收藏网页"
          className={`absolute right-2 top-[3.25rem] z-30 max-h-80 w-80 overflow-y-auto rounded-lg border p-1.5 shadow-xl ${isAcademic ? 'border-parchment/15 bg-[#211813]' : 'border-[#1a1a1a]/15 bg-white'}`}
        >
          <div className={`flex items-center justify-between px-2 py-1.5 text-[11px] ${isAcademic ? 'text-parchment/45' : 'text-[#6b5d52]'}`}>
            <span>收藏网页</span><span>{browserFavorites.length} 条</span>
          </div>
          {browserFavorites.length === 0 ? (
            <div data-testid="browser-favorites-empty" className={`px-3 py-6 text-center text-xs ${isAcademic ? 'text-parchment/40' : 'text-[#6b5d52]'}`}>还没有收藏网页</div>
          ) : browserFavorites.map((favorite, index) => (
            <div key={favorite.url} className={`group flex items-center rounded ${isAcademic ? 'hover:bg-parchment/5' : 'hover:bg-[#1a1a1a]/[0.04]'}`}>
              <button
                type="button"
                data-testid={`browser-favorite-open-${index}`}
                className="min-w-0 flex-1 px-2 py-2 text-left"
                onClick={() => {
                  setFavoritesOpen(false)
                  void navigate(favorite.url).catch(() => setViewState(current => ({ ...current, error: '网页加载失败' })))
                }}
              >
                <span className={`block truncate text-xs ${isAcademic ? 'text-parchment/85' : 'text-[#2a1f1a]'}`}>{favorite.title}</span>
                <span className={`mt-0.5 block truncate text-[10px] ${isAcademic ? 'text-parchment/35' : 'text-[#6b5d52]'}`}>{favorite.url}</span>
              </button>
              <button
                type="button"
                data-testid={`browser-favorite-delete-${index}`}
                aria-label={`删除收藏 ${favorite.title}`}
                title="删除收藏"
                className={`mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded ${isAcademic ? 'text-parchment/35 hover:text-ember' : 'text-[#6b5d52] hover:text-[#8a3a3a]'}`}
                onClick={() => removeBrowserFavorite(favorite.url)}
              >✕</button>
            </div>
          ))}
        </div>
      )}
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
          <span className="min-w-0 flex-1 truncate">{viewState.error}</span>
          <button type="button" className="shrink-0 hover:underline" onClick={() => void navigate(viewState.url || address)}>重试</button>
        </div>
      )}
      <div ref={placeholderRef} data-testid="browser-view-placeholder" className={`min-h-0 flex-1 ${isAcademic ? 'bg-[#17110f]' : 'bg-white'}`} />
    </div>
  )
}

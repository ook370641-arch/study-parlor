import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { EchoLocalSearchPreviewMessage, EchoLocalSearchResultItem, EchoLocalSearchSource } from '@shared/echo'
import { ipc } from '@/lib/ipc'
import { useEchoTeamStore } from '@/store/echo-team'
import { buildEchoSearchQuote, resolveEchoSearchHitIndex } from './EchoSidePanel'

const SOURCE_META: { key: EchoLocalSearchSource; label: string; color: string }[] = [
  { key: 'codex', label: 'Codex', color: 'bg-[#e8eef5] text-[#365578]' },
  { key: 'claude', label: 'Claude', color: 'bg-[#f8ece4] text-[#9c4c2c]' },
  { key: 'dsh', label: 'DSH', color: 'bg-[#e9f1eb] text-[#3c6a4d]' },
  { key: 'pi', label: 'Pi', color: 'bg-[#f2ebf8] text-[#6c498a]' },
]

export function LocalSearchModal() {
  const open = useEchoTeamStore(s => s.localSearchOpen)
  const setOpen = useEchoTeamStore(s => s.setLocalSearchOpen)
  const insertRef = useEchoTeamStore(s => s.insertQuotedReference)
  const [query, setQuery] = useState('')
  const [sources, setSources] = useState<EchoLocalSearchSource[]>(['codex', 'claude', 'dsh', 'pi'])
  const [includeSubagents, setIncludeSubagents] = useState(false)
  const [items, setItems] = useState<EchoLocalSearchResultItem[]>([])
  const [meta, setMeta] = useState<{ indexedFiles: number; updatedAt?: string } | null>(null)
  const [searching, setSearching] = useState(false)
  const [preview, setPreview] = useState<{ title: string; isSubagent?: boolean; messages: EchoLocalSearchPreviewMessage[]; source: EchoLocalSearchSource; hitIndex?: number; snippet?: string; queryText?: string } | null>(null)
  const [activeItem, setActiveItem] = useState<EchoLocalSearchResultItem | null>(null)

  if (!open) return null

  const runSearch = async (refresh = false) => {
    setSearching(true)
    try {
      const r = await ipc.echoLocalSearch({ query: query.trim(), sources, includeSubagents, refresh, limit: 30 })
      setItems(r.items)
      setMeta({ indexedFiles: r.indexedFiles, ...(r.updatedAt ? { updatedAt: r.updatedAt } : {}) })
    } finally { setSearching(false) }
  }

  const toggleSource = (s: EchoLocalSearchSource) => {
    const next = sources.includes(s) ? sources.filter(x => x !== s) : [...sources, s]
    setSources(next.length ? next : [s])
  }

  const openPreview = async (it: EchoLocalSearchResultItem) => {
    setActiveItem(it)
    const q = query.trim()
    const r = await ipc.echoLocalSearchPreview({ filePath: it.filePath, source: it.source, ...(q ? { query: q } : {}) })
    setPreview({ title: r.title, ...(r.isSubagent ? { isSubagent: r.isSubagent } : {}), messages: r.messages, source: it.source, ...(r.hitIndex !== undefined ? { hitIndex: r.hitIndex } : {}), snippet: it.snippet, queryText: q })
  }

  const quoteFromPreview = () => {
    if (!preview) return
    const body = buildEchoSearchQuote(preview.messages, {
      hitIndex: preview.hitIndex, snippet: preview.snippet, query: preview.queryText,
      title: preview.title, sourceLabel: SOURCE_LABEL(preview.source),
    })
    insertRef(body)
    setOpen(false)
  }

  return createPortal(
    <div className="fixed inset-0 z-[60] bg-black/35 flex items-center justify-center p-5" onClick={() => setOpen(false)}>
      <div data-testid="echo-local-search-modal" className="bg-[#fdfcf9] text-[#262421] rounded-2xl w-full max-w-5xl h-[82vh] shadow-2xl flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-black/10 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold m-0">本机 Agent 历史会话搜索（只读）</h3>
            <p className="text-xs text-[#8b857c] m-0 mt-0.5">搜索你本机 Codex / Claude Code / DSH / Pi 的历史对话；只查看或手动引用，不接管原会话，也不把 Echo 内 Agent 和你的个人 Codex 混在一起。</p>
          </div>
          <button type="button" data-testid="echo-local-search-close" onClick={() => setOpen(false)} className="text-sm bg-transparent border-none cursor-pointer text-[#8b857c]">✕</button>
        </div>

        <div className="px-5 py-3 border-b border-black/10 bg-[#f7f4ee] space-y-2.5">
          <div className="flex gap-2">
            <input
              data-testid="echo-local-search-input"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') void runSearch() }}
              placeholder='输入关键词，支持 repo:仓库名、path:路径、多个词 AND（例如：注意力 repo:study-parlor）'
              className="flex-1 rounded-xl border border-black/15 bg-white px-3.5 py-2 text-xs outline-none"
            />
            <button type="button" data-testid="echo-local-search-run" disabled={searching} onClick={() => void runSearch()} className="px-4 py-2 rounded-xl bg-[#262421] text-white text-xs border-none cursor-pointer disabled:opacity-50">{searching ? '搜索中…' : '搜索'}</button>
            <button type="button" onClick={() => void runSearch(true)} className="px-3 py-2 rounded-xl bg-white text-xs border border-black/15 cursor-pointer" title="重新读取磁盘最新会话文件">刷新索引</button>
          </div>
          <div className="flex items-center justify-between flex-wrap gap-2 text-xs text-[#6f6a62]">
            <div className="flex items-center gap-3 flex-wrap">
              {SOURCE_META.map(s => (
                <label key={s.key} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={sources.includes(s.key)} onChange={() => toggleSource(s.key)} />
                  <span>{s.label}</span>
                </label>
              ))}
              <label className="inline-flex items-center gap-1.5 cursor-pointer ml-2 border-l border-black/10 pl-3">
                <input data-testid="echo-local-search-subagent" type="checkbox" checked={includeSubagents} onChange={e => setIncludeSubagents(e.target.checked)} />
                <span>包含子代理记录（guardian / 派生子会话等）</span>
              </label>
            </div>
            <span className="text-[11px] text-[#a49e94]">{meta ? `已索引 ${meta.indexedFiles} 个会话文件` : '尚未建立索引'}</span>
          </div>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-[1fr_1fr]">
          <div className="overflow-y-auto p-3 border-r border-black/10 space-y-2" data-testid="echo-local-search-results">
            {items.length === 0 && <div className="text-center text-xs text-[#a49e94] py-12">{searching ? '正在读取本机会话…' : '输入关键词并点击「搜索」开始查找'}</div>}
            {items.map(it => (
              <div
                key={it.key}
                data-testid="echo-local-search-result"
                onClick={() => void openPreview(it)}
                className={`rounded-xl p-3 border cursor-pointer transition-colors ${activeItem?.key === it.key ? 'bg-[#fff7f2] border-[#c96445]/50' : 'bg-white border-black/10 hover:border-black/25'}`}
              >
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <span className={`text-[10.5px] px-2 py-0.5 rounded-full font-medium ${SOURCE_META.find(s => s.key === it.source)?.color}`}>{SOURCE_LABEL(it.source)}</span>
                  {it.isSubagent && <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-[#f3f1ec] text-[#8b857c]">子代理{it.subagentLabel ? ` · ${it.subagentLabel}` : ''}</span>}
                  {it.updatedAt && <span className="text-[10.5px] text-[#a49e94] ml-auto">{it.updatedAt.slice(0, 10)}</span>}
                </div>
                <div className="text-[13px] font-semibold text-[#262421] line-clamp-1">{it.title}</div>
                <div className="text-xs text-[#6f6a62] mt-1 leading-relaxed line-clamp-2">{it.snippet}</div>
                {it.cwd && <div className="text-[10.5px] text-[#a49e94] mt-1 truncate">{it.cwd}</div>}
              </div>
            ))}
          </div>

          <div className="overflow-y-auto p-4 flex flex-col">
            {!preview ? (
              <div className="m-auto text-xs text-[#a49e94] text-center">点击左侧任一会话，在右侧预览原文对话</div>
            ) : (
              <>
                <div className="mb-3 flex items-start justify-between gap-2 pb-3 border-b border-black/10">
                  <div>
                    <div className="font-semibold text-sm">{preview.title}</div>
                    <div className="text-[11px] text-[#8b857c]">只读预览 · 源文件不会被修改</div>
                  </div>
                  <button type="button" data-testid="echo-local-search-quote" onClick={quoteFromPreview} className="px-3 py-1.5 rounded-lg text-xs bg-[#a84627] text-white border-none cursor-pointer shrink-0">引用到当前对话</button>
                </div>
                <div className="space-y-3">
                  {preview.messages.map((m, i, arr) => {
                    const isHit = i === resolveEchoSearchHitIndex(arr, { hitIndex: preview.hitIndex, snippet: preview.snippet, query: preview.queryText })
                    return (
                    <div key={i} data-hit={isHit ? '1' : undefined} className={`rounded-xl p-2.5 text-xs leading-relaxed ${isHit ? 'ring-2 ring-[#a84627]/40 ' : ''}${m.role === 'user' ? 'bg-[#f4f1ea]' : 'bg-white border border-black/5'}`}>
                      <div className="text-[10.5px] font-semibold text-[#8b857c] mb-1">{m.role === 'user' ? '用户' : '助手'}</div>
                      <div className="whitespace-pre-wrap">{m.text}</div>
                    </div>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

function SOURCE_LABEL(k: EchoLocalSearchSource) { return k === 'codex' ? 'Codex' : k === 'claude' ? 'Claude' : k === 'dsh' ? 'DSH' : 'Pi' }

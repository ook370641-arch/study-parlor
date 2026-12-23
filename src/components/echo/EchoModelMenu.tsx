import { useEffect, useRef, useState } from 'react'
import { ipc } from '@/lib/ipc'
import { useEchoStore } from '@/store/echo'

type ModelOption = { id: string; label: string; model: string; models: string[] }

export function EchoModelMenu() {
  const settings = useEchoStore(s => s.settings)
  const modelLabel = useEchoStore(s => s.modelLabel)
  const saveSettings = useEchoStore(s => s.saveSettings)
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<ModelOption[]>([])
  const [activeId, setActiveId] = useState('')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    void Promise.resolve(ipc.echoLlmOptions()).then(res => {
      if (!alive || !res?.options) return
      setOptions(res.options)
      setActiveId(res.activeId)
    }).catch(() => {})
    return () => { alive = false }
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const onDown = (e: MouseEvent) => { if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown) }
  }, [open])

  const followGlobal = settings?.followGlobalModel !== false
  const globalModel = options.find(o => o.id === activeId)?.model || modelLabel || '默认模型'
  const effectiveCfgId = settings?.llmConfigId || activeId
  const effectiveCfg = options.find(o => o.id === effectiveCfgId)
  const label = followGlobal ? globalModel : (settings?.model || effectiveCfg?.model || modelLabel || '默认模型')

  const choose = async (patch: { followGlobalModel: boolean; llmConfigId: string | null; model: string | null }) => {
    if (saving) return
    setSaving(true)
    setErr('')
    try {
      await saveSettings(patch)
      setOpen(false)
    } catch (e) {
      setErr((e as Error)?.message || '模型切换失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div ref={rootRef} className="relative">
      {open && (
        <div role="menu" data-testid="echo-model-menu" className="absolute right-0 bottom-full mb-2 w-80 max-h-80 overflow-y-auto bg-white rounded-2xl border border-black/10 shadow-[0_12px_32px_rgba(0,0,0,0.12)] p-2 z-50 text-left">
          <button
            type="button"
            role="menuitemradio"
            aria-checked={followGlobal}
            data-testid="echo-model-follow-global"
            onClick={() => void choose({ followGlobalModel: true, llmConfigId: null, model: null })}
            className={`w-full flex items-center justify-between gap-2 text-left px-3 py-2 rounded-xl border-none cursor-pointer ${followGlobal ? 'bg-[#f3f1ec]' : 'bg-transparent hover:bg-[#f3f1ec]'}`}
          >
            <span>
              <span className="block text-xs font-medium text-[#262421]">跟随全局模型</span>
              <span className="block text-[11px] text-[#8b857c] mt-0.5">当前：{globalModel}</span>
            </span>
            {followGlobal && <span className="text-xs text-[#c96445]">✓</span>}
          </button>
          <div className="px-3 pt-2.5 pb-1 text-[11px] text-[#a49e94]">已登记模型（仅切换点亮灯火）</div>
          {options.map(opt => {
            const models = Array.from(new Set([opt.model, ...(opt.models ?? [])].filter(Boolean)))
            return models.map((m, i) => {
              const selected = !followGlobal && effectiveCfgId === opt.id && label === m
              return (
                <button
                  key={`${opt.id}-${m}`}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  data-testid={`echo-model-option-${opt.id}-${i}`}
                  onClick={() => void choose({ followGlobalModel: false, llmConfigId: opt.id, model: m })}
                  className={`w-full flex items-center justify-between gap-2 text-left px-3 py-1.5 rounded-lg border-none cursor-pointer ${selected ? 'bg-[#f3f1ec]' : 'bg-transparent hover:bg-[#f3f1ec]'}`}
                >
                  <span className="min-w-0">
                    <span className="block text-xs text-[#262421] truncate">{m}</span>
                    {options.length > 1 && <span className="block text-[10px] text-[#a49e94]">{opt.label}</span>}
                  </span>
                  {selected && <span className="text-xs text-[#c96445]">✓</span>}
                </button>
              )
            })
          })}
          {err && <div className="px-3 py-1.5 text-xs text-[#b04a3a]">{err}</div>}
        </div>
      )}
      <button
        type="button"
        data-testid="echo-model-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        title="切换点亮灯火模型（不影响全局默认模型）"
        onClick={() => setOpen(v => !v)}
        className="flex items-center gap-1 text-xs text-[#8b857c] hover:text-[#262421] bg-transparent border-none cursor-pointer py-1 px-1.5 rounded-lg focus:ring-0 focus:ring-offset-0"
      >
        <span>{label}</span><span className="text-[10px]">▾</span>
      </button>
    </div>
  )
}

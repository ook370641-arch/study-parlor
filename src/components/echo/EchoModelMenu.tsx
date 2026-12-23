import { useEffect, useRef, useState } from 'react'
import { ipc } from '@/lib/ipc'
import { useEchoStore } from '@/store/echo'
import type { EchoModelGroup } from '@shared/echo'
import {
  staticCapabilityForModel, normalizeEffortForCapability, formatModelButtonLabel,
  effortTitle, findCapabilityInGroups,
} from '@/lib/echo-model-capabilities'

export function EchoModelMenu() {
  const settings = useEchoStore(s => s.settings)
  const modelLabel = useEchoStore(s => s.modelLabel)
  const saveSettings = useEchoStore(s => s.saveSettings)
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<'effort' | 'models'>('effort')
  const [groups, setGroups] = useState<EchoModelGroup[]>([])
  const [activeId, setActiveId] = useState('')
  const [loadingCatalog, setLoadingCatalog] = useState(false)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)

  const loadCatalog = async (refresh: boolean) => {
    if (loadingCatalog) return
    setLoadingCatalog(true)
    try {
      if (typeof ipc.echoModelCatalog === 'function') {
        const res = await ipc.echoModelCatalog({ refresh })
        if (res?.groups) {
          setGroups(res.groups)
          setActiveId(res.activeConfigId)
          return
        }
      }
      if (typeof ipc.echoLlmOptions === 'function') {
        const optRes = await ipc.echoLlmOptions()
        if (optRes?.options) {
          setActiveId(optRes.activeId)
          setGroups(optRes.options.map(o => {
            const ids = Array.from(new Set([o.model, ...(o.models ?? [])].filter(Boolean)))
            return { configId: o.id, label: o.label, models: ids.map(staticCapabilityForModel), source: 'fallback' as const }
          }))
        }
      }
    } catch { /* 拉取失败时保留现有列表 */ } finally {
      setLoadingCatalog(false)
    }
  }

  useEffect(() => { void loadCatalog(false) }, [])

  useEffect(() => {
    if (typeof ipc.echoSettingsGet !== 'function') return
    let alive = true
    void Promise.resolve(ipc.echoSettingsGet()).then(s => {
      if (alive && s) useEchoStore.setState({ settings: s })
    }).catch(() => {})
    return () => { alive = false }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const onDown = (e: MouseEvent) => { if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown) }
  }, [open])

  const followGlobal = settings?.followGlobalModel !== false
  const effectiveCfgId = followGlobal ? activeId : (settings?.llmConfigId || activeId)
  const currentModelId = followGlobal ? (modelLabel || groups[0]?.models[0]?.id || 'k3.1-pro') : (settings?.model || modelLabel || 'k3.1-pro')
  const activeGroup = groups.find(g => g.configId === effectiveCfgId)
  const groupCap = activeGroup ? findCapabilityInGroups(currentModelId, [activeGroup]) : null
  const cap = groupCap ?? findCapabilityInGroups(currentModelId, groups) ?? staticCapabilityForModel(currentModelId)
  const currentEffort = normalizeEffortForCapability(settings?.reasoningEffort, cap)
  const efforts = cap.efforts
  const effortIdx = currentEffort ? Math.max(0, efforts.indexOf(currentEffort)) : 0
  const label = formatModelButtonLabel(cap.id, settings?.reasoningEffort, cap)
  const hasFallbackGroup = groups.some(g => g.source === 'fallback')

  const runSave = async (patch: Parameters<typeof saveSettings>[0], closeAfter: boolean) => {
    if (saving) return
    setSaving(true)
    setErr('')
    try {
      await saveSettings(patch)
      if (closeAfter) setOpen(false)
    } catch (e) {
      setErr((e as Error)?.message || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div ref={rootRef} className="relative">
      {open && (
        <div role="dialog" aria-label="模型与思考强度" data-testid="echo-model-menu" className="absolute right-0 bottom-full mb-2 w-72 max-w-[92vw] bg-white rounded-2xl border border-black/10 shadow-[0_12px_32px_rgba(0,0,0,0.14)] p-3 z-50 text-left text-[#262421]">
          {view === 'effort' ? (
            <>
              <div className="text-center pt-1">
                <div data-testid="echo-effort-label" className="text-xs font-medium text-[#262421]">{currentEffort ? effortTitle(currentEffort) : '固定思考'}</div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, efforts.length - 1)}
                  step={1}
                  value={effortIdx}
                  disabled={!efforts.length || saving}
                  data-testid="echo-effort-slider"
                  aria-label="思考强度"
                  onChange={e => {
                    const next = efforts[Number(e.target.value)]
                    if (next) void runSave({ reasoningEffort: next }, false)
                  }}
                  className="w-full mt-2.5 accent-[#c96445] cursor-pointer disabled:cursor-not-allowed"
                />
                {efforts.length > 0 && (
                  <div className={`flex items-center mt-1 ${efforts.length === 1 ? 'justify-center' : 'justify-between'}`}>
                    {efforts.map(lv => (
                      <button
                        key={lv}
                        type="button"
                        disabled={saving}
                        data-testid={`echo-effort-option-${lv}`}
                        aria-pressed={currentEffort === lv}
                        onClick={() => void runSave({ reasoningEffort: lv }, false)}
                        className={`text-[11px] bg-transparent border-none py-1 px-1 cursor-pointer ${currentEffort === lv ? 'font-semibold text-[#262421]' : 'text-[#a49e94]'}`}
                      >{effortTitle(lv)}</button>
                    ))}
                  </div>
                )}
                {!efforts.length && <div data-testid="echo-effort-unsupported" className="text-[10px] text-[#a49e94] mt-1.5">当前模型固定思考，不支持调整档位</div>}
              </div>
              <button
                type="button"
                data-testid="echo-model-open-list"
                onClick={() => setView('models')}
                className="mt-2 w-full flex items-center gap-1 px-1.5 py-1.5 rounded-lg text-xs text-[#5f5952] hover:bg-[#f3f1ec] bg-transparent border-none cursor-pointer"
              >
                <span>{cap.label}</span><span className="text-[#a49e94]">›</span>
              </button>
              <div className="px-1.5 pt-1 text-[10px] text-[#b0aaa0] leading-relaxed">切换模型或思考强度会使上下文缓存失效</div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between px-1 pb-1.5 mb-1 border-b border-black/5">
                <div className="flex items-center gap-1.5">
                  <button type="button" data-testid="echo-model-back" aria-label="返回思考强度" onClick={() => setView('effort')} className="text-xs text-[#8b857c] hover:text-[#262421] bg-transparent border-none cursor-pointer p-1">‹</button>
                  <span className="text-xs font-medium text-[#262421]">选择模型</span>
                </div>
                <button
                  type="button"
                  data-testid="echo-model-refresh"
                  title="从 API 重新获取可用模型"
                  aria-label="刷新模型列表"
                  disabled={loadingCatalog}
                  onClick={() => void loadCatalog(true)}
                  className="text-xs text-[#8b857c] hover:text-[#262421] bg-transparent border-none cursor-pointer px-1.5 py-0.5 disabled:opacity-40"
                >{loadingCatalog ? '…' : '↻'}</button>
              </div>
              <div className="max-h-80 overflow-y-auto pr-0.5">
                {groups.map(g => (
                  <div key={g.configId} className="mb-1">
                    {groups.length > 1 && <div className="px-2 pt-1.5 pb-0.5 text-[10px] font-medium text-[#a49e94]">{g.label}</div>}
                    {g.models.map(m => {
                      const selected = m.id.toLowerCase() === currentModelId.toLowerCase() && (followGlobal || g.configId === effectiveCfgId)
                      return (
                        <button
                          key={`${g.configId}:${m.id}`}
                          type="button"
                          data-testid={`echo-model-item-${g.configId}-${m.id}`}
                          data-model-id={m.id}
                          disabled={saving}
                          onClick={() => void runSave({
                            followGlobalModel: false,
                            llmConfigId: g.configId,
                            model: m.id,
                            reasoningEffort: normalizeEffortForCapability(settings?.reasoningEffort, m),
                          }, true)}
                          className={`w-full flex items-center justify-between gap-2 text-left px-2.5 py-1.5 rounded-xl border-none cursor-pointer ${selected ? 'bg-[#f3f1ec]' : 'bg-transparent hover:bg-[#f3f1ec]'}`}
                        >
                          <span className="min-w-0">
                            <span className="block text-xs font-medium text-[#262421] truncate">{m.label}</span>
                            <span className="block text-[10px] text-[#a49e94]">{m.efforts.length ? `思考档位：${m.efforts.map(effortTitle).join(' / ')}` : '固定思考，不支持调档'}</span>
                          </span>
                          {selected && <span className="text-xs text-[#c96445] shrink-0">✓</span>}
                        </button>
                      )
                    })}
                  </div>
                ))}
                {loadingCatalog && <div className="px-3 py-2 text-[11px] text-[#a49e94]">正在从 API 获取可用模型…</div>}
              </div>
              {hasFallbackGroup && !loadingCatalog && <div className="px-2 pt-1 text-[10px] text-[#a49e94]">部分服务未能在线刷新，展示本地缓存或预置规则</div>}
            </>
          )}
          {err && <div className="px-2 pt-1.5 text-[11px] text-[#b04a3a]">{err}</div>}
        </div>
      )}
      <button
        type="button"
        data-testid="echo-model-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        title="调整思考强度与模型（仅影响点亮灯火）"
        onClick={() => { if (!open) { setView('effort'); setErr('') }; setOpen(v => !v) }}
        className="flex items-center text-xs text-[#5f5952] hover:text-[#262421] bg-transparent border-none cursor-pointer py-1 px-1.5 rounded-lg hover:bg-[#f3f1ec] focus:ring-0 focus:ring-offset-0"
      >{label}</button>
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import { ipc } from '@/lib/ipc'
import { useEchoStore } from '@/store/echo'
import {
  ECHO_EFFORT_LEVELS, supportsEchoEffort, normalizeReasoningEffort, canonicalModelId,
  modelDisplayName, effortTitle, formatModelButtonLabel, buildCuratedModelChoices, type EchoModelOption,
} from '@/lib/echo-model'
import type { EchoReasoningEffort } from '@shared/echo'

export function EchoModelMenu() {
  const settings = useEchoStore(s => s.settings)
  const modelLabel = useEchoStore(s => s.modelLabel)
  const saveSettings = useEchoStore(s => s.saveSettings)
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<'effort' | 'models'>('effort')
  const [options, setOptions] = useState<EchoModelOption[]>([])
  const [activeId, setActiveId] = useState('')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    if (typeof ipc.echoLlmOptions === 'function') {
      void Promise.resolve(ipc.echoLlmOptions()).then(res => {
        if (!alive || !res?.options) return
        setOptions(res.options)
        setActiveId(res.activeId)
      }).catch(() => {})
    }
    if (typeof ipc.echoSettingsGet === 'function') {
      void Promise.resolve(ipc.echoSettingsGet()).then(s => {
        if (alive && s) useEchoStore.setState({ settings: s })
      }).catch(() => {})
    }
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
  const globalModel = options.find(o => o.id === activeId)?.model || modelLabel || 'k3.1-pro'
  const effectiveCfgId = settings?.llmConfigId || activeId
  const effectiveCfg = options.find(o => o.id === effectiveCfgId)
  const currentModel = followGlobal ? globalModel : (settings?.model || effectiveCfg?.model || modelLabel || 'k3.1-pro')
  const currentConfigId = followGlobal ? activeId : effectiveCfgId
  const canEffort = supportsEchoEffort(currentModel)
  const effort = normalizeReasoningEffort(settings?.reasoningEffort, currentModel)
  const effortIdx = ECHO_EFFORT_LEVELS.indexOf(effort)
  const label = formatModelButtonLabel(currentModel, settings?.reasoningEffort)
  const choices = buildCuratedModelChoices(options, activeId, currentModel, currentConfigId)

  const runSave = async (patch: { followGlobalModel?: boolean; llmConfigId?: string | null; model?: string | null; reasoningEffort?: EchoReasoningEffort }, closeAfter: boolean) => {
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

  const chooseEffort = (next: EchoReasoningEffort) => {
    if (!canEffort) return
    void runSave({ reasoningEffort: next }, false)
  }

  return (
    <div ref={rootRef} className="relative">
      {open && (
        <div role="dialog" aria-label="模型与思考强度" data-testid="echo-model-menu" className="absolute right-0 bottom-full mb-2 w-64 bg-white rounded-2xl border border-black/10 shadow-[0_12px_32px_rgba(0,0,0,0.14)] p-3 z-50 text-left text-[#262421]">
          {view === 'effort' ? (
            <>
              <div className="text-center pt-1">
                <div data-testid="echo-effort-label" className="text-xs font-medium text-[#262421]">{canEffort ? effortTitle(effort) : '默认思考'}</div>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={1}
                  value={effortIdx}
                  disabled={!canEffort || saving}
                  data-testid="echo-effort-slider"
                  aria-label="思考强度"
                  onChange={e => chooseEffort(ECHO_EFFORT_LEVELS[Number(e.target.value)])}
                  className="w-full mt-2.5 accent-[#c96445] cursor-pointer disabled:cursor-not-allowed"
                />
                <div className="flex items-center justify-between mt-1">
                  {ECHO_EFFORT_LEVELS.map(lv => (
                    <button
                      key={lv}
                      type="button"
                      disabled={!canEffort || saving}
                      data-testid={`echo-effort-option-${lv}`}
                      aria-pressed={canEffort && effort === lv}
                      onClick={() => chooseEffort(lv)}
                      className={`text-[11px] bg-transparent border-none py-1 px-1 cursor-pointer disabled:cursor-not-allowed ${canEffort && effort === lv ? 'font-semibold text-[#262421]' : 'text-[#a49e94]'}`}
                    >{effortTitle(lv)}</button>
                  ))}
                </div>
                {!canEffort && <div data-testid="echo-effort-unsupported" className="text-[10px] text-[#a49e94] mt-1.5">当前模型不支持三档思考强度</div>}
              </div>
              <button
                type="button"
                data-testid="echo-model-open-list"
                onClick={() => setView('models')}
                className="mt-2 w-full flex items-center gap-1 px-1.5 py-1.5 rounded-lg text-xs text-[#5f5952] hover:bg-[#f3f1ec] bg-transparent border-none cursor-pointer"
              >
                <span>{modelDisplayName(currentModel)}</span><span className="text-[#a49e94]">›</span>
              </button>
              <div className="px-1.5 pt-1 text-[10px] text-[#b0aaa0] leading-relaxed">切换模型或思考强度会使上下文缓存失效</div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-1.5 px-1 pb-1.5 mb-1 border-b border-black/5">
                <button type="button" data-testid="echo-model-back" aria-label="返回思考强度" onClick={() => setView('effort')} className="text-xs text-[#8b857c] hover:text-[#262421] bg-transparent border-none cursor-pointer p-1">‹</button>
                <span className="text-xs font-medium text-[#262421]">选择模型</span>
              </div>
              <div className="space-y-0.5">
                {choices.map((c, i) => {
                  const selected = !followGlobal && canonicalModelId(settings?.model || '') === canonicalModelId(c.model) && (settings?.llmConfigId || activeId) === c.configId
                  return (
                    <button
                      key={c.key}
                      type="button"
                      data-testid={`echo-model-choice-${i}`}
                      disabled={saving}
                      onClick={() => void runSave({ followGlobalModel: false, llmConfigId: c.configId, model: c.model }, true)}
                      className={`w-full flex items-center justify-between gap-2 text-left px-3 py-2 rounded-xl border-none cursor-pointer ${selected ? 'bg-[#f3f1ec]' : 'bg-transparent hover:bg-[#f3f1ec]'}`}
                    >
                      <span className="min-w-0">
                        <span className="block text-xs font-medium text-[#262421]">{c.label}</span>
                        {c.sublabel && choices.length > 2 && i >= 2 ? <span className="block text-[10px] text-[#a49e94]">{c.sublabel}</span> : null}
                      </span>
                      {selected && <span className="text-xs text-[#262421]">✓</span>}
                    </button>
                  )
                })}
              </div>
              <div className="mt-1 pt-1 border-t border-black/5">
                <button
                  type="button"
                  data-testid="echo-model-follow-global"
                  disabled={saving}
                  onClick={() => void runSave({ followGlobalModel: true, llmConfigId: null, model: null }, true)}
                  className={`w-full flex items-center justify-between gap-2 text-left px-3 py-1.5 rounded-xl border-none cursor-pointer ${followGlobal ? 'bg-[#f3f1ec]' : 'bg-transparent hover:bg-[#f3f1ec]'}`}
                >
                  <span>
                    <span className="block text-xs text-[#5f5952]">跟随全局模型</span>
                    <span className="block text-[10px] text-[#a49e94]">{modelDisplayName(globalModel)}</span>
                  </span>
                  {followGlobal && <span className="text-xs text-[#262421]">✓</span>}
                </button>
              </div>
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

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useEchoTeamStore } from '@/store/echo-team'
import { useEchoStore } from '@/store/echo'
import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'
import { getEchoSurface } from '@/lib/echo-surface'
import { EchoAvatar, ECHO_AVATARS } from '../EchoAvatar'
import type { EchoDollState } from '@/lib/echo-doll-state'
import type { EchoAgentProfile, EchoPermissionPreset } from '@shared/echo'

const AVATAR_PREVIEW_STATES: Array<{ state: EchoDollState; label: string }> = [
  { state: 'idle', label: '陪伴' },
  { state: 'warming', label: '热身' },
  { state: 'working', label: '干活' },
  { state: 'thinking', label: '思考' },
  { state: 'resting', label: '小憩' },
  { state: 'celebrating', label: '庆祝' },
]

const EFFORT_LABELS: Record<string, string> = { low: '低（low）', medium: '中（medium）', high: '高（high）', max: '极高（max）' }

type EditorFields = {
  name: string; avatarId: string; specialty: string; soul: string; model: string; effort: string
  permissionPreset: EchoPermissionPreset; includeGlobalProfile: boolean; skillNames: string[]
}
function fieldsFromAgent(a: EchoAgentProfile | null): EditorFields {
  return {
    name: a?.name ?? '', avatarId: a?.avatarId ?? 'bubu', specialty: a?.specialty ?? '',
    soul: a?.soul ?? '', model: a?.model ?? '', effort: a?.reasoningEffort ?? '',
    permissionPreset: a?.permissionPreset ?? 'workspace', includeGlobalProfile: a?.includeGlobalProfile ?? Boolean(a?.isMain),
    skillNames: a ? [...a.skillNames] : ['parlor-notes', 'parlor-books'],
  }
}
function serializeFields(f: EditorFields): string {
  return JSON.stringify({ ...f, skillNames: [...f.skillNames].sort() })
}
function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')).filter(
    el => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true' && (el as HTMLInputElement).type !== 'hidden',
  )
}

export function AgentEditorModal() {
  const editorOpen = useEchoTeamStore(s => s.editorOpen)
  const lastAgentError = useEchoTeamStore(s => s.lastAgentError)
  const isOpen = Boolean(editorOpen)
  const close = useEchoTeamStore(s => s.closeEditor)
  const upsert = useEchoTeamStore(s => s.upsertAgent)
  const del = useEchoTeamStore(s => s.deleteAgent)
  const skills = useEchoStore(s => s.skills)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const surface = getEchoSurface(isAcademic)
  const [models, setModels] = useState<{ id: string; label: string; efforts: string[]; defaultEffort?: string }[]>([])

  const cur = editorOpen?.agent ?? null
  const [name, setName] = useState('')
  const [avatarId, setAvatarId] = useState('bubu')
  const [previewState, setPreviewState] = useState<EchoDollState>('working')
  const [specialty, setSpecialty] = useState('')
  const [soul, setSoul] = useState('')
  const [model, setModel] = useState('')
  const [effort, setEffort] = useState('')
  const [permissionPreset, setPermissionPreset] = useState<EchoPermissionPreset>('workspace')
  const [includeGlobalProfile, setIncludeGlobalProfile] = useState(false)
  const [skillNames, setSkillNames] = useState<string[]>([])
  const [err, setErr] = useState('')
  const [confirmDel, setConfirmDel] = useState(false)
  const [saving, setSaving] = useState(false)
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false)
  const [modelOpen, setModelOpen] = useState(false)
  const [modelFilter, setModelFilter] = useState('')
  const [modelHighlight, setModelHighlight] = useState(0)
  const modelComboRef = useRef<HTMLDivElement | null>(null)
  const modalCardRef = useRef<HTMLDivElement | null>(null)
  const nameInputRef = useRef<HTMLInputElement | null>(null)
  const continueBtnRef = useRef<HTMLButtonElement | null>(null)
  const discardBoxRef = useRef<HTMLDivElement | null>(null)
  const prevDiscardConfirmRef = useRef(false)
  const initialFieldsRef = useRef<string>(serializeFields(fieldsFromAgent(null)))
  const errorRef = useRef<HTMLDivElement | null>(null)

  const isDirty = serializeFields({
    name, avatarId, specialty, soul, model, effort, permissionPreset, includeGlobalProfile, skillNames,
  }) !== initialFieldsRef.current
  const shownErr = err || lastAgentError

  useEffect(() => {
    if (!editorOpen) return
    const base = fieldsFromAgent(editorOpen.agent)
    const d = editorOpen.draft
    const f: EditorFields = d ? {
      ...base,
      name: d.name !== undefined ? d.name : base.name,
      avatarId: d.avatarId !== undefined ? d.avatarId : base.avatarId,
      specialty: d.specialty !== undefined ? d.specialty : base.specialty,
      soul: d.soul !== undefined ? d.soul : base.soul,
      model: d.model !== undefined ? (d.model ?? '') : base.model,
      effort: d.reasoningEffort !== undefined ? (d.reasoningEffort ?? '') : base.effort,
      permissionPreset: d.permissionPreset !== undefined ? d.permissionPreset : base.permissionPreset,
      includeGlobalProfile: d.includeGlobalProfile !== undefined ? d.includeGlobalProfile : base.includeGlobalProfile,
      skillNames: d.skillNames !== undefined ? [...d.skillNames] : base.skillNames,
    } : base
    initialFieldsRef.current = serializeFields(d ? base : f)
    setName(f.name)
    setAvatarId(f.avatarId)
    setPreviewState('working')
    setSpecialty(f.specialty)
    setSoul(f.soul)
    setModel(f.model)
    setEffort(f.effort)
    setPermissionPreset(f.permissionPreset)
    setIncludeGlobalProfile(f.includeGlobalProfile)
    setSkillNames(f.skillNames)
    setErr('')
    setConfirmDel(false)
    setSaving(false)
    setShowDiscardConfirm(false)
    setModelOpen(false)
    setModelFilter('')
    setModelHighlight(0)
    void Promise.resolve(typeof ipc.echoTeamModels === 'function' ? ipc.echoTeamModels() : { models: [] }).then(r => setModels(r?.models || [])).catch(() => {})
  }, [editorOpen])

  useEffect(() => {
    if (!isOpen) return
    const prevActive = document.activeElement as HTMLElement | null
    const t = window.setTimeout(() => {
      const root = modalCardRef.current
      if (!root) return
      const firstField = (root.querySelector('[data-testid="echo-agent-name-input"]:not([disabled])') as HTMLElement | null) || getFocusable(root)[0]
      firstField?.focus()
    }, 0)
    return () => {
      window.clearTimeout(t)
      if (prevActive && prevActive.isConnected && typeof prevActive.focus === 'function') prevActive.focus()
    }
  }, [isOpen])

  useEffect(() => {
    if (showDiscardConfirm) continueBtnRef.current?.focus()
    else if (prevDiscardConfirmRef.current) {
      const root = modalCardRef.current
      const target = (nameInputRef.current && !nameInputRef.current.disabled ? nameInputRef.current : null)
        || root?.querySelector<HTMLElement>('[data-testid="echo-agent-name-input"]:not([disabled])')
        || (root ? getFocusable(root)[0] : null)
      target?.focus()
    }
    prevDiscardConfirmRef.current = showDiscardConfirm
  }, [showDiscardConfirm])

  useEffect(() => {
    const el = modalCardRef.current as (HTMLElement & { inert?: boolean }) | null
    if (!el) return
    try { el.inert = showDiscardConfirm } catch { /* ignore */ }
    return () => { try { el.inert = false } catch { /* ignore */ } }
  }, [showDiscardConfirm])

  useEffect(() => {
    if (!modelOpen) return
    const onDocDown = (e: MouseEvent) => {
      if (modelComboRef.current && !modelComboRef.current.contains(e.target as Node)) setModelOpen(false)
    }
    document.addEventListener('mousedown', onDocDown)
    return () => document.removeEventListener('mousedown', onDocDown)
  }, [modelOpen])

  const modelFilterQuery = modelFilter.trim().toLowerCase()
  const filteredModels = modelFilterQuery
    ? models.filter(m => m.label.toLowerCase().includes(modelFilterQuery) || m.id.toLowerCase().includes(modelFilterQuery))
    : models
  const clampedModelHighlight = filteredModels.length > 0 ? Math.min(Math.max(0, modelHighlight), filteredModels.length - 1) : 0

  useEffect(() => {
    if (!modelOpen) return
    if (modelHighlight !== clampedModelHighlight) setModelHighlight(clampedModelHighlight)
  }, [modelOpen, modelHighlight, clampedModelHighlight])

  useEffect(() => {
    if (!editorOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      if (modelOpen) { setModelOpen(false); return }
      if (showDiscardConfirm) { setShowDiscardConfirm(false); return }
      if (isDirty) { setShowDiscardConfirm(true); return }
      close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [editorOpen, modelOpen, showDiscardConfirm, isDirty, close])

  useEffect(() => {
    if (!shownErr) return
    try { errorRef.current?.scrollIntoView?.({ block: 'nearest' }) } catch { /* ignore */ }
  }, [shownErr])

  if (!editorOpen) return null
  const isMain = Boolean(cur?.isMain)
  const selectedModelInfo = models.find(m => m.id === model.trim())
  const baseEfforts = selectedModelInfo && selectedModelInfo.efforts?.length ? selectedModelInfo.efforts : ['low', 'medium', 'high']
  const effortOptions = Array.from(new Set([...baseEfforts, ...(effort && !baseEfforts.includes(effort) ? [effort] : [])]))

  const inputCls = `w-full rounded-lg border px-3 py-2 text-xs outline-none disabled:opacity-60 ${isAcademic ? 'bg-black/25 text-[#f3e7d3] border-white/15 placeholder:text-parchment/50' : 'bg-white text-[#262421] border-black/15'}`
  const labelCls = `${surface.muted} mb-1 block`

  const requestClose = () => {
    if (isDirty) setShowDiscardConfirm(true)
    else close()
  }

  const chooseModel = (id: string) => {
    setModel(id)
    setModelFilter('')
    setModelOpen(false)
  }

  const toggleSkill = (n: string) => setSkillNames(s => s.includes(n) ? s.filter(x => x !== n) : [...s, n])

  const save = async () => {
    if (!name.trim()) { setErr('请填写成员名字'); return }
    setSaving(true)
    setErr('')
    try {
      const ok = await upsert({
        ...(cur?.id ? { id: cur.id } : {}),
        ...(cur?.isMain ? { isMain: true } : {}),
        name: name.trim(),
        avatarId,
        specialty: specialty.trim(),
        ...(soul.trim() ? { soul: soul.trim() } : {}),
        harness: 'codex',
        model: model.trim() || null,
        reasoningEffort: effort.trim() || null,
        permissionPreset,
        includeGlobalProfile,
        skillNames,
      })
      setSaving(false)
      if (!ok) {
        setErr(useEchoTeamStore.getState().lastAgentError || '保存失败（名字不能与其他成员重复）')
        return
      }
      initialFieldsRef.current = serializeFields({ name, avatarId, specialty, soul, model, effort, permissionPreset, includeGlobalProfile, skillNames })
      useEchoTeamStore.getState().clearError()
      useEchoTeamStore.getState().closeEditor()
      useStore.getState().showToast?.('✓ 已保存成员设置')
    } catch (e) {
      setSaving(false)
      setErr((e as Error)?.message || '保存失败（名字不能与其他成员重复）')
    }
  }

  return createPortal(
    <>
    <div className="fixed inset-0 z-[60] bg-black/35 flex items-center justify-center p-6" onClick={requestClose}>
      <div
        ref={modalCardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="echo-agent-editor-title"
        data-testid="echo-agent-editor-modal"
        style={surface.cardStyle || { backgroundColor: '#fffdf9' }}
        className={`${surface.cardClass} rounded-2xl w-full max-w-2xl max-h-[88vh] overflow-y-auto p-6 shadow-2xl ${surface.text}`}
        onClick={e => e.stopPropagation()}
        onKeyDown={e => {
          if (e.key !== 'Tab' || !modalCardRef.current) return
          if (showDiscardConfirm) {
            const btns = discardBoxRef.current ? Array.from(discardBoxRef.current.querySelectorAll('button')) : []
            if (!btns.length) return
            e.preventDefault()
            const currentEl = e.target instanceof HTMLElement ? e.target : document.activeElement
            const idx = btns.indexOf(currentEl as HTMLButtonElement)
            const nextIdx = idx < 0
              ? (e.shiftKey ? btns.length - 1 : 0)
              : (e.shiftKey ? (idx - 1 + btns.length) % btns.length : (idx + 1) % btns.length)
            btns[nextIdx]?.focus()
            return
          }
          const items = getFocusable(modalCardRef.current)
          if (!items.length) return
          const first = items[0], last = items[items.length - 1]
          const active = document.activeElement
          if (e.shiftKey) {
            if (active === first || !modalCardRef.current.contains(active)) { e.preventDefault(); last.focus() }
          } else if (active === last || !modalCardRef.current.contains(active)) {
            e.preventDefault()
            first.focus()
          }
        }}
      >
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 id="echo-agent-editor-title" className={`text-base font-semibold m-0 ${surface.text}`}>{cur ? (isMain ? '设置主助理' : '编辑团队成员') : '新增团队成员'}</h3>
            <p className={`text-xs mt-1 mb-0 ${surface.muted}`}>成员完整配置：名字、专长、模型与思考强度、权限、技能与人设</p>
          </div>
          <button type="button" aria-label="关闭" onClick={requestClose} className={`text-sm bg-transparent border-none cursor-pointer ${surface.muted}`}>✕</button>
        </div>

        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-4">
            <label className="block">
              <div className={labelCls}>名字（群内唯一，用户用 @名字 点名）</div>
              <input ref={nameInputRef} data-testid="echo-agent-name-input" value={name} onChange={e => setName(e.target.value)} disabled={isMain} placeholder="如：代码专家" className={inputCls} />
            </label>
            <label className="block">
              <div className={labelCls}>专长（注入人设，帮主助理决定什么时候委派它）</div>
              <input data-testid="echo-agent-specialty-input" value={specialty} onChange={e => setSpecialty(e.target.value)} placeholder="如：写代码、查文献、整理采访稿" className={inputCls} />
            </label>
          </div>

          <div data-testid="echo-avatar-wardrobe">
            <div className={`${surface.muted} mb-1.5`}>玩偶衣柜（8 款，旧助理头像自动兼容）</div>
            <div data-testid="echo-avatar-preview-stage" className={`mb-2.5 flex items-center gap-3 rounded-xl px-3 py-2 ${surface.innerClass}`}>
              <EchoAvatar id={avatarId} size={64} state={previewState} />
              <div className="flex-1 min-w-0">
                <div className={`text-[11px] mb-1.5 ${surface.muted}`}>状态预览 · 点胶囊看它切换动作</div>
                <div className="flex flex-wrap gap-1.5">
                  {AVATAR_PREVIEW_STATES.map(opt => (
                    <button
                      key={opt.state}
                      type="button"
                      data-testid={`echo-avatar-preview-state-${opt.state}`}
                      aria-pressed={previewState === opt.state}
                      onClick={() => setPreviewState(opt.state)}
                      className={`px-2 py-1 rounded-full text-[11px] border cursor-pointer transition-colors ${
                        previewState === opt.state
                          ? 'border-[#d97757] bg-[#d97757]/20 font-medium'
                          : `border-transparent ${surface.muted} hover:bg-[#d97757]/10`
                      }`}
                    >{opt.label}</button>
                  ))}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {ECHO_AVATARS.map(a => (
                <button
                  key={a.id} type="button" onClick={() => setAvatarId(a.id)} title={a.label}
                  aria-label={a.label} aria-pressed={avatarId === a.id}
                  className={`flex flex-col items-center gap-1 rounded-xl px-2 py-2 border cursor-pointer transition-colors ${
                    avatarId === a.id
                      ? 'border-[#d97757] bg-[#d97757]/15'
                      : isAcademic ? 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]' : 'border-black/10 bg-white/60 hover:bg-white'
                  }`}
                >
                  <EchoAvatar id={a.id} size={48} />
                  <span className={`text-[11px] leading-tight ${isAcademic ? 'text-parchment/85' : 'text-[#4a3b2e]'}`}>{a.defaultName}</span>
                </button>
              ))}
            </div>
          </div>

          <div className={`grid grid-cols-2 gap-4 rounded-xl p-3 ${surface.innerClass}`}>
            <label className="block">
              <div className={labelCls}>运行引擎</div>
              <select value="codex" disabled className={inputCls}>
                <option value="codex">Codex（本机 codex app-server）</option>
                <option disabled>Claude Code（后续开放）</option>
                <option disabled>DSH（后续开放）</option>
                <option disabled>Pi（后续开放）</option>
              </select>
            </label>
            <label className="block">
              <div className={labelCls}>权限档位</div>
              <select data-testid="echo-agent-permission-select" value={permissionPreset} onChange={e => setPermissionPreset(e.target.value as EchoPermissionPreset)} className={inputCls}>
                <option value="readonly">只读检索（不写文件，可读 Echo 记忆资料）</option>
                <option value="workspace">工作区可写 + 越界审批（默认推荐）</option>
                <option value="trusted-workspace">工作区可写 + 不弹命令审批（仍限目录白名单）</option>
              </select>
              <div className={`mt-1 text-xs ${surface.muted}`}>不同档位决定文件写入与命令是否需要逐次审批</div>
            </label>
            <div className="block" ref={modelComboRef}>
              <div className={labelCls}>模型（留空跟随 Codex 默认）</div>
              <div className="relative" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setModelOpen(false) }}>
                <input
                  data-testid="echo-agent-model-input" role="combobox" aria-label="成员模型" aria-expanded={modelOpen} aria-controls="echo-agent-model-listbox"
                  aria-autocomplete="list" aria-activedescendant={modelOpen && filteredModels.length > 0 ? `echo-agent-model-opt-${clampedModelHighlight}` : undefined} autoComplete="off"
                  value={model}
                  onChange={e => { setModel(e.target.value); setModelFilter(e.target.value); setModelOpen(true); setModelHighlight(0) }}
                  onFocus={() => { setModelFilter(''); setModelOpen(true); setModelHighlight(0) }}
                  onClick={() => { if (!modelOpen) { setModelFilter(''); setModelOpen(true); setModelHighlight(0) } }}
                  onKeyDown={e => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault()
                      if (!modelOpen) { setModelFilter(''); setModelOpen(true) }
                      else setModelHighlight(i => Math.min(i + 1, Math.max(0, filteredModels.length - 1)))
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault()
                      if (modelOpen) setModelHighlight(i => Math.max(0, i - 1))
                    } else if (e.key === 'Enter' && modelOpen && filteredModels[clampedModelHighlight]) {
                      e.preventDefault()
                      e.stopPropagation()
                      chooseModel(filteredModels[clampedModelHighlight].id)
                    }
                  }}
                  placeholder="Codex 默认模型" className={inputCls}
                />
                {modelOpen && (
                  <ul
                    role="listbox" id="echo-agent-model-listbox" data-testid="echo-agent-model-options"
                    onMouseDown={e => e.preventDefault()}
                    className={`absolute left-0 right-0 top-full z-50 mt-1 m-0 p-1 list-none max-h-48 overflow-auto rounded-lg border shadow-lg ${isAcademic ? 'bg-[#211811] border-white/15 text-[#f3e7d3]' : 'bg-white border-black/15 text-[#262421]'}`}
                  >
                    {filteredModels.map((m, idx) => (
                      <li
                        key={m.id} id={`echo-agent-model-opt-${idx}`} role="option" aria-selected={idx === clampedModelHighlight}
                        data-testid={`echo-agent-model-option-${m.id}`}
                        onMouseEnter={() => setModelHighlight(idx)}
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => chooseModel(m.id)}
                        className={`px-2 py-1.5 rounded cursor-pointer text-xs flex items-center justify-between gap-2 ${idx === clampedModelHighlight ? (isAcademic ? 'bg-[#3a281d] text-[#f3e7d3]' : 'bg-[#fbece5] text-[#262421]') : (isAcademic ? 'bg-[#211811] text-[#f3e7d3]' : 'bg-white text-[#262421]')}`}
                      >
                        <span>{m.label}</span><span className={`text-[11px] ${surface.muted}`}>{m.id}</span>
                      </li>
                    ))}
                    {filteredModels.length === 0 && <li className={`px-2 py-2 text-[11px] ${surface.muted}`}>无匹配模型，可直接输入模型名</li>}
                  </ul>
                )}
              </div>
            </div>
            <label className="block">
              <div className={labelCls}>思考强度（留空跟随模型默认）</div>
              <select data-testid="echo-agent-effort-select" value={effort} onChange={e => setEffort(e.target.value)} className={inputCls}>
                <option value="">跟随模型默认</option>
                {effortOptions.map(v => <option key={v} value={v}>{EFFORT_LABELS[v] || v}</option>)}
              </select>
            </label>
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={includeGlobalProfile} onChange={e => setIncludeGlobalProfile(e.target.checked)} />
            <span>注入你的全局卷宗画像（个人背景与偏好）</span>
          </label>

          <div>
            <div className={`${surface.muted} mb-1.5`}>专有技能（只给这个 Agent 挂载勾选的 Echo 技能，停用技能不会带入）</div>
            <div className={`grid grid-cols-2 gap-2 max-h-40 overflow-y-auto rounded-xl p-2.5 ${surface.innerClass}`}>
              {skills.map(s => (
                <label key={s.name} className={`flex items-start gap-2 p-1.5 rounded-lg cursor-pointer ${!s.enabled ? 'opacity-50' : ''}`} title={s.description}>
                  <input type="checkbox" disabled={!s.enabled} checked={skillNames.includes(s.name)} onChange={() => toggleSkill(s.name)} className="mt-0.5" />
                  <span className="leading-snug">{s.title}<span className={`block text-[11px] ${surface.muted}`}>{s.name}</span></span>
                </label>
              ))}
            </div>
          </div>

          <label className="block">
            <div className={labelCls}>人设与工作准则</div>
            <textarea value={soul} onChange={e => setSoul(e.target.value)} rows={5} placeholder="留空则使用默认人设模板" className={`${inputCls} rounded-xl leading-relaxed`} />
            <div className={`mt-1 text-xs ${surface.muted}`}>保存后写入成员的专属人设文件（SOUL.md）</div>
          </label>

          {shownErr && (
            <div
              ref={errorRef}
              role="alert"
              data-testid="echo-agent-editor-error"
              className={`text-xs rounded-lg px-3 py-2 border ${isAcademic ? 'bg-[#b04a3a]/15 text-[#ff9d8a] border-[#b04a3a]/30' : 'bg-[#faf0ed] text-[#9c3f1e] border-[#c96445]/20'}`}
            >{shownErr}</div>
          )}

          <div className={`flex items-center justify-between pt-2 border-t ${surface.divider}`}>
            <div>
              {cur && !isMain && (
                confirmDel
                  ? <button type="button" data-testid="echo-agent-confirm-delete" onClick={() => void del(cur.id)} className="px-3 py-1.5 rounded-lg text-xs bg-[#b04a3a] text-white border-none cursor-pointer">确认删除此 Agent</button>
                  : <button type="button" data-testid="echo-agent-delete" onClick={() => setConfirmDel(true)} className={`px-3 py-1.5 rounded-lg text-xs bg-transparent border cursor-pointer ${isAcademic ? 'text-[#ff9d8a] border-[#ff9d8a]/35' : 'text-[#b04a3a] border-[#b04a3a]/30'}`}>删除成员</button>
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={requestClose} className={`px-4 py-2 rounded-full text-xs border-none cursor-pointer ${surface.secondaryBtn}`}>取消</button>
              <button type="button" data-testid="echo-agent-save" disabled={saving || showDiscardConfirm} onClick={() => void save()} className="px-5 py-2 rounded-full text-xs bg-[#a84627] text-white border-none cursor-pointer disabled:opacity-50">{saving ? '保存中…' : '保存'}</button>
            </div>
          </div>
        </div>
      </div>
    </div>
    {showDiscardConfirm && (
      <div
        className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-6"
        onMouseDown={e => { e.preventDefault(); e.stopPropagation() }}
        onClick={e => e.stopPropagation()}
      >
        <div
          ref={discardBoxRef}
          role="alertdialog"
          aria-modal="true"
          aria-label="放弃未保存修改确认"
          onClick={e => e.stopPropagation()}
          onKeyDown={e => {
            if (e.key === 'Tab') {
              e.stopPropagation()
              const btns = discardBoxRef.current ? Array.from(discardBoxRef.current.querySelectorAll('button')) : []
              if (!btns.length) return
              e.preventDefault()
              const currentEl = e.target instanceof HTMLElement ? e.target : document.activeElement
              const idx = btns.indexOf(currentEl as HTMLButtonElement)
              const nextIdx = idx < 0
                ? (e.shiftKey ? btns.length - 1 : 0)
                : (e.shiftKey ? (idx - 1 + btns.length) % btns.length : (idx + 1) % btns.length)
              btns[nextIdx]?.focus()
            }
          }}
          className={`w-full max-w-md rounded-2xl p-5 shadow-2xl border space-y-4 ${isAcademic ? 'bg-[#3a2419] border-[#e07c58]/40 text-[#f3e7d3]' : 'bg-[#faf0ed] border-[#c96445]/30 text-[#7a2e1d]'}`}
        >
          <p className="m-0 text-sm font-medium">有未保存的修改，确定放弃吗？</p>
          <div className="flex justify-end gap-2">
            <button ref={continueBtnRef} type="button" data-testid="echo-agent-discard-continue" onClick={() => setShowDiscardConfirm(false)} className={`px-3 py-1.5 rounded-full text-xs border-none cursor-pointer ${surface.secondaryBtn}`}>继续编辑</button>
            <button type="button" data-testid="echo-agent-discard-confirm" onClick={() => close()} className="px-3 py-1.5 rounded-full text-xs bg-[#b04a3a] text-white border-none cursor-pointer">放弃修改</button>
          </div>
        </div>
      </div>
    )}
    </>,
    document.body,
  )
}

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useEchoTeamStore } from '@/store/echo-team'
import { useEchoStore } from '@/store/echo'
import { ipc } from '@/lib/ipc'
import { ECHO_AVATARS } from '../EchoAvatar'
import type { EchoPermissionPreset } from '@shared/echo'

export function AgentEditorModal() {
  const editorOpen = useEchoTeamStore(s => s.editorOpen)
  const close = useEchoTeamStore(s => s.closeEditor)
  const upsert = useEchoTeamStore(s => s.upsertAgent)
  const del = useEchoTeamStore(s => s.deleteAgent)
  const skills = useEchoStore(s => s.skills)
  const [models, setModels] = useState<{ id: string; label: string; efforts: string[]; defaultEffort?: string }[]>([])

  const cur = editorOpen?.agent ?? null
  const [name, setName] = useState('')
  const [avatarId, setAvatarId] = useState('bubu')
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
  const [modelOpen, setModelOpen] = useState(false)
  const [modelFilter, setModelFilter] = useState('')
  const [modelHighlight, setModelHighlight] = useState(0)
  const modelComboRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!editorOpen) return
    const a = editorOpen.agent
    setName(a?.name ?? '')
    setAvatarId(a?.avatarId ?? 'bubu')
    setSpecialty(a?.specialty ?? '')
    setSoul(a?.soul ?? '')
    setModel(a?.model ?? '')
    setEffort(a?.reasoningEffort ?? '')
    setPermissionPreset(a?.permissionPreset ?? 'workspace')
    setIncludeGlobalProfile(a?.includeGlobalProfile ?? Boolean(a?.isMain))
    setSkillNames(a ? [...a.skillNames] : ['parlor-notes', 'parlor-books'])
    setErr('')
    setConfirmDel(false)
    setModelOpen(false)
    setModelFilter('')
    setModelHighlight(0)
    void Promise.resolve(typeof ipc.echoTeamModels === 'function' ? ipc.echoTeamModels() : { models: [] }).then(r => setModels(r?.models || [])).catch(() => {})
  }, [editorOpen])

  useEffect(() => {
    if (!modelOpen) return
    const onDocDown = (e: MouseEvent) => {
      if (modelComboRef.current && !modelComboRef.current.contains(e.target as Node)) setModelOpen(false)
    }
    document.addEventListener('mousedown', onDocDown)
    return () => document.removeEventListener('mousedown', onDocDown)
  }, [modelOpen])

  if (!editorOpen) return null
  const isMain = Boolean(cur?.isMain)
  const q = modelFilter.trim().toLowerCase()
  const filteredModels = q ? models.filter(m => m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)) : models
  const selectedModelInfo = models.find(m => m.id === model.trim())
  const baseEfforts = selectedModelInfo && selectedModelInfo.efforts?.length ? selectedModelInfo.efforts : ['low', 'medium', 'high']
  const effortOptions = Array.from(new Set([...baseEfforts, ...(effort && !baseEfforts.includes(effort) ? [effort] : [])]))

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
    if (!ok) setErr(useEchoTeamStore.getState().error || '保存失败（名字不能与其他成员重复）')
    else useEchoTeamStore.getState().clearError()
  }

  return createPortal(
    <div className="fixed inset-0 z-[60] bg-black/35 flex items-center justify-center p-6" onClick={close}>
      <div
        data-testid="echo-agent-editor-modal"
        className="bg-[#fdfcf9] rounded-2xl w-full max-w-2xl max-h-[88vh] overflow-y-auto p-6 shadow-2xl text-[#262421] [&_input]:text-[#262421] [&_select]:text-[#262421] [&_textarea]:text-[#262421]"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-semibold m-0">{cur ? (isMain ? '设置主助理' : '编辑团队成员') : '新增团队成员'}</h3>
            <p className="text-[11px] text-[#6f6a62] mt-1 mb-0">成员完整配置：名字、专长、模型与思考强度、权限、技能与 SOUL 人设</p>
          </div>
          <button type="button" onClick={close} className="text-sm text-[#6f6a62] bg-transparent border-none cursor-pointer">✕</button>
        </div>

        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-4">
            <label className="block">
              <div className="text-[#6f6a62] mb-1">名字（群内唯一，用户用 @名字 点名）</div>
              <input data-testid="echo-agent-name-input" value={name} onChange={e => setName(e.target.value)} disabled={isMain} placeholder="如：代码专家" className="w-full rounded-lg border border-black/15 px-3 py-2 bg-white text-xs disabled:opacity-60" />
            </label>
            <label className="block">
              <div className="text-[#6f6a62] mb-1">专长（注入人设，帮主助理决定什么时候委派它）</div>
              <input data-testid="echo-agent-specialty-input" value={specialty} onChange={e => setSpecialty(e.target.value)} placeholder="如：写代码、查文献、整理采访稿" className="w-full rounded-lg border border-black/15 px-3 py-2 bg-white text-xs" />
            </label>
          </div>

          <div>
            <div className="text-[#6f6a62] mb-1.5">头像</div>
            <div className="flex gap-2">
              {ECHO_AVATARS.map(a => (
                <button key={a.id} type="button" onClick={() => setAvatarId(a.id)} title={a.label} className={`px-2 py-1 rounded-lg border text-xs cursor-pointer ${avatarId === a.id ? 'border-[#c96445] bg-[#fbece5] font-medium' : 'border-black/10 bg-white'}`}>{a.label.slice(0, 2)}</button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 rounded-xl bg-[#f7f4ee] p-3 border border-black/5">
            <label className="block">
              <div className="text-[#6f6a62] mb-1">运行 harness</div>
              <select value="codex" disabled className="w-full rounded-lg border border-black/15 px-2.5 py-2 bg-white text-xs">
                <option value="codex">Codex（本机 codex app-server）</option>
                <option disabled>Claude Code（后续开放）</option>
                <option disabled>DSH（后续开放）</option>
                <option disabled>Pi（后续开放）</option>
              </select>
            </label>
            <label className="block">
              <div className="text-[#6f6a62] mb-1">权限档位（沙箱边界在服务端强制）</div>
              <select data-testid="echo-agent-permission-select" value={permissionPreset} onChange={e => setPermissionPreset(e.target.value as EchoPermissionPreset)} className="w-full rounded-lg border border-black/15 px-2.5 py-2 bg-white text-xs">
                <option value="readonly">只读检索（不写文件，可读 Echo 记忆资料）</option>
                <option value="workspace">工作区可写 + 越界审批（默认推荐）</option>
                <option value="trusted-workspace">工作区可写 + 不弹命令审批（仍限目录白名单）</option>
              </select>
            </label>
            <div className="block" ref={modelComboRef}>
              <div className="text-[#6f6a62] mb-1">模型（留空跟随 Codex 默认）</div>
              <div className="relative" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setModelOpen(false) }}>
                <input
                  data-testid="echo-agent-model-input" role="combobox" aria-expanded={modelOpen} aria-controls="echo-agent-model-listbox"
                  aria-autocomplete="list" autoComplete="off"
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
                    } else if (e.key === 'Enter' && modelOpen && filteredModels[modelHighlight]) {
                      e.preventDefault()
                      e.stopPropagation()
                      chooseModel(filteredModels[modelHighlight].id)
                    } else if (e.key === 'Escape' && modelOpen) {
                      e.preventDefault()
                      e.stopPropagation()
                      setModelOpen(false)
                    }
                  }}
                  placeholder="Codex 默认模型" className="w-full rounded-lg border border-black/15 px-2.5 py-2 bg-white text-xs"
                />
                {modelOpen && (
                  <ul
                    role="listbox" id="echo-agent-model-listbox" data-testid="echo-agent-model-options"
                    onMouseDown={e => e.preventDefault()}
                    className="absolute left-0 right-0 top-full z-50 mt-1 m-0 p-1 list-none max-h-48 overflow-auto rounded-lg border border-black/15 bg-white shadow-lg"
                  >
                    {filteredModels.map((m, idx) => (
                      <li
                        key={m.id} role="option" aria-selected={model === m.id}
                        data-testid={`echo-agent-model-option-${m.id}`}
                        onMouseEnter={() => setModelHighlight(idx)}
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => chooseModel(m.id)}
                        className={`px-2 py-1.5 rounded cursor-pointer text-xs flex items-center justify-between gap-2 ${idx === modelHighlight ? 'bg-[#fbece5] text-[#262421]' : 'bg-white text-[#262421]'}`}
                      >
                        <span>{m.label}</span><span className="text-[11px] text-[#6f6a62]">{m.id}</span>
                      </li>
                    ))}
                    {filteredModels.length === 0 && <li className="px-2 py-2 text-[11px] text-[#6f6a62]">无匹配模型，可直接输入模型名</li>}
                  </ul>
                )}
              </div>
            </div>
            <label className="block">
              <div className="text-[#6f6a62] mb-1">思考强度（留空跟随模型默认）</div>
              <select data-testid="echo-agent-effort-select" value={effort} onChange={e => setEffort(e.target.value)} className="w-full rounded-lg border border-black/15 px-2.5 py-2 bg-white text-xs">
                <option value="">跟随模型默认</option>
                {effortOptions.map(v => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={includeGlobalProfile} onChange={e => setIncludeGlobalProfile(e.target.checked)} />
            <span>注入你的全局卷宗画像（个人背景与偏好）</span>
          </label>

          <div>
            <div className="text-[#6f6a62] mb-1.5">专有技能（只给这个 Agent 挂载勾选的 Echo 技能，停用技能不会带入）</div>
            <div className="grid grid-cols-2 gap-2 max-h-40 overflow-y-auto bg-white rounded-xl border border-black/10 p-2.5">
              {skills.map(s => (
                <label key={s.name} className={`flex items-start gap-2 p-1.5 rounded-lg cursor-pointer ${!s.enabled ? 'opacity-50' : ''}`} title={s.description}>
                  <input type="checkbox" disabled={!s.enabled} checked={skillNames.includes(s.name)} onChange={() => toggleSkill(s.name)} className="mt-0.5" />
                  <span className="leading-snug">{s.title}<span className="block text-[11px] text-[#6f6a62]">{s.name}</span></span>
                </label>
              ))}
            </div>
          </div>

          <label className="block">
            <div className="text-[#6f6a62] mb-1">人设 / 做事规则（写入该 Agent 的 SOUL.md）</div>
            <textarea value={soul} onChange={e => setSoul(e.target.value)} rows={5} placeholder="留空则使用默认人设模板" className="w-full rounded-xl border border-black/15 px-3 py-2 bg-white text-xs leading-relaxed" />
          </label>

          {err && <div data-testid="echo-agent-editor-error" className="text-xs text-[#b04a3a] bg-[#faf0ed] rounded-lg px-3 py-2">{err}</div>}

          <div className="flex items-center justify-between pt-2 border-t border-black/10">
            <div>
              {cur && !isMain && (
                confirmDel
                  ? <button type="button" data-testid="echo-agent-confirm-delete" onClick={() => void del(cur.id)} className="px-3 py-1.5 rounded-lg text-xs bg-[#b04a3a] text-white border-none cursor-pointer">确认删除此 Agent</button>
                  : <button type="button" data-testid="echo-agent-delete" onClick={() => setConfirmDel(true)} className="px-3 py-1.5 rounded-lg text-xs text-[#b04a3a] bg-transparent border border-[#b04a3a]/30 cursor-pointer">删除成员</button>
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={close} className="px-4 py-2 rounded-full text-xs bg-transparent border border-black/15 cursor-pointer">取消</button>
              <button type="button" data-testid="echo-agent-save" disabled={saving} onClick={() => void save()} className="px-5 py-2 rounded-full text-xs bg-[#262421] text-white border-none cursor-pointer disabled:opacity-50">{saving ? '保存中…' : '保存'}</button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { useEchoStore } from '@/store/echo'
import type { EchoSkillMeta } from '@shared/echo'
import {
  ECHO_TOOL_GROUPS, getEchoToolCapabilityTag, getTeamEchoToolDescriptors,
} from '@electron/lib/echo/team/mcp/tools-defs'
import {
  AGENT_FORM_SANS_FONT, effortLabel, type AgentFormDraft,
} from './agentDraft'
import type { TeamModelOption } from './useAgentDraft'
import { agentFormTheme, formFontStyle, FormSwitch, PermissionCards, SectionHeader, type FormTheme } from './formUi'

const GLOBAL_CODEX_EFFORT = 'high'

export function AgentModelSection({
  draft, onChange, isAcademic, models, modelOpen: modelOpenProp, setModelOpen: setModelOpenProp,
}: {
  draft: AgentFormDraft
  onChange: (p: Partial<AgentFormDraft>) => void
  isAcademic: boolean
  models: TeamModelOption[]
  modelOpen?: boolean
  setModelOpen?: (open: boolean) => void
}) {
  const theme = agentFormTheme(isAcademic)
  const [localModelOpen, setLocalModelOpen] = useState(false)
  const modelOpen = modelOpenProp !== undefined ? modelOpenProp : localModelOpen
  const setModelOpen = setModelOpenProp ?? setLocalModelOpen
  const [modelFilter, setModelFilter] = useState('')
  const [modelHighlight, setModelHighlight] = useState(0)
  const modelComboRef = useRef<HTMLDivElement | null>(null)

  const modelFilterQuery = modelFilter.trim().toLowerCase()
  const filteredModels = modelFilterQuery
    ? models.filter(m => m.label.toLowerCase().includes(modelFilterQuery) || m.id.toLowerCase().includes(modelFilterQuery))
    : models
  const clampedHighlight = filteredModels.length > 0 ? Math.min(Math.max(0, modelHighlight), filteredModels.length - 1) : 0
  const selectedModelInfo = models.find(m => m.id === draft.model.trim())
  const defaultEffortValue = selectedModelInfo?.defaultEffort || 'high'
  const baseEfforts = selectedModelInfo?.efforts?.length ? selectedModelInfo.efforts : ['low', 'high', 'max']
  const effortOptions = Array.from(new Set([...baseEfforts, ...(draft.effort && !baseEfforts.includes(draft.effort) ? [draft.effort] : [])]))

  const chooseModel = (id: string) => {
    onChange({ model: id })
    setModelFilter('')
    setModelOpen(false)
  }
  useEffect(() => {
    if (!modelOpen) return
    const onMouseDown = (e: MouseEvent) => {
      if (modelComboRef.current && !modelComboRef.current.contains(e.target as Node)) setModelOpen(false)
    }
    document.addEventListener('mousedown', onMouseDown)
    return () => document.removeEventListener('mousedown', onMouseDown)
  }, [modelOpen])
  const inputCls = `w-full rounded-lg px-3 py-2 text-[12.5px] leading-5 outline-none font-sans transition-colors ${theme.input}`

  return (
    <div style={{ fontFamily: AGENT_FORM_SANS_FONT }} className={`font-sans ${theme.text} space-y-5`}>
      <SectionHeader title="默认模型与思考强度" sub="这里配置的是成员默认值；留空则跟随 Codex 默认模型与默认强度" theme={theme} />
      <div ref={modelComboRef} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setModelOpen(false) }}>
        <div className="flex items-center justify-between mb-2 font-sans">
          <label htmlFor="echo-agent-model-field" className={`text-[12px] font-medium ${theme.label}`}>成员模型</label>
          <span className={`text-[11px] ${theme.muted}`}>可选模型来自本机 Codex 模型目录，也可直接输入模型 id</span>
        </div>
        <div className="relative">
          <input
            id="echo-agent-model-field"
            data-testid="echo-agent-model-input" role="combobox" aria-label="成员模型" aria-expanded={modelOpen} aria-controls="echo-agent-model-listbox"
            aria-autocomplete="list" aria-activedescendant={modelOpen && filteredModels.length > 0 ? `echo-agent-model-opt-${clampedHighlight}` : undefined} autoComplete="off"
            value={draft.model}
            onChange={e => { onChange({ model: e.target.value }); setModelFilter(e.target.value); setModelOpen(true); setModelHighlight(0) }}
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
              } else if (e.key === 'Escape' && modelOpen) {
                e.preventDefault()
                e.stopPropagation()
                setModelOpen(false)
              } else if (e.key === 'Enter' && modelOpen && filteredModels[clampedHighlight]) {
                e.preventDefault()
                e.stopPropagation()
                chooseModel(filteredModels[clampedHighlight].id)
              }
            }}
            placeholder="跟随 Codex 默认模型"
            style={formFontStyle}
            className={inputCls}
          />
          {modelOpen && (
            <ul
              role="listbox" id="echo-agent-model-listbox" data-testid="echo-agent-model-options"
              onMouseDown={e => e.preventDefault()}
              className={`absolute left-0 right-0 top-full z-50 mt-1 m-0 p-1 list-none max-h-48 overflow-auto rounded-xl border shadow-xl ${
                isAcademic ? 'bg-[#211811] border-parchment/15 text-[#f3e7d3]' : 'bg-white border-black/15 text-[#262421]'
              }`}
            >
              {filteredModels.map((m, idx) => (
                <li
                  key={m.id} id={`echo-agent-model-opt-${idx}`} role="option" aria-selected={idx === clampedHighlight}
                  data-testid={`echo-agent-model-option-${m.id}`}
                  onMouseEnter={() => setModelHighlight(idx)}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => chooseModel(m.id)}
                  className={`px-2.5 py-2 rounded-lg cursor-pointer text-[12px] font-sans flex items-center justify-between gap-2 ${
                    idx === clampedHighlight ? (isAcademic ? 'bg-white/15 text-[#f3e7d3]' : 'bg-[#fbece5] text-[#262421]') : 'bg-transparent'
                  }`}
                >
                  <span className="truncate">{m.label}</span><span className={`text-[11px] font-mono truncate ${theme.muted}`}>{m.id}</span>
                </li>
              ))}
              {filteredModels.length === 0 && <li className={`px-2.5 py-2 text-[12px] font-sans ${theme.muted}`}>无匹配模型，可直接输入模型名</li>}
            </ul>
          )}
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-2 font-sans">
          <span className={`text-[12px] font-medium ${theme.label}`}>默认思考强度</span>
          <span className={`text-[11px] ${theme.muted}`}>仅显示该模型支持的档位</span>
        </div>
        <div role="group" aria-label="默认思考强度" className={`flex flex-wrap gap-1.5 rounded-xl p-1.5 ${theme.segWrap}`}>
          <button
            type="button" data-testid="echo-agent-effort-opt-default" aria-pressed={draft.effort === ''}
            onClick={() => onChange({ effort: '' })} style={formFontStyle}
            className={`font-sans px-3 h-8 rounded-lg text-[12px] border-none cursor-pointer transition-colors ${draft.effort === '' ? theme.segActive : `bg-transparent ${theme.muted}`}`}
          >跟随默认（当前 {effortLabel(defaultEffortValue)}）</button>
          {effortOptions.map(v => (
            <button
              key={v} type="button" data-testid={`echo-agent-effort-opt-${v}`} aria-pressed={draft.effort === v}
              onClick={() => onChange({ effort: v })} style={formFontStyle}
              className={`font-sans px-3 h-8 rounded-lg text-[12px] border-none cursor-pointer transition-colors ${draft.effort === v ? theme.segActive : `bg-transparent ${theme.muted}`}`}
            >{effortLabel(v)}</button>
          ))}
        </div>
        <p className={`m-0 mt-2 text-[11.5px] leading-4 font-sans ${theme.muted}`}>
          实际生效预览：{selectedModelInfo ? `${selectedModelInfo.label} · ` : ''}{draft.effort ? effortLabel(draft.effort) : `${effortLabel(defaultEffortValue)}（默认）`}。
        </p>
      </div>

      <div className={`rounded-xl overflow-hidden ${theme.card}`} data-testid="echo-agent-effort-priority">
        <div className={`px-3.5 py-2.5 text-[12.5px] font-semibold font-sans border-b ${isAcademic ? 'border-parchment/10' : 'border-black/[0.08]'}`}>生效优先级（两级）</div>
        <div className={`flex items-center justify-between gap-3 px-3.5 py-3 text-[12px] font-sans border-b ${isAcademic ? 'border-parchment/10' : 'border-black/[0.08]'}`}>
          <span className={theme.sub}><span className="font-mono mr-2 text-[11px]">1</span>本成员默认思考强度（未设置则跟随模型/Codex 默认）</span>
          <span className="font-semibold">{draft.effort ? effortLabel(draft.effort) : '跟随默认'}</span>
        </div>
        <div className="flex items-center justify-between gap-3 px-3.5 py-3 text-[12px] font-sans">
          <span className={theme.sub}><span className="font-mono mr-2 text-[11px]">2</span>Codex 全局默认（~/.codex/config.toml）</span>
          <span className="font-semibold font-mono text-[11.5px]">model_reasoning_effort = {GLOBAL_CODEX_EFFORT}</span>
        </div>
      </div>
      <p className={`m-0 text-[11.5px] leading-4 font-sans ${theme.muted}`}>
        生效链路：成员默认思考强度（留空则跟随模型/Codex 默认）→ Codex 全局默认（~/.codex/config.toml 的 model_reasoning_effort，当前机器为 {GLOBAL_CODEX_EFFORT}）。
      </p>
    </div>
  )
}

export function AgentSkillsSection({
  draft, onChange, isAcademic, skills, onSelectSkill, selectedSkillName,
}: {
  draft: AgentFormDraft
  onChange: (p: Partial<AgentFormDraft>) => void
  isAcademic: boolean
  skills?: EchoSkillMeta[]
  onSelectSkill?: (name: string) => void
  selectedSkillName?: string
}) {
  const storeSkills = useEchoStore(s => s.skills)
  const list = skills ?? storeSkills ?? []
  const theme = agentFormTheme(isAcademic)
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<'all' | 'context' | 'task'>('all')
  const selectedCount = draft.skillNames.length
  const filtered = list.filter(s => {
    if (typeFilter !== 'all' && s.type !== typeFilter) return false
    const q = query.trim().toLowerCase()
    if (!q) return true
    return (s.title || '').toLowerCase().includes(q) || (s.name || '').toLowerCase().includes(q) || (s.description || '').toLowerCase().includes(q)
  })
  const toggle = (name: string) => {
    onChange({ skillNames: draft.skillNames.includes(name) ? draft.skillNames.filter(n => n !== name) : [...draft.skillNames, name] })
  }
  const typeLabel = (t: string) => t === 'context' ? '上下文' : t === 'task' ? '任务' : t

  return (
    <div style={{ fontFamily: AGENT_FORM_SANS_FONT }} className={`font-sans ${theme.text}`}>
      <SectionHeader
        title="专有技能（Echo Skills）"
        right={<span className={theme.muted} data-testid="echo-agent-skill-count">已选 {selectedCount} 项</span>}
        sub="只挂载对这位成员真正有用的技能；上下文类提供检索方法，任务类规定完整作业流程。全局已停用的技能不会带入。"
        theme={theme}
      />
      <div className="flex items-center gap-3 mb-3 flex-wrap">
        <input
          type="text" value={query} onChange={e => setQuery(e.target.value)}
          placeholder="搜索技能名称或用途…" aria-label="搜索技能"
          data-testid="echo-agent-skill-search"
          style={formFontStyle}
          className={`flex-1 min-w-[180px] rounded-lg px-3 py-1.5 text-[12px] leading-5 outline-none font-sans ${theme.input}`}
        />
        <div className={`flex items-center gap-0.5 rounded-lg p-0.5 ${theme.segWrap}`}>
          {([['all', '全部'], ['context', '上下文'], ['task', '任务']] as const).map(([k, label]) => (
            <button
              key={k} type="button" onClick={() => setTypeFilter(k)} aria-pressed={typeFilter === k}
              data-testid={`echo-agent-skill-filter-${k}`}
              style={formFontStyle}
              className={`font-sans px-2.5 h-7 rounded-md text-[12px] border-none cursor-pointer ${typeFilter === k ? theme.segActive : `bg-transparent ${theme.muted}`}`}
            >{label}</button>
          ))}
        </div>
      </div>
      <div className={`rounded-xl overflow-hidden divide-y ${isAcademic ? 'divide-parchment/[0.08]' : 'divide-black/[0.06]'} ${theme.card}`} data-testid="echo-agent-skills-list">
        {filtered.map(s => {
          const checked = draft.skillNames.includes(s.name)
          const isSelected = selectedSkillName === s.name
          return (
            <div
              key={s.name}
              data-testid={`echo-agent-skill-row-${s.name}`}
              onClick={() => { if (onSelectSkill) onSelectSkill(s.name) }}
              title={!s.enabled ? '该技能已在全局停用，停用技能不会带入' : s.description}
              className={`flex items-center gap-3 px-3.5 py-2.5 transition-colors ${
                s.enabled ? '' : 'opacity-50'
              } ${onSelectSkill ? 'cursor-pointer' : ''} ${isSelected ? (isAcademic ? 'bg-white/[0.07]' : 'bg-[#fbece5]/70') : ''}`}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-[12.5px] font-medium font-sans ${theme.text}`}>{s.title}</span>
                  <span className={`text-[11px] font-mono ${theme.muted}`}>{s.name}</span>
                  <span className={`text-[10.5px] font-sans px-1.5 py-0.5 rounded ${isAcademic ? 'bg-white/[0.07] text-parchment/70' : 'bg-black/[0.05] text-[#6f6256]'}`}>{typeLabel(s.type)}</span>
                  {!s.enabled && <span className={`text-[10.5px] font-sans ${theme.muted}`}>（已停用不带入）</span>}
                </div>
                <div className={`mt-0.5 text-[11.5px] font-sans truncate ${theme.muted}`}>{s.description}</div>
              </div>
              <FormSwitch
                checked={checked && s.enabled}
                disabled={!s.enabled}
                onChange={() => toggle(s.name)}
                label={`挂载技能 ${s.title}`}
                testId={`echo-agent-skill-toggle-${s.name}`}
                isAcademic={isAcademic}
              />
            </div>
          )
        })}
        {filtered.length === 0 && <div className={`px-4 py-8 text-center text-[12px] font-sans ${theme.muted}`} data-testid="echo-agent-skill-empty">没有匹配的技能</div>}
      </div>
    </div>
  )
}

export function AgentToolsSection({
  draft, onChange, isAcademic, isMainAgent, onSelectTool, selectedToolName,
}: {
  draft: AgentFormDraft
  onChange: (p: Partial<AgentFormDraft>) => void
  isAcademic: boolean
  isMainAgent: boolean
  onSelectTool?: (name: string) => void
  selectedToolName?: string
}) {
  const globalDisabled = useEchoStore(s => s.settings?.disabledTools)
  const globalKey = (globalDisabled || []).join('|')
  const descriptors = useMemo(() => getTeamEchoToolDescriptors(globalDisabled || []), [globalKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const descMap = useMemo(() => new Map(descriptors.map(d => [d.name, d])), [descriptors])
  const theme: FormTheme = agentFormTheme(isAcademic)
  const isCustom = draft.disabledTools !== null
  const isMain = isMainAgent

  const toggleTool = (toolName: string) => {
    const base = draft.disabledTools === null ? [] : [...draft.disabledTools]
    const memberDisabled = base.includes(toolName)
    const next = memberDisabled ? base.filter(n => n !== toolName) : [...new Set([...base, toolName])]
    onChange({ disabledTools: next })
  }

  return (
    <div style={{ fontFamily: AGENT_FORM_SANS_FONT }} className={`font-sans ${theme.text} space-y-5`}>
      <div>
        <SectionHeader
          title="执行权限档位"
          right={<span className={`font-mono ${theme.muted}`}>permissionPreset</span>}
          sub="决定它能写哪些文件、执行命令时是否向你请求审批（Codex 沙箱与审批策略原生能力）"
          theme={theme}
        />
        <PermissionCards value={draft.permissionPreset} onChange={p => onChange({ permissionPreset: p })} isAcademic={isAcademic} theme={theme} />
      </div>

      <div>
        <SectionHeader
          title="可调用的 Echo 工具"
          sub="Codex 自带的文件/命令工具由上方权限档位管；这里管的是 Echo 提供给它的检索、记录与协作工具。"
          theme={theme}
        />
        <div className={`flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 mb-4 ${theme.card}`} data-testid="echo-agent-tools-scope-bar">
          <div className="min-w-0">
            <div className={`text-[12px] font-semibold font-sans ${theme.text}`}>工具调用范围</div>
            <div className={`mt-0.5 text-[11px] font-sans leading-4 ${theme.muted}`} data-testid="echo-agent-tools-custom-hint">
              {isCustom ? '已为该成员单独定制：在团队全局停用基础上额外停用工具' : '当前跟随团队全局工具开关；点任意工具开关即可单独定制。'}
            </div>
          </div>
          <div className={`flex items-center gap-0.5 rounded-lg p-0.5 shrink-0 ${theme.segWrap}`}>
            <button
              type="button" aria-pressed={!isCustom} data-testid="echo-agent-tools-scope-global"
              onClick={() => onChange({ disabledTools: null })} style={formFontStyle}
              className={`font-sans px-2.5 h-7 rounded-md text-[12px] border-none cursor-pointer ${!isCustom ? theme.segActive : `bg-transparent ${theme.muted}`}`}
            >跟随团队</button>
            <button
              type="button" aria-pressed={isCustom} data-testid="echo-agent-tools-scope-custom"
              onClick={() => { if (!isCustom) onChange({ disabledTools: [] }) }} style={formFontStyle}
              className={`font-sans px-2.5 h-7 rounded-md text-[12px] border-none cursor-pointer ${isCustom ? theme.segActive : `bg-transparent ${theme.muted}`}`}
            >单独定制</button>
          </div>
        </div>

        <div className="space-y-4">
          {ECHO_TOOL_GROUPS.map(group => (
            <div key={group.key}>
              <div className={`flex items-center gap-2 mb-1.5 text-[11.5px] font-medium font-sans ${theme.sub}`}>
                <span>{group.title}</span>
              </div>
              <div className={`rounded-xl overflow-hidden divide-y ${isAcademic ? 'divide-parchment/[0.08]' : 'divide-black/[0.06]'} ${theme.card}`}>
                {group.tools.map(name => {
                  const desc = descMap.get(name)
                  if (!desc) return null
                  const roleLocked = (name === 'invoke_agent' || name === 'propose_agent') && !isMain
                  const teamDisabled = (globalDisabled || []).includes(name)
                  const memberDisabled = Boolean(draft.disabledTools?.includes(name))
                  const effectiveOn = !(roleLocked || teamDisabled || memberDisabled)
                  const locked = roleLocked || teamDisabled
                  const isSelected = selectedToolName === name
                  return (
                    <div
                      key={name}
                      data-testid={`echo-agent-tool-row-${name}`}
                      onClick={() => { if (onSelectTool) onSelectTool(name) }}
                      title={desc.description}
                      className={`flex items-center gap-3 px-3.5 py-2.5 ${onSelectTool ? 'cursor-pointer' : ''} ${isSelected ? (isAcademic ? 'bg-white/[0.07]' : 'bg-[#fbece5]/70') : ''}`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-[12.5px] font-medium font-sans ${theme.text}`}>{desc.label}</span>
                          <span className={`text-[11px] font-mono ${theme.muted}`}>{name}</span>
                          <span className={`text-[10.5px] font-sans px-1.5 py-0.5 rounded ${isAcademic ? 'bg-white/[0.07] text-parchment/70' : 'bg-black/[0.05] text-[#6f6256]'}`}>{getEchoToolCapabilityTag(name)}</span>
                          {teamDisabled && <span className={`text-[10.5px] font-sans ${theme.muted}`} data-testid={`echo-agent-tool-team-lock-${name}`}>团队已停用</span>}
                          {!teamDisabled && roleLocked && <span className={`text-[10.5px] font-sans ${theme.muted}`} data-testid={`echo-agent-tool-role-lock-${name}`}>仅主助理</span>}
                        </div>
                        <div className={`mt-0.5 text-[11.5px] font-sans truncate ${theme.muted}`}>{desc.description}</div>
                      </div>
                      <FormSwitch
                        checked={effectiveOn}
                        disabled={locked}
                        onChange={() => toggleTool(name)}
                        label={`启用工具 ${name}`}
                        testId={`echo-agent-tool-switch-${name}`}
                        isAcademic={isAcademic}
                      />
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

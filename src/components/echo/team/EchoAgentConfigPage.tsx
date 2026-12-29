import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { EchoAvatar } from '../EchoAvatar'
import {
  getTeamEchoToolDescriptors,
} from '@electron/lib/echo/team/mcp/tools-defs'
import {
  AGENT_FORM_SANS_FONT, PERMISSION_OPTIONS, draftFromAgent, draftToUpsertInput,
  effortLabel, permissionTitle, validateAgentDraft,
} from './agent-form/agentDraft'
import { useAgentDraft, useEchoTeamModels } from './agent-form/useAgentDraft'
import { agentFormTheme, formFontStyle, FormSwitch } from './agent-form/formUi'
import { AgentSoulSection } from './agent-form/BasicSoulSections'
import { AgentModelSection, AgentSkillsSection, AgentToolsSection } from './agent-form/ModelSkillsToolsSections'
import type { EchoAgentProfile } from '@shared/echo'

type ConfigTabKey = 'overview' | 'model' | 'soul' | 'skills' | 'tools'
const CONFIG_TABS: Array<{ key: ConfigTabKey; label: string }> = [
  { key: 'overview', label: '概览' },
  { key: 'model', label: '模型与强度' },
  { key: 'soul', label: '人设 SOUL' },
  { key: 'skills', label: '技能' },
  { key: 'tools', label: '工具与权限' },
]

export function EchoAgentConfigPage() {
  const agentConfigPage = useEchoTeamStore(s => s.agentConfigPage)
  const agents = useEchoTeamStore(s => s.agents)
  const agent = agentConfigPage ? agents.find(a => a.id === agentConfigPage.agentId) : undefined
  if (!agentConfigPage || !agent) return null
  return (
    <ConfigPageBody
      key={`${agent.id}:${JSON.stringify(agentConfigPage.draftOverride || {})}`}
      agent={agent}
      returnTarget={agentConfigPage.returnTarget}
      draftOverride={agentConfigPage.draftOverride}
    />
  )
}

function ConfigPageBody({
  agent, returnTarget, draftOverride,
}: {
  agent: EchoAgentProfile
  returnTarget: string
  draftOverride?: Partial<EchoAgentProfile>
}) {
  const agents = useEchoTeamStore(s => s.agents)
  const activeTarget = useEchoTeamStore(s => s.activeTarget)
  const skills = useEchoStore(s => s.skills) || []
  const globalDisabled = useEchoStore(s => s.settings?.disabledTools) || []
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const theme = agentFormTheme(isAcademic)
  const models = useEchoTeamModels(true)

  const { draft, isDirty, updateDraft, resetDraft, markSaved } = useAgentDraft(agent, draftOverride)
  const [tab, setTab] = useState<ConfigTabKey>('overview')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const [modelOpen, setModelOpen] = useState(false)
  const [selectedSkillName, setSelectedSkillName] = useState('')
  const [selectedToolName, setSelectedToolName] = useState('search_parlor_context')
  const [leavePromptOpen, setLeavePromptOpen] = useState(false)

  const isDirtyRef = useRef(isDirty)
  isDirtyRef.current = isDirty
  const pendingLeaveRef = useRef<(() => void) | null>(null)
  const lastUpdatedAtRef = useRef(agent.updatedAt)

  useEffect(() => {
    const st = useEchoTeamStore.getState()
    st.registerConfigPageLeaveGuard(action => {
      if (!isDirtyRef.current) { action(); return }
      pendingLeaveRef.current = action
      setLeavePromptOpen(true)
    })
    return () => st.registerConfigPageLeaveGuard(null)
  }, [])

  useEffect(() => {
    if (agent.updatedAt !== lastUpdatedAtRef.current) {
      lastUpdatedAtRef.current = agent.updatedAt
      markSaved(draftFromAgent(agent))
    }
  }, [agent, markSaved])

  const guardLeave = (action: () => void) => {
    if (isDirty) {
      pendingLeaveRef.current = action
      setLeavePromptOpen(true)
    } else action()
  }

  const leaveToSession = (target: string) => {
    const st = useEchoTeamStore.getState()
    st.closeAgentConfigPage()
    st.selectTarget(target)
    useEchoStore.getState().setTab('chat')
  }

  const save = async () => {
    const vErr = validateAgentDraft(draft, agents, agent.id)
    if (vErr) { setErr(vErr); return }
    setSaving(true)
    setErr('')
    const ok = await useEchoTeamStore.getState().upsertAgent(draftToUpsertInput(draft, agent))
    setSaving(false)
    if (!ok) {
      setErr(useEchoTeamStore.getState().lastAgentError || '保存失败')
      return
    }
    const updated = useEchoTeamStore.getState().agents.find(a => a.id === agent.id)
    if (updated) {
      lastUpdatedAtRef.current = updated.updatedAt
      markSaved(draftFromAgent(updated))
    } else {
      markSaved(draft)
    }
    useStore.getState().showToast?.('✓ 已保存成员设置')
  }

  const selectedModel = models.find(m => m.id === draft.model.trim())
  const modelLabel = draft.model.trim() ? (selectedModel?.label || draft.model.trim()) : 'Codex 默认模型'
  const defaultEffortValue = selectedModel?.defaultEffort || 'high'
  const permOpt = PERMISSION_OPTIONS.find(p => p.value === draft.permissionPreset)
  const mountedSkillTitles = draft.skillNames.map(id => skills.find(s => s.name === id)?.title || id)

  const toolsCatalog = useMemo(() => getTeamEchoToolDescriptors(globalDisabled), [globalDisabled])
  const effectiveSkill = selectedSkillName && skills.some(s => s.name === selectedSkillName)
    ? selectedSkillName
    : (skills[0]?.name || '')
  const selectedSkill = skills.find(s => s.name === effectiveSkill) || null
  const effectiveTool = toolsCatalog.some(t => t.name === selectedToolName) ? selectedToolName : (toolsCatalog[0]?.name || '')
  const selectedTool = toolsCatalog.find(t => t.name === effectiveTool) || null
  const toolRoleBlocked = effectiveTool === 'invoke_agent' && !agent.isMain
  const toolTeamBlocked = globalDisabled.includes(effectiveTool)
  const toolMemberBlocked = Boolean(draft.disabledTools?.includes(effectiveTool))
  const toolCallable = !(toolRoleBlocked || toolTeamBlocked || toolMemberBlocked)

  const inputMetaBtn = `font-sans px-3 h-8 rounded-lg text-[12px] cursor-pointer border ${theme.card} ${theme.text}`

  return (
    <div
      data-testid="echo-agent-config-page"
      style={{ fontFamily: AGENT_FORM_SANS_FONT }}
      className={`font-sans flex-1 min-w-0 min-h-0 flex flex-col ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}
    >
      <div className={`h-[52px] shrink-0 px-5 flex items-center justify-between gap-4 border-b ${isAcademic ? 'border-parchment/10' : 'border-black/[0.08]'}`}>
        <div className="flex items-center gap-3 min-w-0 font-sans">
          <button
            type="button" data-testid="echo-agent-config-back"
            onClick={() => guardLeave(() => leaveToSession(returnTarget))}
            style={formFontStyle}
            className={`font-sans px-2 h-8 rounded-lg text-[12.5px] bg-transparent border-none cursor-pointer hover:bg-black/5 ${theme.sub}`}
          >‹ 返回对话</button>
          <span className={`text-[12.5px] font-sans truncate ${theme.muted}`}>Agent 配置 / <span className={theme.text}>{draft.name || agent.name}</span></span>
        </div>
        <div className="flex items-center gap-2 shrink-0 font-sans">
          {isDirty ? (
            <>
              <span className={`flex items-center gap-1.5 text-[11.5px] mr-1 ${theme.sub}`}><span className="w-1.5 h-1.5 rounded-full bg-[#e07c58]" />未保存更改</span>
              <button type="button" data-testid="echo-agent-config-reset" onClick={() => { resetDraft(); setErr('') }} style={formFontStyle} className={`${inputMetaBtn} h-8 text-[12px]`}>还原</button>
            </>
          ) : (
            <span className={`text-[11.5px] mr-2 ${theme.muted}`}>已保存</span>
          )}
          <button
            type="button" data-testid="echo-agent-config-save" disabled={!isDirty || saving} onClick={() => void save()}
            style={formFontStyle}
            className={`font-sans px-3.5 h-8 rounded-lg text-[12px] font-medium cursor-pointer ${isDirty ? 'border-none' : 'border'} ${
              isDirty
                ? (isAcademic ? 'bg-[#F3E7D3] text-[#211A14]' : 'bg-[#2D261F] text-[#FFFDF9]')
                : (isAcademic ? 'bg-white/[0.05] text-parchment/45 border-parchment/10 cursor-default' : 'bg-black/[0.04] text-[#8b7f72] border-black/10 cursor-default')
            }`}
          >{saving ? '保存中…' : '保存更改'}</button>
        </div>
      </div>

      {leavePromptOpen && (
        <div data-testid="echo-agent-config-leave-bar" className={`shrink-0 px-5 py-2 flex items-center justify-between gap-3 border-b font-sans text-[12px] ${isAcademic ? 'bg-[#d97757]/15 border-parchment/10' : 'bg-[#fbece5] border-black/10'}`}>
          <span>有未保存的更改，确定放弃吗？放弃后将离开当前配置页修改。</span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button" data-testid="echo-agent-config-leave-continue"
              onClick={() => { pendingLeaveRef.current = null; setLeavePromptOpen(false) }}
              style={formFontStyle} className={`${inputMetaBtn} h-7 text-[12px]`}
            >继续编辑</button>
            <button
              type="button" data-testid="echo-agent-config-leave-confirm"
              onClick={() => {
                const fn = pendingLeaveRef.current
                pendingLeaveRef.current = null
                setLeavePromptOpen(false)
                fn?.()
              }}
              style={formFontStyle}
              className="font-sans px-3 h-7 rounded-lg text-[12px] bg-[#b04a3a] text-white border-none cursor-pointer"
            >放弃更改并继续</button>
          </div>
        </div>
      )}
      {err && (
        <div className="px-5 pt-2 shrink-0">
          <div role="alert" data-testid="echo-agent-config-error" className={`rounded-lg px-3 py-2 text-[12px] font-sans border ${isAcademic ? 'bg-[#b04a3a]/15 text-[#ff9d8a] border-[#b04a3a]/30' : 'bg-[#faf0ed] text-[#9c3f1e] border-[#c96445]/20'}`}>{err}</div>
        </div>
      )}

      <div className="flex-1 min-w-0 overflow-y-auto px-6 py-4">
        <div className={`flex items-center justify-between gap-5 pb-4 border-b ${isAcademic ? 'border-parchment/10' : 'border-black/[0.08]'}`}>
          <div className="flex items-center gap-4 min-w-0">
            <EchoAvatar id={draft.avatarId} size={56} />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className={`m-0 text-[18px] font-semibold font-sans leading-6 ${theme.text}`}>{draft.name || agent.name}</h2>
                {agent.isMain && <span className="px-1.5 py-0.5 rounded text-[10.5px] font-sans bg-[#d97757]/20 text-[#f2a487]">掌管</span>}
              </div>
              <p className={`m-0 mt-1 text-[12px] leading-5 font-sans ${theme.sub}`}>{draft.specialty || '（未填写简介）'}</p>
              <div className="flex flex-wrap items-center gap-1.5 mt-2 font-sans">
                <span className={`px-2 py-0.5 rounded-md text-[11px] border ${theme.card} ${theme.sub}`}>{modelLabel} · {draft.effort ? effortLabel(draft.effort) : `默认 ${effortLabel(defaultEffortValue)}`}</span>
                <span className={`px-2 py-0.5 rounded-md text-[11px] border ${theme.card} ${theme.sub}`}>{permissionTitle(draft.permissionPreset)}</span>
                <span className={`px-2 py-0.5 rounded-md text-[11px] border ${theme.card} ${theme.sub}`}>{draft.skillNames.length} 项技能</span>
                <span className={`px-2 py-0.5 rounded-md text-[11px] border ${theme.card} ${theme.sub}`}>默认强度来源：{draft.effort ? '成员默认' : '跟随模型/Codex'}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 font-sans">
            <button type="button" data-testid="echo-agent-config-private" onClick={() => guardLeave(() => leaveToSession(agent.id))} style={formFontStyle} className={inputMetaBtn}>私聊</button>
            <button type="button" data-testid="echo-agent-config-open-modal" onClick={() => guardLeave(() => useEchoTeamStore.getState().openEditor(agent))} style={formFontStyle} className={inputMetaBtn}>设置弹窗</button>
          </div>
        </div>

        <div role="tablist" aria-label="Agent 配置分区" className={`flex items-center gap-5 mt-1 border-b ${isAcademic ? 'border-parchment/10' : 'border-black/[0.08]'}`}>
          {CONFIG_TABS.map(t => (
            <button
              key={t.key} type="button" role="tab" aria-selected={tab === t.key}
              data-testid={`echo-agent-config-tab-${t.key}`}
              onClick={() => setTab(t.key)}
              style={formFontStyle}
              className={`font-sans px-0.5 py-2.5 text-[12.5px] bg-transparent border-0 border-b-2 cursor-pointer -mb-px ${
                tab === t.key ? 'border-[#e07c58] font-semibold text-[#f2a487]' : `border-transparent ${theme.sub}`
              }`}
            >{t.label}{t.key === 'skills' && <span className={`ml-1.5 text-[11px] font-normal ${theme.muted}`}>{draft.skillNames.length}</span>}</button>
          ))}
        </div>

        <div className="pt-4">
          {tab === 'overview' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4" data-testid="echo-agent-config-overview">
              <div className={`rounded-xl p-4 ${theme.card}`}>
                <div className="flex items-center justify-between mb-3 font-sans">
                  <span className={`text-[13px] font-semibold ${theme.text}`}>当前生效配置摘要</span>
                  <span className={`text-[11px] ${theme.muted}`}>跨标签页共用一份草稿</span>
                </div>
                {[
                  ['模型', `${modelLabel}（${draft.model.trim() ? '成员指定模型' : '跟随 Codex 默认'}）`],
                  ['默认思考强度', draft.effort ? effortLabel(draft.effort) : `跟随模型/Codex 默认（${effortLabel(defaultEffortValue)}）`],
                  ['执行权限', permissionTitle(draft.permissionPreset)],
                  ['已挂载技能', mountedSkillTitles.length ? mountedSkillTitles.join('、') : '（未挂载专有技能）'],
                ].map(([k, v]) => (
                  <div key={k} className={`flex items-start justify-between gap-3 py-2.5 border-b last:border-b-0 text-[12px] font-sans ${isAcademic ? 'border-parchment/[0.08]' : 'border-black/[0.06]'}`}>
                    <span className={`shrink-0 ${theme.muted}`}>{k}</span>
                    <span className={`text-right break-words ${theme.text}`}>{v}</span>
                  </div>
                ))}
              </div>
              <div className={`rounded-xl p-4 ${theme.card} flex flex-col`}>
                <div className="mb-3 font-sans">
                  <span className={`text-[13px] font-semibold ${theme.text}`}>工作区与会话</span>
                </div>
                <div className={`flex items-center justify-between gap-3 py-2.5 border-b text-[12px] font-sans ${isAcademic ? 'border-parchment/[0.08]' : 'border-black/[0.06]'}`}>
                  <span className={theme.muted}>空间目录</span>
                  <span className="font-mono text-[11.5px]">agents/{agent.id}/</span>
                </div>
                <div className={`flex items-center justify-between gap-3 py-2.5 border-b text-[12px] font-sans ${isAcademic ? 'border-parchment/[0.08]' : 'border-black/[0.06]'}`}>
                  <span className={theme.muted}>会话隔离</span>
                  <span className={`text-right ${theme.text}`}>群聊协作 thread 与一对一私聊 thread 相互独立</span>
                </div>
                <p className={`m-0 mt-3 text-[11.5px] leading-5 font-sans ${theme.muted}`}>MEMORY.md、memory/、artifacts/ 与 workspace/ 等真实文件不在此重复建列表，直接查看右栏「Agent 工作区」只读目录树。</p>
                <div className="mt-auto pt-3 flex justify-end font-sans">
                  <button
                    type="button" data-testid="echo-agent-config-open-workspace"
                    onClick={() => useEchoTeamStore.getState().openSideTab(activeTarget, { key: 'special:workspace', kind: 'workspace', title: 'Agent 工作区', meta: { agentId: agent.id } })}
                    style={formFontStyle}
                    className={`${inputMetaBtn} text-[12px]`}
                  >在右侧 Agent 工作区打开 →</button>
                </div>
              </div>
            </div>
          )}
          {tab === 'model' && (
            <div className="max-w-[680px]"><AgentModelSection draft={draft} onChange={updateDraft} isAcademic={isAcademic} models={models} modelOpen={modelOpen} setModelOpen={setModelOpen} /></div>
          )}
          {tab === 'soul' && <AgentSoulSection draft={draft} onChange={updateDraft} isAcademic={isAcademic} agentId={agent.id} isMain={agent.isMain} layout="split" />}
          {tab === 'skills' && (
            <div className="flex items-start gap-4">
              <div className="flex-1 min-w-0"><AgentSkillsSection draft={draft} onChange={updateDraft} isAcademic={isAcademic} onSelectSkill={setSelectedSkillName} selectedSkillName={effectiveSkill} /></div>
              {selectedSkill && (
                <aside className={`w-[290px] shrink-0 rounded-xl p-4 self-start sticky top-0 ${theme.card}`} data-testid="echo-config-skill-detail">
                  <div className={`text-[10.5px] uppercase tracking-wide font-sans mb-2 ${theme.muted}`}>技能详情（来自技能目录）</div>
                  <h4 className={`m-0 text-[13.5px] font-semibold font-sans ${theme.text}`}>{selectedSkill.title}</h4>
                  <div className={`mt-1 font-mono text-[11.5px] break-all ${theme.muted}`}>{selectedSkill.name}</div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-2.5 font-sans">
                    <span className={`px-2 py-0.5 rounded text-[10.5px] ${isAcademic ? 'bg-white/[0.07]' : 'bg-black/[0.05]'} ${theme.sub}`}>{selectedSkill.type === 'context' ? '上下文' : selectedSkill.type === 'task' ? '任务' : selectedSkill.type}</span>
                    <span className={`px-2 py-0.5 rounded text-[10.5px] ${isAcademic ? 'bg-white/[0.07]' : 'bg-black/[0.05]'} ${theme.sub}`}>{selectedSkill.enabled ? '全局已启用' : '全局已停用'}</span>
                  </div>
                  <p className={`mt-3 mb-4 text-[12px] leading-5 font-sans whitespace-pre-wrap ${theme.sub}`}>{selectedSkill.description || '（该技能未提供描述）'}</p>
                  <div className={`flex items-center justify-between pt-3 border-t ${isAcademic ? 'border-parchment/10' : 'border-black/10'}`}>
                    <span className={`text-[12px] font-sans ${theme.text}`}>挂载到该成员</span>
                    <FormSwitch
                      checked={draft.skillNames.includes(selectedSkill.name) && selectedSkill.enabled}
                      disabled={!selectedSkill.enabled}
                      onChange={() => updateDraft(prev => ({ skillNames: prev.skillNames.includes(selectedSkill.name) ? prev.skillNames.filter(n => n !== selectedSkill.name) : [...prev.skillNames, selectedSkill.name] }))}
                      label={`挂载技能 ${selectedSkill.title}`}
                      testId="echo-config-skill-detail-toggle"
                      isAcademic={isAcademic}
                    />
                  </div>
                </aside>
              )}
            </div>
          )}
          {tab === 'tools' && (
            <div className="flex items-start gap-4">
              <div className="flex-1 min-w-0"><AgentToolsSection draft={draft} onChange={updateDraft} isAcademic={isAcademic} isMainAgent={Boolean(agent.isMain)} onSelectTool={setSelectedToolName} selectedToolName={effectiveTool} /></div>
              {selectedTool && (
                <aside className={`w-[290px] shrink-0 rounded-xl p-4 self-start sticky top-0 ${theme.card}`} data-testid="echo-config-tool-detail">
                  <div className={`text-[10.5px] font-sans mb-2 ${theme.muted}`}>工具详情</div>
                  <h4 className={`m-0 text-[13.5px] font-semibold font-sans ${theme.text}`}>{selectedTool.label}</h4>
                  <div className={`mt-1 font-mono text-[11.5px] break-all ${theme.muted}`}>{selectedTool.name}</div>
                  <p className={`mt-3 text-[12px] leading-5 font-sans ${theme.sub}`}>{selectedTool.description}</p>
                  <div className={`py-2.5 border-y text-[12px] font-sans space-y-1.5 ${isAcademic ? 'border-parchment/10' : 'border-black/10'}`}>
                    <div className="flex items-center justify-between">
                      <span className={theme.muted}>当前对该成员</span>
                      <span className={toolCallable ? (isAcademic ? 'text-[#91c49f]' : 'text-[#356346]') : (isAcademic ? 'text-[#f0a082]' : 'text-[#9c3f1e]')}>
                        {toolCallable ? '可调用' : '不可调用'}
                      </span>
                    </div>
                    {!toolCallable && (
                      <div className={`text-[11px] ${theme.muted}`}>
                        {toolTeamBlocked ? '原因：已在团队全局停用（总开关优先）' : toolRoleBlocked ? '原因：仅主助理角色可调用' : '原因：本成员单独停用了该工具'}
                      </div>
                    )}
                    <div className={`text-[11px] ${theme.muted}`}>能力类型：{selectedTool.risk === 'write-own' ? '写入自有空间' : '只读 / 检索'}</div>
                  </div>
                  <div className={`mt-3 text-[11.5px] leading-5 font-sans ${theme.muted}`}>
                    <div className={`font-semibold ${theme.text}`}>权限档位约束（{permissionTitle(draft.permissionPreset)}）</div>
                    {permOpt?.constraintDesc}
                  </div>
                </aside>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

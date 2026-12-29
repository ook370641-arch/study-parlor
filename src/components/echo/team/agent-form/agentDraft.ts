import type { EchoAgentProfile, EchoPermissionPreset } from '@shared/echo'

export type AgentFormDraft = {
  name: string
  avatarId: string
  specialty: string
  soul: string
  model: string
  effort: string
  permissionPreset: EchoPermissionPreset
  includeGlobalProfile: boolean
  skillNames: string[]
  disabledTools: string[] | null
}

export type AgentFormSectionKey = 'basic' | 'model' | 'skills' | 'tools' | 'soul'

export const AGENT_FORM_SECTIONS: Array<{ key: AgentFormSectionKey; label: string }> = [
  { key: 'basic', label: '基础与简介' },
  { key: 'model', label: '模型与强度' },
  { key: 'skills', label: '技能' },
  { key: 'tools', label: '工具与权限' },
  { key: 'soul', label: '人设准则' },
]

export const AGENT_FORM_SANS_FONT = '"Source Han Sans SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif'

export const EFFORT_LABEL_MAP: Record<string, string> = { low: '低 Low', high: '高 High', max: '极高 Max' }
export function effortLabel(v?: string | null): string {
  if (!v) return ''
  return EFFORT_LABEL_MAP[v] || String(v)
}

export const PERMISSION_OPTIONS: Array<{ value: EchoPermissionPreset; title: string; shortDesc: string; constraintDesc: string }> = [
  {
    value: 'readonly', title: '只读检索', shortDesc: '不写入文件；命令按需请求批准',
    constraintDesc: '沙箱 readOnly（只读不写文件），命令审批 on-request（命令执行按需向你请求批准）',
  },
  {
    value: 'workspace', title: '工作区可写', shortDesc: '可在授权目录写文件，越界需审批（默认）',
    constraintDesc: '沙箱 workspaceWrite（可写授权目录），命令审批 on-request（越界或命令按需向你请求批准）',
  },
  {
    value: 'trusted-workspace', title: '信任工作区', shortDesc: '授权目录内写文件免逐次审批，仍限目录',
    constraintDesc: '沙箱 workspaceWrite（仍限授权目录），命令审批 never（免逐次审批，不弹命令确认）',
  },
]

export function permissionTitle(preset: EchoPermissionPreset): string {
  return PERMISSION_OPTIONS.find(p => p.value === preset)?.title || preset
}

export function draftFromAgent(a: EchoAgentProfile | null): AgentFormDraft {
  return {
    name: a?.name ?? '',
    avatarId: a?.avatarId ?? 'bubu',
    specialty: a?.specialty ?? '',
    soul: a?.soul ?? '',
    model: a?.model ?? '',
    effort: a?.reasoningEffort ?? '',
    permissionPreset: a?.permissionPreset ?? 'workspace',
    includeGlobalProfile: a?.includeGlobalProfile ?? Boolean(a?.isMain),
    skillNames: a ? [...a.skillNames] : ['parlor-notes', 'parlor-books'],
    disabledTools: Array.isArray(a?.disabledTools) ? [...a.disabledTools] : null,
  }
}

export function mergeDraftOverride(base: AgentFormDraft, d?: Partial<EchoAgentProfile>): AgentFormDraft {
  if (!d) return { ...base, skillNames: [...base.skillNames], disabledTools: base.disabledTools ? [...base.disabledTools] : null }
  return {
    name: d.name !== undefined ? d.name : base.name,
    avatarId: d.avatarId !== undefined ? d.avatarId : base.avatarId,
    specialty: d.specialty !== undefined ? d.specialty : base.specialty,
    soul: d.soul !== undefined ? d.soul : base.soul,
    model: d.model !== undefined ? (d.model ?? '') : base.model,
    effort: d.reasoningEffort !== undefined ? (d.reasoningEffort ?? '') : base.effort,
    permissionPreset: d.permissionPreset !== undefined ? d.permissionPreset : base.permissionPreset,
    includeGlobalProfile: d.includeGlobalProfile !== undefined ? d.includeGlobalProfile : base.includeGlobalProfile,
    skillNames: d.skillNames !== undefined ? [...d.skillNames] : [...base.skillNames],
    disabledTools: d.disabledTools !== undefined ? (d.disabledTools ? [...d.disabledTools] : null) : (base.disabledTools ? [...base.disabledTools] : null),
  }
}

function normTools(t: string[] | null): string[] | null {
  return t === null ? null : [...t].sort()
}

export function serializeDraft(d: AgentFormDraft): string {
  return JSON.stringify({
    ...d,
    skillNames: [...d.skillNames].sort(),
    disabledTools: normTools(d.disabledTools),
  })
}

export function sectionDirtyMap(d: AgentFormDraft, base: AgentFormDraft): Record<AgentFormSectionKey, boolean> {
  return {
    basic: d.name !== base.name || d.avatarId !== base.avatarId || d.specialty !== base.specialty || d.includeGlobalProfile !== base.includeGlobalProfile,
    model: d.model !== base.model || d.effort !== base.effort,
    skills: JSON.stringify([...d.skillNames].sort()) !== JSON.stringify([...base.skillNames].sort()),
    tools: d.permissionPreset !== base.permissionPreset || JSON.stringify(normTools(d.disabledTools)) !== JSON.stringify(normTools(base.disabledTools)),
    soul: d.soul !== base.soul,
  }
}

export function validateAgentDraft(d: AgentFormDraft, agents: EchoAgentProfile[], currentId?: string): string | null {
  const name = d.name.trim()
  if (!name) return '请填写成员名字'
  if (name.length > 20) return '成员名字需为 1–20 个字符'
  if (agents.some(a => a.id !== currentId && a.name.trim().toLowerCase() === name.toLowerCase())) {
    return `名字「${name}」已被其他成员使用，请换一个不重复的名字`
  }
  return null
}

export function draftToUpsertInput(d: AgentFormDraft, agent: EchoAgentProfile | null): Partial<EchoAgentProfile> & { name: string } {
  return {
    ...(agent?.id ? { id: agent.id } : {}),
    ...(agent?.isMain ? { isMain: true } : {}),
    name: d.name.trim(),
    avatarId: d.avatarId,
    specialty: d.specialty.trim(),
    ...(d.soul.trim() ? { soul: d.soul.trim() } : {}),
    harness: 'codex',
    model: d.model.trim() || null,
    reasoningEffort: d.effort.trim() || null,
    permissionPreset: d.permissionPreset,
    includeGlobalProfile: d.includeGlobalProfile,
    skillNames: [...d.skillNames],
    disabledTools: d.disabledTools ? [...d.disabledTools] : null,
  }
}

export function draftToProfileOverride(d: AgentFormDraft): Partial<EchoAgentProfile> {
  return {
    name: d.name,
    avatarId: d.avatarId,
    specialty: d.specialty,
    soul: d.soul,
    model: d.model || null,
    reasoningEffort: d.effort || null,
    permissionPreset: d.permissionPreset,
    includeGlobalProfile: d.includeGlobalProfile,
    skillNames: [...d.skillNames],
    disabledTools: d.disabledTools ? [...d.disabledTools] : null,
  }
}

/**
 * 思考强度能力模型（纯函数、零运行时 import，Node 26 strip-types 可直接加载做 CLI 测试脚本）。
 * 首选从 API GET /models 的元数据自动解析；接口不返回元数据时走 staticCapabilityForModel 预置表。
 */
export type EffortLevel = 'low' | 'high' | 'max'
export type EffortWireStyle = 'kimi-effort' | 'deepseek-effort' | 'none'

export type EchoModelCapability = {
  id: string
  label: string
  efforts: EffortLevel[]
  defaultEffort: EffortLevel | null
  thinkingOnly: boolean
  style: EffortWireStyle
}

const CANONICAL_ORDER: EffortLevel[] = ['low', 'high', 'max']

export function isKimiK3Family(model: string): boolean {
  return /^(?:kimi-)?k3(?:[.-]|$)/i.test(model.trim())
}

export function canonicalModelId(model: string): string {
  const m = model.trim().toLowerCase()
  return m.startsWith('kimi-k3') ? m.slice(5) : m
}

export function labelForKnownModel(model: string): string {
  switch (canonicalModelId(model)) {
    case 'k3.2-flash': return 'K3.2 Flash'
    case 'k3.1-pro': return 'K3.1 Pro'
    case 'k3.1-pro-highspeed': return 'K3.1 Pro Highspeed'
    case 'k3-256k': return 'K3-256K'
    case 'k3': return 'K3'
    case 'kimi-for-coding': return 'K2.8 Preview'
    case 'kimi-for-coding-highspeed': return 'K2.7 Code Highspeed'
    default: return model.trim()
  }
}

export function effortTitle(effort: string): string {
  if (effort === 'low') return 'Low'
  if (effort === 'high') return 'High'
  if (effort === 'max') return 'Max'
  return effort
}

/** 官方 effort-mapping：minimum/light→low、medium→high、ultra/xhigh→max；off/none/disabled 不作为思考档位展示 */
export function parseEffortToken(value: unknown): EffortLevel | null {
  if (typeof value !== 'string') return null
  const v = value.trim().toLowerCase()
  if (v === 'low' || v === 'minimum' || v === 'light') return 'low'
  if (v === 'high' || v === 'medium') return 'high'
  if (v === 'max' || v === 'ultra' || v === 'xhigh') return 'max'
  return null
}

function normalizeEffortList(raw: unknown): EffortLevel[] {
  if (!Array.isArray(raw)) return []
  const set = new Set<EffortLevel>()
  for (const item of raw) {
    const e = parseEffortToken(item)
    if (e) set.add(e)
  }
  return CANONICAL_ORDER.filter(e => set.has(e))
}

/** 预置兜底规则（仅在 API 未提供能力元数据时使用；来自 Kimi 官方 models.html 与实测 /models） */
export function staticCapabilityForModel(id: string): EchoModelCapability {
  const clean = id.trim()
  const lower = clean.toLowerCase()
  const isKimiEffortModel = isKimiK3Family(clean) || lower === 'kimi-for-coding'
  if (isKimiEffortModel) {
    return { id: clean, label: labelForKnownModel(clean), efforts: ['low', 'high', 'max'], defaultEffort: 'high', thinkingOnly: true, style: 'kimi-effort' }
  }
  if (lower === 'kimi-for-coding-highspeed') {
    return { id: clean, label: labelForKnownModel(clean), efforts: [], defaultEffort: null, thinkingOnly: true, style: 'kimi-effort' }
  }
  if (lower === 'deepseek-flash' || lower === 'deepseek-v4-pro') {
    return { id: clean, label: clean, efforts: ['low', 'high', 'max'], defaultEffort: 'high', thinkingOnly: false, style: 'deepseek-effort' }
  }
  return { id: clean, label: clean, efforts: [], defaultEffort: null, thinkingOnly: false, style: 'none' }
}

function pickDefault(candidates: unknown[], efforts: EffortLevel[]): EffortLevel | null {
  if (!efforts.length) return null
  for (const c of candidates) {
    const e = parseEffortToken(c)
    if (e && efforts.includes(e)) return e
  }
  return efforts.includes('high') ? 'high' : efforts[0]
}

/** 解析 OpenAI 兼容 /models 中的单条模型对象 */
export function parseModelCapability(raw: Record<string, unknown>): EchoModelCapability | null {
  if (!raw || typeof raw.id !== 'string' || !raw.id.trim()) return null
  if (typeof raw.type === 'string' && raw.type !== 'model') return null
  const id = raw.id.trim()
  const fallback = staticCapabilityForModel(id)

  const thinkEfforts = raw.think_efforts as Record<string, unknown> | undefined
  const reasoning = raw.reasoning as Record<string, unknown> | undefined
  const reasoningEffort = reasoning?.effort as Record<string, unknown> | undefined
  const dsEffort = raw.effort as Record<string, unknown> | undefined

  let efforts: EffortLevel[] = []
  let defaultCandidate: unknown = undefined
  let style: EffortWireStyle = fallback.style
  let hasExplicitMetadata = false

  if (thinkEfforts && thinkEfforts.support !== false && Array.isArray(thinkEfforts.valid_efforts)) {
    efforts = normalizeEffortList(thinkEfforts.valid_efforts)
    defaultCandidate = thinkEfforts.default_effort
    style = 'kimi-effort'
    hasExplicitMetadata = true
  } else if (reasoningEffort && Array.isArray(reasoningEffort.valid)) {
    efforts = normalizeEffortList(reasoningEffort.valid)
    defaultCandidate = reasoningEffort.default
    style = 'kimi-effort'
    hasExplicitMetadata = true
  } else if (dsEffort && Array.isArray(dsEffort.supported_levels)) {
    efforts = normalizeEffortList(dsEffort.supported_levels)
    defaultCandidate = dsEffort.default_level
    style = 'deepseek-effort'
    hasExplicitMetadata = true
  }

  if (!hasExplicitMetadata) efforts = fallback.efforts
  const defaultEffort = pickDefault(
    hasExplicitMetadata ? [defaultCandidate, fallback.defaultEffort] : [fallback.defaultEffort],
    efforts,
  )
  const thinkingOnly = raw.supports_thinking_type === 'only' || reasoning?.type === 'only' || fallback.thinkingOnly

  const isKimiFamily = style === 'kimi-effort' || isKimiK3Family(id) || lowerStartsKimi(id)
  const apiName = typeof raw.display_name === 'string' && raw.display_name.trim() ? raw.display_name.trim()
    : typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : ''
  const label = isKimiFamily ? labelForKnownModel(id) : (apiName || fallback.label)

  return { id, label, efforts, defaultEffort, thinkingOnly, style }
}

function lowerStartsKimi(id: string): boolean {
  return id.trim().toLowerCase().startsWith('kimi-')
}

function sortRank(m: EchoModelCapability): number {
  const c = canonicalModelId(m.id)
  const rank: Record<string, number> = {
    'k3.2-flash': 10, 'k3.1-pro': 20, 'k3.1-pro-highspeed': 25, 'k3': 30, 'k3-256k': 35,
    'kimi-for-coding': 40, 'kimi-for-coding-highspeed': 45,
  }
  return rank[c] ?? 100
}

export function parseModelsPayload(payload: unknown): EchoModelCapability[] {
  const data = (payload as { data?: unknown })?.data
  if (!Array.isArray(data)) return []
  const byId = new Map<string, EchoModelCapability>()
  for (const item of data) {
    const parsed = item && typeof item === 'object' ? parseModelCapability(item as Record<string, unknown>) : null
    if (parsed && !byId.has(parsed.id)) byId.set(parsed.id, parsed)
  }
  return [...byId.values()].sort((a, b) => (sortRank(a) - sortRank(b)) || a.id.localeCompare(b.id))
}

export function normalizeEffortForCapability(value: unknown, cap: Pick<EchoModelCapability, 'efforts' | 'defaultEffort'>): EffortLevel | null {
  if (!cap.efforts.length) return null
  const e = parseEffortToken(value)
  if (e && cap.efforts.includes(e)) return e
  return cap.defaultEffort && cap.efforts.includes(cap.defaultEffort) ? cap.defaultEffort : cap.efforts[0]
}

export function findCapabilityInGroups(model: string, groups: { models: EchoModelCapability[] }[]): EchoModelCapability | null {
  const m = model.trim().toLowerCase()
  for (const g of groups) {
    const hit = g.models.find(x => x.id.toLowerCase() === m)
    if (hit) return hit
  }
  const cm = canonicalModelId(model)
  for (const g of groups) {
    const hit = g.models.find(x => canonicalModelId(x.id) === cm)
    if (hit) return hit
  }
  return null
}

export function formatModelButtonLabel(model: string, effort: unknown, cap?: EchoModelCapability): string {
  const c = cap ?? staticCapabilityForModel(model)
  const e = normalizeEffortForCapability(effort, c)
  return e ? `${c.label} ${effortTitle(e)}` : c.label
}

/** 聊天请求 reasoning 参数的唯一生成入口（UI 发消息与 CLI 实测脚本共用） */
export function buildReasoningParams(
  model: string, effort: unknown, supportedEfforts?: EffortLevel[], style?: EffortWireStyle,
): Record<string, unknown> {
  const cap = staticCapabilityForModel(model)
  const efforts = supportedEfforts ?? cap.efforts
  const resolvedStyle = style ?? cap.style
  const resolvedEffort = normalizeEffortForCapability(effort, { ...cap, efforts })
  if (resolvedStyle === 'kimi-effort') {
    return efforts.length && resolvedEffort
      ? { temperature: 1, reasoning_effort: resolvedEffort }
      : { temperature: 1, thinking: { type: 'enabled' } }
  }
  if (resolvedStyle === 'deepseek-effort' && efforts.length && resolvedEffort) {
    return { thinking: { type: 'enabled' }, reasoning_effort: resolvedEffort }
  }
  if (model.trim().toLowerCase().startsWith('kimi-')) return { temperature: 0.6, thinking: { type: 'disabled' } }
  return { temperature: 0.3 }
}

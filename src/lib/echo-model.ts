import type { EchoReasoningEffort } from '../types/echo'

export const ECHO_EFFORT_LEVELS: EchoReasoningEffort[] = ['low', 'high', 'max']

export type EchoModelOption = { id: string; label: string; model: string; models: string[] }
export type CuratedModelChoice = { key: string; label: string; model: string; configId: string; sublabel?: string }

export function isKimiK3Family(model: string): boolean {
  return /^(?:kimi-)?k3(?:[.-]|$)/i.test(model.trim())
}

/** 官方 models.html：K3.2 Flash / K3.1 Pro 系列 / K3 系列与 K2.8 Preview (kimi-for-coding) 支持 low/high/max；K2.7 Highspeed 固定 Thinking:ON */
export function supportsEchoEffort(model: string): boolean {
  return isKimiK3Family(model) || model.trim().toLowerCase() === 'kimi-for-coding'
}

export function defaultEffortForModel(model: string): EchoReasoningEffort {
  return model.trim().toLowerCase() === 'kimi-for-coding' ? 'max' : 'high'
}

export function normalizeReasoningEffort(value: unknown, model: string): EchoReasoningEffort {
  if (value === 'low' || value === 'high' || value === 'max') return value
  return defaultEffortForModel(model)
}

export function canonicalModelId(model: string): string {
  const m = model.trim().toLowerCase()
  return m.startsWith('kimi-k3') ? m.slice(5) : m
}

export function modelDisplayName(model: string): string {
  switch (canonicalModelId(model)) {
    case 'k3.2-flash': return 'K3.2 Flash'
    case 'k3.1-pro': return 'K3.1 Pro'
    case 'k3.1-pro-highspeed': return 'K3.1 Pro 高速'
    case 'k3-256k': return 'K3 256K'
    case 'k3': return 'K3'
    case 'kimi-for-coding': return 'K2.8 Preview'
    case 'kimi-for-coding-highspeed': return 'K2.7 Code Highspeed'
    default: return model.trim()
  }
}

export function effortTitle(effort: EchoReasoningEffort): string {
  return effort === 'low' ? 'Low' : effort === 'max' ? 'Max' : 'High'
}

export function formatModelButtonLabel(model: string, effort: unknown): string {
  if (!supportsEchoEffort(model)) return modelDisplayName(model)
  return `${modelDisplayName(model)} ${effortTitle(normalizeReasoningEffort(effort, model))}`
}

function isKimiOption(opt: EchoModelOption): boolean {
  return isKimiK3Family(opt.model) || opt.model.trim().toLowerCase() === 'kimi-for-coding' || (opt.models ?? []).some(isKimiK3Family) || /\bkimi\b/i.test(opt.label)
}

/** Codex 式精简列表：Kimi 主力两款（K3.2 Flash / K3.1 Pro）+ 其他已登记服务的默认模型，不展开全部型号/别名/下线型号 */
export function buildCuratedModelChoices(options: EchoModelOption[], activeId: string, currentModel?: string | null, currentConfigId?: string | null): CuratedModelChoice[] {
  const out: CuratedModelChoice[] = []
  const kimi = options.find(o => o.id === activeId && isKimiOption(o)) ?? options.find(isKimiOption)
  if (kimi) {
    out.push(
      { key: `${kimi.id}:k3.2-flash`, label: 'K3.2 Flash', model: 'k3.2-flash', configId: kimi.id, sublabel: kimi.label },
      { key: `${kimi.id}:k3.1-pro`, label: 'K3.1 Pro', model: 'k3.1-pro', configId: kimi.id, sublabel: kimi.label },
    )
  }
  const seen = new Set(out.map(x => `${x.configId}::${x.model}`))
  for (const opt of options) {
    if (isKimiOption(opt) || !opt.model?.trim()) continue
    const key = `${opt.id}::${opt.model.trim().toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ key: `${opt.id}:${opt.model}`, label: modelDisplayName(opt.model), model: opt.model.trim(), configId: opt.id, sublabel: opt.label })
  }
  const cur = currentModel?.trim()
  if (cur && !out.some(x => canonicalModelId(x.model) === canonicalModelId(cur))) {
    out.push({ key: `current:${cur}`, label: modelDisplayName(cur), model: cur, configId: currentConfigId || activeId, sublabel: '当前模型' })
  }
  return out
}

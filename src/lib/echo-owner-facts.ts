// 老板长期事实候选确认与整理变更推送的 typed bridge。
// 后端字段由 Worker 1 在 src/types/echo.ts / preload 提供；本文件用结构类型读取，
// 在旧 preload 或未注入 mock 的环境下降级为空操作而不抛错。

export interface EchoOwnerFact {
  id: string
  topicKey: string
  fact: string
  category: string
  status: 'pending' | 'confirmed' | 'rejected'
  evidence: { recordingId: string; startSec: number; quote: string }
  createdAt: string
  confirmedAt?: string
  supersedesId?: string
}

type OrganizedChangedPayload = { cardId?: string; recordingId?: string }

type OwnerFactsWindowApi = {
  echoListOwnerFacts?: () => Promise<EchoOwnerFact[]>
  echoSetOwnerFactStatus?: (id: string, status: 'confirmed' | 'rejected') => Promise<EchoOwnerFact[]>
  echoDeleteOwnerFact?: (id: string) => Promise<EchoOwnerFact[]>
  onEchoOrganizedChanged?: (cb: (payload: OrganizedChangedPayload) => void) => () => void
}

function getApi(): OwnerFactsWindowApi {
  if (typeof window === 'undefined') return {}
  return (window.api || {}) as unknown as OwnerFactsWindowApi
}

function asFactArray(value: unknown): EchoOwnerFact[] {
  return Array.isArray(value) ? (value.filter(Boolean) as EchoOwnerFact[]) : []
}

export async function listOwnerFacts(): Promise<EchoOwnerFact[]> {
  const api = getApi()
  if (typeof api.echoListOwnerFacts !== 'function') return []
  try {
    return asFactArray(await api.echoListOwnerFacts())
  } catch {
    return []
  }
}

export async function setOwnerFactStatus(id: string, status: 'confirmed' | 'rejected'): Promise<EchoOwnerFact[]> {
  const api = getApi()
  if (typeof api.echoSetOwnerFactStatus !== 'function') return []
  try {
    return asFactArray(await api.echoSetOwnerFactStatus(id, status))
  } catch {
    return []
  }
}

export async function deleteOwnerFact(id: string): Promise<EchoOwnerFact[]> {
  const api = getApi()
  if (typeof api.echoDeleteOwnerFact !== 'function') return []
  try {
    return asFactArray(await api.echoDeleteOwnerFact(id))
  } catch {
    return []
  }
}

export function subscribeOrganizedChanged(cb: (payload: OrganizedChangedPayload) => void): () => void {
  const api = getApi()
  if (typeof api.onEchoOrganizedChanged !== 'function') return () => {}
  try {
    const unsub = api.onEchoOrganizedChanged(cb)
    return typeof unsub === 'function' ? unsub : () => {}
  } catch {
    return () => {}
  }
}

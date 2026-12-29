import { useCallback, useEffect, useState } from 'react'
import type { EchoAgentProfile } from '@shared/echo'
import { ipc } from '@/lib/ipc'
import {
  draftFromAgent, mergeDraftOverride, sectionDirtyMap, serializeDraft,
  type AgentFormDraft, type AgentFormSectionKey,
} from './agentDraft'

export type TeamModelOption = { id: string; label: string; efforts: string[]; defaultEffort?: string }

export function useAgentDraft(agent: EchoAgentProfile | null, override?: Partial<EchoAgentProfile>) {
  const [initial, setInitial] = useState<AgentFormDraft>(() => draftFromAgent(agent))
  const [draft, setDraft] = useState<AgentFormDraft>(() => mergeDraftOverride(initial, override))

  const updateDraft = useCallback((patch: Partial<AgentFormDraft> | ((prev: AgentFormDraft) => Partial<AgentFormDraft>)) => {
    setDraft(prev => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) }))
  }, [])
  const resetDraft = useCallback(() => {
    setDraft({ ...initial, skillNames: [...initial.skillNames], disabledTools: initial.disabledTools ? [...initial.disabledTools] : null })
  }, [initial])
  const markSaved = useCallback((next: AgentFormDraft) => {
    const snap = { ...next, skillNames: [...next.skillNames], disabledTools: next.disabledTools ? [...next.disabledTools] : null }
    setInitial(snap)
    setDraft(snap)
  }, [])
  const replaceFromAgent = useCallback((a: EchoAgentProfile | null, ov?: Partial<EchoAgentProfile>) => {
    const base = draftFromAgent(a)
    const next = mergeDraftOverride(base, ov)
    setInitial(base)
    setDraft(next)
  }, [])

  const isDirty = serializeDraft(draft) !== serializeDraft(initial)
  const dirtySections: Record<AgentFormSectionKey, boolean> = sectionDirtyMap(draft, initial)
  return { draft, initial, isDirty, updateDraft, resetDraft, markSaved, replaceFromAgent, dirtySections }
}

export function useEchoTeamModels(active: boolean): TeamModelOption[] {
  const [models, setModels] = useState<TeamModelOption[]>([])
  useEffect(() => {
    if (!active) return
    let alive = true
    void Promise.resolve(typeof ipc.echoTeamModels === 'function' ? ipc.echoTeamModels() : { models: [] })
      .then(r => { if (alive) setModels(r?.models || []) })
      .catch(() => {})
    return () => { alive = false }
  }, [active])
  return models
}

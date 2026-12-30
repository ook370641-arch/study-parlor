import type { EchoDollState } from './echo-doll-state'

export function resolveCompanionStage(opts: {
  baseLabel: string
  baseState: EchoDollState
  hasActiveIngest: boolean
  hasActiveRecordingEvent: boolean
}): { label: string; dollState: EchoDollState; listening: boolean } {
  if (opts.hasActiveIngest || opts.hasActiveRecordingEvent) {
    const keepActive = opts.baseState === 'working' || opts.baseState === 'thinking' || opts.baseState === 'warming' || opts.baseState === 'celebrating'
    const dollState: EchoDollState = keepActive ? opts.baseState : (opts.hasActiveRecordingEvent ? 'thinking' : 'working')
    return { label: '正在聆听你', dollState, listening: true }
  }
  return { label: opts.baseLabel, dollState: opts.baseState, listening: false }
}

import { useEffect, useRef, useState } from 'react'
import { useEchoTeamStore } from '@/store/echo-team'
import type { TraceBlock } from '@shared/echo'
import {
  createEchoDollTracker,
  transitionEchoDollTracker,
  readEchoDollState,
  getEchoDollSchedule,
  type EchoDollState,
  type EchoDollTracker,
} from '@/lib/echo-doll-state'

function blocksToolActivityAt(blocks: TraceBlock[] | undefined): number | null {
  if (!blocks) return null
  let max: number | null = null
  for (const b of blocks) {
    if (b.kind !== 'tool_group') continue
    for (const item of b.items) {
      if (max === null || item.startedAt > max) max = item.startedAt
    }
  }
  return max
}

/** 返回原始数字（zustand Object.is 浅比较即跳过无关 store 更新），仅目标会话工具活跃时间戳变化时才触发。 */
export function selectLastToolActivityAt(
  s: { roomItems: Array<{ status?: string; childTurn?: { blocks: TraceBlock[] } }>; privateThreads: Record<string, { turns: Array<{ blocks: TraceBlock[] }> }> },
  targetKey: string,
): number | null {
  if (targetKey.startsWith('private:')) {
    const agentId = targetKey.slice('private:'.length)
    const turns = s.privateThreads[agentId]?.turns
    if (!turns || turns.length === 0) return null
    return blocksToolActivityAt(turns[turns.length - 1].blocks)
  }
  const items = s.roomItems
  let max: number | null = null
  const start = Math.max(0, items.length - 20)
  for (let i = items.length - 1; i >= start; i--) {
    const item = items[i]
    if (item.status !== 'running' && i !== items.length - 1) continue
    const t = blocksToolActivityAt(item.childTurn?.blocks)
    if (t !== null && (max === null || t > max)) max = t
  }
  return max
}

export function useEchoDollLiveState(targetKey: string, options?: { watchEvents?: boolean }): EchoDollState {
  const running = useEchoTeamStore(s => Boolean(s.runningByKey[targetKey]))
  const watchEvents = options?.watchEvents !== false
  const toolActivityAt = useEchoTeamStore(s => (watchEvents ? selectLastToolActivityAt(s, targetKey) : null))

  const trackerRef = useRef<EchoDollTracker | null>(null)
  if (!trackerRef.current) trackerRef.current = createEchoDollTracker(Date.now(), running)
  const keyRef = useRef(targetKey)
  const [dollState, setDollState] = useState<EchoDollState>(() => readEchoDollState(trackerRef.current!, Date.now()))

  useEffect(() => {
    if (keyRef.current !== targetKey) {
      keyRef.current = targetKey
      trackerRef.current = createEchoDollTracker(Date.now(), running)
    }
    const tick = () => {
      const now = Date.now()
      trackerRef.current = transitionEchoDollTracker(trackerRef.current!, now, { running, toolActivityAt })
      setDollState(readEchoDollState(trackerRef.current, now))
    }
    tick()
    const schedule = getEchoDollSchedule(trackerRef.current!, Date.now())
    if (!schedule) return
    const id = schedule.kind === 'interval' ? setInterval(tick, schedule.ms) : setTimeout(tick, schedule.ms)
    return () => {
      if (schedule.kind === 'interval') clearInterval(id)
      else clearTimeout(id)
    }
  }, [running, toolActivityAt, targetKey, dollState])

  return dollState
}

export type EchoDollState = 'idle' | 'warming' | 'working' | 'thinking' | 'resting' | 'celebrating'

export const ECHO_DOLL_WARMING_MS = 2200
export const ECHO_DOLL_TOOL_WINDOW_MS = 4500
export const ECHO_DOLL_CELEBRATING_MS = 2600
export const ECHO_DOLL_RESTING_AFTER_MS = 180000
export const ECHO_DOLL_TICK_MS = 350

export interface EchoDollStateInput {
  running: boolean
  runningForMs: number
  sinceToolActivityMs: number | null
  celebratingRemainingMs: number
  idleForMs: number
}

/**
 * 优先级：庆祝窗口 > 未运行(idle/resting) > 开局热身 warming > 近期工具活跃 working > 思考/生成 thinking。
 * 长期运行（>20s 甚至更久）只要近 4.5s 无工具活动就保持 thinking，不会误切 resting。
 */
export function resolveEchoDollState(input: EchoDollStateInput): EchoDollState {
  if (input.celebratingRemainingMs > 0) return 'celebrating'
  if (!input.running) return input.idleForMs >= ECHO_DOLL_RESTING_AFTER_MS ? 'resting' : 'idle'
  if (input.runningForMs < ECHO_DOLL_WARMING_MS) return 'warming'
  if (input.sinceToolActivityMs !== null && input.sinceToolActivityMs < ECHO_DOLL_TOOL_WINDOW_MS) return 'working'
  return 'thinking'
}

export function dollStateLabel(state: EchoDollState): string {
  switch (state) {
    case 'idle': return ''
    case 'warming': return '热身中…'
    case 'working': return '干活中…'
    case 'thinking': return '思考中…'
    case 'resting': return '小憩中'
    case 'celebrating': return '完成啦！'
  }
}

/** Muse 式陪伴徽章的状态字段文案（与 dollStateLabel 解耦，不用「陪伴中」兜底）。 */
export function companionDollLabel(state: EchoDollState): string {
  switch (state) {
    case 'idle': return '在呢'
    case 'warming': return '热身中'
    case 'working': return '干活中'
    case 'thinking': return '思考中'
    case 'resting': return '小憩中'
    case 'celebrating': return '完成啦！'
  }
}

/** 纯迁移状态：idleForMs 从回合完成（或挂载初始化）算起，不随鼠标每秒刷新。 */
export interface EchoDollTracker {
  running: boolean
  runningSince: number
  lastToolActivityAt: number | null
  celebratingUntil: number
  lastActiveAt: number
}

export function createEchoDollTracker(now: number, running = false): EchoDollTracker {
  return {
    running,
    runningSince: running ? now : 0,
    lastToolActivityAt: null,
    celebratingUntil: 0,
    lastActiveAt: now,
  }
}

export function transitionEchoDollTracker(
  prev: EchoDollTracker,
  now: number,
  next: { running: boolean; toolActivityAt?: number | null },
): EchoDollTracker {
  const started = next.running && !prev.running
  const stopped = !next.running && prev.running
  let lastTool = prev.lastToolActivityAt
  if (next.toolActivityAt != null) {
    lastTool = lastTool === null ? next.toolActivityAt : Math.max(lastTool, next.toolActivityAt)
  }
  return {
    running: next.running,
    runningSince: started ? now : prev.runningSince,
    lastToolActivityAt: next.running ? lastTool : null,
    celebratingUntil: started ? 0 : stopped ? now + ECHO_DOLL_CELEBRATING_MS : prev.celebratingUntil,
    lastActiveAt: started || stopped ? now : prev.lastActiveAt,
  }
}

export function readEchoDollState(t: EchoDollTracker, now: number): EchoDollState {
  return resolveEchoDollState({
    running: t.running,
    runningForMs: t.running ? Math.max(0, now - t.runningSince) : 0,
    sinceToolActivityMs: t.lastToolActivityAt !== null ? Math.max(0, now - t.lastToolActivityAt) : null,
    celebratingRemainingMs: Math.max(0, t.celebratingUntil - now),
    idleForMs: Math.max(0, now - t.lastActiveAt),
  })
}

/**
 * 定时器调度：运行或庆祝窗口内开 350ms 轻量 interval；
 * 纯 idle 只排一个到 180s 阈值的一次性 timeout；resting 后返回 null（无任何空转定时器）。
 */
export function getEchoDollSchedule(t: EchoDollTracker, now: number): { kind: 'interval' | 'timeout'; ms: number } | null {
  if (t.running || t.celebratingUntil > now) return { kind: 'interval', ms: ECHO_DOLL_TICK_MS }
  const remaining = t.lastActiveAt + ECHO_DOLL_RESTING_AFTER_MS - now
  if (remaining > 0) return { kind: 'timeout', ms: Math.max(20, remaining) }
  return null
}

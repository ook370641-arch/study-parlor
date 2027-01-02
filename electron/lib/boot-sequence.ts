/**
 * Main-process boot orchestration core (Electron-free, unit-testable).
 * IPC handlers must be registered before boot:complete so the renderer can
 * safely start store.init(). Network model probing and library report file
 * syncing are NOT on this critical path.
 */
export interface BootSequenceCoreDeps {
  prepareAndRegisterIpc: () => void
  sendProgress: (stage: string, progress: number) => void
  sendComplete: () => void
  syncNonCriticalReport: () => void
  scheduleNonCritical?: (task: () => void) => void
  onReportError?: (err: unknown) => void
  /** Total choreography duration in ms (default 2000). */
  durationMs?: number
  /** Tick interval in ms (default 45). */
  intervalMs?: number
  /** Renderer startBootWork 是否已完成（缺省视为就绪，保持纯编舞测试/调用兼容）。 */
  isWorkReady?: () => boolean
  /** 90% 后等待 work-ready 的安全上限（默认 7000ms）。 */
  workReadyTimeoutMs?: number
}

// 分阶段锚点（主进程显式传 durationMs=4500, intervalMs=40）：前段球与环展开快，45→95 主体显影从容铺开。
const BOOT_ANCHORS = [
  { at: 0, progress: 0 },
  { at: 0.15, progress: 15 },
  { at: 0.40, progress: 45 },
  { at: 0.62, progress: 72 },
  { at: 0.85, progress: 86 },
  { at: 1, progress: 100 },
] as const

/** 阶段文案只按 progress 计算：p<99.5 绝不产生「就绪」。 */
export function bootStageForProgress(p: number): string {
  if (p >= 99.5) return '就绪'
  if (p < 15) return '注册服务'
  if (p < 45) return '加载模型配置'
  if (p < 70) return '扫描学习库'
  return '初始化状态'
}

function progressAtRatio(t: number): { progress: number; stage: string } {
  for (let i = 1; i < BOOT_ANCHORS.length; i++) {
    const prev = BOOT_ANCHORS[i - 1]
    const next = BOOT_ANCHORS[i]
    if (t <= next.at) {
      const local = (t - prev.at) / (next.at - prev.at)
      const raw = prev.progress + (next.progress - prev.progress) * local
      const progress = Math.round(raw)
      return { progress, stage: bootStageForProgress(progress) }
    }
  }
  return { progress: 100, stage: bootStageForProgress(100) }
}

export async function runBootSequenceCore(deps: BootSequenceCoreDeps): Promise<void> {
  deps.prepareAndRegisterIpc()
  const durationMs = deps.durationMs ?? 2000
  const intervalMs = deps.intervalMs ?? 45
  const steps = Math.max(1, Math.round(durationMs / intervalMs))
  const isWorkReady = deps.isWorkReady ?? (() => true)
  const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

  deps.sendProgress('注册服务', 0)
  let lastProgress = 0
  let waiting = false
  for (let step = 1; step <= steps; step++) {
    await delay(durationMs / steps)
    const p = progressAtRatio(step / steps)
    if (p.progress >= 90 && !isWorkReady()) { waiting = true; break }
    if (p.progress !== lastProgress || step === steps) {
      deps.sendProgress(p.stage, p.progress)
      lastProgress = p.progress
    }
  }
  if (!isWorkReady() && (waiting || lastProgress < 100)) {
    const timeoutMs = deps.workReadyTimeoutMs ?? 7000
    const waitStart = Date.now()
    while (!isWorkReady() && Date.now() - waitStart < timeoutMs) {
      await delay(100)
      const nudged = Math.min(95, lastProgress + 1)
      if (nudged !== lastProgress) {
        deps.sendProgress(bootStageForProgress(nudged), nudged)
        lastProgress = nudged
      }
    }
  }
  if (lastProgress !== 100) deps.sendProgress(bootStageForProgress(100), 100)
  deps.sendComplete()

  const schedule = deps.scheduleNonCritical ?? ((task: () => void) => setTimeout(task, 0))
  schedule(() => {
    try {
      deps.syncNonCriticalReport()
    } catch (err) {
      deps.onReportError?.(err)
    }
  })
}

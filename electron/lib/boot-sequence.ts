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

export interface BootProgressTarget {
  isDestroyed(): boolean
  send(channel: string, ...args: unknown[]): void
}

export interface BootControllerDeps<C> {
  takeConfig: () => C | null
  run: (
    cfg: C,
    sendProgress: (stage: string, progress: number) => void,
    sendComplete: () => void,
  ) => Promise<void>
  onComplete?: () => void
}

/**
 * 主进程 boot 生命周期：窗口创建即可提前启动，后续 boot:start 共享同一在途 Promise。
 * 在途或已完成时向 requester 精准补发最近进度（已完成补发 boot:complete），不重跑序列。
 */
export function createBootController<C>(deps: BootControllerDeps<C>) {
  let inFlight: Promise<void> | null = null
  let completed = false
  let lastProgress: { stage: string; progress: number } | null = null

  return {
    request(broadcast: BootProgressTarget, requester?: BootProgressTarget) {
      if (completed) {
        if (requester && !requester.isDestroyed()) {
          if (lastProgress) requester.send('boot:progress', lastProgress.stage, lastProgress.progress)
          requester.send('boot:complete')
        }
        deps.onComplete?.()
        return { alreadyCompleted: true, done: Promise.resolve() }
      }

      const alreadyRunning = inFlight !== null
      if (!inFlight) {
        const cfg = deps.takeConfig()
        if (cfg) {
          inFlight = deps.run(
            cfg,
            (stage, progress) => {
              lastProgress = { stage, progress }
              if (!broadcast.isDestroyed()) broadcast.send('boot:progress', stage, progress)
            },
            () => {
              if (!broadcast.isDestroyed()) broadcast.send('boot:complete')
            },
          ).then(() => {
            completed = true
            deps.onComplete?.()
          }).finally(() => {
            inFlight = null
          })
        }
      }

      if (alreadyRunning && inFlight && lastProgress && requester && !requester.isDestroyed()) {
        requester.send('boot:progress', lastProgress.stage, lastProgress.progress)
      }
      return { alreadyCompleted: false, done: inFlight ?? Promise.resolve() }
    },
  }
}

// 分阶段锚点：不阻塞网络探活，按本地初始化真实步骤推进；40~45ms 步进让
// LoadingScreen 的涟漪环(10/20/30/40)、墨斑(35~65)、神经节点(20~60)、连线(50~85)、EMERGING(>75)
// 逐层展开，而不是同一拍批处理成 progress=100。
const BOOT_ANCHORS = [
  { at: 0, progress: 0, stage: '注册服务' },
  { at: 0.12, progress: 15, stage: '加载模型配置' },
  { at: 0.38, progress: 45, stage: '扫描学习库' },
  { at: 0.62, progress: 70, stage: '初始化状态' },
  { at: 0.85, progress: 85, stage: '就绪' },
  { at: 1, progress: 100, stage: '就绪' },
] as const

function progressAtRatio(t: number): { progress: number; stage: string } {
  for (let i = 1; i < BOOT_ANCHORS.length; i++) {
    const prev = BOOT_ANCHORS[i - 1]
    const next = BOOT_ANCHORS[i]
    if (t <= next.at) {
      const local = (t - prev.at) / (next.at - prev.at)
      const raw = prev.progress + (next.progress - prev.progress) * local
      const stage = t < 0.12 ? '注册服务' : next.stage
      return { progress: Math.round(raw), stage }
    }
  }
  return { progress: 100, stage: '就绪' }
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
        deps.sendProgress('就绪', nudged)
        lastProgress = nudged
      }
    }
  }
  if (lastProgress !== 100) deps.sendProgress('就绪', 100)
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

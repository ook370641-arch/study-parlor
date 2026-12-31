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
  /** Total choreography duration in ms (default 6000). */
  durationMs?: number
  /** Tick interval in ms (default 60). */
  intervalMs?: number
  /** Renderer startBootWork 是否已完成（缺省视为就绪，保持纯编舞测试/调用兼容）。 */
  isWorkReady?: () => boolean
  /** 90% 后等待 work-ready 的安全上限（默认 9000ms）。 */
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
 * 已完成时向 requester 补发最近进度与 boot:complete（刷新恢复）；在途运行中不立即回灌
 * lastProgress，避免后挂载 LoadingScreen 首帧直接跳到高进度，下一拍 60ms 广播自然接上。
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

      return { alreadyCompleted: false, done: inFlight ?? Promise.resolve() }
    },
  }
}

// 分阶段锚点（总时长默认 6s，60ms 一拍）：视觉公式不动，只拉长进度时间轴。
// 0→15%（墨核 20→60px 长大呼吸）占前 38%（~2.28s）；15→45% 环与墨斑展开至 ~4.08s；
// 连线阈值 >50% 在 t≈0.71（~4.26s）才越过；anchor 末值停在 90%，等 work-ready 后再升 100。
const BOOT_ANCHORS = [
  { at: 0, progress: 0, stage: '注册服务' },
  { at: 0.38, progress: 15, stage: '加载模型配置' },
  { at: 0.68, progress: 45, stage: '扫描学习库' },
  { at: 0.8, progress: 65, stage: '初始化状态' },
  { at: 0.92, progress: 85, stage: '就绪' },
  { at: 1, progress: 90, stage: '就绪' },
] as const

function progressAtRatio(t: number): { progress: number; stage: string } {
  for (let i = 1; i < BOOT_ANCHORS.length; i++) {
    const prev = BOOT_ANCHORS[i - 1]
    const next = BOOT_ANCHORS[i]
    if (t <= next.at) {
      const local = (t - prev.at) / (next.at - prev.at)
      const raw = prev.progress + (next.progress - prev.progress) * local
      const stage = t < 0.08 ? '注册服务' : next.stage
      return { progress: Math.round(raw * 10) / 10, stage }
    }
  }
  return { progress: 90, stage: '就绪' }
}

export async function runBootSequenceCore(deps: BootSequenceCoreDeps): Promise<void> {
  deps.prepareAndRegisterIpc()
  const durationMs = deps.durationMs ?? 6000
  const intervalMs = deps.intervalMs ?? 60
  const isWorkReady = deps.isWorkReady ?? (() => true)
  const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

  deps.sendProgress('注册服务', 0)
  let lastProgress = 0
  const loopStart = Date.now()
  while (Date.now() - loopStart < durationMs) {
    await delay(intervalMs)
    const elapsed = Date.now() - loopStart
    const p = progressAtRatio(Math.min(1, elapsed / durationMs))
    if (p.progress !== lastProgress || elapsed >= durationMs) {
      deps.sendProgress(p.stage, p.progress)
      lastProgress = p.progress
    }
  }
  if (!isWorkReady()) {
    const timeoutMs = deps.workReadyTimeoutMs ?? 9000
    const waitStart = Date.now()
    while (!isWorkReady() && Date.now() - waitStart < timeoutMs) {
      await delay(100)
      const nudged = Math.min(95, lastProgress + 1)
      if (nudged !== lastProgress) {
        deps.sendProgress('就绪', nudged)
        lastProgress = nudged
      }
    }
  } else {
    // 让 90% 至少独立绘制一拍，再升 100 进入原版 baseline 交接。
    await delay(intervalMs)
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

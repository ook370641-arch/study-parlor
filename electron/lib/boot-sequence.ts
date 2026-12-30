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
}

export async function runBootSequenceCore(deps: BootSequenceCoreDeps): Promise<void> {
  deps.prepareAndRegisterIpc()
  // Immediate stage notifications only — no artificial 50ms timer loops and no
  // network probe awaited here. Model availability is checked once in the
  // background after the first page is revealed (App's ipc.llmProbe).
  deps.sendProgress('注册服务', 15)
  deps.sendProgress('扫描学习库', 50)
  deps.sendProgress('初始化状态', 85)
  deps.sendProgress('就绪', 100)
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

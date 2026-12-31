import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBootController, runBootSequenceCore } from '@electron/lib/boot-sequence'

function makeTarget() {
  return {
    destroyed: false,
    isLoading: vi.fn(() => true),
    once: vi.fn(),
    isDestroyed() { return this.destroyed },
    send: vi.fn(),
  }
}

describe('主进程窗口一建好即并行启动 boot（不等 did-finish-load / React 挂载）', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('isLoading=true 且从未触发 did-finish-load 时立即 register IPC；后续 bootStart 共享幂等且不回灌高进度跳变；work-ready 前不发 complete', async () => {
    const broadcast = makeTarget()
    const registerIpc = vi.fn()
    const onWatchdogComplete = vi.fn()
    let workReady = false
    let pendingCfg: { id: string } | null = { id: 'cfg-1' }

    const controller = createBootController<{ id: string }>({
      takeConfig: () => {
        const cfg = pendingCfg
        pendingCfg = null
        return cfg
      },
      run: (cfg, sendProgress, sendComplete) => runBootSequenceCore({
        durationMs: 2000,
        intervalMs: 45,
        prepareAndRegisterIpc: () => { registerIpc(cfg.id) },
        sendProgress,
        sendComplete,
        syncNonCriticalReport: () => {},
        scheduleNonCritical: () => {},
        isWorkReady: () => workReady,
        workReadyTimeoutMs: 7000,
      }),
      onComplete: onWatchdogComplete,
    })

    const first = controller.request(broadcast)
    // 同步首拍即注册 IPC 并发出首个进度，未等待 did-finish-load
    expect(registerIpc).toHaveBeenCalledTimes(1)
    expect(registerIpc).toHaveBeenCalledWith('cfg-1')
    expect(broadcast.once).not.toHaveBeenCalled()
    expect(broadcast.send).toHaveBeenCalledWith('boot:progress', '注册服务', expect.any(Number))

    await vi.advanceTimersByTimeAsync(300)
    const broadcastProgress = broadcast.send.mock.calls.filter(c => c[0] === 'boot:progress')
    const latest = broadcastProgress[broadcastProgress.length - 1]
    expect(latest[2]).toBeGreaterThan(0)

    const lateRequester = makeTarget()
    const second = controller.request(broadcast, lateRequester)
    expect(second.done).toBe(first.done)
    expect(lateRequester.send).not.toHaveBeenCalled()
    expect(registerIpc).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(6500)
    // work-ready 未到，卡在 <=95% 且不发 complete
    expect(broadcast.send.mock.calls.some(c => c[0] === 'boot:complete')).toBe(false)
    workReady = true
    await vi.advanceTimersByTimeAsync(200)
    await first.done
    expect(broadcast.send.mock.calls.filter(c => c[0] === 'boot:complete')).toHaveLength(1)
    expect(onWatchdogComplete).toHaveBeenCalledTimes(1)

    const reloadRequester = makeTarget()
    const afterComplete = controller.request(broadcast, reloadRequester)
    expect(afterComplete.alreadyCompleted).toBe(true)
    await afterComplete.done
    expect(reloadRequester.send.mock.calls.map(c => c[0])).toEqual(['boot:progress', 'boot:complete'])
    expect(registerIpc).toHaveBeenCalledTimes(1)
  })

  it('首绘不被外链 loading.css 阻塞且主窗口禁用后台节流', () => {
    const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8')
    expect(html).not.toContain('rel="stylesheet" href="/loading.css"')
    const mainSrc = fs.readFileSync(path.join(process.cwd(), 'electron/main.ts'), 'utf8')
    expect(mainSrc).toContain('backgroundThrottling: false')
  })

  it('electron/main.ts 移除 runBootSequence 内 did-finish-load 串行等待并在 loadURL 后立即 request', () => {
    const mainSrc = fs.readFileSync(path.join(process.cwd(), 'electron/main.ts'), 'utf8')
    expect(mainSrc).not.toContain("win.webContents.once('did-finish-load'")
    expect(mainSrc).toContain('void bootController.request(mainWindow.webContents).done.catch')
    expect(mainSrc).toContain('bootController.request(mainWindow.webContents, event.sender)')
  })

  it('warmup.clientFiles 只含存在且首帧需要的入口文件', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'electron.vite.config.ts'), 'utf8')
    const block = src.match(/warmup:\s*{\s*clientFiles:\s*\[([\s\S]*?)\]/)
    expect(block).toBeTruthy()
    const files = Array.from(block![1].matchAll(/'([^']+)'/g)).map(m => m[1])
    expect(files).toEqual([
      './src/main.tsx',
      './src/App.tsx',
      './src/components/LoadingScreen.tsx',
      './src/components/PageLoadSkeleton.tsx',
      './src/pages/Cover.tsx',
    ])
    for (const f of files) expect(fs.existsSync(path.join(process.cwd(), f))).toBe(true)
  })
})

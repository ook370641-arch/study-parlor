import { test as base, chromium } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { spawn, ChildProcess } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import {
  createTestLibrary,
  cleanupTestLibrary,
  createTestConfigDir,
  cleanupTestConfigDir,
} from '../helpers/test-library'
import { killProcessTree, killProjectProcessesByPattern } from '../helpers/process-cleanup'
import { buildE2EElectronEnv, E2E_SAFE_CHROMIUM_ARGS, E2E_SPAWN_DETACHED } from '../helpers/electron-launch'

type E2EFixtures = {
  electronProcess: { process: ChildProcess; cdpUrl: string }
  window: Page
  testLibraryPath: string
  testConfigDir: string
  extraEnv: Record<string, string>
}

function waitForCdpUrl(proc: ChildProcess, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for Electron CDP URL (${timeoutMs}ms)`))
    }, timeoutMs)

    const onData = (data: Buffer) => {
      const line = data.toString()
      // Stream Electron logs to test output for debugging startup issues.
      process.stdout.write(line)
      const match = line.match(/DevTools listening on (ws:\/\/\S+)/)
      if (match && timer) {
        clearTimeout(timer)
        resolve(match[1])
      }
    }

    // Keep streams flowing so Electron does not block once the internal buffer fills up.
    proc.stdout?.on('data', onData)
    proc.stderr?.on('data', onData)
  })
}

async function waitForProcessExit(proc: ChildProcess, timeoutMs: number): Promise<void> {
  if (proc.exitCode !== null) return
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve()
    }, timeoutMs)
    proc.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

async function waitForCdpPort(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs
  const portMatch = url.match(/ws:\/\/127\.0\.0\.1:(\d+)/)
  if (!portMatch) throw new Error(`Could not extract port from CDP URL: ${url}`)
  const port = parseInt(portMatch[1], 10)

  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (response.ok) return
    } catch {
      // port not ready yet
    }
    await new Promise(r => setTimeout(r, 100))
  }
  throw new Error(`CDP port ${port} did not become ready within ${timeoutMs}ms`)
}

async function getAppPage(context: BrowserContext, timeoutMs: number): Promise<Page> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    for (const page of context.pages()) {
      const url = page.url()
      if (url !== 'about:blank' && url !== '') {
        return page
      }
    }
    await new Promise(r => setTimeout(r, 100))
  }
  throw new Error(`No app page found within ${timeoutMs}ms`)
}

export const test = base.extend<E2EFixtures>({
  testLibraryPath: async ({}, use) => {
    const dir = createTestLibrary()
    await use(dir)
  },

  testConfigDir: async ({}, use, testInfo) => {
    const dir = createTestConfigDir()
    await use(dir)

    const failed = testInfo.status === 'failed' || testInfo.status === 'timedOut'
    try {
      await cleanupTestConfigDir(dir, failed)
    } catch (err) {
      console.warn('[e2e] failed to clean up test config dir:', dir, err)
    }
  },

  extraEnv: async ({}, use) => {
    await use({})
  },

  electronProcess: async ({ testLibraryPath, testConfigDir, extraEnv }, use, testInfo) => {
    const { env, isolatedHome } = buildE2EElectronEnv({ testConfigDir, testLibraryPath, extraEnv })
    const appEntry = extraEnv.E2E_APP_ENTRY || process.env.E2E_APP_ENTRY || '.'

    const proc = spawn(
      require('electron') as string,
      // An isolated build can coexist with an active dev app without replacing out/.
      [...E2E_SAFE_CHROMIUM_ARGS, appEntry],
      {
        cwd: process.cwd(),
        env,
        detached: E2E_SPAWN_DETACHED,
      }
    )

    let cdpUrl: string
    try {
      cdpUrl = await waitForCdpUrl(proc, 60000)
      await waitForCdpPort(cdpUrl, 10000)
    } catch (err) {
      await killProcessTree(proc.pid)
      try { fs.rmSync(isolatedHome, { recursive: true, force: true }) } catch { /* ignore */ }
      throw err
    }

    try {
      await use({ process: proc, cdpUrl })
    } finally {
      await killProcessTree(proc.pid)
      await waitForProcessExit(proc, 15000)

      // 强行终止命令行仍包含该测试配置目录的残留进程，避免文件锁或孤儿 helper 进程残留。
      const { killed, failed } = await killProjectProcessesByPattern(process.cwd(), testConfigDir)
      if (killed.length) {
        console.log('[e2e] killed residual processes for config dir:', killed.join(', '))
      }
      if (failed.length) {
        console.warn('[e2e] failed to kill residual processes for config dir:', failed.map(f => f.pid).join(', '))
      }
      try { fs.rmSync(isolatedHome, { recursive: true, force: true }) } catch { /* ignore */ }

      const testFailed = testInfo.status === 'failed' || testInfo.status === 'timedOut'
      if (testFailed) {
        console.log(`[e2e] test failed, keeping test library for inspection: ${testLibraryPath}`)
      }
      try {
        await cleanupTestLibrary(testLibraryPath, testFailed)
      } catch (err) {
        console.warn('[e2e] failed to clean up test library:', testLibraryPath, err)
      }
    }
  },

  window: async ({ electronProcess }, use, testInfo) => {
    const portMatch = electronProcess.cdpUrl.match(/ws:\/\/127\.0\.0\.1:(\d+)/)
    const port = portMatch ? parseInt(portMatch[1], 10) : 9222
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 60000 })
    try {
      const context = browser.contexts()[0]
      if (!context) throw new Error('No browser context available')

      const page = await getAppPage(context, 30000)

      // 渲染进程诊断采集：此前 fixture 只转发主进程 stdout，渲染进程的
      // uncaught error / unhandledrejection 完全不可见（写作棕屏调查因此
      // 拿不到异常栈）。每个测试都会带上这份附件，失败时可直接定位。
      const consoleLines: string[] = []
      page.on('console', (msg) => {
        if (msg.type() === 'error' || msg.type() === 'warning') {
          consoleLines.push(`[console.${msg.type()}] ${msg.text()}`)
        }
      })
      page.on('pageerror', (err) => {
        consoleLines.push(`[pageerror] ${err.stack ?? err.message}`)
      })

      await page.waitForLoadState('domcontentloaded')
      await use(page)

      if (consoleLines.length > 0) {
        await testInfo.attach('renderer-console', {
          body: consoleLines.join('\n'),
          contentType: 'text/plain',
        })
      }
    } finally {
      // 5 秒内未完成优雅关闭也继续走主进程进程组回收，避免 CDP close 卡死拖垮 teardown。
      await Promise.race([
        browser.close().catch(() => {}),
        new Promise(resolve => setTimeout(resolve, 5000)),
      ])
    }
  },
})

export { expect } from '@playwright/test'

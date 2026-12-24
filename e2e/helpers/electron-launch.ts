import * as fs from 'node:fs'
import * as path from 'node:path'

/**
 * E2E 直启 Electron（非 Playwright _electron.launch）时必须显式带上的安全与稳定性参数：
 * - --use-mock-keychain：使用 Chromium 内存假钥匙串，绝不触碰 macOS Keychain（避免反复弹系统密码/钥匙串授权框）。
 * - 禁用遮挡/后台节流：防止多窗口重叠或窗口退到后台时渲染进程计时器与点击合成帧被冻结。
 */
export const E2E_SAFE_CHROMIUM_ARGS = [
  '--remote-debugging-port=0',
  '--no-sandbox',
  '--disable-gpu',
  '--use-mock-keychain',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling',
]

export function buildE2EElectronEnv(opts: {
  testConfigDir: string
  testLibraryPath: string
  extraEnv?: Record<string, string>
}): { env: NodeJS.ProcessEnv; isolatedHome: string } {
  const baseEnv = { ...process.env }
  delete baseEnv.ELECTRON_RUN_AS_NODE
  // 环境里的 ASR_API_KEY 不注入测试 Electron，防止测试误用真实外部 ASR Key。
  delete baseEnv.ASR_API_KEY
  // 每条测试独立的 HOME（位于各自 testConfigDir 下，随配置目录自动回收），
  // 即使文件级 test.use 传入了共享 tempHome.HOME 也强制隔离，杜绝用例间串 ASR/搜索 Key。
  const isolatedHome = path.join(opts.testConfigDir, 'e2e-home')
  fs.mkdirSync(isolatedHome, { recursive: true })
  const extra = opts.extraEnv ?? {}
  const env: NodeJS.ProcessEnv = {
    ...baseEnv,
    HOME: isolatedHome,
    USERPROFILE: isolatedHome,
    TAVILY_API_KEY: '',
    NODE_ENV: 'test',
    E2E_CONFIG_DIR: opts.testConfigDir,
    E2E_STUDY_LIBRARY_PATH: opts.testLibraryPath,
    E2E_SKIP_PROBE: '1',
    E2E_SILENT: '1',
    ...extra,
  }
  env.HOME = isolatedHome
  env.USERPROFILE = isolatedHome
  return { env, isolatedHome }
}

/**
 * POSIX 下以独立进程组启动 Electron（detached），保证 killProcessTree(-pid) 能一次性清掉整棵 Electron 树，
 * 不留下任何孤儿渲染/GPU/网络进程，也绝不误伤父进程组。
 */
export const E2E_SPAWN_DETACHED = process.platform !== 'win32'

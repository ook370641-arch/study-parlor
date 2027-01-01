// electron/lib/echo/demo-sandbox.ts
// 封面「点亮灯火（测试）」独立沙盒会话：
// - activeDemo 非空时，getEchoDir 与 profilePathFor 统一重定向到 os.tmpdir() 下的一次性沙盒目录；
// - 绝不修改全局 libraryPath、state.json、真实 <学习库>/.profile.json 或真实 点亮灯火/；
// - 退出时先阻断新写、关闭 demo 运行时（in-flight 清理落点仍在沙盒），再恢复正式根并物理删除沙盒。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { prepareEchoCodexHome } from './team/codex-home'

export const DEMO_DIR_PREFIX = 'studyparlor-echo-demo-'
export const DEMO_DIR_NAME_RE = /^studyparlor-echo-demo-[A-Za-z0-9_-]+$/
export const ECHO_DEMO_CLOSING_MESSAGE = '点亮灯火演示正在退出清理，请稍后再试'

export type ActiveDemoSession = {
  sandboxLibRoot: string
  sandboxEchoDir: string
  realLibraryPath: string
  startedAt: number
  status: 'active' | 'closing'
}

let activeDemo: ActiveDemoSession | null = null
let demoStopInProgress = 0
let opChain: Promise<unknown> = Promise.resolve()

function runExclusive<T>(fn: () => Promise<T>): Promise<T> {
  const next = opChain.then(fn, fn)
  opChain = next.then(() => undefined, () => undefined)
  return next
}

/** 内部或外部只读使用：返回当前 demo 会话快照（closing 阶段仍返回，直到正式根恢复）。 */
export function getActiveDemoSession(): ActiveDemoSession | null {
  return activeDemo ? { ...activeDemo } : null
}

/** 供 storage.getEchoDir 与 library-data.profilePathFor 调用（active 与 closing 均指向沙盒）。 */
export function getActiveDemoSandboxLibRoot(): string | null {
  return activeDemo ? activeDemo.sandboxLibRoot : null
}

export function getActiveDemoSandboxEchoDir(): string | null {
  return activeDemo ? activeDemo.sandboxEchoDir : null
}

/** 是否处于可正常交互的 demo 会话（closing 期间返回 false）。 */
export function isEchoDemoActive(): boolean {
  return activeDemo !== null && activeDemo.status === 'active'
}

export function isEchoDemoClosing(): boolean {
  return demoStopInProgress > 0 || activeDemo?.status === 'closing'
}

/**
 * 关闭窗口期的写保护：closing 阶段只允许落在沙盒目录内的原子写，
 * 任何试图写到沙盒外路径的迟到写入直接抛错拒绝，绝不落到真实库。
 */
export function assertDemoWriteAllowed(targetPath: string): void {
  if (!activeDemo || activeDemo.status !== 'closing') return
  const root = path.resolve(activeDemo.sandboxLibRoot)
  const resolved = path.resolve(targetPath)
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error(ECHO_DEMO_CLOSING_MESSAGE)
  }
}

const normalizeCase = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p)

/**
 * 物理删除前的硬校验：目标必须是 os.tmpdir()（或指定 tmpDir）的「直接子目录」，
 * 目录名严格匹配 studyparlor-echo-demo-<安全字符>，否则拒绝删除（一个字节都不删）。
 */
export function assertSafeDemoDirForDelete(targetPath: string, tmpDir?: string): string {
  if (typeof targetPath !== 'string' || !targetPath.trim()) {
    throw new Error('拒绝删除空路径')
  }
  const base = path.resolve(tmpDir || os.tmpdir())
  const resolved = path.resolve(targetPath)
  const parentOk = normalizeCase(path.dirname(resolved)) === normalizeCase(base)
  const insideTmp = normalizeCase(resolved).startsWith(normalizeCase(base) + path.sep.toLowerCase())
  const name = path.basename(resolved)
  if (!parentOk || !insideTmp || !DEMO_DIR_NAME_RE.test(name)) {
    throw new Error(`拒绝删除非演示沙盒目录: ${resolved}`)
  }
  return resolved
}

export async function deleteDemoSandboxDir(targetPath: string, tmpDir?: string): Promise<void> {
  const resolved = assertSafeDemoDirForDelete(targetPath, tmpDir)
  await fs.promises.rm(resolved, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 })
}

/** 启动后异步 janitor：只扫 tmpDir 顶层，删除严格匹配名称且非当前活跃沙盒的残留目录（跳过软链接）。 */
export async function cleanupStaleDemoSandboxes(opts?: { tmpDir?: string }): Promise<string[]> {
  const base = path.resolve(opts?.tmpDir || os.tmpdir())
  const activeRoot = activeDemo ? path.resolve(activeDemo.sandboxLibRoot) : null
  const removed: string[] = []
  let entries: fs.Dirent[]
  try {
    entries = await fs.promises.readdir(base, { withFileTypes: true })
  } catch {
    return removed
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue
    if (!DEMO_DIR_NAME_RE.test(entry.name)) continue
    const full = path.join(base, entry.name)
    if (activeRoot && normalizeCase(path.resolve(full)) === normalizeCase(activeRoot)) continue
    try {
      await deleteDemoSandboxDir(full, base)
      removed.push(full)
    } catch (err) {
      console.warn('[echo-demo] 清理残留演示目录失败:', (err as Error)?.message)
    }
  }
  return removed
}

/** before-quit 同步 best-effort 清理（短路径、不重试等待、失败留给下次启动 janitor）。 */
export function cleanupActiveDemoOnQuitSync(): void {
  const session = activeDemo
  activeDemo = null
  if (!session) return
  try {
    const resolved = assertSafeDemoDirForDelete(session.sandboxLibRoot)
    fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 0 })
  } catch (err) {
    console.warn('[echo-demo] 退出快速清理未完成:', (err as Error)?.message)
  }
}

/** 从真实 Echo settings 只继承「模型 / ASR 连接 / Codex 运行参数」白名单字段，绝不继承业务数据或个人词表。 */
const SETTINGS_INHERIT_WHITELIST = [
  'followGlobalModel', 'llmConfigId', 'model', 'reasoningEffort',
  'asrProvider', 'asrBaseUrl', 'asrModel', 'dashscopeWorkspaceId',
  'audioModel', 'audioInsightEnabled', 'asrSpeakerCount',
  'teamCodexCommand', 'teamMaxDelegationsPerTurn', 'teamDefaultPermissionPreset',
] as const

function buildSandboxSettings(sandboxLibRoot: string, realLibraryPath: string): Record<string, unknown> {
  let realRaw: Record<string, unknown> = {}
  try {
    const p = path.join(path.resolve(realLibraryPath), '点亮灯火', 'settings.json')
    realRaw = JSON.parse(fs.readFileSync(p, 'utf8')) as Record<string, unknown>
  } catch { /* 真实 settings 不存在或损坏时用代码默认 + 安全覆盖 */ }
  const inherited: Record<string, unknown> = {}
  for (const key of SETTINGS_INHERIT_WHITELIST) {
    if (key in realRaw && realRaw[key] !== undefined) inherited[key] = realRaw[key]
  }
  return {
    ...inherited,
    // 无人值守后台开关：全部关闭；扫描目录硬指到沙盒内专用空目录（绝不继承真实扫描目录，防移动删除源音频）
    recordingScanAutoEnabled: false,
    recordingScanDir: path.join(sandboxLibRoot, 'scan-inbox'),
    briefingDailySyncEnabled: false,
    briefingDailySyncCatchUp: false,
    briefingDailyTriggerEnabled: false,
    // 保留手动上传录音 → 转写完成 → 主助理事件卡链路；缺省模型 followGlobalModel 默认 true 跟随全局
    recordingEventTriggerEnabled: true,
  }
}

function seedSandboxCodexHome(realLibraryPath: string, sandboxLibRoot: string, sandboxEchoDir: string): void {
  const realHome = path.join(path.resolve(realLibraryPath), '点亮灯火', 'runtime', 'codex-home')
  const dstHome = path.join(sandboxEchoDir, 'runtime', 'codex-home')
  fs.mkdirSync(dstHome, { recursive: true, mode: 0o700 })

  for (const name of ['auth.json', 'config.toml', 'installation_id']) {
    const from = path.join(realHome, name)
    try {
      if (fs.existsSync(from) && fs.statSync(from).isFile()) fs.copyFileSync(from, path.join(dstHome, name))
    } catch { /* 单项复制失败由 prepareEchoCodexHome 兜底 */ }
  }
  // 已安装到 codex-home 的 skills 资源目录（非会话历史）一并复制，保证演示技能可用
  const skillsSrc = path.join(realHome, 'skills')
  try {
    if (fs.existsSync(skillsSrc) && fs.statSync(skillsSrc).isDirectory()) {
      fs.cpSync(skillsSrc, path.join(dstHome, 'skills'), { recursive: true })
    }
  } catch { /* skills 可选 */ }

  // 复用 Echo 自身的 codex-home 初始化：补齐 auth/config、强制 [windows] sandbox="unelevated" 与 memories=false；
  // legacyHomeOverride 指向自身以禁用 ~/.studyparlor/echo-codex-home 的 sessions 历史迁移。
  prepareEchoCodexHome({
    libraryPath: sandboxLibRoot,
    codexHome: dstHome,
    resyncAuth: false,
    legacyHomeOverride: dstHome,
  })
}

async function _stopInternal(opts: {
  tmpDir?: string
  teardownRuntime?: () => Promise<void> | void
  onClosing?: () => void | Promise<void>
}): Promise<{ ok: true; stopped: boolean }> {
  const session = activeDemo
  if (!session) return { ok: true, stopped: false }

  demoStopInProgress += 1
  session.status = 'closing'
  try {
    await opts.onClosing?.()
    // 先取消/排空 demo 会话运行中的任务并关闭引擎；此间 activeDemo 仍指向沙盒，
    // close() 的 flushPersistNow 也只写沙盒，绝不碰真实库。
    await opts.teardownRuntime?.()
  } catch (err) {
    console.warn('[echo-demo] 关闭 demo 运行时异常（继续清理）:', (err as Error)?.message)
  } finally {
    // 恢复正式根：此后 getEchoDir / profilePathFor 立即回到真实路径。
    // demo 引擎实例构造时持有的是 sandboxLibRoot 作为 libraryPath，即便有极晚回调也只会找沙盒路径。
    activeDemo = null
  }

  try {
    await deleteDemoSandboxDir(session.sandboxLibRoot, opts.tmpDir)
  } catch (err) {
    // EBUSY 等极端占用：正式根已恢复、activeDemo 已空，留给下次启动 janitor，绝不 fallback 删别处。
    console.warn('[echo-demo] 沙盒物理删除未完全成功，交由启动 janitor 清理:', (err as Error)?.message)
  } finally {
    demoStopInProgress -= 1
  }
  return { ok: true, stopped: true }
}

async function _startInternal(opts: {
  realLibraryPath: string
  tmpDir?: string
  onBeforeStart?: () => Promise<void> | void
  teardownDemoRuntime?: () => Promise<void> | void
}): Promise<{ ok: true; started: boolean }> {
  if (!opts.realLibraryPath || !opts.realLibraryPath.trim()) {
    throw new Error('缺少正式学习库路径，无法启动演示沙盒')
  }
  if (activeDemo) {
    await _stopInternal({ tmpDir: opts.tmpDir, teardownRuntime: opts.teardownDemoRuntime })
  } else if (opts.onBeforeStart) {
    // 首次进入 demo 前关闭缓存的正式 Team 引擎（其 close 会把未落盘内存 flush 到真实根并封死回调），
    // 避免正式引擎在 demo 期间继续向被重定向的 getEchoDir 写房间消息。
    await opts.onBeforeStart()
  }

  const baseTmp = path.resolve(opts.tmpDir || os.tmpdir())
  const dirName = `${DEMO_DIR_PREFIX}${Date.now()}-${crypto.randomBytes(6).toString('hex')}`
  const sandboxLibRoot = path.join(baseTmp, dirName)
  const sandboxEchoDir = path.join(sandboxLibRoot, '点亮灯火')
  assertSafeDemoDirForDelete(sandboxLibRoot, baseTmp)

  try {
    fs.mkdirSync(sandboxEchoDir, { recursive: true })
    fs.mkdirSync(path.join(sandboxLibRoot, 'scan-inbox'), { recursive: true })
    // .profile.json 故意不创建：loadProfile 走 profilePathFor → 沙盒空默认。
    fs.writeFileSync(path.join(sandboxEchoDir, 'settings.json'), JSON.stringify(buildSandboxSettings(sandboxLibRoot, opts.realLibraryPath), null, 2), 'utf8')
    seedSandboxCodexHome(opts.realLibraryPath, sandboxLibRoot, sandboxEchoDir)

    activeDemo = {
      sandboxLibRoot,
      sandboxEchoDir,
      realLibraryPath: path.resolve(opts.realLibraryPath),
      startedAt: Date.now(),
      status: 'active',
    }
    return { ok: true, started: true }
  } catch (err) {
    activeDemo = null
    try {
      fs.rmSync(assertSafeDemoDirForDelete(sandboxLibRoot, baseTmp), { recursive: true, force: true, maxRetries: 4, retryDelay: 150 })
    } catch { /* 半成品清理失败由 janitor 兜底 */ }
    throw err
  }
}

export async function startEchoDemo(opts: {
  realLibraryPath: string
  tmpDir?: string
  onBeforeStart?: () => Promise<void> | void
  teardownDemoRuntime?: () => Promise<void> | void
}): Promise<{ ok: true; started: boolean }> {
  return runExclusive(() => _startInternal(opts))
}

export async function stopEchoDemo(opts?: {
  tmpDir?: string
  teardownRuntime?: () => Promise<void> | void
  onClosing?: () => void | Promise<void>
}): Promise<{ ok: true; stopped: boolean }> {
  return runExclusive(() => _stopInternal(opts ?? {}))
}

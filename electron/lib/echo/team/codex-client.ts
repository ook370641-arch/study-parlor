import { spawn, type ChildProcess } from 'node:child_process'
import { getHydratedPathEnv } from './codex-command'

export class CodexRpcError extends Error {
  code: number
  method?: string
  data?: unknown
  constructor(code: number, message: string, method?: string, data?: unknown) {
    super(message)
    this.name = 'CodexRpcError'
    this.code = code
    this.method = method
    this.data = data
  }
}

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout | null; method: string }

export type CodexClientOptions = {
  command: string
  prefixArgs?: string[]
  args?: string[]
  env?: Record<string, string>
  cwd?: string
  onNotification?: (method: string, params: unknown) => void
  onServerRequest?: (method: string, params: unknown) => Promise<unknown> | unknown
  onClose?: (info: { code: number | null; signal: string | null; stderrTail: string }) => void
  requestTimeoutMs?: number
}

export type CodexAppServerClient = {
  readonly pid: number | undefined
  readonly isClosed: boolean
  request: <T = unknown>(method: string, params?: unknown, timeoutMs?: number) => Promise<T>
  notify: (method: string, params?: unknown) => void
  close: () => Promise<void>
  stderrTail: () => string
  addNotificationListener: (fn: (method: string, params: any) => void) => () => void
  setServerRequestHandler: (fn: (method: string, params: any) => Promise<unknown> | unknown) => void
}

export function needsShellForCodexCommand(command: string, platform: NodeJS.Platform = process.platform): boolean {
  // Windows 上 .cmd/.bat 与无扩展名裸命令（如兜底 'codex'）需经 cmd.exe 按 PATHEXT 解析
  return platform === 'win32' && !/\.(exe|com)$/i.test(command)
}

const MAX_LINE = 32 * 1024 * 1024

export function spawnCodexAppServer(opts: CodexClientOptions): Promise<CodexAppServerClient> {
  const command = opts.command
  const basePrefix = [...(opts.prefixArgs || [])]
  const args = opts.args !== undefined
    ? [...basePrefix, ...opts.args]
    : (basePrefix.includes('app-server') ? basePrefix : [...basePrefix, 'app-server', '--listen', 'stdio://'])
  const child: ChildProcess = spawn(command, args, {
    cwd: opts.cwd,
    ...(needsShellForCodexCommand(command) ? { shell: true } : {}),
    env: { ...process.env, PATH: opts.env?.PATH || getHydratedPathEnv(), ...(opts.env || {}), ...(opts.env?.PATH ? { PATH: opts.env.PATH } : {}) },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  })

  let closed = false
  let initialized = false
  let nextId = 1
  let buffer = ''
  const notificationListeners = new Set<(method: string, params: any) => void>()
  let serverRequestHandler = opts.onServerRequest
  const stderrLines: string[] = []
  const pending = new Map<number, Pending>()
  let resolveExit: ((v: { code: number | null; signal: NodeJS.Signals | null }) => void) | null = null
  const exitPromise = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(r => { resolveExit = r })

  const failAllPending = (err: Error) => {
    for (const [, p] of pending) {
      if (p.timer) clearTimeout(p.timer)
      p.reject(err)
    }
    pending.clear()
  }

  const closeInternal = (reason?: string) => {
    if (closed) return
    closed = true
    failAllPending(new CodexRpcError(-32099, reason || 'Codex app-server 连接已关闭'))
    try { child.stdin!.end() } catch { /* ignore */ }
    const t = setTimeout(() => {
      try { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL') } catch { /* ignore */ }
    }, 600)
    t.unref?.()
  }
  let closePromise: Promise<void> | null = null
  const closeAndWait = (): Promise<void> => {
    if (!closePromise) {
      closeInternal()
      closePromise = Promise.race([
        exitPromise.then(() => undefined),
        new Promise<void>(resolve => {
          const timer = setTimeout(resolve, 1400)
          timer.unref?.()
        }),
      ])
    }
    return closePromise
  }

  const handleLine = (line: string) => {
    if (!line.trim()) return
    let msg: Record<string, unknown>
    try { msg = JSON.parse(line) as Record<string, unknown> } catch { return }
    if (typeof msg.method === 'string' && msg.id !== undefined && msg.id !== null) {
      const id = msg.id as string | number
      Promise.resolve(serverRequestHandler ? serverRequestHandler(msg.method, msg.params) : Promise.resolve({}))
        .then(result => {
          writeOut({ jsonrpc: '2.0', id, result: result === undefined ? {} : result })
        })
        .catch(err => {
          writeOut({ jsonrpc: '2.0', id, error: { code: -32603, message: (err as Error)?.message || 'server request failed' } })
        })
      return
    }
    if (typeof msg.method === 'string') {
      try { opts.onNotification?.(msg.method, msg.params) } catch { /* listener isolation */ }
      for (const fn of [...notificationListeners]) { try { fn(msg.method, msg.params) } catch { /* isolation */ } }
      return
    }
    if (msg.id !== undefined && msg.id !== null) {
      const id = Number(msg.id)
      const p = pending.get(id)
      if (!p) return
      pending.delete(id)
      if (p.timer) clearTimeout(p.timer)
      if (msg.error && typeof msg.error === 'object') {
        const e = msg.error as { code?: number; message?: string; data?: unknown }
        p.reject(new CodexRpcError(e.code ?? -32603, e.message || 'Codex RPC 错误', p.method, e.data))
      } else {
        p.resolve(msg.result)
      }
    }
  }

  const writeOut = (obj: Record<string, unknown>) => {
    if (closed || child.stdin!.destroyed) return
    try { child.stdin!.write(JSON.stringify(obj) + '\n') } catch { /* ignore */ }
  }

  child.stdout!.setEncoding('utf8')
  child.stdout!.on('data', (chunk: string) => {
    if (closed) return
    buffer += chunk
    if (buffer.length > MAX_LINE) {
      closeInternal()
      return
    }
    let nl = buffer.indexOf('\n')
    while (nl >= 0) {
      const line = buffer.slice(0, nl).replace(/\r$/, '')
      buffer = buffer.slice(nl + 1)
      handleLine(line)
      nl = buffer.indexOf('\n')
    }
  })

  child.stderr!.setEncoding('utf8')
  child.stderr!.on('data', (chunk: string) => {
    for (const line of chunk.split(/\r?\n/)) {
      if (!line.trim()) continue
      stderrLines.push(line)
      if (stderrLines.length > 200) stderrLines.shift()
    }
  })

  child.on('error', (err: Error) => {
    const code = (err as NodeJS.ErrnoException).code || ''
    stderrLines.push(`spawn error: ${code} ${err.message}`.trim())
    // spawn 失败（ENOENT 等）不一定会触发 exit，立即关闭并拒绝 pending initialize，避免空等超时
    closeInternal(code === 'ENOENT'
      ? `未找到 Codex 可执行文件（${command}）。请在「配置 → Agent 团队」中填写 codex.exe 完整路径，或安装 Codex CLI 后重试`
      : `Codex 启动失败：${err.message}`)
  })
  child.on('exit', (code: number | null, signal: NodeJS.Signals | null) => {
    resolveExit?.({ code, signal })
    closeInternal()
    opts.onClose?.({ code, signal: signal as string | null, stderrTail: stderrLines.slice(-20).join('\n') })
  })

  const client: CodexAppServerClient = {
    get pid() { return child.pid },
    get isClosed() { return closed },
    request: <T = unknown>(method: string, params?: unknown, timeoutMs?: number) => new Promise<T>((resolve, reject) => {
      if (closed) return reject(new CodexRpcError(-32099, `Codex 连接已关闭（${method}）`, method))
      const id = nextId++
      const ms = timeoutMs ?? opts.requestTimeoutMs ?? 60_000
      const timer = ms > 0 ? setTimeout(() => {
        if (!pending.has(id)) return
        pending.delete(id)
        reject(new CodexRpcError(-32098, `Codex ${method} 请求超时（${ms}ms）`, method))
      }, ms) : null
      timer?.unref?.()
      pending.set(id, { resolve: v => resolve(v as T), reject, timer, method })
      writeOut({ jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) })
    }),
    notify: (method, params) => writeOut({ jsonrpc: '2.0', method, ...(params !== undefined ? { params } : {}) }),
    close: closeAndWait,
    stderrTail: () => stderrLines.slice(-20).join('\n'),
    addNotificationListener: (fn) => { notificationListeners.add(fn); return () => notificationListeners.delete(fn) },
    setServerRequestHandler: (fn) => { serverRequestHandler = fn },
  }

  return (async () => {
    try {
      await client.request('initialize', {
        clientInfo: { name: 'study_parlor_echo', title: '学者夜话 Echo', version: '1.1.0' },
        capabilities: { experimentalApi: true, requestAttestation: false },
      }, 15_000)
      client.notify('initialized', {})
      initialized = true
      return client
    } catch (err) {
      closeInternal()
      await Promise.race([exitPromise, new Promise(r => setTimeout(r, 800))])
      throw new Error(`Codex app-server 握手失败：${(err as Error)?.message || err}${client.stderrTail() ? `\n${client.stderrTail()}` : ''}`)
    } finally {
      void initialized
    }
  })()
}

import http from 'node:http'
import crypto from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { toolsForRole } from './tools-defs'

export type McpSessionContext = {
  token: string
  role: 'main' | 'member'
  agentId: string
  threadKey: string
  scopeKey: string
  rootTurnId: string
  disabledTools: string[]
  delegationBudget?: { count: number; max: number }
}

type Registered = { ctx: McpSessionContext }

export type BridgeCallResult = { content: { type: 'text'; text: string }[]; isError?: boolean; structuredContent?: Record<string, unknown> }

export class EchoMcpBridge {
  private server: http.Server | null = null
  private sessions = new Map<string, Registered>()
  private url = ''

  constructor(private opts: {
    onCall: (ctx: McpSessionContext, name: string, args: Record<string, unknown>) => Promise<BridgeCallResult>
    getDisabledTools?: (ctx: McpSessionContext) => string[]
  }) {}

  start(): Promise<string> {
    if (this.server && this.url) return Promise.resolve(this.url)
    this.server = http.createServer((req, res) => {
      const auth = String(req.headers.authorization || '')
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
      const entry = token ? this.sessions.get(token) : undefined
      const sendJson = (status: number, obj: unknown) => {
        res.statusCode = status
        res.setHeader('content-type', 'application/json; charset=utf-8')
        res.end(JSON.stringify(obj))
      }
      if (!entry) return sendJson(401, { error: 'unauthorized or expired MCP session token' })
      if (req.method !== 'POST') return sendJson(405, { error: 'method not allowed' })
      const chunks: Buffer[] = []
      let total = 0
      req.on('data', c => {
        total += c.length
        if (total > 8 * 1024 * 1024) { req.destroy(); return }
        chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c))
      })
      req.on('end', () => {
        let body: any = {}
        try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {} } catch { return sendJson(400, { error: 'invalid JSON' }) }
        const run = async () => {
          const currentDisabled = () => {
            const next = this.opts.getDisabledTools ? this.opts.getDisabledTools(entry.ctx) : entry.ctx.disabledTools
            entry.ctx.disabledTools = [...(next || [])]
            return entry.ctx.disabledTools
          }
          if (req.url === '/tools/list') {
            return sendJson(200, { tools: toolsForRole(entry.ctx.role, currentDisabled()) })
          }
          if (req.url === '/tools/call') {
            const name = String(body.name || '')
            const disabledTools = currentDisabled()
            // 服务端二次硬校验：invoke_agent 永远只对 role === 'main' 开放（即使客户端伪造 tools/list 之外的请求也拒绝）
            if (name === 'invoke_agent' && entry.ctx.role !== 'main') {
              return sendJson(403, { error: '权限不足：只有主助理可以调用 invoke_agent 唤起其他成员' })
            }
            const allowed = toolsForRole(entry.ctx.role, disabledTools).some(t => t.name === name)
            if (!allowed) return sendJson(403, { error: `工具 ${name} 未向当前会话开放或已被停用` })
            const out = await this.opts.onCall(entry.ctx, name, (body.arguments || {}) as Record<string, unknown>)
            return sendJson(200, out)
          }
          return sendJson(404, { error: 'not found' })
        }
        run().catch(err => sendJson(500, { error: (err as Error)?.message || 'internal error' }))
      })
    })
    return new Promise((resolve, reject) => {
      this.server!.once('error', reject)
      this.server!.listen(0, '127.0.0.1', () => {
        const addr = this.server!.address() as AddressInfo
        this.url = `http://127.0.0.1:${addr.port}`
        resolve(this.url)
      })
    })
  }

  registerSession(ctx: Omit<McpSessionContext, 'token'>): McpSessionContext {
    const token = crypto.randomBytes(24).toString('hex')
    const full: McpSessionContext = { ...ctx, token }
    this.sessions.set(token, { ctx: full })
    return full
  }

  updateDelegationBudget(token: string, budget: { count: number; max: number } | undefined): void {
    const entry = this.sessions.get(token)
    if (entry) entry.ctx.delegationBudget = budget
  }

  updateDisabledTools(token: string, disabledTools: string[]): void {
    const entry = this.sessions.get(token)
    if (entry) entry.ctx.disabledTools = [...disabledTools]
  }

  unregisterSession(token: string): void {
    this.sessions.delete(token)
  }

  getUrl(): string { return this.url }
  sessionCount(): number { return this.sessions.size }

  async close(): Promise<void> {
    this.sessions.clear()
    if (!this.server) return
    const s = this.server
    this.server = null
    this.url = ''
    await new Promise<void>(r => s.close(() => r()))
  }
}

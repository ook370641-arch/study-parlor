/**
 * Echo MCP stdio 代理（由 Codex app-server 按 mcp_servers.echo 配置拉起）。
 * 不持有业务逻辑与密钥：只通过本机 loopback HTTP + 一次性 Bearer token 与 Echo 主进程通信。
 * stdio 协议：NDJSON JSON-RPC 2.0（MCP stdio 标准，每行一条消息）。
 */
import http from 'node:http'

const BRIDGE_URL = process.env.ECHO_MCP_BRIDGE_URL || ''
const BRIDGE_TOKEN = process.env.ECHO_MCP_BRIDGE_TOKEN || ''
const PROTOCOL_VERSION = '2024-11-05'

function postJson(pathname: string, body: unknown, timeoutMs: number): Promise<any> {
  return new Promise((resolve, reject) => {
    let u: URL
    try { u = new URL(pathname, BRIDGE_URL) } catch (e) { return reject(e) }
    const payload = Buffer.from(JSON.stringify(body), 'utf8')
    const req = http.request({
      hostname: u.hostname,
      port: u.port,
      path: u.pathname,
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': String(payload.length),
        authorization: `Bearer ${BRIDGE_TOKEN}`,
      },
      timeout: timeoutMs,
    }, res => {
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)))
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8')
        try {
          const parsed = JSON.parse(raw)
          if ((res.statusCode || 500) >= 400) return reject(new Error(parsed?.error || `bridge HTTP ${res.statusCode}`))
          resolve(parsed)
        } catch (e) { reject(new Error(`bridge 响应解析失败：${(e as Error).message}`)) }
      })
    })
    req.on('timeout', () => { req.destroy(new Error('bridge 请求超时')) })
    req.on('error', reject)
    req.write(payload)
    req.end()
  })
}

function write(msg: Record<string, unknown>): void {
  process.stdout.write(JSON.stringify(msg) + '\n')
}

let buf = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk: string) => {
  buf += chunk
  let idx = buf.indexOf('\n')
  while (idx >= 0) {
    const line = buf.slice(0, idx).trim()
    buf = buf.slice(idx + 1)
    idx = buf.indexOf('\n')
    if (line) void handleLine(line)
  }
})
process.stdin.on('end', () => process.exit(0))

async function handleLine(line: string): Promise<void> {
  let msg: any
  try { msg = JSON.parse(line) } catch { return }
  if (!msg || typeof msg.method !== 'string') return
  const isNotification = msg.id === undefined || msg.id === null
  const id = msg.id

  try {
    switch (msg.method) {
      case 'initialize':
        if (!isNotification) write({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: msg.params?.protocolVersion || PROTOCOL_VERSION,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'echo-team-mcp', version: '1.0.0' },
          },
        })
        return
      case 'ping':
        if (!isNotification) write({ jsonrpc: '2.0', id, result: {} })
        return
      case 'tools/list': {
        if (isNotification) return
        const res = await postJson('/tools/list', {}, 15_000)
        write({ jsonrpc: '2.0', id, result: { tools: Array.isArray(res?.tools) ? res.tools : [] } })
        return
      }
      case 'tools/call': {
        if (isNotification) return
        const name = String(msg.params?.name || '')
        const args = msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {}
        try {
          const res = await postJson('/tools/call', { name, arguments: args }, 600_000)
          write({ jsonrpc: '2.0', id, result: { content: res.content || [{ type: 'text', text: '' }], ...(res.isError ? { isError: true } : {}), ...(res.structuredContent ? { structuredContent: res.structuredContent } : {}) } })
        } catch (e) {
          write({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `Echo 工具 ${name} 执行失败：${(e as Error)?.message || String(e)}` }], isError: true } })
        }
        return
      }
      case 'resources/list':
        if (!isNotification) write({ jsonrpc: '2.0', id, result: { resources: [] } })
        return
      case 'prompts/list':
        if (!isNotification) write({ jsonrpc: '2.0', id, result: { prompts: [] } })
        return
      default:
        if (!isNotification) write({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${msg.method}` } })
    }
  } catch (e) {
    if (!isNotification) write({ jsonrpc: '2.0', id, error: { code: -32603, message: (e as Error)?.message || 'internal error' } })
  }
}

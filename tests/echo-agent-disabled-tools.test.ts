import { describe, expect, it, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { upsertAgent, listAgents } from '@electron/lib/echo/team/agent-store'
import { saveEchoSettings } from '@electron/lib/echo/storage'
import { getAgentPaths } from '@electron/lib/echo/team/paths'
import { resolveEffectiveDisabledTools, toolsForRole, ECHO_TOOL_GROUPS, ECHO_MCP_BASE_TOOLS, INVOKE_AGENT_TOOL, PROPOSE_AGENT_TOOL } from '@electron/lib/echo/team/mcp/tools-defs'
import { EchoTeamEngine } from '@electron/lib/echo/team/team-engine'

const dirs: string[] = []
const engines: EchoTeamEngine[] = []
function tempLib(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-disabled-tools-'))
  dirs.push(d)
  return d
}
afterEach(async () => {
  for (const e of engines.splice(0)) await e.close()
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 })
})

function httpJson(url: string, token: string, route: string, body?: unknown): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const u = new URL(url)
    const payload = body === undefined ? '' : Buffer.from(JSON.stringify(body))
    const req = http.request({
      hostname: u.hostname, port: u.port, path: route, method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'content-length': String(payload.length) },
    }, res => {
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(Buffer.from(c)))
      res.on('end', () => resolve({ status: res.statusCode || 0, body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') }))
    })
    req.on('error', reject)
    req.end(payload)
  })
}

describe('成员级 disabledTools（E：落盘与并集生效）', () => {
  it('normalizeProfile / upsert / listAgents 完整往返数组与 null，过滤非字符串项', () => {
    const lib = tempLib()
    const a = upsertAgent(lib, { name: '甲成员', disabledTools: ['search_echo', 123 as unknown as string, 'save_artifact'] })
    expect(a.disabledTools).toEqual(['search_echo', 'save_artifact'])
    const reloaded = listAgents(lib).find(x => x.id === a.id)
    expect(reloaded?.disabledTools).toEqual(['search_echo', 'save_artifact'])

    const b = upsertAgent(lib, { name: '乙成员' })
    expect(b.disabledTools ?? null).toBeNull()
    // 直接写老格式 agent.json（无 disabledTools 字段）应读成 null
    const p = getAgentPaths(lib, b.id)
    const raw = JSON.parse(fs.readFileSync(p.metaPath, 'utf8'))
    delete raw.disabledTools
    fs.writeFileSync(p.metaPath, JSON.stringify(raw), 'utf8')
    expect(listAgents(lib).find(x => x.id === b.id)?.disabledTools ?? null).toBeNull()

    const aNull = upsertAgent(lib, { id: a.id, name: a.name, disabledTools: null })
    expect(aNull.disabledTools ?? null).toBeNull()
    expect(listAgents(lib).find(x => x.id === a.id)?.disabledTools ?? null).toBeNull()
  })

  it('并集语义去重且过滤空项，主进程会话 token 初始化与动态回调一致', async () => {
    expect(resolveEffectiveDisabledTools(['save_todos', 'save_todos'], ['search_echo'])).toEqual(['save_todos', 'search_echo'])
    expect(resolveEffectiveDisabledTools(['save_todos'], null)).toEqual(['save_todos'])
    expect(resolveEffectiveDisabledTools([], undefined)).toEqual([])

    const lib = tempLib()
    saveEchoSettings(lib, { disabledTools: ['save_todos'] })
    const agent = upsertAgent(lib, { name: '丙成员', disabledTools: ['search_echo'] })
    const prevScript = process.env.ECHO_MCP_SERVER_SCRIPT
    const dummy = path.join(lib, 'dummy-mcp.js')
    fs.writeFileSync(dummy, '// dummy')
    process.env.ECHO_MCP_SERVER_SCRIPT = dummy
    try {
      const engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {}, codexHomeOverride: path.join(lib, 'codex-home') })
      engines.push(engine)
      const built = (engine as unknown as { buildMcpConfigForSession: (k: string, s: string, a: typeof agent) => { token: string } })
        .buildMcpConfigForSession('t-init-1', 'private:init', { ...agent, disabledTools: ['search_echo'] })
      expect(built.token).toBeTruthy()
      const url = await engine.bridge.start()
      const names = (await httpJson(url, built.token, '/tools/list')).body.tools.map((t: { name: string }) => t.name)
      expect(names).not.toContain('save_todos')
      expect(names).not.toContain('search_echo')
    } finally {
      if (prevScript === undefined) delete process.env.ECHO_MCP_SERVER_SCRIPT
      else process.env.ECHO_MCP_SERVER_SCRIPT = prevScript
    }
  })

  it('tools 分组元数据覆盖全部真实 Echo 工具且不遗漏', () => {
    const grouped = ECHO_TOOL_GROUPS.flatMap(g => g.tools)
    const all = [...ECHO_MCP_BASE_TOOLS.map(t => t.name), INVOKE_AGENT_TOOL.name, PROPOSE_AGENT_TOOL.name]
    expect(new Set(grouped).size).toBe(grouped.length)
    expect([...grouped].sort()).toEqual([...all].sort())
  })

  it('MCP bridge /tools/list 与 /tools/call：全局总开关对所有成员生效，成员 A 额外停用不影响成员 B，非 main 调 invoke_agent 403', async () => {
    const lib = tempLib()
    saveEchoSettings(lib, { disabledTools: ['save_todos'] })
    const a = upsertAgent(lib, { name: '成员A', disabledTools: ['search_echo'] })
    const b = upsertAgent(lib, { name: '成员B', disabledTools: [] })
    const engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
    engines.push(engine)
    const url = await engine.bridge.start()

    const tokenA = engine.bridge.registerSession({ role: 'member', agentId: a.id, threadKey: 'ta', scopeKey: 'sa', rootTurnId: 'ra', disabledTools: [] }).token
    const tokenB = engine.bridge.registerSession({ role: 'member', agentId: b.id, threadKey: 'tb', scopeKey: 'sb', rootTurnId: 'rb', disabledTools: [] }).token
    const mainToken = engine.bridge.registerSession({ role: 'main', agentId: 'main-assistant', threadKey: 'tm', scopeKey: 'room', rootTurnId: 'rm', disabledTools: [] }).token

    const listA = (await httpJson(url, tokenA, '/tools/list')).body.tools.map((t: { name: string }) => t.name)
    const listB = (await httpJson(url, tokenB, '/tools/list')).body.tools.map((t: { name: string }) => t.name)
    const listMain = (await httpJson(url, mainToken, '/tools/list')).body.tools.map((t: { name: string }) => t.name)

    expect(listA).not.toContain('save_todos')
    expect(listA).not.toContain('search_echo')
    expect(listB).not.toContain('save_todos')
    expect(listB).toContain('search_echo')
    expect(listA).not.toContain('invoke_agent')
    expect(listB).not.toContain('invoke_agent')
    expect(listMain).toContain('invoke_agent')
    expect(listMain).not.toContain('save_todos')
    expect(toolsForRole('member', resolveEffectiveDisabledTools(['save_todos'], a.disabledTools)).some(t => t.name === 'search_echo')).toBe(false)

    expect((await httpJson(url, tokenA, '/tools/call', { name: 'search_echo', arguments: { query: '测试' } })).status).toBe(403)
    expect((await httpJson(url, tokenA, '/tools/call', { name: 'save_todos', arguments: { items: [{ text: 'x' }] } })).status).toBe(403)
    expect((await httpJson(url, tokenB, '/tools/call', { name: 'search_echo', arguments: { query: '测试' } })).status).toBe(200)
    expect((await httpJson(url, tokenB, '/tools/call', { name: 'invoke_agent', arguments: { agentId: a.id, task: 'x' } })).status).toBe(403)
  })
})

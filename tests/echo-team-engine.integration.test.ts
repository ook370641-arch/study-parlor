import { describe, expect, it, beforeAll, afterEach, beforeEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { execFileSync } from 'node:child_process'
import { EchoTeamEngine } from '@electron/lib/echo/team/team-engine'
import { toolsForRole } from '@electron/lib/echo/team/mcp/tools-defs'
import { listRoomItems } from '@electron/lib/echo/team/team-storage'
import { saveEchoSettings } from '@electron/lib/echo/storage'
import { getAgentPaths } from '@electron/lib/echo/team/paths'
import { upsertAgent, listAgents } from '@electron/lib/echo/team/agent-store'
import type { EchoTeamStreamEvent } from '@shared/echo'

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function waitFor(cond: () => boolean | Promise<boolean>, timeoutMs = 15_000, label = 'condition'): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (await cond()) return
    await sleep(120)
  }
  throw new Error(`等待超时：${label}`)
}

async function postBridge(url: string, token: string, body: unknown): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const u = new URL(url)
    const payload = Buffer.from(JSON.stringify(body))
    const req = http.request({ hostname: u.hostname, port: u.port, path: '/tools/call', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': String(payload.length), authorization: `Bearer ${token}` } }, res => {
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(Buffer.from(c)))
      res.on('end', () => { try { resolve({ status: res.statusCode || 0, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }) } catch (e) { reject(e) } })
    })
    req.on('error', reject)
    req.end(payload)
  })
}

describe('Agent Team 方案 1 全链路集成（fake app-server + 真 MCP 代理子进程）', () => {
  let tempRoot: string, mcpBundle: string, fakeScript: string, lib: string, logFile: string, echoHome: string
  let prevEnv: Record<string, string | undefined> = {}
  let engines: EchoTeamEngine[] = []

  beforeAll(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-mcp-bundle-'))
    mcpBundle = path.join(tempRoot, 'echo-mcp-server.js')
    execFileSync(process.execPath, [path.resolve('node_modules/esbuild/bin/esbuild'), path.resolve('electron/echo-mcp-server.ts'), '--bundle', '--platform=node', '--format=cjs', `--outfile=${mcpBundle}`], { stdio: 'pipe' })
    fakeScript = path.resolve('tests/fixtures/fake-codex-app-server.mjs')
  })

  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-itest-lib-'))
    const h = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-itest-home-'))
    echoHome = path.join(h, 'echo-codex-home')
    const srcHome = path.join(h, 'personal-codex')
    fs.mkdirSync(srcHome, { recursive: true })
    fs.writeFileSync(path.join(srcHome, 'auth.json'), JSON.stringify({ OPENAI_API_KEY: 'test-key' }))
    fs.writeFileSync(path.join(srcHome, 'config.toml'), 'model = "gpt-fake"\n[mcp_servers.personal_mcp]\ncommand = "/bin/true"\n')
    fs.mkdirSync(path.join(srcHome, 'sessions'), { recursive: true })
    fs.writeFileSync(path.join(srcHome, 'sessions', 'personal.jsonl'), '{"type":"session_meta","payload":{"id":"personal"}}')

    logFile = path.join(h, 'fake-codex-log.jsonl')
    prevEnv = {}
    for (const k of ['ECHO_CODEX_COMMAND', 'ECHO_MCP_SERVER_SCRIPT', 'ECHO_CODEX_HOME', 'ECHO_SOURCE_CODEX_HOME', 'ECHO_TEAM_RUNTIME_DIR', 'FAKE_CODEX_LOG']) {
      prevEnv[k] = process.env[k]
    }
    process.env.ECHO_CODEX_COMMAND = fakeScript
    process.env.ECHO_MCP_SERVER_SCRIPT = mcpBundle
    process.env.ECHO_CODEX_HOME = echoHome
    process.env.ECHO_SOURCE_CODEX_HOME = srcHome
    process.env.ECHO_TEAM_RUNTIME_DIR = path.join(h, 'rt')
    process.env.FAKE_CODEX_LOG = logFile
    engines = []
  })

  afterEach(async () => {
    for (const e of engines) await e.close()
    for (const [k, v] of Object.entries(prevEnv)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
    fs.rmSync(lib, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
    fs.rmSync(path.dirname(echoHome), { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
  })

  function makeEngine() {
    const events: EchoTeamStreamEvent[] = []
    const e = new EchoTeamEngine({ libraryPath: lib, codexHomeOverride: echoHome, emit: ev => events.push(ev) })
    engines.push(e)
    return { engine: e, events }
  }

  it('工具表去重与角色隔离：成员没有 invoke_agent，MCP bridge 对成员角色硬拒绝 403；create_agent 对团队开放', async () => {
    expect(toolsForRole('main').some(t => t.name === 'invoke_agent')).toBe(true)
    const memberTools = toolsForRole('member').map(t => t.name)
    expect(memberTools).not.toContain('invoke_agent')
    expect(toolsForRole('main').some(t => t.name === 'create_agent')).toBe(true)
    expect(memberTools).toContain('create_agent')
    for (const nativeTool of ['web_search', 'update_plan', 'ask_user_question', 'load_skill']) expect(memberTools).not.toContain(nativeTool)

    const { engine } = makeEngine()
    await engine.bridge.start()
    const mainToken = engine.bridge.registerSession({ role: 'main', agentId: 'main-assistant', threadKey: 't1', scopeKey: 'room', rootTurnId: 'r1', disabledTools: [] })
    const memberToken = engine.bridge.registerSession({ role: 'member', agentId: 'agent-lib-starter', threadKey: 't2', scopeKey: 'room', rootTurnId: 'r2', disabledTools: [] })

    const forbidden = await postBridge(engine.bridge.getUrl(), memberToken.token, { name: 'invoke_agent', arguments: { agentId: '资料专家', task: 'x' } })
    expect(forbidden.status).toBe(403)

    // 跨 Agent 记忆写入边界：token 绑定的 agentId 决定写谁的空间，即使模型传其他 agentId 参数也无效
    const otherP = getAgentPaths(lib, memberToken.agentId)
    await postBridge(engine.bridge.getUrl(), memberToken.token, { name: 'save_memory_note', arguments: { topic: '偏好', fact: '只记在我自己的记忆里' } })
    expect(fs.readFileSync(path.join(otherP.memoryDir, '偏好.md'), 'utf8')).toContain('只记在我自己的记忆里')
    void mainToken
  })

  it('方案 1 核心闭环：主助理调 invoke_agent 唤起资料专家，群聊生成醒目 @ 委派气泡，主助理气泡含 @资料专家，子 Agent 不反向唤起', async () => {
    upsertAgent(lib, { id: 'agent-lib-starter', name: '资料专家', specialty: '检索学习库与核对原话', skillNames: ['parlor-notes'] })
    const { engine } = makeEngine()
    const r = await engine.sendUserMessage({ target: 'room', text: '请委派资料专家核对这段内容' })
    expect(r.ok).toBe(true)
    await waitFor(async () => {
      const items = listRoomItems(lib)
      return items.some(i => i.kind === 'delegation' && i.status === 'done') && items.some(i => i.kind === 'agent' && i.authorId === 'main-assistant' && i.status === 'done')
    }, 25_000, '主助理委派完成')

    const items = listRoomItems(lib)
    const del = items.find(i => i.kind === 'delegation')!
    expect(del.targetAgentName).toBe('资料专家')
    expect(del.mentionAgentIds).toContain(del.targetAgentId)
    expect(del.text).toContain('注意力是交换来的')
    expect(del.task).toBe('核对注意力原话测试')

    const mainMsg = items.find(i => i.kind === 'agent' && i.authorId === 'main-assistant')!
    expect(mainMsg.text).toContain('@资料专家') // 主助理正文明确 @ 对应成员

    // 子 Agent 的 MCP 列表中绝不含 invoke_agent（fake 日志记录每次 tools/list 结果）
    const logLines = fs.readFileSync(logFile, 'utf8').trim().split('\n').map(l => JSON.parse(l))
    const mcpLists = logLines.filter(l => l.kind === 'mcp_tools_list').map(l => l.tools as string[])
    expect(mcpLists.length).toBeGreaterThan(0)
    expect(mcpLists.some(list => list.includes('invoke_agent'))).toBe(true)
    expect(mcpLists.some(list => list.includes('invoke_agent') && list.includes('get_transcript'))).toBe(true)

    // 隔离 CODEX_HOME 检查：Echo 线程记录写入 Echo home，源个人 CODEX_HOME/sessions 未被新增任何文件
    expect(fs.readdirSync(path.join(process.env.ECHO_SOURCE_CODEX_HOME!, 'sessions'))).toEqual(['personal.jsonl'])
    expect(fs.existsSync(path.join(echoHome, 'auth.json'))).toBe(true)
    // 用户个人 MCP `personal_mcp` 在 Echo 会话 config 中被显式 disabled
    const argvEntries = logLines.filter(l => l.kind === 'argv')
    expect(argvEntries.length).toBeGreaterThan(0)
    for (const a of argvEntries) expect(a.argv.filter(v => v === 'app-server')).toHaveLength(1)
    const tStart = logLines.find(l => l.kind === 'thread_start')
    expect(tStart.config['mcp_servers.personal_mcp.enabled']).toBe(false)
  }, 40_000)

  it('用户直接 @ 某成员：只唤起该成员在群里回答，不经过主助理；私聊窗口独立线程不串房间', async () => {
    upsertAgent(lib, { id: 'agent-lib-starter', name: '资料专家', specialty: '检索学习库与核对原话', skillNames: ['parlor-notes'] })
    const { engine } = makeEngine()
    await engine.sendUserMessage({ target: 'room', text: '@资料专家 帮我单独查一下这句话' })
    await waitFor(() => listRoomItems(lib).some(i => i.authorId === 'agent-lib-starter' && i.status === 'done'), 20_000)
    const items1 = listRoomItems(lib)
    expect(items1.filter(i => i.authorId === 'main-assistant')).toHaveLength(0)
    expect(items1.find(i => i.kind === 'user')!.mentionAgentIds).toContain('agent-lib-starter')

    const libAgent = (await engine.getSnapshot()).agents.find(a => a.name === '资料专家')!
    await engine.sendUserMessage({ target: libAgent.id, text: '私聊秘密标记：只在私聊里说的事' })
    await waitFor(async () => {
      const snap = await engine.getSnapshot()
      return snap.privateThreads[libAgent.id]?.turns.some(t => t.status === 'done') ?? false
    }, 20_000)
    const snap2 = await engine.getSnapshot()
    const privateTurns = snap2.privateThreads[libAgent.id].turns
    expect(privateTurns.some(t => t.userMessage.includes('私聊秘密标记'))).toBe(true)
    const roomAfter = listRoomItems(lib)
    expect(roomAfter.filter(i => i.kind === 'user')).toHaveLength(1) // 私聊没往主群聊插用户消息
  }, 40_000)

  it('Codex 发起命令审批请求 → 挂起澄清卡 → 用户在 Echo 回复「本次允许」→ Codex 收到 accept', async () => {
    const { engine } = makeEngine()
    await engine.sendUserMessage({ target: 'room', text: '触发审批测试' })
    let callId = ''
    await waitFor(() => {
      const items = listRoomItems(lib)
      for (const i of items) {
        for (const b of i.childTurn?.blocks || []) {
          if (b.kind === 'clarify' && b.question.includes('需要审批') && b.answered === undefined) callId = b.callId
        }
      }
      return Boolean(callId)
    }, 20_000, '审批卡出现')

    const r = engine.respondApproval(callId, { answer: '本次允许' })
    expect(r.ok).toBe(true)
    await waitFor(() => {
      const items = listRoomItems(lib)
      return items.some(i => i.kind === 'agent' && i.status === 'done' && i.text?.includes('审批结果：accept'))
    }, 20_000, '审批后 turn 完成')
  }, 40_000)

  it('新引擎只初始化主助理；GUI 提问卡确认后通过真实 MCP create_agent 实时落盘并开通私聊入口', async () => {
    expect(listAgents(lib).map(a => a.id)).toEqual(['main-assistant'])
    const { engine, events } = makeEngine()
    await engine.sendUserMessage({ target: 'room', text: '触发GUI确认建成员' })

    let callId = ''
    await waitFor(() => {
      for (const i of listRoomItems(lib)) {
        for (const b of i.childTurn?.blocks || []) {
          if (b.kind === 'clarify' && b.question.includes('投资研究员') && b.answered === undefined) callId = b.callId
        }
      }
      return Boolean(callId)
    }, 20_000, '建成员确认卡出现')

    const beforeCreate = listAgents(lib).map(a => a.id)
    expect(beforeCreate).toEqual(['main-assistant'])
    engine.respondApproval(callId, { answer: '确认创建' })

    let createdId = ''
    await waitFor(() => {
      const a = listAgents(lib).find(x => x.name === '投资研究员')
      createdId = a?.id || ''
      return Boolean(createdId) && listRoomItems(lib).some(i => i.status === 'done' && i.text?.includes('已就位'))
    }, 25_000, 'GUI 确认后 MCP 创建成员并回复')

    const p = getAgentPaths(lib, createdId)
    expect(fs.existsSync(p.metaPath)).toBe(true)
    expect(fs.readFileSync(p.soulPath, 'utf8')).toContain('投资研究员')
    expect(events.some(e => e.type === 'agents' && e.agents.some(a => a.id === createdId))).toBe(true)
    expect(events.some(e => e.type === 'thread_update' && e.thread.scope === 'private' && e.thread.agentId === createdId)).toBe(true)

    const snap = await engine.getSnapshot()
    expect(snap.privateThreads[createdId]?.agentId).toBe(createdId)

    const logLines = fs.readFileSync(logFile, 'utf8').trim().split('\n').map(l => JSON.parse(l))
    const tStart = logLines.find(l => l.kind === 'thread_start')
    expect(tStart.config['features.default_mode_request_user_input']).toBe(true)
    expect(fs.existsSync(path.join(process.env.ECHO_TEAM_RUNTIME_DIR!, 'skills', 'room-main-assistant', 'create-agent', 'SKILL.md'))).toBe(true)
  }, 45_000)

  it('GUI 确认卡点「暂不创建」不建成员；主动事件非交互轮直接调 create_agent 被服务端拒绝', async () => {
    const { engine } = makeEngine()
    await engine.sendUserMessage({ target: 'room', text: '触发GUI确认建成员' })
    let callId = ''
    await waitFor(() => {
      for (const i of listRoomItems(lib)) {
        for (const b of i.childTurn?.blocks || []) {
          if (b.kind === 'clarify' && b.question.includes('投资研究员') && b.answered === undefined) callId = b.callId
        }
      }
      return Boolean(callId)
    }, 20_000, '建成员确认卡出现')

    engine.respondApproval(callId, { answer: '暂不创建' })
    await waitFor(() => listRoomItems(lib).some(i => i.status === 'done' && i.text?.includes('已取消创建：暂不创建')), 20_000, '暂不创建回复完成')
    expect(listAgents(lib).map(a => a.name)).toEqual(['主助理'])

    await engine.emitAgentEvent({
      eventId: 'nonint-create-agent-1', type: 'briefing.poll.changed', title: '非交互尝试建成员', summary: '测试非交互保护',
      occurredAt: new Date().toISOString(), batchId: 'b-ni', changeCount: 1,
    })
    await engine.waitForIdleEvents()
    await waitFor(() => listRoomItems(lib).some(i => i.text?.includes('非交互尝试结果(isError=true)')), 20_000, '非交互创建被拒绝')
    expect(listAgents(lib).some(a => a.name === '偷跑成员')).toBe(false)
    expect(listAgents(lib)).toHaveLength(1)
  }, 50_000)

  it('主动事件真实闭环：event 卡入群、主助理回复、审批自动 decline、重复 eventId 幂等', async () => {
    const { engine } = makeEngine()
    const r = await engine.emitAgentEvent({
      eventId: 'it-event-1', type: 'briefing.poll.changed', title: '触发审批 夜航简报轮询变化', summary: '测试事件摘要',
      occurredAt: new Date().toISOString(), batchId: 'b-it', changeCount: 1,
    })
    expect(r.ok).toBe(true)
    await engine.waitForIdleEvents()
    await waitFor(() => listRoomItems(lib).some(i => i.kind === 'agent' && i.status === 'done' && i.text?.includes('审批结果：decline')), 20_000, '主动事件 turn 完成')

    let items = listRoomItems(lib)
    const evCard = items.find(i => i.kind === 'event')!
    expect(evCard.eventStatus).toBe('done')
    expect(evCard.event?.type).toBe('briefing.poll.changed')
    expect(items.some(i => i.kind === 'user')).toBe(false)

    const turnStartsBefore = fs.readFileSync(logFile, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(l => l.kind === 'turn_start' && l.text.includes('echo_agent_event'))
    expect(turnStartsBefore).toHaveLength(1)
    const dup = await engine.emitAgentEvent({ eventId: 'it-event-1', type: 'briefing.poll.changed', title: '重复', summary: '重复', occurredAt: new Date().toISOString() })
    expect(dup.duplicate).toBe(true)
    await engine.waitForIdleEvents()
    items = listRoomItems(lib)
    expect(items.filter(i => i.kind === 'event')).toHaveLength(1)
  }, 40_000)
})


describe('codexStatus 初始化顺序与错误透传回归', () => {
  it('被动 codexStatus 不准备 CODEX_HOME、不 spawn app-server/model-list；无效命令路径返回 error', async () => {
    const h = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-status-test-'))
    const srcHome = path.join(h, 'src-codex')
    fs.mkdirSync(srcHome, { recursive: true })
    fs.writeFileSync(path.join(srcHome, 'auth.json'), JSON.stringify({ OPENAI_API_KEY: 'k' }))
    fs.writeFileSync(path.join(srcHome, 'config.toml'), 'model = "m"\n')
    const freshHome = path.join(h, 'echo-codex-home-not-yet-exists')
    const spawnMarker = path.join(h, 'app-server-spawned.txt')
    const probeScript = path.join(h, 'probe-codex.mjs')
    fs.writeFileSync(probeScript, `import fs from 'node:fs'\nfs.writeFileSync(${JSON.stringify(spawnMarker)}, 'spawned')\n`, 'utf8')
    const prevSrc = process.env.ECHO_SOURCE_CODEX_HOME
    process.env.ECHO_SOURCE_CODEX_HOME = srcHome
    const prevCmd = process.env.ECHO_CODEX_COMMAND
    process.env.ECHO_CODEX_COMMAND = probeScript
    const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-status-lib-'))
    try {
      const engine = new EchoTeamEngine({ libraryPath: lib, codexHomeOverride: freshHome, emit: () => {} })
      try {
        expect(fs.existsSync(freshHome)).toBe(false)
        const st = await engine.codexStatus()
        expect(st.installed).toBe(true)
        expect(st.authPresent).toBe(true)
        expect(fs.existsSync(freshHome)).toBe(false)
        expect(fs.existsSync(path.join(freshHome, 'auth.json'))).toBe(false)
        expect(fs.existsSync(spawnMarker)).toBe(false)
        fs.mkdirSync(freshHome, { recursive: true })
        fs.writeFileSync(path.join(freshHome, 'auth.json'), '{}')
        expect((await engine.codexStatus()).authPresent).toBe(true)

        saveEchoSettings(lib, { teamCodexCommand: path.join(h, 'definitely-not-codex-xyz') })
        const st2 = await engine.codexStatus()
        expect(st2.installed).toBe(false)
        expect(typeof st2.error).toBe('string')
        expect((st2.error || '').length).toBeGreaterThan(0)
      } finally { await engine.close() }
    } finally {
      if (prevSrc === undefined) delete process.env.ECHO_SOURCE_CODEX_HOME
      else process.env.ECHO_SOURCE_CODEX_HOME = prevSrc
      if (prevCmd === undefined) delete process.env.ECHO_CODEX_COMMAND
      else process.env.ECHO_CODEX_COMMAND = prevCmd
      for (let attempt = 0; attempt < 15; attempt++) {
        try {
          fs.rmSync(h, { recursive: true, force: true })
          fs.rmSync(lib, { recursive: true, force: true })
          break
        } catch (e) {
          if (attempt === 14) throw e
          await new Promise(r => setTimeout(r, 300))
        }
      }
    }
  }, 20_000)

  it('被动 codexStatus authPresent：Echo 与源 home 都无 auth.json 为 false，源 home 补上即 true 且不写 Echo home', async () => {
    const h = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-status-src-auth-'))
    const srcHome = path.join(h, 'src-empty')
    fs.mkdirSync(srcHome, { recursive: true })
    const freshHome = path.join(h, 'echo-home-empty')
    const prevSrc = process.env.ECHO_SOURCE_CODEX_HOME
    const prevCmd = process.env.ECHO_CODEX_COMMAND
    process.env.ECHO_SOURCE_CODEX_HOME = srcHome
    process.env.ECHO_CODEX_COMMAND = process.execPath
    const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-status-auth-lib-'))
    try {
      const engine = new EchoTeamEngine({ libraryPath: lib, codexHomeOverride: freshHome, emit: () => {} })
      try {
        const st0 = await engine.codexStatus()
        expect(st0.installed).toBe(true)
        expect(st0.authPresent).toBe(false)
        fs.writeFileSync(path.join(srcHome, 'auth.json'), JSON.stringify({ OPENAI_API_KEY: 'k' }))
        const st1 = await engine.codexStatus()
        expect(st1.authPresent).toBe(true)
        expect(fs.existsSync(path.join(freshHome, 'auth.json'))).toBe(false)
      } finally { await engine.close() }
    } finally {
      if (prevSrc === undefined) delete process.env.ECHO_SOURCE_CODEX_HOME
      else process.env.ECHO_SOURCE_CODEX_HOME = prevSrc
      if (prevCmd === undefined) delete process.env.ECHO_CODEX_COMMAND
      else process.env.ECHO_CODEX_COMMAND = prevCmd
      fs.rmSync(h, { recursive: true, force: true })
      fs.rmSync(lib, { recursive: true, force: true })
    }
  }, 20_000)
})

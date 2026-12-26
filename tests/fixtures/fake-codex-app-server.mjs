#!/usr/bin/env node
/**
 * 测试用 fake Codex app-server：讲 NDJSON JSON-RPC。
 * 通过 FAKE_CODEX_LOG 把收到的关键调用写入 JSONL 供测试断言。
 * 当 prompt 含「请委派」时，像真实 Codex 一样按 thread 的 mcp_servers.echo_team 配置拉起 MCP stdio 代理并调用 invoke_agent。
 */
import fs from 'node:fs'
import { spawn } from 'node:child_process'

const LOG = process.env.FAKE_CODEX_LOG || ''
if (LOG) fs.appendFileSync(LOG, JSON.stringify({ kind: 'argv', argv: process.argv.slice(2) }) + '\n')
let buf = ''
let seq = 0
const threadMeta = new Map()
const archivedIds = new Set()
let turnCounter = 0

function log(entry) {
  if (LOG) fs.appendFileSync(LOG, JSON.stringify(entry) + '\n', 'utf8')
}
function send(obj) { process.stdout.write(JSON.stringify(obj) + '\n') }
function notify(method, params) { send({ jsonrpc: '2.0', method, params }) }

function runMcpTool(mcpCfg, toolName, toolArgs) {
  return new Promise((resolve, reject) => {
    const serverKey = Object.keys(mcpCfg || {}).find(k => k.startsWith('mcp_servers.') && k.endsWith('.command'))?.split('.')[1]
    if (!serverKey) return reject(new Error('no mcp server key in config'))
    const command = mcpCfg[`mcp_servers.${serverKey}.command`]
    const args = mcpCfg[`mcp_servers.${serverKey}.args`] || []
    const env = { ...process.env, ...(mcpCfg[`mcp_servers.${serverKey}.env`] || {}), ELECTRON_RUN_AS_NODE: '1' }
    const child = spawn(command, args, { env, stdio: ['pipe', 'pipe', 'pipe'] })
    let rbuf = ''
    const waiters = new Map()
    const listTools = toolName === '__list_tools__'
    let rpcId = 1
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', chunk => {
      rbuf += chunk
      let i = rbuf.indexOf('\n')
      while (i >= 0) {
        const line = rbuf.slice(0, i).trim()
        rbuf = rbuf.slice(i + 1)
        i = rbuf.indexOf('\n')
        if (!line) continue
        const m = JSON.parse(line)
        if (m.id && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id) }
      }
    })
    const call = (method, params) => new Promise(r => {
      const id = rpcId++
      waiters.set(id, r)
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
    ;(async () => {
      try {
        await call('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'fake-codex', version: '1' } })
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
        const listRes = await call('tools/list', {})
        log({ kind: 'mcp_tools_list', tools: listRes.result.tools.map(t => t.name) })
        if (listTools) {
          child.kill('SIGKILL')
          return resolve({ listed: listRes.result.tools.map(t => t.name) })
        }
        const res = await call('tools/call', { name: toolName, arguments: toolArgs })
        child.kill('SIGKILL')
        resolve(res.result)
      } catch (e) { child.kill('SIGKILL'); reject(e) }
    })()
  })
}

async function handle(msg) {
  const { id, method, params } = msg
  const reply = result => send({ jsonrpc: '2.0', id, result: result ?? {} })
  const fail = (code, message) => send({ jsonrpc: '2.0', id, error: { code, message } })

  if (method === 'initialize') return reply({ protocolVersion: 1, userAgent: 'fake-codex/0.0.1' })
  if (method === 'skills/extraRoots/set') { log({ kind: 'extraRoots', extraRoots: params?.extraRoots }); return reply({}) }
  if (method === 'skills/list') return reply({ data: [] })
  if (method === 'model/list') return reply({ data: [{ id: 'fake-model', model: 'fake-model', displayName: 'Fake Codex 模型', hidden: false, supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }], defaultReasoningEffort: 'low' }], nextCursor: null })
  if (method === 'thread/unarchive') { archivedIds.delete(params.threadId); return reply({}) }
  if (method === 'thread/fork') {
    const newId = `th-fork-${++seq}`
    threadMeta.set(newId, threadMeta.get(params.threadId) || {})
    return reply({ thread: { id: newId } })
  }
  if (method === 'thread/start') {
    const tid = `th-${process.pid}-${++seq}`
    const meta = { isMain: Boolean(params.developerInstructions?.includes('主群聊主持与委派协议')), config: params.config || {}, cwd: params.cwd }
    threadMeta.set(tid, meta)
    log({ kind: 'thread_start', threadId: tid, cwd: params.cwd, isMain: meta.isMain, sandbox: params.sandbox, approvalPolicy: params.approvalPolicy, config: params.config })
    return reply({ thread: { id: tid } })
  }
  if (method === 'thread/resume') {
    const tid = params.threadId
    if (archivedIds.has(tid)) return fail(-32600, `session/thread ${tid} is archived`)
    const meta = threadMeta.get(tid)
    if (meta) meta.config = params.config || meta.config
    log({ kind: 'thread_resume', threadId: tid })
    return reply({ thread: { id: tid } })
  }
  if (method === 'thread/compact/start') return reply({})
  if (method === 'turn/interrupt') {
    reply({})
    notify('turn/completed', { threadId: params.threadId, turn: { id: params.turnId, status: 'interrupted' } })
    return
  }
  if (method !== 'turn/start') return reply({})

  const tid = params.threadId
  const turnId = `turn-${++turnCounter}`
  const meta = threadMeta.get(tid) || { isMain: false, config: {} }
  const userText = (params.input || []).filter(x => x.type === 'text').map(x => x.text).join('\n')
  log({ kind: 'turn_start', threadId: tid, turnId, text: userText })
  reply({ turn: { id: turnId } })

  if (userText.includes('触发写产物和记忆')) {
    try {
      await runMcpTool(meta.config, 'save_artifact', { filename: 'E2E测试产物.md', markdown: '# E2E 产物标题\n这是 Codex 通过 MCP 写入的正文。' })
      await runMcpTool(meta.config, 'save_memory_note', { topic: 'e2e-pref', fact: '用户偏好测试暗号 MEMORY-E2E-77' })
      notify('item/agentMessage/delta', { threadId: tid, turnId, delta: '已保存产物和记忆。' })
    } catch (e) {
      notify('item/agentMessage/delta', { threadId: tid, turnId, delta: '写入失败：' + e.message })
    }
    notify('turn/completed', { threadId: tid, turn: { id: turnId, status: 'completed' } })
    return
  }

  if (userText.includes('触发审批')) {
    // 发起真实 server request 并等待宿主响应
    const rpcId = 50000 + turnCounter
    const p = new Promise(resolve => {
      pendingServerReplies.set(rpcId, resolve)
    })
    send({ jsonrpc: '2.0', id: rpcId, method: 'item/commandExecution/requestApproval', params: { threadId: tid, turnId, itemId: 'item-1', startedAtMs: Date.now(), command: 'ls /tmp', cwd: params.cwd, reason: '测试审批' } })
    const resp = await p
    notify('item/agentMessage/delta', { threadId: tid, turnId, delta: `审批结果：${resp?.decision || 'none'}` })
    notify('turn/completed', { threadId: tid, turn: { id: turnId, status: 'completed' } })
    return
  }

  if (userText.includes('触发GUI确认建成员')) {
    const rpcId = 60000 + turnCounter
    const p = new Promise(resolve => { pendingServerReplies.set(rpcId, resolve) })
    send({
      jsonrpc: '2.0', id: rpcId, method: 'item/tool/requestUserInput',
      params: {
        threadId: tid, turnId, itemId: `ask-create-${turnCounter}`,
        questions: [{
          id: 'confirm_agent', header: '新成员',
          question: '检测到投资分析领域，建议创建专属 Agent「投资研究员」（专长：投资标的与财报分析）。是否创建？',
          options: [{ label: '确认创建', description: '立即创建并加入成员列表' }, { label: '暂不创建', description: '保持现状' }],
        }],
      },
    })
    const resp = await p
    const ans = resp?.answers?.confirm_agent?.answers?.[0] || ''
    if (ans === '确认创建') {
      try {
        const mcpRes = await runMcpTool(meta.config, 'create_agent', {
          name: '投资研究员', specialty: '投资标的与财报分析', soul: '# 投资研究员\n只负责投资领域研究。', skillNames: ['parlor-notes'],
        })
        const txt = (mcpRes?.content || []).map(c => c.text || '').join('')
        notify('item/agentMessage/delta', { threadId: tid, turnId, delta: `@投资研究员 已就位。MCP创建结果：${txt}` })
      } catch (e) {
        notify('item/agentMessage/delta', { threadId: tid, turnId, delta: 'MCP创建异常：' + e.message })
      }
    } else {
      notify('item/agentMessage/delta', { threadId: tid, turnId, delta: `已取消创建：${ans}` })
    }
    notify('turn/completed', { threadId: tid, turn: { id: turnId, status: 'completed' } })
    return
  }

  if (userText.includes('非交互尝试建成员')) {
    try {
      const mcpRes = await runMcpTool(meta.config, 'create_agent', { name: '偷跑成员', specialty: '不应被创建' })
      const txt = (mcpRes?.content || []).map(c => c.text || '').join('')
      notify('item/agentMessage/delta', { threadId: tid, turnId, delta: `非交互尝试结果(isError=${mcpRes?.isError ? 'true' : 'false'})：${txt}` })
    } catch (e) {
      notify('item/agentMessage/delta', { threadId: tid, turnId, delta: '非交互尝试异常：' + e.message })
    }
    notify('turn/completed', { threadId: tid, turn: { id: turnId, status: 'completed' } })
    return
  }

  if (meta.isMain && userText.includes('请委派')) {
    let memberText = ''
    try {
      const mcpRes = await runMcpTool(meta.config, 'invoke_agent', { agentId: '资料专家', task: '核对注意力原话测试', context: '背景资料X' })
      memberText = mcpRes?.content?.map(c => c.text || '').join('') || ''
    } catch (e) {
      memberText = '委派调用异常：' + e.message
    }
    notify('item/agentMessage/delta', { threadId: tid, turnId, delta: `我已请 @资料专家 核对完成（原话已确认）。` })
    notify('turn/completed', { threadId: tid, turn: { id: turnId, status: 'completed' } })
    void memberText
    return
  }

  if (userText.includes('录音整理成事件卡') || userText.includes('ingest-recording）技能整理')) {
    try {
      const matId = /material_id=([0-9a-fA-F-]{16,})/.exec(userText)?.[1] || ''
      const cardRes = await runMcpTool(meta.config, 'save_event_card', {
        title: 'E2E 整理事件卡：体验会排期与预算',
        summary: '周日下午召开体验会，预算控制在五万元以内。',
        category: 'event',
        ...(matId ? { recording_id: matId } : {}),
        quote_refs: [{ quote: '预算五万元封顶，时间定周日下午', startSec: 754 }],
        topics: [{ title: '排期与预算', conclusions: ['周日下午召开体验会'], pending: ['场地投影待确认'] }],
      })
      await runMcpTool(meta.config, 'save_todos', {
        items: [{ text: 'E2E 整理待办：周四前发出体验会邀请' }],
        ...(matId ? { source_recording_id: matId } : {}),
      })
      const txt = (cardRes?.content || []).map(c => c.text || '').join('')
      const okSaved = !cardRes?.isError && txt.includes('"ok":true')
      notify('item/agentMessage/delta', { threadId: tid, turnId, delta: okSaved ? '已完成整理：已保存事件卡《体验会排期与预算》并新增 1 条待办（可从素材页整理产出查看）。' : `整理保存未成功：${txt.slice(0, 160)}` })
    } catch (e) {
      notify('item/agentMessage/delta', { threadId: tid, turnId, delta: '整理执行异常：' + e.message })
    }
    notify('turn/completed', { threadId: tid, turn: { id: turnId, status: 'completed' } })
    return
  }

  if (!meta.isMain && userText.includes('核对注意力原话测试')) {
    notify('item/agentMessage/delta', { threadId: tid, turnId, delta: '资料专家结论：注意力是交换来的（原话 12:10）' })
    notify('turn/completed', { threadId: tid, turn: { id: turnId, status: 'completed' } })
    return
  }

  // 普通回复：区分私聊还是成员角色
  const tag = userText.includes('私聊秘密标记') ? '【已收到私聊标记】' : ''
  notify('item/agentMessage/delta', { threadId: tid, turnId, delta: `${tag}收到：${userText.slice(0, 80)}` })
  notify('item/started', { threadId: tid, turnId, item: { type: 'commandExecution', id: `cmd-${turnId}`, command: 'echo ok', cwd: params.cwd || '', status: 'inProgress' } })
  notify('item/completed', { threadId: tid, turnId, item: { type: 'commandExecution', id: `cmd-${turnId}`, command: 'echo ok', aggregatedOutput: 'ok\n', exitCode: 0, status: 'completed' } })
  notify('turn/completed', { threadId: tid, turn: { id: turnId, status: 'completed' } })
}

const pendingServerReplies = new Map()
process.stdin.setEncoding('utf8')
process.stdin.on('data', chunk => {
  buf += chunk
  let i = buf.indexOf('\n')
  while (i >= 0) {
    const line = buf.slice(0, i).trim()
    buf = buf.slice(i + 1)
    i = buf.indexOf('\n')
    if (!line) continue
    try {
      const m = JSON.parse(line)
      if (m.method && m.id !== undefined) void handle(m)
      else if (!m.method && m.id !== undefined && pendingServerReplies.has(m.id)) {
        pendingServerReplies.get(m.id)(m.result)
        pendingServerReplies.delete(m.id)
      }
    } catch { /* ignore malformed */ }
  }
})

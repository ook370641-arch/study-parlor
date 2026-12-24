#!/usr/bin/env node
/**
 * 真实 Codex 冒烟（非 mock）：验证 Echo Agent Team 引擎与本机 codex app-server 的真实链路。
 * - 使用临时学习库与隔离的临时 CODEX_HOME（auth/config 首启同步自用户 Codex），绝不写入用户个人会话目录。
 * - 跑两轮：1) 主助理直接算术问答；2) 主助理通过真实 MCP invoke_agent 委派资料专家并在正文 @ 成员。
 * 用法：node scripts/smoke-echo-codex.mjs
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const require = createRequire(import.meta.url)
const workDir = path.join(repoRoot, '.smoke-tmp-' + crypto.randomBytes(4).toString('hex'))
const tmpLib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-codex-smoke-lib-'))
const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-codex-smoke-home-'))
const echoCodexHome = path.join(tmpHome, 'echo-codex-home')

fs.mkdirSync(workDir, { recursive: true })
fs.mkdirSync(path.join(tmpLib, 'notes'), { recursive: true })
fs.writeFileSync(path.join(tmpLib, 'notes', '注意力笔记.md'), '# 注意力笔记\n注意力是稀缺资源，碎片化工具会消耗注意力。\n', 'utf8')

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: repoRoot, stdio: 'inherit' })
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed: ${r.status}`)
}

run(path.join(repoRoot, 'node_modules', '.bin', 'esbuild'), [
  path.join(repoRoot, 'electron/lib/echo/team/team-engine.ts'),
  '--bundle', '--platform=node', '--format=cjs',
  '--external:electron', '--external:fzstd',
  `--outfile=${path.join(workDir, 'team-engine.cjs')}`,
])
run(path.join(repoRoot, 'node_modules', '.bin', 'esbuild'), [
  path.join(repoRoot, 'electron/echo-mcp-server.ts'),
  '--bundle', '--platform=node', '--format=cjs',
  `--outfile=${path.join(workDir, 'echo-mcp-server.js')}`,
])

function countFilesRecursive(dir) {
  if (!fs.existsSync(dir)) return 0
  let n = 0
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) n += countFilesRecursive(p)
    else n++
  }
  return n
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms))

async function main() {
  process.env.ECHO_MCP_SERVER_SCRIPT = path.join(workDir, 'echo-mcp-server.js')
  delete process.env.ECHO_CODEX_COMMAND
  process.env.ECHO_CODEX_HOME = echoCodexHome
  process.env.ECHO_TEAM_RUNTIME_DIR = path.join(tmpHome, 'runtime')

  const personalCodexDir = path.join(os.homedir(), '.codex', 'sessions')
  const beforeCount = countFilesRecursive(personalCodexDir)

  const { EchoTeamEngine } = require(path.join(workDir, 'team-engine.cjs'))
  const events = []
  const engine = new EchoTeamEngine({ libraryPath: tmpLib, codexHomeOverride: echoCodexHome, emit: e => events.push(e.type) })

  // 防任何意外审批弹窗挂起：只读沙箱下对审批请求自动拒绝，脚本绝不停留等人点
  const autoDeny = setInterval(() => {
    for (const p of engine.broker.listPending()) engine.broker.answer(p.callId, p.options.some(o => o.label === '拒绝') ? '拒绝' : '跳过')
  }, 500)
  autoDeny.unref?.()

  try {
    // 主助理与资料专家使用 readonly 档位（Echo MCP 仍可工作）保证安全
    const snap0 = await engine.getSnapshot()
    for (const a of snap0.agents.filter(a => a.id === 'main-assistant' || a.name === '资料专家')) {
      await engine.upsertAgent({ id: a.id, name: a.name, permissionPreset: 'readonly', model: null })
    }

    console.log('[smoke] Turn 1：主助理直接问答（不委派）...')
    const t1 = Date.now()
    const r1 = await engine.sendUserMessage({ target: 'room', text: '请直接口算回答：2+3 等于几？只回一个数字即可，不要委派成员，不要运行命令。' })
    if (!r1.ok) throw new Error('send turn1 failed: ' + r1.error)
    let s1
    for (let i = 0; i < 160; i++) {
      await sleep(500)
      s1 = await engine.getSnapshot()
      const mainItems = s1.roomItems.filter(x => x.authorId === 'main-assistant')
      if (mainItems.length >= 1 && mainItems.at(-1).status !== 'running' && !s1.runningByKey.room) break
    }
    const mainReply = s1.roomItems.filter(x => x.authorId === 'main-assistant').at(-1)
    console.log(`[smoke] Turn 1 完成（${((Date.now() - t1) / 1000).toFixed(1)}s）：status=${mainReply?.status}，回答=${JSON.stringify(mainReply?.text || mainReply?.errorMessage || '')}`)
    if (mainReply?.status !== 'done' || !mainReply.text) throw new Error('Turn 1 未返回成功回答：' + JSON.stringify(mainReply))

    console.log('[smoke] Turn 2：主助理真实调用 invoke_agent 委派「资料专家」...')
    const t2 = Date.now()
    const r2 = await engine.sendUserMessage({
      target: 'room',
      text: '请使用 invoke_agent 工具委派资料专家（agentId 为 agent-lib-starter）直接口算 12+15 等于几（让它不要运行命令直接给数字），拿到它的结果后，请在你的回复里带上它的名字（格式为@加成员名字）并给出它算出的结果。',
    })
    if (!r2.ok) throw new Error('send turn2 failed: ' + r2.error)

    let s2
    for (let i = 0; i < 240; i++) {
      await sleep(500)
      s2 = await engine.getSnapshot()
      const doneDeleg = s2.roomItems.filter(x => x.kind === 'delegation' && x.status !== 'running')
      const mainReplies = s2.roomItems.filter(x => x.authorId === 'main-assistant' && x.status !== 'running')
      if (doneDeleg.length >= 1 && mainReplies.length >= 2 && !s2.runningByKey.room) break
    }
    const dels = s2.roomItems.filter(x => x.kind === 'delegation')
    const mainFinal = s2.roomItems.filter(x => x.authorId === 'main-assistant').at(-1)
    console.log(`[smoke] Turn 2 完成（${((Date.now() - t2) / 1000).toFixed(1)}s）：委派条数=${dels.length}，委派状态=${dels.map(d => d.status).join(',')}`)
    console.log(`[smoke] 成员委派结果=${JSON.stringify((dels.at(-1)?.text || '').slice(0, 300))}`)
    console.log(`[smoke] 主助理最终回复=${JSON.stringify((mainFinal?.text || mainFinal?.errorMessage || '').slice(0, 400))}`)

    const okDeleg = dels.length >= 1 && dels.every(d => d.targetAgentName === '资料专家')
    const hasAt = (mainFinal?.text || '').includes('@资料专家') || (dels.at(-1)?.text || '').includes('27') || (mainFinal?.text || '').includes('27')
    const afterCount = countFilesRecursive(personalCodexDir)
    console.log(`[smoke] 个人 ~/.codex/sessions 文件数：before=${beforeCount} after=${afterCount}（应相等）`)
    if (!okDeleg || !hasAt || beforeCount !== afterCount) {
      throw new Error(`冒烟断言未通过：okDeleg=${okDeleg}, hasAt/has27=${hasAt}, personalSessionsUnchanged=${beforeCount === afterCount}`)
    }
    console.log('[smoke] ✓ 真实 Codex 对话、MCP invoke_agent 委派与 CODEX_HOME 隔离全部验证通过！')
  } finally {
    clearInterval(autoDeny)
    await engine.close()
  }
}

main()
  .catch(e => { console.error('[smoke] ✗ 失败：', e); process.exitCode = 1 })
  .finally(() => {
    try { fs.rmSync(workDir, { recursive: true, force: true }) } catch { /* ignore */ }
    try { fs.rmSync(tmpLib, { recursive: true, force: true }) } catch { /* ignore */ }
    try { fs.rmSync(tmpHome, { recursive: true, force: true }) } catch { /* ignore */ }
    setTimeout(() => process.exit(process.exitCode || 0), 500).unref?.()
  })

import crypto from 'node:crypto'
import type { EchoAgentProfile, EchoPlanItem, EchoTurn, EchoSessionPlan, TraceBlock, ToolTraceItem } from '@shared/echo'
import type { CodexAppServerClient } from './codex-client'
import { CodexRpcError } from './codex-client'
import type { TeamThreadRecord } from './team-storage'
import { ApprovalBroker, mapApprovalLabelToDecision } from './approval-broker'

export type SandboxPolicyOut =
  | { type: 'readOnly'; networkAccess: boolean }
  | { type: 'workspaceWrite'; writableRoots: string[]; networkAccess: boolean; excludeTmpdirEnvVar: boolean; excludeSlashTmp: boolean }

export function buildSandboxPolicy(preset: EchoAgentProfile['permissionPreset'], writableRoots: string[]): SandboxPolicyOut {
  if (preset === 'readonly') return { type: 'readOnly', networkAccess: true }
  return { type: 'workspaceWrite', writableRoots, networkAccess: true, excludeTmpdirEnvVar: false, excludeSlashTmp: false }
}

export function sandboxModeForPreset(preset: EchoAgentProfile['permissionPreset']): 'read-only' | 'workspace-write' {
  return preset === 'readonly' ? 'read-only' : 'workspace-write'
}

export function approvalPolicyForPreset(preset: EchoAgentProfile['permissionPreset']): 'on-request' | 'never' {
  return preset === 'trusted-workspace' ? 'never' : 'on-request'
}

/** 无人值守主动事件轮：审批立即拒绝、权限立即收回、追问自动跳过，绝不挂起等待用户点击。 */
export function respondNonInteractiveRequest(method: string, params: any): Record<string, unknown> {
  if (method === 'item/tool/requestUserInput') {
    const questions = Array.isArray(params?.questions) ? params.questions : []
    const answers: Record<string, { answers: string[] }> = {}
    for (let i = 0; i < questions.length; i++) {
      answers[String(questions[i]?.id || `q${i}`)] = { answers: ['（主动事件自动处理：跳过追问）'] }
    }
    return { answers }
  }
  if (method === 'item/permissions/requestApproval') return { permissions: {}, scope: 'turn' }
  return { decision: 'decline' }
}

export type RunTurnArgs = {
  client: CodexAppServerClient
  thread: TeamThreadRecord
  agent: EchoAgentProfile
  displayText: string
  promptText: string
  cwd: string
  writableRoots: string[]
  threadConfig: Record<string, unknown>
  developerInstructions: string
  skillFallbackIndexText?: string
  approvalBroker: ApprovalBroker
  nonInteractive?: boolean
  scopeKey: string
  signal: AbortSignal
  onUpdate: (turn: EchoTurn, thread: TeamThreadRecord) => void
  registerServerRequestHandler: (threadId: string, handler: (method: string, params: any) => Promise<unknown>) => void
  unregisterServerRequestHandler: (threadId: string) => void
}

type TurnNotificationRouter = {
  onNotification: (method: string, params: any) => void
  onServerRequest: (method: string, params: any) => Promise<unknown>
}

function toolLabelFor(item: any): string {
  if (item.type === 'commandExecution') return '运行命令'
  if (item.type === 'mcpToolCall') {
    const t = String(item.tool || '')
    const names: Record<string, string> = {
      get_transcript: '读取录音转写', search_echo: '搜录音与事件', save_event_card: '保存事件卡',
      save_todos: '保存待办', search_parlor_context: '检索学习库', read_parlor_items: '读学习库原文',
      list_briefing_changes: '查简报变更', get_briefing_diff: '读变更 diff',
      get_audio_insights: '读声学报告', listen_audio_segment: '复听原声片段',
      save_memory_note: '更新长期记忆', save_artifact: '保存产物文件', invoke_agent: '委派团队成员',
    }
    return names[t] || `MCP · ${t}`
  }
  if (item.type === 'fileChange') return '修改文件'
  if (item.type === 'webSearch') return '联网搜索'
  if (item.type === 'collabAgentToolCall' || item.type === 'subAgentActivity') return `子代理协作`
  return String(item.type || '工具')
}

function extractMcpText(result: any): string {
  if (!result) return ''
  const sc = result.structuredContent ?? result
  const content = result.content || sc?.content
  if (Array.isArray(content)) {
    const texts = content.filter((c: any) => c?.type === 'text' && typeof c.text === 'string').map((c: any) => c.text)
    if (texts.length) return texts.join('\n')
  }
  try { return JSON.stringify(sc).slice(0, 4000) } catch { return String(sc).slice(0, 2000) }
}

function mergeTextBlock(blocks: TraceBlock[], kind: 'assistant_text' | 'reasoning', delta: string): void {
  if (!delta) return
  const last = blocks[blocks.length - 1]
  if (last && last.kind === kind) last.text += delta
  else blocks.push({ kind, text: delta })
}

function ensureToolGroup(blocks: TraceBlock[]): Extract<TraceBlock, { kind: 'tool_group' }> {
  const last = blocks[blocks.length - 1]
  if (last && last.kind === 'tool_group') return last
  const g: Extract<TraceBlock, { kind: 'tool_group' }> = { kind: 'tool_group', id: `tg-${Date.now().toString(36)}-${blocks.length}`, items: [] }
  blocks.push(g)
  return g
}

function findToolItem(blocks: TraceBlock[], callId: string): ToolTraceItem | null {
  for (const b of blocks) {
    if (b.kind === 'tool_group') {
      const hit = b.items.find(i => i.callId === callId)
      if (hit) return hit
    }
  }
  return null
}

function extractThreadId(res: any): string | undefined {
  return res?.thread?.id || res?.threadId || (typeof res?.id === 'string' ? res.id : undefined)
}

async function ensureExternalThread(args: RunTurnArgs, approvalPolicy: 'on-request' | 'never', sandbox: 'read-only' | 'workspace-write'): Promise<string> {
  const { client, thread } = args
  const baseParams = {
    cwd: args.cwd,
    approvalPolicy,
    sandbox,
    developerInstructions: args.developerInstructions,
    ...(threadConfigHasKeys(args.threadConfig) ? { config: args.threadConfig } : {}),
    ...(args.agent.model ? { model: args.agent.model } : {}),
  }
  if (!thread.externalThreadId) {
    const res = await client.request('thread/start', { ...baseParams, threadSource: 'user' }, 60_000)
    const id = extractThreadId(res)
    if (!id) throw new Error('Codex thread/start 未返回 thread.id')
    thread.externalThreadId = id
    return id
  }
  const tid = thread.externalThreadId
  const resumeOnce = () => client.request('thread/resume', { threadId: tid, excludeTurns: true, ...baseParams }, 60_000)

  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await resumeOnce()
      return tid
    } catch (e) {
      const err = e as CodexRpcError
      const msg = err?.message || ''
      if (/is archived/i.test(msg)) {
        try { await client.request('thread/unarchive', { threadId: tid }, 15_000) } catch { /* retry below */ }
        continue
      }
      if (/is closing/i.test(msg) && attempt < 2) {
        await sleep(300 * (attempt + 1))
        continue
      }
      if (/already has an active writer/i.test(msg)) {
        try {
          const forkRes = await client.request('thread/fork', { threadId: tid, ...baseParams }, 60_000)
          const forkId = extractThreadId(forkRes)
          if (forkId) { thread.externalThreadId = forkId; return forkId }
        } catch { /* fall through to new thread */ }
        break
      }
      if (/(rollout.*not found|no rollout found|thread.*not found|does not exist)/i.test(msg)) {
        break
      }
      throw e
    }
  }
  // 冲突或原 rollout 不可恢复：Fork 失败时开新原生线程（保留 Echo 本地历史记录）
  const fresh = await client.request('thread/start', { ...baseParams, threadSource: 'user' }, 60_000)
  const newId = extractThreadId(fresh)
  if (!newId) throw new Error('Codex 重开 thread 失败：未返回 thread.id')
  thread.externalThreadId = newId
  return newId
}

function threadConfigHasKeys(c: Record<string, unknown>): boolean {
  return Object.keys(c).length > 0
}

export async function runCodexTurn(args: RunTurnArgs): Promise<{ turn: EchoTurn; externalThreadId: string; finalText: string; plan?: EchoSessionPlan; status: EchoTurn['status'] }> {
  const preset = args.agent.permissionPreset
  const approvalPolicy = approvalPolicyForPreset(preset)
  const sandbox = sandboxModeForPreset(preset)
  const sandboxPolicy = buildSandboxPolicy(preset, args.writableRoots)
  const turn: EchoTurn = { id: crypto.randomUUID(), userMessage: args.displayText, startedAt: Date.now(), status: 'running', blocks: [] }

  const extThreadId = await ensureExternalThread(args, approvalPolicy, sandbox)
  const thread = args.thread

  let turnId = ''
  let completed = false
  let plan: EchoSessionPlan | undefined
  let lastError = ''
  const STREAM_EMIT_INTERVAL_MS = 45
  let lastEmit = 0
  let dirty = false
  let flushTimer: ReturnType<typeof setTimeout> | null = null
  let finishResolver!: () => void
  const completionPromise = new Promise<void>(r => { finishResolver = r })

  const clearFlushTimer = () => {
    if (flushTimer) { clearTimeout(flushTimer); flushTimer = null }
  }

  const pushNow = () => {
    clearFlushTimer()
    dirty = false
    lastEmit = Date.now()
    args.onUpdate(turn, thread)
  }

  // 非 force 的流式增量：首包立即发出（leading），窗口内后续增量合并到固定节拍定时器统一发出（trailing 尾包必发）。
  const emit = (force = true) => {
    if (force) { pushNow(); return }
    dirty = true
    if (flushTimer) return
    const elapsed = Date.now() - lastEmit
    if (lastEmit === 0 || elapsed >= STREAM_EMIT_INTERVAL_MS) {
      pushNow()
      return
    }
    flushTimer = setTimeout(() => {
      flushTimer = null
      if (dirty && !completed) pushNow()
    }, Math.max(1, STREAM_EMIT_INTERVAL_MS - elapsed))
  }

  const handleNotification = (method: string, params: any) => {
    if (completed) return
    const pThreadId = params?.threadId
    if (pThreadId && pThreadId !== extThreadId) return
    switch (method) {
      case 'item/agentMessage/delta':
        mergeTextBlock(turn.blocks, 'assistant_text', String(params?.delta || ''))
        emit(false)
        break
      case 'item/reasoning/textDelta':
      case 'item/reasoning/summaryTextDelta':
        mergeTextBlock(turn.blocks, 'reasoning', String(params?.delta || ''))
        emit(false)
        break
      case 'item/started': {
        const item = params?.item
        if (!item || item.type === 'userMessage' || item.type === 'reasoning' || item.type === 'agentMessage') break
        const g = ensureToolGroup(turn.blocks)
        g.items.push({
          callId: String(item.id || crypto.randomUUID()),
          name: String(item.type || 'tool'),
          label: toolLabelFor(item),
          risk: item.type === 'fileChange' ? 'write-own' : 'read',
          phase: 'running',
          args: item.type === 'commandExecution' ? { command: item.command, cwd: item.cwd } : item.type === 'mcpToolCall' ? { server: item.server, tool: item.tool } : {},
          startedAt: Date.now(),
        })
        emit(true)
        break
      }
      case 'item/completed': {
        const item = params?.item
        if (!item) break
        if (item.type === 'agentMessage') {
          const full = String(item.text || '')
          const textLen = turn.blocks.filter(b => b.kind === 'assistant_text').reduce((s, b) => s + (b as any).text.length, 0)
          if (full && full.length > textLen) mergeTextBlock(turn.blocks, 'assistant_text', full.slice(textLen))
          emit(true)
          break
        }
        if (item.type === 'reasoning') break
        const isToolItem = ['mcpToolCall', 'commandExecution', 'fileChange', 'webSearch', 'dynamicToolCall', 'collabAgentToolCall', 'subAgentActivity'].includes(String(item.type || ''))
        let existing = findToolItem(turn.blocks, String(item.id || ''))
        if (!existing && isToolItem) {
          // 某些被拒工具调用只发 item/completed 不发 item/started：补建轨迹，绝不静默丢调用
          const failedInit = item.status === 'failed' || item.status === 'declined' || item.status === 'errored' || (typeof item.exitCode === 'number' && item.exitCode !== 0)
          const created: ToolTraceItem = {
            callId: String(item.id || crypto.randomUUID()),
            name: String(item.type || 'tool'),
            label: toolLabelFor(item),
            risk: item.type === 'fileChange' ? 'write-own' : 'read',
            phase: failedInit ? 'error' : 'done',
            args: {},
            startedAt: Date.now() - (item.durationMs || 0),
          }
          ensureToolGroup(turn.blocks).items.push(created)
          existing = created
        }
        if (existing) {
          const failed = item.status === 'failed' || item.status === 'declined' || item.status === 'errored' || (typeof item.exitCode === 'number' && item.exitCode !== 0)
          existing.phase = failed ? 'error' : 'done'
          existing.durationMs = typeof item.durationMs === 'number' ? item.durationMs : Date.now() - existing.startedAt
          if (item.type === 'commandExecution') {
            existing.modelText = String(item.aggregatedOutput || '').slice(0, 6000)
            existing.humanSummary = item.exitCode === 0 ? '命令执行完成' : `命令退出码 ${item.exitCode}`
          } else if (item.type === 'mcpToolCall') {
            existing.modelText = extractMcpText(item.result).slice(0, 6000)
            existing.humanSummary = item.error ? String(item.error.message || item.error) : (item.result?.isError ? '工具返回错误' : '完成')
            if (item.error || item.result?.isError) existing.phase = 'error'
          } else if (item.type === 'fileChange') {
            existing.modelText = JSON.stringify(item.changes || []).slice(0, 4000)
            existing.humanSummary = `变更 ${Array.isArray(item.changes) ? item.changes.length : 0} 处文件`
          }
        }
        emit(true)
        break
      }
      case 'turn/plan/updated': {
        const raw = Array.isArray(params?.plan) ? params.plan : []
        const items: EchoPlanItem[] = raw.map((p: any, i: number) => ({
          id: String(p.id || `step-${i + 1}`),
          text: String(p.step || p.text || p.title || ''),
          status: p.status === 'completed' ? 'completed' : p.status === 'in_progress' ? 'in_progress' : 'pending',
        })).filter((p: EchoPlanItem) => p.text)
        plan = { items, updatedAt: Date.now() }
        emit(true)
        break
      }
      case 'turn/completed': {
        const t = params?.turn
        const tId = t?.id
        if (tId && turnId && tId !== turnId) break
        lastError = t?.error?.message || t?.error || ''
        completed = true
        emit(true)
        finishResolver()
        break
      }
      case 'error': {
        if (params?.error?.message) lastError = String(params.error.message)
        emit(true)
        break
      }
      default:
        break
    }
  }

  const router: TurnNotificationRouter = {
    onNotification: handleNotification,
    onServerRequest: async (method, params) => {
      const isQuestion = method === 'item/tool/requestUserInput'
      const isCmdApproval = method === 'item/commandExecution/requestApproval' || method === 'execCommandApproval'
      const isFileApproval = method === 'item/fileChange/requestApproval' || method === 'applyPatchApproval'
      const isPermApproval = method === 'item/permissions/requestApproval'
      if (!isQuestion && !isCmdApproval && !isFileApproval && !isPermApproval) {
        if (method === 'mcpServer/elicitation/request') return { action: 'decline' }
        throw new CodexRpcError(-32601, `Echo 暂不处理的请求：${method}`)
      }
      if (args.nonInteractive) return respondNonInteractiveRequest(method, params)

      const onBlockAdded = (b: Extract<TraceBlock, { kind: 'clarify' }>) => { turn.blocks.push(b) }
      const onMutate = () => { args.approvalBroker; emit(true) }

      if (isQuestion) {
        const questions = Array.isArray(params?.questions) ? params.questions : []
        const answers: Record<string, { answers: string[] }> = {}
        for (let i = 0; i < questions.length; i++) {
          const q = questions[i]
          const opts = Array.isArray(q.options) ? q.options.map((o: any) => ({ label: String(o.label || o), ...(o.description ? { description: String(o.description) } : {}) })) : []
          const header = q.header ? `[${q.header}] ` : ''
          const answer = await args.approvalBroker.askQuestion({
            scopeKey: args.scopeKey,
            question: header + String(q.question || '请选择或输入回答'),
            options: opts,
            kind: 'question',
            onBlockAdded,
            onMutate,
          })
          if (args.signal.aborted || answer === '__CANCELED__') throw new Error('用户中止了提问')
          answers[String(q.id || `q${i}`)] = answer === '__TIMEOUT_SKIP__' ? { answers: [] } : { answers: [answer] }
        }
        return { answers }
      }

      let question = ''
      if (isCmdApproval) {
        const cmd = params?.command || (Array.isArray(params?.parsedCmd) ? JSON.stringify(params.parsedCmd) : '') || '（未提供命令文本）'
        question = `🔐 需要审批：允许 Codex 运行这条命令吗？\n命令：${cmd}${params?.cwd ? `\n目录：${params.cwd}` : ''}${params?.reason ? `\n原因：${params.reason}` : ''}`
      } else if (isFileApproval) {
        question = `📝 需要审批：允许 Codex 修改文件吗？\n${params?.reason ? `原因：${params.reason}\n` : ''}请在 Codex 内查看变更详情。`
      } else {
        question = `🔐 需要审批：允许 Codex 申请额外权限吗？\n${params?.reason ? `原因：${params.reason}` : '涉及沙箱外权限请求'}`
      }
      const ans = await args.approvalBroker.askQuestion({
        scopeKey: args.scopeKey,
        question,
        options: [{ label: '本次允许' }, { label: '本会话允许' }, { label: '拒绝' }, { label: '中止本轮' }],
        kind: isCmdApproval ? 'approval-command' : isFileApproval ? 'approval-file' : 'approval-permissions',
        onBlockAdded,
        onMutate,
      })
      if (args.signal.aborted || ans === '__CANCELED__') {
        return isPermApproval ? { permissions: {}, scope: 'turn' } : { decision: 'cancel' }
      }
      if (ans === '__TIMEOUT_SKIP__') {
        return isPermApproval ? { permissions: {}, scope: 'turn' } : { decision: 'decline' }
      }
      if (isPermApproval) {
        const d = mapApprovalLabelToDecision(ans)
        return d === 'decline' || d === 'cancel' ? { permissions: {}, scope: 'turn' } : { permissions: params?.permissions || {}, scope: d === 'acceptForSession' ? 'session' : 'turn' }
      }
      return { decision: mapApprovalLabelToDecision(ans) }
    },
  }

  args.registerServerRequestHandler(extThreadId, router.onServerRequest)
  if (!args.client.addNotificationListener) throw new Error('Codex 客户端不支持通知订阅')
  const unsub = args.client.addNotificationListener((method, params) => {
    if (params?.threadId === extThreadId || (!params?.threadId && ['item/agentMessage/delta', 'turn/completed'].includes(method))) handleNotification(method, params)
  })

  const abortHandler = () => {
    emit(true)
    try { if (turnId && extThreadId) void args.client.request('turn/interrupt', { threadId: extThreadId, turnId }, 5_000).catch(() => {}) } catch { /* ignore */ }
    setTimeout(() => finishResolver(), 2500).unref?.()
  }
  args.signal.addEventListener('abort', abortHandler, { once: true })

  emit(true)
  try {
    const input: any[] = [{ type: 'text', text: args.promptText, text_elements: [] }]
    const startRes = await args.client.request('turn/start', {
      threadId: extThreadId,
      input,
      clientUserMessageId: turn.id,
      cwd: args.cwd,
      approvalPolicy,
      sandboxPolicy,
      ...(args.agent.model ? { model: args.agent.model } : {}),
      ...(args.agent.reasoningEffort ? { effort: args.agent.reasoningEffort } : {}),
    }, 120_000) as any
    turnId = startRes?.turn?.id || ''
    emit(true)
    await completionPromise
  } catch (err) {
    turn.status = 'error'
    turn.errorMessage = (err as Error)?.message || String(err)
    turn.durationMs = Date.now() - turn.startedAt
    finishResolver()
    emit(true)
    args.unregisterServerRequestHandler(extThreadId)
    args.signal.removeEventListener('abort', abortHandler)
    return { turn, externalThreadId: thread.externalThreadId || extThreadId, finalText: '', plan, status: 'error' }
  } finally {
    clearFlushTimer()
    args.unregisterServerRequestHandler(extThreadId)
    args.signal.removeEventListener('abort', abortHandler)
  }

  if (!completed) {
    if (args.signal.aborted) turn.status = 'stopped'
    else if (turn.status !== 'error') turn.status = lastError ? 'error' : 'done'
  }
  if (turn.status === 'running') turn.status = args.signal.aborted ? 'stopped' : (lastError ? 'error' : 'done')
  if (turn.status === 'error' && lastError && !turn.errorMessage) turn.errorMessage = lastError
  for (const b of turn.blocks) {
    if (b.kind === 'tool_group') {
      for (const t of b.items) if (t.phase === 'running') t.phase = turn.status === 'done' ? 'done' : 'stopped'
    }
    if (b.kind === 'clarify' && b.answered === undefined && !b.canceled) b.canceled = true
  }
  turn.durationMs = Date.now() - turn.startedAt
  emit(true)
  const finalText = turn.blocks.filter(b => b.kind === 'assistant_text').map(b => (b as Extract<TraceBlock, { kind: 'assistant_text' }>).text).join('\n').trim()
  return { turn, externalThreadId: thread.externalThreadId || extThreadId, finalText, plan, status: turn.status }
}

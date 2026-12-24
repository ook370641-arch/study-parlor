import crypto from 'node:crypto'
import type { AgentMessage, EchoSession, EchoStreamPayload, EchoToolCall, EchoTurn, TraceBlock } from '@shared/echo'
import { buildLlmToolDefs, getEchoToolDescriptors } from './tool-defs'
import { buildTurnMessages } from './prompt-builder'
import { saveSession } from './session-store'
import { readEchoSettings } from './storage'
import { streamEchoChat, type LlmCreds } from './echo-llm'
import { executeEchoTool, type ToolRunResult } from './tools'
import { requestClarification, type ClarifySpec } from './clarify'
import { compactEchoSessionHistory, getAutoCompactThreshold } from './compaction'
import { estimateMessagesTokens, parseEchoPlanArgs, sanitizeAgentHistory } from '../../../src/lib/echo-context'

type ChatFn = (opts: { creds?: LlmCreds; messages: AgentMessage[]; tools?: { type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }[]; signal: AbortSignal; onText: (t: string) => void; onReasoning?: (t: string) => void }) => Promise<{ content: string; reasoning: string; toolCalls: EchoToolCall[] }>
type ExecuteFn = (call: { id: string; name: string; args: Record<string, unknown> }, ctx: { libraryPath: string; signal?: AbortSignal; disabledTools?: string[]; disabledDomains?: string[] }) => Promise<ToolRunResult>

export function ensureToolResponsesComplete(history: AgentMessage[], fillerText: string): AgentMessage[] {
  const out: AgentMessage[] = []
  for (let i = 0; i < history.length; i++) {
    const m = history[i]
    out.push(m)
    if (m.role === 'assistant' && m.tool_calls?.length) {
      const answered = new Set<string>()
      while (i + 1 < history.length && history[i + 1].role === 'tool') {
        i++
        out.push(history[i])
        answered.add((history[i] as { tool_call_id: string }).tool_call_id)
      }
      for (const tc of m.tool_calls) {
        if (!answered.has(tc.id)) out.push({ role: 'tool', tool_call_id: tc.id, name: tc.name, content: fillerText })
      }
    }
  }
  return out
}

export type RunEchoTurnArgs = {
  libraryPath: string
  session: EchoSession
  userText: string
  creds: LlmCreds
  systemExtra?: string
  maxRounds?: number
  turnId?: string
  signal: AbortSignal
  onEvent: (p: EchoStreamPayload) => void
  deps?: { chat?: ChatFn; executeTool?: ExecuteFn; sleep?: (ms: number) => Promise<void>; requestClarify?: (callId: string, spec: ClarifySpec, signal: AbortSignal) => Promise<string> }
}

const defaultSleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

function withTimeout<T>(p: Promise<T>, ms: number, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`工具执行超时（${Math.round(ms / 1000)}秒）`)), ms)
    const onAbort = () => { clearTimeout(t); reject(Object.assign(new Error('用户中止'), { name: 'AbortError' })) }
    if (signal.aborted) { clearTimeout(t); onAbort(); return }
    signal.addEventListener('abort', onAbort, { once: true })
    p.then(v => { clearTimeout(t); signal.removeEventListener('abort', onAbort); resolve(v) }, e => { clearTimeout(t); signal.removeEventListener('abort', onAbort); reject(e) })
  })
}

function findLabel(name: string): { label: string; risk: 'read' | 'write-own' } {
  const d = getEchoToolDescriptors().find(t => t.name === name)
  return d ? { label: d.label, risk: d.risk } : { label: name, risk: 'read' }
}

export async function runEchoTurn(args: RunEchoTurnArgs): Promise<void> {
  const chat = args.deps?.chat ?? (streamEchoChat as unknown as ChatFn)
  const execTool = args.deps?.executeTool ?? ((call, ctx) => executeEchoTool(call, {
    libraryPath: ctx.libraryPath,
    signal: ctx.signal,
    ...(ctx.disabledTools ? { disabledTools: ctx.disabledTools } : {}),
    ...(ctx.disabledDomains ? { disabledDomains: ctx.disabledDomains } : {}),
  }))
  const sleep = args.deps?.sleep ?? defaultSleep
  const askUser = args.deps?.requestClarify ?? requestClarification
  const maxRounds = args.maxRounds ?? 8
  const settings = readEchoSettings(args.libraryPath)
  const tools = buildLlmToolDefs(settings.disabledTools)

  const working: EchoSession = structuredClone(args.session)
  const now = Date.now()
  const turn: EchoTurn = { id: args.turnId ?? crypto.randomUUID(), userMessage: args.userText, startedAt: now, status: 'running', blocks: [] }
  working.turns = [...working.turns, turn]
  working.history = [...working.history, { role: 'user', content: args.userText }]

  const emitTurnNow = () => {
    saveSession(args.libraryPath, working)
    args.onEvent({ type: 'turn_update', sessionId: working.id, turn: structuredClone(turn), plan: working.plan ? structuredClone(working.plan) : null })
  }

  let lastEmit = 0
  const persistAndEmit = (force = true) => {
    const tNow = Date.now()
    if (!force && tNow - lastEmit < 60) return
    lastEmit = tNow
    emitTurnNow()
  }

  const maybeAutoCompact = async () => {
    const beforeTokens = estimateMessagesTokens(working.history)
    if (beforeTokens < getAutoCompactThreshold()) return
    args.onEvent({ type: 'context_compaction', sessionId: working.id, phase: 'start', beforeTokens })
    const res = await compactEchoSessionHistory({
      session: working,
      creds: args.creds,
      signal: args.signal,
      afterTurnIndex: working.turns.length - 2,
      chat,
    })
    if (res.compacted) {
      working.history = res.session.history
      working.contextSummary = res.session.contextSummary
      working.compactions = res.session.compactions
      saveSession(args.libraryPath, working)
      args.onEvent({ type: 'context_compaction', sessionId: working.id, phase: 'done', beforeTokens: res.beforeTokens, afterTokens: res.afterTokens, session: structuredClone(working) })
    } else {
      args.onEvent({ type: 'context_compaction', sessionId: working.id, phase: 'error', beforeTokens, message: res.error || '上下文压缩未完成' })
    }
  }

  const appendTextBlock = (kind: 'assistant_text' | 'reasoning', text: string) => {
    const last = turn.blocks[turn.blocks.length - 1]
    if (last && last.kind === kind) last.text += text
    else turn.blocks.push({ kind, text } as TraceBlock)
  }

  const callLlm = async (useTools: boolean, extraInstruction?: string) => {
    const messages = buildTurnMessages(args.libraryPath, working, '', { systemExtra: [args.systemExtra, extraInstruction].filter(Boolean).join('\n\n') || undefined })
    let attempt = 0
    while (true) {
      try {
        return await chat({ creds: args.creds, messages, ...(useTools ? { tools } : {}), signal: args.signal, onText: t => { appendTextBlock('assistant_text', t); persistAndEmit(false) }, onReasoning: r => { appendTextBlock('reasoning', r); persistAndEmit(false) } })
      } catch (err) {
        const code = (err as Error & { code?: string })?.code
        if ((code === 'RATE_LIMIT' || code === 'SERVER_ERROR') && attempt < 2 && !args.signal.aborted) {
          attempt++
          await sleep(1000 * attempt)
          continue
        }
        throw err
      }
    }
  }

  try {
    // 先落盘再推 turn_start：慢首字窗口内用户切会话/重进页面也能从磁盘读到这条 running 用户轮。
    saveSession(args.libraryPath, working)
    args.onEvent({ type: 'turn_start', sessionId: working.id, turnId: turn.id, turn: structuredClone(turn) })
    let forceNoTools = false
    for (let round = 0; round < maxRounds; round++) {
      if (args.signal.aborted) throw Object.assign(new Error('用户中止'), { name: 'AbortError' })
      await maybeAutoCompact()
      const result = await callLlm(!forceNoTools)
      if (result.toolCalls.length === 0) {
        if (result.content.trim()) working.history.push({ role: 'assistant', content: result.content })
        turn.status = 'done'
        turn.durationMs = Date.now() - turn.startedAt
        saveSession(args.libraryPath, working)
        args.onEvent({ type: 'turn_done', sessionId: working.id, turnId: turn.id, session: structuredClone(working) })
        return
      }

      working.history.push({ role: 'assistant', content: result.content || '', tool_calls: result.toolCalls })
      let group: Extract<TraceBlock, { kind: 'tool_group' }> | null = null

      for (const tc of result.toolCalls) {
        if (args.signal.aborted) throw Object.assign(new Error('用户中止'), { name: 'AbortError' })
        if (tc.name === 'ask_user_question') {
          let qText = '需要你确认一下'
          let opts: { label: string; description?: string }[] = []
          try {
            const p = JSON.parse(tc.arguments || '{}') as { question?: string; options?: { label: string; description?: string }[] }
            if (p.question?.trim()) qText = p.question.trim()
            if (Array.isArray(p.options)) opts = p.options.filter(o => o && o.label).slice(0, 6).map(o => ({ label: String(o.label), ...(o.description ? { description: String(o.description) } : {}) }))
          } catch { /* 用默认问题 */ }
          const callId = tc.id || crypto.randomUUID()
          const cBlock: TraceBlock = { kind: 'clarify', id: `${turn.id}-cl-${callId}`, callId, question: qText, options: opts }
          turn.blocks.push(cBlock)
          emitTurnNow()
          const answer = await askUser(callId, { question: qText, options: opts }, args.signal)
          cBlock.answered = answer
          working.history.push({ role: 'tool', tool_call_id: callId, name: 'ask_user_question', content: JSON.stringify({ user_answer: answer }) })
          emitTurnNow()
          continue
        }
        const meta = findLabel(tc.name)
        if (!group) {
          group = { kind: 'tool_group', id: `${turn.id}-g-${round}-${tc.id}`, items: [] }
          turn.blocks.push(group)
          persistAndEmit()
        }
        let parsedArgs: Record<string, unknown> | null = null
        let parseErr = ''
        try {
          const p = JSON.parse(tc.arguments || '{}')
          if (p && typeof p === 'object' && !Array.isArray(p)) parsedArgs = p as Record<string, unknown>
          else parseErr = '参数必须是 JSON 对象'
        } catch { parseErr = '参数 JSON 解析失败（格式不合法）' }

        const item: Extract<TraceBlock, { kind: 'tool_group' }>['items'][number] = {
          callId: tc.id || crypto.randomUUID(), name: tc.name, label: meta.label, risk: meta.risk,
          phase: 'running', args: parsedArgs ?? { _raw: tc.arguments }, startedAt: Date.now(),
        }
        group.items.push(item)
        persistAndEmit()

        let runResult: ToolRunResult
        const t0 = Date.now()
        if (!parsedArgs) {
          runResult = { modelText: `工具 ${tc.name} 调用失败：${parseErr}，原始参数为 ${tc.arguments}。请修正为合法 JSON 对象参数重新调用，或直接回答用户。`, humanSummary: '参数格式有误，已让模型自纠', isError: true }
        } else {
          try {
            runResult = await withTimeout(Promise.resolve(execTool({ id: item.callId, name: tc.name, args: parsedArgs }, { libraryPath: args.libraryPath, signal: args.signal, disabledTools: settings.disabledTools, disabledDomains: settings.disabledDomains })), 20_000, args.signal)
          } catch (err) {
            if (args.signal.aborted || (err as Error)?.name === 'AbortError') throw Object.assign(new Error('用户中止'), { name: 'AbortError' })
            const msg = (err as Error)?.message || '工具异常'
            runResult = { modelText: `工具执行异常：${msg}。请换参数重试或直接回答用户。`, humanSummary: `执行失败：${msg.slice(0, 30)}`, isError: true }
          }
        }
        item.phase = runResult.isError ? 'error' : 'done'
        item.durationMs = Date.now() - t0
        item.humanSummary = runResult.humanSummary
        item.modelText = runResult.modelText
        if (runResult.isError) item.error = runResult.modelText.slice(0, 120)
        if (tc.name === 'update_plan' && !runResult.isError && parsedArgs) {
          const nextPlan = parseEchoPlanArgs(parsedArgs)
          if (nextPlan) working.plan = nextPlan
        }
        working.history.push({ role: 'tool', tool_call_id: item.callId, name: tc.name, content: runResult.modelText.slice(0, 12000) })
        emitTurnNow()

        // 防死循环：检查最近连续 3 次同名同参工具
        const recentCalls = working.history.filter(m => m.role === 'assistant' && m.tool_calls?.length).flatMap(m => (m as { tool_calls?: EchoToolCall[] }).tool_calls ?? []).slice(-3)
        if (recentCalls.length === 3 && recentCalls.every(c => c.name === tc.name && c.arguments === tc.arguments)) forceNoTools = true
      }
    }

    // 达到 maxRounds 强制无工具总结
    const final = await callLlm(false, '工具调用轮次已达上限，请基于已拿到的工具结果直接、完整地回复用户。')
    if (final.content.trim()) working.history.push({ role: 'assistant', content: final.content })
    turn.status = 'done'
    turn.durationMs = Date.now() - turn.startedAt
    try {
      saveSession(args.libraryPath, working)
    } catch { /* 保底：二次落盘失败也必须把结束事件发给前端，避免界面永久卡在运行中 */ }
    args.onEvent({ type: 'turn_done', sessionId: working.id, turnId: turn.id, session: structuredClone(working) })
  } catch (err) {
    const aborted = args.signal.aborted || (err as Error)?.name === 'AbortError'
    for (const b of turn.blocks) {
      if (b.kind === 'clarify' && b.answered === undefined) b.canceled = true
      if (b.kind === 'tool_group') for (const item of b.items) if (item.phase === 'running') { item.phase = 'stopped'; item.humanSummary = '已中止' }
    }
    working.history = sanitizeAgentHistory(ensureToolResponsesComplete(working.history, aborted ? '用户中止了本次工具调用。' : '本轮执行出错中断。'))
    turn.status = aborted ? 'stopped' : 'error'
    turn.durationMs = Date.now() - turn.startedAt
    if (!aborted) turn.errorMessage = (err as Error)?.message || '本轮执行失败'
    try {
      saveSession(args.libraryPath, working)
    } catch { /* 保底：二次落盘失败也必须发出 turn_error / turn_done */ }
    if (aborted) args.onEvent({ type: 'turn_done', sessionId: working.id, turnId: turn.id, session: structuredClone(working) })
    else args.onEvent({ type: 'turn_error', sessionId: working.id, turnId: turn.id, error: turn.errorMessage || '本轮执行失败', session: structuredClone(working) })
  }
}

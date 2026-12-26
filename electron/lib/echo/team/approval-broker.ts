import crypto from 'node:crypto'
import type { TraceBlock } from '@shared/echo'

type ClarifyBlock = Extract<TraceBlock, { kind: 'clarify' }>

export type PendingKind = 'approval-command' | 'approval-file' | 'approval-permissions' | 'question'

type PendingEntry = {
  callId: string
  scopeKey: string
  kind: PendingKind
  block: ClarifyBlock
  onMutate: () => void
  resolve: (answer: string) => void
  timer: NodeJS.Timeout
}

/**
 * 统一承接 Codex 的审批与提问请求，全部复用 Echo clarify 卡片呈现。
 * - 审批类：label 约定映射到 decision（accept / acceptForSession / decline / cancel）
 * - 提问类：返回答案字符串
 */
export class ApprovalBroker {
  private pending = new Map<string, PendingEntry>()
  private timersMs: number

  constructor(private opts?: { timeoutMs?: number; onNotify?: () => void }) {
    this.timersMs = opts?.timeoutMs ?? 30 * 60_000
  }

  listPending(scopeKey?: string) {
    return [...this.pending.values()].filter(p => !scopeKey || p.scopeKey === scopeKey)
  }

  askQuestion(opts: {
    scopeKey: string
    question: string
    options?: { label: string; description?: string }[]
    kind: PendingKind
    onBlockAdded: (b: ClarifyBlock) => void
    onMutate: () => void
  }): Promise<string> {
    const callId = crypto.randomUUID()
    const id = `clarify-${callId.slice(0, 8)}`
    const block: ClarifyBlock = {
      kind: 'clarify',
      id,
      callId,
      question: opts.question,
      options: opts.options || [],
      approval: opts.kind !== 'question',
    }
    return new Promise<string>((resolve) => {
      const timer = setTimeout(() => {
        const cur = this.pending.get(callId)
        if (!cur) return
        this.pending.delete(callId)
        cur.block.canceled = true
        cur.block.timeout = true
        cur.onMutate()
        resolve('__TIMEOUT_SKIP__')
      }, this.timersMs)
      timer.unref?.()
      this.pending.set(callId, { callId, scopeKey: opts.scopeKey, kind: opts.kind, block, onMutate: opts.onMutate, resolve, timer })
      opts.onBlockAdded(block)
      opts.onMutate()
      this.opts?.onNotify?.()
    })
  }

  answer(callId: string, answer: string): boolean {
    const entry = this.pending.get(callId)
    if (!entry) return false
    let resolvedAnswer = answer
    if (entry.kind !== 'question') {
      if (Object.prototype.hasOwnProperty.call(DECISION_TO_LABEL, answer)) {
        resolvedAnswer = DECISION_TO_LABEL[answer]
      } else if (!Object.prototype.hasOwnProperty.call(APPROVAL_DECISION_MAP, answer)) {
        return false
      }
    }
    this.pending.delete(callId)
    clearTimeout(entry.timer)
    entry.block.answered = resolvedAnswer
    entry.onMutate()
    entry.resolve(resolvedAnswer)
    return true
  }

  cancelScope(scopeKey: string): void {
    for (const [id, entry] of [...this.pending.entries()]) {
      if (entry.scopeKey !== scopeKey) continue
      this.pending.delete(id)
      clearTimeout(entry.timer)
      entry.block.canceled = true
      entry.onMutate()
      entry.resolve('__CANCELED__')
    }
  }

  count(): number { return this.pending.size }
}

const APPROVAL_DECISION_MAP: Record<string, 'accept' | 'acceptForSession' | 'decline' | 'cancel'> = {
  '本次允许': 'accept',
  '本会话允许': 'acceptForSession',
  '拒绝': 'decline',
  '中止本轮': 'cancel',
}

const DECISION_TO_LABEL: Record<string, string> = {
  accept: '本次允许',
  acceptForSession: '本会话允许',
  decline: '拒绝',
  cancel: '中止本轮',
}

export function mapApprovalLabelToDecision(answer: string): 'accept' | 'acceptForSession' | 'decline' | 'cancel' {
  if (Object.prototype.hasOwnProperty.call(APPROVAL_DECISION_MAP, answer)) return APPROVAL_DECISION_MAP[answer]
  if (Object.prototype.hasOwnProperty.call(DECISION_TO_LABEL, answer)) return answer as 'accept' | 'acceptForSession' | 'decline' | 'cancel'
  return 'decline'
}

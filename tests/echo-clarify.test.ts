import { describe, expect, it, vi } from 'vitest'
import { ApprovalBroker, mapApprovalLabelToDecision } from '@electron/lib/echo/team/approval-broker'
import type { TraceBlock } from '@shared/echo'

describe('Team ApprovalBroker 统一审批与提问协调器', () => {
  it('提问选项与自由文本可正确回答并更新 block.answered', async () => {
    const broker = new ApprovalBroker({ timeoutMs: 5000 })
    let block: Extract<TraceBlock, { kind: 'clarify' }> | undefined
    const onMutate = vi.fn()
    const p = broker.askQuestion({
      scopeKey: 'room', question: '选哪个方向？', options: [{ label: 'A' }, { label: 'B' }],
      kind: 'question', onBlockAdded: b => { block = b }, onMutate,
    })
    expect(block).toBeDefined()
    expect(broker.count()).toBe(1)
    expect(broker.answer(block!.callId, 'B')).toBe(true)
    expect(await p).toBe('B')
    expect(block!.answered).toBe('B')
    expect(broker.count()).toBe(0)
    expect(onMutate).toHaveBeenCalled()
  })

  it('审批标签映射到 Codex decision 且取消作用域会标记 canceled', async () => {
    expect(mapApprovalLabelToDecision('本次允许')).toBe('accept')
    expect(mapApprovalLabelToDecision('本会话允许')).toBe('acceptForSession')
    expect(mapApprovalLabelToDecision('拒绝')).toBe('decline')
    expect(mapApprovalLabelToDecision('中止本轮')).toBe('cancel')

    const broker = new ApprovalBroker({ timeoutMs: 5000 })
    let capturedCall = ''
    const p = broker.askQuestion({
      scopeKey: 'private:agent-1', question: '允许运行命令吗？',
      options: [{ label: '本次允许' }, { label: '拒绝' }], kind: 'approval-command',
      onBlockAdded: b => { capturedCall = b.callId }, onMutate: () => {},
    })
    expect(capturedCall).toBeTruthy()
    broker.cancelScope('private:agent-1')
    expect(await p).toBe('__CANCELED__')
    expect(broker.count()).toBe(0)
  })
})

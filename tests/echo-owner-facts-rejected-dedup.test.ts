import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { addPendingOwnerFactCandidates, setOwnerFactStatus, listOwnerFacts } from '../electron/lib/echo/owner-facts'

describe('owner-facts 忽略后不再重复骚扰同一 topicKey', () => {
  it('rejected 的 topicKey 后续重跑不重新进 pending；无关新 topicKey 仍可提', () => {
    const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-of-rej-'))
    try {
      const first = addPendingOwnerFactCandidates(lib, 'rec1', [
        { topicKey: 'goal.agent_thing', category: 'goal', fact: '老板想做某方向 Agent', evidenceQuote: '原话A', startSec: 10 },
      ])
      setOwnerFactStatus(lib, first.added[0].id, 'rejected')
      const again = addPendingOwnerFactCandidates(lib, 'rec1', [
        { topicKey: 'goal.agent_thing', category: 'goal', fact: '老板正在推进该 Agent 方向', evidenceQuote: '原话B', startSec: 12 },
        { topicKey: 'pref.other_habit', category: 'preference', fact: '老板另一个新习惯', evidenceQuote: '原话C', startSec: 30 },
      ])
      expect(again.skipped).toBe(1)
      expect(again.added.map(f => f.topicKey)).toEqual(['pref.other_habit'])
      expect(listOwnerFacts(lib).filter(f => f.topicKey === 'goal.agent_thing')).toHaveLength(1)
    } finally {
      fs.rmSync(lib, { recursive: true, force: true })
    }
  })
})

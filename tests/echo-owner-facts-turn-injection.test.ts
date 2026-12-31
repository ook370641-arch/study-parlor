import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildOwnerFactsTurnContext } from '../electron/lib/echo/team/team-instructions'
import { forceWindowsUnelevatedSandboxInToml } from '../electron/lib/echo/team/codex-home'
import { addPendingOwnerFactCandidates, setOwnerFactStatus, listOwnerFacts } from '../electron/lib/echo/owner-facts'

function makeTmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'echo-of-turn-'))
}

describe('buildOwnerFactsTurnContext 每轮注入已确认老板事实', () => {
  it('仅注入 confirmed 事实，pending/rejected 不进入；为空时返回空串', () => {
    const lib = makeTmpDir()
    try {
      expect(buildOwnerFactsTurnContext(lib)).toBe('')
      addPendingOwnerFactCandidates(lib, 'r1', [
        { topicKey: 'pref.sleep', category: 'preference', fact: '老板对晚睡很敏感', evidenceQuote: '我健康所有要素里面，影响最大的就是睡得太晚。', startSec: 10 },
        { topicKey: 'goal.x', category: 'goal', fact: '老板未确认的目标X', evidenceQuote: '目标X原话', startSec: 20 },
        { topicKey: 'pref.pending', category: 'preference', fact: '老板未确认偏好P', evidenceQuote: '偏好P原话', startSec: 30 },
      ])
      const all = listOwnerFacts(lib)
      const sleep = all.find(f => f.topicKey === 'pref.sleep')!
      const goal = all.find(f => f.topicKey === 'goal.x')!
      setOwnerFactStatus(lib, sleep.id, 'confirmed')
      setOwnerFactStatus(lib, goal.id, 'rejected')
      const block = buildOwnerFactsTurnContext(lib)
      expect(block).toContain('<owner_facts_confirmed>')
      expect(block).toContain('老板对晚睡很敏感')
      expect(block).not.toContain('老板未确认的目标X')
      expect(block).not.toContain('老板未确认偏好P')
    } finally {
      fs.rmSync(lib, { recursive: true, force: true })
    }
  })
})

describe('forceWindowsUnelevatedSandboxInToml', () => {
  it('把已有 [windows] elevated 改为 unelevated 并保留其它键与记忆关闭规则', () => {
    const toml = '[features]\nmemories = true\n\n[windows]\nsandbox = "elevated"\nfoo = 1\n\n[model_providers.openrouter]\nname = "x"\n'
    const out = forceWindowsUnelevatedSandboxInToml(toml)
    expect(out).toContain('[windows]\nsandbox = "unelevated"\nfoo = 1')
    expect(out).not.toContain('sandbox = "elevated"')
    expect(out).toContain('[model_providers.openrouter]\nname = "x"')
  })
  it('无 [windows] 段时自动在末尾补齐', () => {
    const out = forceWindowsUnelevatedSandboxInToml('[features]\nmemories = false\n')
    expect(out).toContain('[windows]\nsandbox = "unelevated"')
  })
})

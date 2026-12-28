import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const executeEchoToolMock = vi.fn()

vi.mock('@electron/lib/echo/tools', () => ({
  executeEchoTool: (...args: unknown[]) => executeEchoToolMock(...args),
}))

import { ensureEchoWorkspace } from '@electron/lib/echo/storage'
import { listAgents } from '@electron/lib/echo/team/agent-store'
import { buildAgentDeveloperInstructions } from '@electron/lib/echo/team/team-instructions'
import { EchoTeamEngine } from '@electron/lib/echo/team/team-engine'

describe('Team 录音上下文工具链规则与中断信号透传', () => {
  let lib: string

  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-team-audio-ctx-'))
    ensureEchoWorkspace(lib)
    executeEchoToolMock.mockReset()
    executeEchoToolMock.mockResolvedValue({ modelText: 'ok', humanSummary: 'ok', isError: false })
  })

  afterEach(() => {
    fs.rmSync(lib, { recursive: true, force: true })
  })

  it('主助理开发者指令包含 search_echo → get_transcript → get_audio_insights / listen_audio_segment 检索链规则', () => {
    const agents = listAgents(lib)
    const main = agents.find(a => a.isMain)!
    const instructions = buildAgentDeveloperInstructions(lib, main, { scope: 'room', allAgents: agents })
    expect(instructions).toContain('# 录音上下文检索链')
    for (const name of ['search_echo', 'get_transcript', 'get_audio_insights', 'listen_audio_segment', 'recording_id']) {
      expect(instructions).toContain(name)
    }
    expect(instructions).toContain('非交互')
    const section = instructions.split('# 录音上下文检索链')[1].split('\n\n---')[0]
    expect(section.trim().split('\n').length).toBeLessThanOrEqual(6)
  })

  it('handleMcpCall 将当前 threadKey 对应 activeTurns 的 AbortSignal 传给 executeEchoTool', async () => {
    const engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
    try {
      const controller = new AbortController()
      ;(engine as unknown as { activeTurns: Map<string, { controller: AbortController; scopeKey: string }> })
        .activeTurns.set('thread:thread-sig-1', { controller, scopeKey: 'room:main' })
      const ctx = {
        token: 'tok', role: 'main' as const, agentId: 'main', threadKey: 'thread-sig-1',
        scopeKey: 'room:main', rootTurnId: 'root-1', disabledTools: [],
      }
      const out = await (engine as unknown as { handleMcpCall: (c: typeof ctx, n: string, a: Record<string, unknown>) => Promise<{ content: { text: string }[] }> })
        .handleMcpCall(ctx, 'listen_audio_segment', { material_id: 'abcd1234', start_sec: 0, end_sec: 30 })
      expect(out.content[0].text).toBe('ok')
      expect(executeEchoToolMock).toHaveBeenCalledTimes(1)
      const passedCtx = executeEchoToolMock.mock.calls[0][1] as { signal?: AbortSignal }
      expect(passedCtx.signal).toBe(controller.signal)
      controller.abort()
      expect(passedCtx.signal?.aborted).toBe(true)
    } finally {
      await engine.close()
    }
  })
})

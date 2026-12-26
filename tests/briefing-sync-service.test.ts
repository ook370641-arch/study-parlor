import { afterEach, beforeEach, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BriefingSyncService } from '@electron/lib/briefing/sync-service'
import { loadBriefingSummaryEntry } from '@electron/lib/writing-catalog'

let lib: string
beforeEach(() => {
  lib = fs.mkdtempSync(path.join(os.tmpdir(), 'brief-sync-'))
  fs.mkdirSync(path.join(lib, 'notes'), { recursive: true })
  fs.writeFileSync(path.join(lib, 'notes', 'a.md'), '初版内容')
})
afterEach(() => { fs.rmSync(lib, { recursive: true, force: true }) })

it('每日到点轮询更新变更文档摘要并发出 briefing Agent 事件；0 变更不触发 Agent', async () => {
  let remoteCalls = 0
  let llmCalls = 0
  const agentEvents: any[] = []
  const svc = new BriefingSyncService({
    libraryPath: lib,
    loadSettings: () => ({
      enabled: true, time: '08:00', catchUp: true, triggerOnChange: true,
    }),
    refreshRemote: async () => { remoteCalls++; return { ok: true as const } },
    summarize: async (_item, body) => { llmCalls++; return `AI摘要:${body.slice(0, 4)}` },
    emitAgentEvent: async e => { agentEvents.push(e); return { ok: true } },
  })

  // 首次基线不触发事件，也不对已有正文的初版强刷 LLM（无现成摘要的后续规则单独处理）。
  const base = await svc.runSync({ trigger: 'startup', refreshRemote: false })
  expect(base.baseline).toBe(true)
  expect(agentEvents).toHaveLength(0)

  fs.writeFileSync(path.join(lib, 'notes', 'a.md'), '变更后的全新内容')
  // 07:59 尚未到点
  const before = new Date(2026, 11, 26, 7, 59, 0).getTime()
  expect((await svc.tick(before)).ran).toBe(false)
  // 08:00 到点执行
  const atEight = new Date(2026, 11, 26, 8, 0, 1).getTime()
  const tick = await svc.tick(atEight)
  expect(tick.ran).toBe(true)
  expect(remoteCalls).toBe(1)
  expect(tick.result?.changeCount).toBe(1)
  expect(llmCalls).toBe(1)
  expect(loadBriefingSummaryEntry(lib, 'notes/a.md')?.summary).toContain('AI摘要')
  expect(agentEvents).toHaveLength(1)
  expect(agentEvents[0].type).toBe('briefing.poll.changed')

  // 同一时间再次 tick 不重复跑；无变更的手动同步也不触发 Agent。
  expect((await svc.tick(atEight + 60_000)).ran).toBe(false)
  const noChange = await svc.runSync({ trigger: 'manual', refreshRemote: false })
  expect(noChange.changeCount).toBe(0)
  expect(agentEvents).toHaveLength(1)
  expect(svc.getStatus().lastSuccessAt).not.toBeNull()
})

it('启动补跑：错过今天到点时间且今天未成功跑过定时同步时补跑一次', async () => {
  let remoteCalls = 0
  const svc = new BriefingSyncService({
    libraryPath: lib,
    loadSettings: () => ({ enabled: true, time: '08:00', catchUp: true, triggerOnChange: true }),
    refreshRemote: async () => { remoteCalls++; return { ok: true as const } },
    summarize: async () => '摘要',
  })
  const lateMorning = new Date(2026, 11, 26, 10, 30, 0).getTime()
  expect((await svc.tick(lateMorning)).ran).toBe(true)
  expect(remoteCalls).toBe(1)
  expect((await svc.tick(lateMorning + 3600_000)).ran).toBe(false)
})

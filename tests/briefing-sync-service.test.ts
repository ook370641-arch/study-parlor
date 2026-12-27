import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BriefingSyncService, POLL_INTERVAL_MS } from '@electron/lib/briefing/sync-service'
import { loadBriefingSummaryEntry } from '@electron/lib/writing-catalog'

let lib: string
beforeEach(() => {
  lib = fs.mkdtempSync(path.join(os.tmpdir(), 'brief-sync-'))
  fs.mkdirSync(path.join(lib, 'notes'), { recursive: true })
  fs.mkdirSync(path.join(lib, 'Anthropic博客'), { recursive: true })
  fs.writeFileSync(path.join(lib, 'notes', 'a.md'), '初版内容')
  fs.writeFileSync(path.join(lib, 'Anthropic博客', 'blog.md'), '博客初版')
})
afterEach(() => { vi.useRealTimers(); fs.rmSync(lib, { recursive: true, force: true }) })

it('24 小时周期：完整轮询后 24h 内不重复跑，满 24h 再跑；只有非 A 社本地变更触发主群事件', async () => {
  let remoteCalls = 0
  const agentEvents: any[] = []
  const svc = new BriefingSyncService({
    libraryPath: lib,
    loadSettings: () => ({ enabled: true, triggerOnChange: true }),
    refreshRemote: async () => { remoteCalls++; return { ok: true as const } },
    summarize: async (_item, body) => `AI摘要:${body.slice(0, 6)}`,
    emitAgentEvent: async e => { agentEvents.push(e); return { ok: true } },
  })

  const base = await svc.runSync({ trigger: 'schedule', refreshRemote: true })
  expect(base.baseline).toBe(true)
  expect(agentEvents).toHaveLength(0)
  expect(svc.getStatus().lastFullPollSuccessAt).toBeTruthy()

  fs.writeFileSync(path.join(lib, 'notes', 'a.md'), '笔记变更后的全新内容')
  fs.writeFileSync(path.join(lib, 'Anthropic博客', 'blog.md'), 'A社博客正文变化')
  expect((await svc.tick(Date.now())).ran).toBe(false)

  const stateFile = path.join(lib, '点亮灯火', 'briefing-sync.json')
  const st = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
  st.lastFullPollSuccessAt = new Date(Date.now() - POLL_INTERVAL_MS - 1000).toISOString()
  fs.writeFileSync(stateFile, JSON.stringify(st), 'utf8')

  const due = await svc.tick(Date.now())
  expect(due.ran).toBe(true)
  expect(remoteCalls).toBe(2)
  expect(agentEvents).toHaveLength(1)
  expect(agentEvents[0].type).toBe('briefing.poll.changed')
  expect(agentEvents[0].changeCount).toBe(1)
  expect(agentEvents[0].changes).toHaveLength(1)
  expect(agentEvents[0].changes[0].itemId).toBe('notes/a.md')
  expect(JSON.stringify(agentEvents[0])).not.toContain('blog.md')
  expect(loadBriefingSummaryEntry(lib, 'notes/a.md')?.summary).toContain('AI摘要')

  const background = JSON.parse(fs.readFileSync(path.join(lib, '点亮灯火', 'anthropic-background.json'), 'utf8'))
  expect(background.items.some((x: { itemId: string }) => x.itemId.includes('blog.md'))).toBe(true)
  expect((await svc.tick(Date.now() + 60_000)).ran).toBe(false)
})

it('A 社单独变化只写后台讯息库，不发主群事件', async () => {
  const agentEvents: any[] = []
  const svc = new BriefingSyncService({
    libraryPath: lib,
    loadSettings: () => ({ enabled: true, triggerOnChange: true }),
    refreshRemote: async () => ({ ok: true as const }),
    summarize: async () => '摘要',
    emitAgentEvent: async e => { agentEvents.push(e); return { ok: true } },
  })
  await svc.runSync({ trigger: 'schedule', refreshRemote: true })
  fs.writeFileSync(path.join(lib, 'Anthropic博客', 'blog.md'), '只有博客变了')
  const r = await svc.runSync({ trigger: 'manual', refreshRemote: true, emitAgent: true })
  expect(r.changeCount).toBe(1)
  expect(agentEvents).toHaveLength(0)
  const bg = JSON.parse(fs.readFileSync(path.join(lib, '点亮灯火', 'anthropic-background.json'), 'utf8'))
  expect(bg.items[0].title).toContain('blog')
})

it('远端 A 社抓取失败不阻断本地变更摘要更新，且不制造伪 listing 删除', async () => {
  const agentEvents: any[] = []
  let failRemote = false
  const svc = new BriefingSyncService({
    libraryPath: lib,
    loadSettings: () => ({ enabled: true, triggerOnChange: true }),
    refreshRemote: async () => failRemote ? { ok: false as const, error: 'network down' } : { ok: true as const },
    getListingArticles: () => [{ url: 'https://alignment.anthropic.com/a', title: 'A社列表文', publishedAt: '2026-01-01', section: 'alignment' }] as any,
    summarize: async (_item, body) => `摘要:${body.slice(0, 8)}`,
    emitAgentEvent: async e => { agentEvents.push(e); return { ok: true } },
  })
  await svc.runSync({ trigger: 'schedule', refreshRemote: true })
  failRemote = true
  fs.writeFileSync(path.join(lib, 'notes', 'a.md'), '远端挂掉也要更新的本地笔记')
  const r = await svc.runSync({ trigger: 'schedule', refreshRemote: true })
  expect(r.error).toBe('network down')
  expect(agentEvents).toHaveLength(1)
  expect(agentEvents[0].changes[0].itemId).toBe('notes/a.md')
  const removedListing = agentEvents[0].changes.some((c: { changeType: string }) => c.changeType === 'removed')
  expect(removedListing).toBe(false)
})

it('启动不建 5 秒轮询定时器，只做一次即时检查与小时级兜底', async () => {
  vi.useFakeTimers()
  let calls = 0
  const svc = new BriefingSyncService({
    libraryPath: lib,
    loadSettings: () => ({ enabled: true, triggerOnChange: true }),
    refreshRemote: async () => { calls++; return { ok: true as const } },
    summarize: async () => '摘要',
  })
  svc.start()
  for (let i = 0; i < 20; i++) await Promise.resolve()
  expect(calls).toBe(1)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(calls).toBe(1)
  svc.stop()
})

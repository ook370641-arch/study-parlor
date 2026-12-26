import { afterEach, beforeEach, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  runBriefingChangeBatch, listBriefingChanges, getBriefingDiff,
} from '@electron/lib/briefing/change-journal'
import type { ObservedBriefingItem } from '@electron/lib/briefing/source-scanner'

let lib: string
beforeEach(() => { lib = fs.mkdtempSync(path.join(os.tmpdir(), 'brief-chg-')) })
afterEach(() => { fs.rmSync(lib, { recursive: true, force: true }) })

function obs(partial: Partial<ObservedBriefingItem> & { itemId: string; body: string }): ObservedBriefingItem {
  return {
    domain: 'notes', title: partial.itemId, summary: '摘要', summarySource: 'frontmatter',
    needsAiSummary: false, mtimeMs: 1, tags: [], origin: 'local', scope: 'local:notes',
    ...partial,
  }
}

it('首次建立基线不制造新增噪音；后续修改产生事件、更新摘要并可查修改前后 diff', async () => {
  const first = await runBriefingChangeBatch(lib, [obs({ itemId: 'notes/a.md', body: '第一版\n保持行', summary: '旧摘要一' })], {
    batchId: 'batch-1', trigger: 'schedule',
    summarize: async () => '旧摘要一',
  })
  expect(first.baseline).toBe(true)
  expect(first.changeCount).toBe(0)
  expect(listBriefingChanges(lib).events).toEqual([])

  const second = await runBriefingChangeBatch(lib, [obs({ itemId: 'notes/a.md', body: '第二版\n保持行' })], {
    batchId: 'batch-2', trigger: 'schedule',
    summarize: async () => '新摘要二',
  })
  expect(second.baseline).toBe(false)
  expect(second.changeCount).toBe(1)
  const listed = listBriefingChanges(lib, { batchId: 'batch-2' })
  expect(listed.events[0]).toMatchObject({
    changeType: 'modified', itemId: 'notes/a.md', summaryBefore: '旧摘要一', summaryAfter: '新摘要二',
  })
  const diff = getBriefingDiff(lib, { eventIds: [listed.events[0].eventId] })
  expect(diff.items[0].diff).toContain('-第一版')
  expect(diff.items[0].diff).toContain('+第二版')
  expect(diff.items[0].diff).toContain(' 保持行')

  // 同一批次重复提交幂等，不重复落事件。
  const replay = await runBriefingChangeBatch(lib, [obs({ itemId: 'notes/a.md', body: '第二版\n保持行' })], {
    batchId: 'batch-2', trigger: 'schedule', summarize: async () => '不应重算',
  })
  expect(replay.idempotentReplay).toBe(true)
  expect(listBriefingChanges(lib).events).toHaveLength(1)
})

it('只有完整扫描的 scope 才判定删除；远端列表不完整失败不误报删除', async () => {
  await runBriefingChangeBatch(lib, [
    obs({ itemId: 'notes/a.md', body: '本地A', scope: 'local:notes' }),
    obs({ itemId: 'url:https://example.com/x', body: '远端X', origin: 'listing', domain: 'anthropic', scope: 'listing:engineering' }),
  ], { batchId: 'b1', trigger: 'schedule' })

  const partial = await runBriefingChangeBatch(lib, [
    obs({ itemId: 'notes/a.md', body: '本地A', scope: 'local:notes' }),
  ], { batchId: 'b2', trigger: 'schedule', completeScopes: ['local:notes'] })
  expect(partial.changeCount).toBe(0)

  const complete = await runBriefingChangeBatch(lib, [], {
    batchId: 'b3', trigger: 'schedule', completeScopes: ['local:notes', 'listing:engineering'],
  })
  expect(complete.changeCount).toBe(2)
  expect(listBriefingChanges(lib).events.map(e => e.changeType)).toEqual(['removed', 'removed'])
})

it('listBriefingChanges 支持 sinceSeq 游标分页', async () => {
  await runBriefingChangeBatch(lib, [obs({ itemId: 'notes/a.md', body: 'v1' })], { batchId: 'b1', trigger: 'schedule' })
  await runBriefingChangeBatch(lib, [obs({ itemId: 'notes/a.md', body: 'v2' })], { batchId: 'b2', trigger: 'schedule' })
  await runBriefingChangeBatch(lib, [obs({ itemId: 'notes/a.md', body: 'v3' })], { batchId: 'b3', trigger: 'schedule' })
  const page1 = listBriefingChanges(lib, { limit: 1 })
  expect(page1.events).toHaveLength(1)
  expect(page1.nextCursor).toBe(page1.events[0].seq)
  const page2 = listBriefingChanges(lib, { sinceSeq: page1.nextCursor!, limit: 5 })
  expect(page2.events).toHaveLength(1)
  expect(page2.events[0].afterHash).not.toBe(page1.events[0].afterHash)
  const latest = listBriefingChanges(lib, { order: 'desc', limit: 1 })
  expect(latest.events[0].batchId).toBe('b3')
})

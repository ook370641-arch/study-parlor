import { afterEach, beforeEach, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { executeEchoTool } from '@electron/lib/echo/tools'
import { toolsForRole } from '@electron/lib/echo/team/mcp/tools-defs'
import { runBriefingChangeBatch } from '@electron/lib/briefing/change-journal'
import type { ObservedBriefingItem } from '@electron/lib/briefing/source-scanner'

let lib: string
beforeEach(() => { lib = fs.mkdtempSync(path.join(os.tmpdir(), 'brief-tool-')) })
afterEach(() => { fs.rmSync(lib, { recursive: true, force: true }) })

function obs(body: string): ObservedBriefingItem {
  return {
    itemId: 'notes/a.md', relativePath: 'notes/a.md', domain: 'notes', title: 'A', body,
    summary: '摘要', summarySource: 'frontmatter', needsAiSummary: false, mtimeMs: 1,
    tags: [], origin: 'local', scope: 'local:notes', hasLocalFile: true,
  }
}

it('Team MCP 暴露 list_briefing_changes 与 get_briefing_diff，executeEchoTool 支持查询与停用拦截', async () => {
  const names = toolsForRole('member', []).map(t => t.name)
  expect(names).toContain('list_briefing_changes')
  expect(names).toContain('get_briefing_diff')

  await runBriefingChangeBatch(lib, [obs('第一版')], { batchId: 'b1', trigger: 'schedule' })
  await runBriefingChangeBatch(lib, [obs('第二版')], { batchId: 'b2', trigger: 'schedule' })

  const listRes = await executeEchoTool({ id: 't1', name: 'list_briefing_changes', args: { batch_id: 'b2' } }, { libraryPath: lib })
  expect(listRes.isError).toBe(false)
  expect(listRes.structured?.events?.[0]?.itemId).toBe('notes/a.md')
  const eventId = listRes.structured.events[0].eventId

  const diffRes = await executeEchoTool({ id: 't2', name: 'get_briefing_diff', args: { event_ids: [eventId] } }, { libraryPath: lib })
  expect(diffRes.isError).toBe(false)
  expect(diffRes.modelText).toContain('-第一版')
  expect(diffRes.modelText).toContain('+第二版')

  const blocked = await executeEchoTool({ id: 't3', name: 'get_briefing_diff', args: { event_ids: [eventId] } }, { libraryPath: lib, disabledTools: ['get_briefing_diff'] })
  expect(blocked.isError).toBe(true)
})

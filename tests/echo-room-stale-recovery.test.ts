import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EchoTeamEngine } from '../electron/lib/echo/team/team-engine'
import { appendRoomItem, listRoomItems } from '../electron/lib/echo/team/team-storage'

describe('EchoTeamEngine 启动恢复残留 running 气泡', () => {
  it('把上次进程遗留的 status=running agent item 收敛为 error 且不污染已完成消息', async () => {
    const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-stale-run-'))
    let engine: EchoTeamEngine | undefined
    try {
      appendRoomItem(lib, { id: 'u-1', kind: 'user', authorId: 'user', authorName: 'k', text: '问题1' })
      const running = appendRoomItem(lib, {
        kind: 'agent', authorId: 'main-assistant', authorName: '主助理', text: '',
        status: 'running',
        childTurn: { id: 't1', status: 'running', blocks: [], startedAt: Date.now() } as never,
      })
      const done = appendRoomItem(lib, { id: 'a-done', kind: 'agent', authorId: 'main-assistant', authorName: '主助理', text: '已完成', status: 'done' })
      engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
      const items = listRoomItems(lib)
      const r = items.find(i => i.id === running.id)!
      expect(r.status).toBe('error')
      expect(r.text).toContain('中断')
      expect(items.find(i => i.id === done.id)?.status).toBe('done')
    } finally {
      if (engine) await engine.close().catch(() => {})
      fs.rmSync(lib, { recursive: true, force: true })
    }
  })
})

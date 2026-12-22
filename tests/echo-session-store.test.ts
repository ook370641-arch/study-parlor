import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ensureMainSession, listSessionMetas, createSession, getSession, renameSession, deleteSession, saveSession } from '@electron/lib/echo/session-store'
import { ensureEchoWorkspace } from '@electron/lib/echo/storage'

describe('Echo 会话持久化', () => {
  let lib: string
  beforeEach(() => { lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-sess-')); ensureEchoWorkspace(lib) })
  afterEach(() => { fs.rmSync(lib, { recursive: true, force: true }) })

  it('主会话唯一置顶、普通会话可创建/重命名/删除且拒绝删除主会话', () => {
    const main = ensureMainSession(lib)
    const s = createSession(lib, { recordingId: 'rec1' })
    saveSession(lib, { ...s, history: [{ role: 'user', content: '周四体验会排期到底定了周几啊帮我确认一下' }] })
    renameSession(lib, s.id, '体验会追问')
    const metas = listSessionMetas(lib)
    expect(metas[0].id).toBe(main.id)
    expect(metas).toHaveLength(2)
    expect(getSession(lib, s.id)?.title).toBe('体验会追问')
    expect(() => deleteSession(lib, main.id)).toThrow(/主会话/)
    deleteSession(lib, s.id)
    expect(getSession(lib, s.id)).toBeNull()
    expect(() => getSession(lib, '../../secret')).toThrow()
  })
})
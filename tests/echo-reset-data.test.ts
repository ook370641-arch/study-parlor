import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { clearEchoWorkspaceData } from '../electron/lib/echo/reset-data'
import { ensureMainSession, getSession, listSessionMetas, saveSession } from '../electron/lib/echo/session-store'
import { getEchoDir, readEchoSettings, readJsonSafe, writeJsonAtomic } from '../electron/lib/echo/storage'
import { IngestEngine } from '../electron/lib/echo/ingest'

const tempDirs: string[] = []
function makeLib(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-reset-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const d of tempDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

describe('点亮灯火测试数据清零', () => {
  it('清空会话与录音数据，同时保留配置、Agent 人设记忆、A 社摘要基线和 Codex 登录态', () => {
    const lib = makeLib()
    const echoDir = getEchoDir(lib)
    const touch = (rel: string, content = 'x') => {
      const p = path.join(echoDir, rel)
      fs.mkdirSync(path.dirname(p), { recursive: true })
      fs.writeFileSync(p, content, 'utf8')
    }
    const main = ensureMainSession(lib)
    saveSession(lib, { ...main, history: [{ role: 'user', content: '旧主会话', ts: Date.now() } as never] })
    const other = path.join(echoDir, 'sessions', 'sess-1234.json')
    writeJsonAtomic(other, { id: 'sess-1234', title: '录音会话', isMain: false, createdAt: '1', updatedAt: '1', history: [], turns: [], materialIds: [] })
    writeJsonAtomic(path.join(echoDir, 'team-threads', 'room-main.json'), { id: 'room-main', messages: [1] })
    writeJsonAtomic(path.join(echoDir, 'rooms', 'main-items.json'), [{ id: 'r1', seq: 1, kind: 'user', text: '旧消息' }])
    writeJsonAtomic(path.join(echoDir, 'materials.json'), [{ id: 'm1', title: '录音一', status: 'ready' }])
    writeJsonAtomic(path.join(echoDir, 'todos.json'), [{ id: 'td1', text: '旧待办' }])
    touch('recordings/m1/original.mp3')
    touch('recordings/m1/runs.json', '[]')
    touch('audio/m1.mp3')
    touch('transcripts/m1.json', '{}')
    touch('audio-insights/m1.json', '{}')
    touch('cards/c1.json', '{}')
    touch('drafts/d1.md', '草稿')
    touch('runtime/codex-home/sessions/2026/rollout-1.jsonl', '{}')
    touch('runtime/codex-home/history.jsonl', '{}')
    touch('runtime/codex-home/auth.json', '{"token":"keep"}')
    touch('agents/main-assistant/SOUL.md', '保留人设')
    touch('anthropic-background.json', '{"summary":"keep"}')
    writeJsonAtomic(path.join(echoDir, 'settings.json'), { asrProvider: 'local', teamCodexCommand: '/custom/codex' })

    const summary = clearEchoWorkspaceData(lib)
    expect(summary.ok).toBe(true)
    expect(summary.sessionsCleared).toBe(2)
    expect(summary.materialsCleared).toBe(1)
    expect(listSessionMetas(lib).filter(s => !s.isMain)).toHaveLength(0)
    expect(getSession(lib, 'sess-1234')).toBeNull()
    expect(getSession(lib, 'echo-main')?.history).toEqual([])
    saveSession(lib, { id: 'sess-1234', title: '迟到回写', isMain: false, createdAt: '1', updatedAt: '2', history: [], turns: [], materialIds: [] })
    expect(getSession(lib, 'sess-1234')).toBeNull()
    expect(readJsonSafe(path.join(echoDir, 'team-threads', 'room-main.json'), null)).toBeNull()
    expect(readJsonSafe(path.join(echoDir, 'rooms', 'main-items.json'), null)).toEqual([])
    expect(readJsonSafe(path.join(echoDir, 'materials.json'), null)).toEqual([])
    expect(readJsonSafe(path.join(echoDir, 'todos.json'), null)).toEqual([])
    for (const sub of ['recordings', 'audio', 'transcripts', 'audio-insights', 'cards', 'drafts']) {
      expect(fs.readdirSync(path.join(echoDir, sub))).toEqual([])
    }
    expect(fs.existsSync(path.join(echoDir, 'runtime/codex-home/sessions'))).toBe(false)
    expect(fs.readFileSync(path.join(echoDir, 'runtime/codex-home/auth.json'), 'utf8')).toBe('{"token":"keep"}')
    expect(fs.readFileSync(path.join(echoDir, 'agents/main-assistant/SOUL.md'), 'utf8')).toBe('保留人设')
    expect(fs.readFileSync(path.join(echoDir, 'anthropic-background.json'), 'utf8')).toContain('keep')
    expect(readEchoSettings(lib).teamCodexCommand).toBe('/custom/codex')
  })

  it('IngestEngine.cancelAll 清空素材索引并允许等待空闲', async () => {
    const lib = makeLib()
    writeJsonAtomic(path.join(getEchoDir(lib), 'materials.json'), [{ id: 'm1', title: '处理中', status: 'transcribing' }])
    const engine = new IngestEngine({
      libraryPath: lib,
      convert: async (_s, d) => d,
      transcribe: async () => ({ text: '', segments: [] }) as never,
      summarize: async () => ({ title: 't', summary: 's', tags: [] }),
    } as never)
    engine.cancelAll()
    await engine.waitForIdle()
    expect(readJsonSafe(path.join(getEchoDir(lib), 'materials.json'), null)).toEqual([])
  })
})

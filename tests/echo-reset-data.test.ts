import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import crypto from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { clearEchoWorkspaceData } from '../electron/lib/echo/reset-data'
import { ensureMainSession, getSession, listSessionMetas, saveSession } from '../electron/lib/echo/session-store'
import { getEchoDir, readEchoSettings, readJsonSafe, writeJsonAtomic } from '../electron/lib/echo/storage'
import { IngestEngine } from '../electron/lib/echo/ingest'
import { listAgents, upsertAgent } from '../electron/lib/echo/team/agent-store'
import { getAgentPaths, MAIN_AGENT_ID } from '../electron/lib/echo/team/paths'

const tempDirs: string[] = []
function makeTempDir(prefix = 'echo-reset-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}
function makeLib(): string { return makeTempDir() }

afterEach(() => {
  delete process.env.ECHO_CODEX_HOME
  for (const d of tempDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

describe('点亮灯火测试数据清零（回到首次进入）', () => {
  it('清空会话、录音、全部子 Agent 与主助理记忆并保留配置/技能/简报基线/Codex 登录态与封面资料', () => {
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
    writeJsonAtomic(path.join(echoDir, 'owner-facts.json'), [{ id: 'of1', topicKey: 'identity.role', fact: '旧事实', status: 'confirmed' }])
    touch('recordings/m1/original.mp3')
    touch('recordings/m1/runs.json', '[]')
    touch('audio/m1.mp3')
    touch('transcripts/m1.json', '{}')
    touch('audio-insights/m1.json', '{}')
    touch('cards/c1.json', '{}')
    touch('drafts/d1.md', '草稿')
    touch('runtime/codex-home/sessions/2026/rollout-1.jsonl', '{}')
    touch('runtime/codex-home/archived_sessions/old.jsonl', '{}')
    touch('runtime/codex-home/history.jsonl', '{}')
    touch('runtime/codex-home/auth.json', '{"token":"keep"}')
    touch('runtime/codex-home/config.toml', 'model = "keep"')

    // 主助理改过记忆，另有预置/自建子 Agent
    upsertAgent(lib, { id: MAIN_AGENT_ID, name: '主助理', soul: '旧主助理人设' } as never)
    touch('agents/main-assistant/MEMORY.md', '# 主助理记忆\n- 旧秘密\n')
    touch('agents/main-assistant/artifacts/report.md', '旧产物')
    const child = upsertAgent(lib, { name: '小书童', specialty: '整理书摘', skillNames: ['parlor-books'] })
    touch(`agents/${child.id}/MEMORY.md`, '# 子助理记忆\n- 旧记忆\n')
    touch(`agents/${child.id}/workspace/draft.txt`, '草稿')

    touch('anthropic-background.json', '{"summary":"keep"}')
    touch('briefing-sync.json', '{"lastFullPollSuccessAt":"2026-12-28"}')
    touch('skills/my-skill/SKILL.md', 'skill keep')
    touch('prompts/base.md', 'prompt keep')
    touch('index/vec.json', '{}')
    touch('model-catalog-cache.json', '[]')
    writeJsonAtomic(path.join(echoDir, 'settings.json'), { asrProvider: 'local', teamCodexCommand: '/custom/codex' })
    fs.writeFileSync(path.join(lib, '.profile.json'), '{"name":"封面主人"}', 'utf8')

    // legacy codex-home 回填补源隔离测试
    const legacyParent = makeTempDir('echo-legacy-home-')
    const legacyHome = path.join(legacyParent, 'echo-codex-home')
    fs.mkdirSync(path.join(legacyHome, 'sessions'), { recursive: true })
    fs.mkdirSync(path.join(legacyHome, 'archived_sessions'), { recursive: true })
    fs.writeFileSync(path.join(legacyHome, 'sessions', 'old.jsonl'), '{}')
    fs.writeFileSync(path.join(legacyHome, 'archived_sessions', 'old.jsonl'), '{}')
    fs.writeFileSync(path.join(legacyHome, 'history.jsonl'), '{}')
    fs.writeFileSync(path.join(legacyHome, 'auth.json'), '{"legacy":"auth"}')
    fs.writeFileSync(path.join(legacyHome, 'config.toml'), 'model = "legacy"')

    const summary = clearEchoWorkspaceData(lib, { legacyHomeOverride: legacyHome })
    expect(summary.ok).toBe(true)
    expect(summary.sessionsCleared).toBe(2)
    expect(summary.materialsCleared).toBe(1)
    expect(listSessionMetas(lib).filter(s => !s.isMain)).toHaveLength(0)
    expect(getSession(lib, 'sess-1234')).toBeNull()
    expect(getSession(lib, 'echo-main')?.history).toEqual([])
    expect(readJsonSafe(path.join(echoDir, 'team-threads', 'room-main.json'), null)).toBeNull()
    expect(readJsonSafe(path.join(echoDir, 'rooms', 'main-items.json'), null)).toEqual([])
    expect(readJsonSafe(path.join(echoDir, 'materials.json'), null)).toEqual([])
    expect(readJsonSafe(path.join(echoDir, 'todos.json'), null)).toEqual([])
    expect(readJsonSafe(path.join(echoDir, 'owner-facts.json'), null)).toEqual([])
    for (const sub of ['recordings', 'audio', 'transcripts', 'audio-insights', 'cards', 'drafts']) {
      expect(fs.readdirSync(path.join(echoDir, sub))).toEqual([])
    }

    // Codex 会话记录清理但保留 auth/config
    expect(fs.existsSync(path.join(echoDir, 'runtime/codex-home/sessions'))).toBe(false)
    expect(fs.existsSync(path.join(echoDir, 'runtime/codex-home/archived_sessions'))).toBe(false)
    expect(fs.existsSync(path.join(echoDir, 'runtime/codex-home/history.jsonl'))).toBe(false)
    expect(fs.readFileSync(path.join(echoDir, 'runtime/codex-home/auth.json'), 'utf8')).toBe('{"token":"keep"}')
    expect(fs.readFileSync(path.join(echoDir, 'runtime/codex-home/config.toml'), 'utf8')).toBe('model = "keep"')

    // legacy 同样清理 sessions，不碰 auth/config
    expect(fs.existsSync(path.join(legacyHome, 'sessions'))).toBe(false)
    expect(fs.existsSync(path.join(legacyHome, 'archived_sessions'))).toBe(false)
    expect(fs.existsSync(path.join(legacyHome, 'history.jsonl'))).toBe(false)
    expect(fs.readFileSync(path.join(legacyHome, 'auth.json'), 'utf8')).toBe('{"legacy":"auth"}')
    expect(fs.readFileSync(path.join(legacyHome, 'config.toml'), 'utf8')).toBe('model = "legacy"')

    // agents 整棵清空后 listAgents 只重建纯默认主助理
    const agents = listAgents(lib)
    expect(agents).toHaveLength(1)
    expect(agents[0].id).toBe(MAIN_AGENT_ID)
    expect(agents[0].isMain).toBe(true)
    expect(agents[0].soul).not.toContain('旧主助理人设')
    expect(fs.existsSync(path.join(echoDir, 'agents', child.id))).toBe(false)
    const mainPaths = getAgentPaths(lib, MAIN_AGENT_ID)
    expect(fs.readFileSync(mainPaths.memoryIndexPath, 'utf8')).not.toContain('旧秘密')
    expect(fs.readdirSync(mainPaths.artifactsDir)).toEqual([])

    // 保留项
    expect(fs.readFileSync(path.join(echoDir, 'anthropic-background.json'), 'utf8')).toContain('keep')
    expect(fs.readFileSync(path.join(echoDir, 'briefing-sync.json'), 'utf8')).toContain('lastFullPollSuccessAt')
    expect(fs.existsSync(path.join(echoDir, 'skills/my-skill/SKILL.md'))).toBe(true)
    expect(fs.existsSync(path.join(echoDir, 'prompts/base.md'))).toBe(true)
    expect(fs.existsSync(path.join(echoDir, 'index/vec.json'))).toBe(true)
    expect(fs.existsSync(path.join(echoDir, 'model-catalog-cache.json'))).toBe(true)
    expect(fs.readFileSync(path.join(lib, '.profile.json'), 'utf8')).toBe('{"name":"封面主人"}')
    expect(readEchoSettings(lib).teamCodexCommand).toBe('/custom/codex')
  })

  it('使用同源 getEchoCodexHome 解析 ECHO_CODEX_HOME，清理其会话且保留 auth.json', () => {
    const lib = makeLib()
    const customHome = path.join(makeTempDir('echo-custom-home-'), 'custom-codex-home')
    fs.mkdirSync(path.join(customHome, 'sessions'), { recursive: true })
    fs.writeFileSync(path.join(customHome, 'sessions', 's.jsonl'), '{}')
    fs.writeFileSync(path.join(customHome, 'history.jsonl'), '{}')
    fs.writeFileSync(path.join(customHome, 'auth.json'), '{"keep":1}')
    process.env.ECHO_CODEX_HOME = customHome

    const legacyHome = path.join(makeTempDir('echo-legacy-empty-'), 'echo-codex-home')
    clearEchoWorkspaceData(lib, { legacyHomeOverride: legacyHome })
    expect(fs.existsSync(path.join(customHome, 'sessions'))).toBe(false)
    expect(fs.existsSync(path.join(customHome, 'history.jsonl'))).toBe(false)
    expect(fs.readFileSync(path.join(customHome, 'auth.json'), 'utf8')).toBe('{"keep":1}')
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

  it('IngestEngine.cancelAll({ keepMaterials: true }) 中止任务但保留 materials.json', () => {
    const lib = makeLib()
    writeJsonAtomic(path.join(getEchoDir(lib), 'materials.json'), [{ id: 'm1', title: '保留', status: 'ready' }])
    const engine = new IngestEngine({
      libraryPath: lib,
      convert: async (_s, d) => d,
      transcribe: async () => ({ text: '', segments: [] }) as never,
      summarize: async () => ({ title: 't', summary: 's', tags: [] }),
    } as never)
    engine.cancelAll({ keepMaterials: true })
    expect((readJsonSafe(path.join(getEchoDir(lib), 'materials.json'), []) as unknown[]).length).toBe(1)
  })
})

describe('analysis-only 重置（清空解析产物、保留录音转写与成员）', () => {
  it('只清事件卡/待办/事实/对话/Codex 会话与素材事件标记，录音转写哈希、听感、agents、notepad 原封不动', () => {
    const lib = makeLib()
    const echoDir = getEchoDir(lib)
    const touch = (rel: string, content = 'x', base = echoDir) => {
      const p = path.join(base, rel)
      fs.mkdirSync(path.dirname(p), { recursive: true })
      fs.writeFileSync(p, content, 'utf8')
      return p
    }
    const main = ensureMainSession(lib)
    saveSession(lib, { ...main, history: [{ role: 'user', content: '旧对话', ts: Date.now() } as never] })
    writeJsonAtomic(path.join(echoDir, 'sessions', 'sess-1234.json'), { id: 'sess-1234', title: '录音会话', isMain: false, createdAt: '1', updatedAt: '1', history: [], turns: [], materialIds: [] })
    touch('team-threads/room-main.json', '{"id":"room-main"}')
    touch('rooms/main-items.json', '[{"id":"r1","kind":"event"}]')
    touch('todos.json', '[{"id":"t1","text":"旧待办"}]')
    touch('owner-facts.json', '[{"id":"f1","status":"pending","fact":"旧候选"}]')
    touch('cards/c1.json', '{"id":"c1"}')
    touch('cards/c1.md', '# c1')
    touch('drafts/c1-draft.md', '草稿')

    const transcriptObj = { recordingId: 'm-ready', title: '2026年12月23日 12点08分', segments: [{ index: 1, startSec: 0, endSec: 5, text: '第一句原话。' }] }
    touch('recordings/m-ready/original.m4a', 'ORIGINAL-AUDIO-BYTES-\0\xff')
    touch('recordings/m-ready/transcript.json', JSON.stringify(transcriptObj))
    touch('recordings/m-ready/transcript.md', '原话 markdown')
    touch('recordings/m-ready/asr-raw.json', '{"raw":"dashscope-json"}')
    touch('recordings/m-ready/runs.json', '[{"id":"run1","status":"ready"}]')
    touch('audio/m-ready.mp3', 'legacy-audio')
    touch('transcripts/m-ready.json', JSON.stringify(transcriptObj))
    touch('audio-insights/m-ready.json', '{"mood":"calm"}')
    touch('recordings/m-no-transcript/original.mp3', 'NO-TRANSCRIPT-AUDIO')

    const origMatReady = {
      id: 'm-ready', title: '2026年12月23日 12点08分', fileName: '2026年12月23日 12点08分.m4a', format: 'm4a', sizeBytes: 20,
      durationSec: 5, sourceType: 'pick', status: 'ready', provider: 'dashscope-filetrans', model: 'm', summary: '旧概览', tags: ['旧标签'],
      cardIds: ['c1'], agentEventAt: '2026-12-31T00:00:00.000Z', agentEventStatus: 'done', agentEventError: '旧错', summaryError: '旧概要错',
      audioInsightsStatus: 'ready', createdAt: '2026-12-23T04:08:00.000Z',
    }
    const origMatFailed = { id: 'm-no-transcript', title: '未转出', fileName: 'b.mp3', format: 'mp3', sizeBytes: 20, durationSec: 0, sourceType: 'pick', status: 'failed', provider: 'asr', model: '', tags: [], cardIds: [], createdAt: '2026-12-30T00:00:00.000Z', errorMessage: 'ASR 失败' }
    writeJsonAtomic(path.join(echoDir, 'materials.json'), [origMatReady, origMatFailed])

    touch('runtime/codex-home/sessions/2026/rollout.jsonl', '{}')
    touch('runtime/codex-home/archived_sessions/old.jsonl', '{}')
    touch('runtime/codex-home/history.jsonl', '{}')
    touch('runtime/codex-home/auth.json', '{"token":"keep"}')
    touch('runtime/codex-home/config.toml', 'model = "keep"')

    upsertAgent(lib, { id: MAIN_AGENT_ID, name: '主助理', soul: '自定义主助理人设' } as never)
    touch('agents/main-assistant/MEMORY.md', '# 主助理记忆\n- 记住的事实\n')
    const child = upsertAgent(lib, { name: '小书童', specialty: '整理书摘', skillNames: ['parlor-books'] })
    touch(`agents/${child.id}/MEMORY.md`, '# 子成员私有记忆\n')
    touch('skills/my-skill/SKILL.md', 'skill keep')
    touch('index/skill-stats.json', '{"ingest-recording":3}')
    writeJsonAtomic(path.join(echoDir, 'settings.json'), { asrProvider: 'dashscope' })
    touch('notepad.json', '{"notepadItems":[{"id":"n1"}]}', lib)
    touch('notepad-images/pic.png', 'PNG-BYTES', lib)

    const hashFiles = [
      'recordings/m-ready/original.m4a', 'recordings/m-ready/transcript.json', 'recordings/m-ready/transcript.md',
      'recordings/m-ready/asr-raw.json', 'recordings/m-ready/runs.json', 'recordings/m-no-transcript/original.mp3',
      'audio-insights/m-ready.json', 'audio/m-ready.mp3', 'transcripts/m-ready.json',
      'agents/main-assistant/MEMORY.md', `agents/${child.id}/MEMORY.md`, 'index/skill-stats.json',
    ]
    const hashesBefore = new Map(hashFiles.map(rel => [rel, crypto.createHash('sha256').update(fs.readFileSync(path.join(echoDir, rel))).digest('hex')]))

    const legacyHome = path.join(makeTempDir('echo-analysis-legacy-'), 'echo-codex-home')
    fs.mkdirSync(path.join(legacyHome, 'sessions'), { recursive: true })
    fs.writeFileSync(path.join(legacyHome, 'sessions', 'old.jsonl'), '{}')
    fs.writeFileSync(path.join(legacyHome, 'auth.json'), '{"legacy":"auth"}')

    const summary = clearEchoWorkspaceData(lib, { mode: 'analysis-only', legacyHomeOverride: legacyHome })
    expect(summary).toMatchObject({ ok: true, mode: 'analysis-only', materialsCleared: 0, materialsKept: 2 })

    expect(fs.readdirSync(path.join(echoDir, 'cards'))).toEqual([])
    expect(fs.readdirSync(path.join(echoDir, 'drafts'))).toEqual([])
    expect(fs.readdirSync(path.join(echoDir, 'team-threads'))).toEqual([])
    expect(readJsonSafe(path.join(echoDir, 'rooms', 'main-items.json'), null)).toEqual([])
    expect(readJsonSafe(path.join(echoDir, 'todos.json'), null)).toEqual([])
    expect(readJsonSafe(path.join(echoDir, 'owner-facts.json'), null)).toEqual([])
    expect(listSessionMetas(lib).filter(s => !s.isMain)).toHaveLength(0)
    expect(getSession(lib, 'echo-main')?.history).toEqual([])

    expect(fs.existsSync(path.join(echoDir, 'runtime/codex-home/sessions'))).toBe(false)
    expect(fs.existsSync(path.join(echoDir, 'runtime/codex-home/archived_sessions'))).toBe(false)
    expect(fs.existsSync(path.join(echoDir, 'runtime/codex-home/history.jsonl'))).toBe(false)
    expect(fs.readFileSync(path.join(echoDir, 'runtime/codex-home/auth.json'), 'utf8')).toBe('{"token":"keep"}')
    expect(fs.readFileSync(path.join(echoDir, 'runtime/codex-home/config.toml'), 'utf8')).toBe('model = "keep"')
    expect(fs.existsSync(path.join(legacyHome, 'sessions'))).toBe(false)
    expect(fs.readFileSync(path.join(legacyHome, 'auth.json'), 'utf8')).toBe('{"legacy":"auth"}')

    const mats = readJsonSafe<typeof origMatReady[]>(path.join(echoDir, 'materials.json'), [])
    expect(mats).toHaveLength(2)
    const ready = mats.find(m => m.id === 'm-ready')!
    expect(ready.status).toBe('ready')
    expect(ready.title).toBe('2026年12月23日 12点08分')
    expect(ready.cardIds).toEqual([])
    expect(ready.agentEventAt).toBeUndefined()
    expect(ready.agentEventStatus).toBeUndefined()
    expect(ready.agentEventError).toBeUndefined()
    expect(ready.summaryError).toBeUndefined()
    expect(ready.summary).toBe('')
    expect(ready.tags).toEqual([])
    expect(ready.audioInsightsStatus).toBe('ready')
    const noTr = mats.find(m => m.id === 'm-no-transcript')!
    expect(noTr).toEqual(origMatFailed)

    for (const [rel, h] of hashesBefore) {
      expect(crypto.createHash('sha256').update(fs.readFileSync(path.join(echoDir, rel))).digest('hex'), rel).toBe(h)
    }
    expect(fs.readFileSync(path.join(lib, 'notepad.json'), 'utf8')).toContain('n1')
    expect(fs.readFileSync(path.join(lib, 'notepad-images/pic.png'), 'utf8')).toBe('PNG-BYTES')
    expect(fs.existsSync(path.join(echoDir, 'skills/my-skill/SKILL.md'))).toBe(true)
    expect(readEchoSettings(lib).asrProvider).toBe('dashscope')
  })
})

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

import {
  getEchoDir,
  assertInsideEchoDir,
  writeJsonAtomic,
  readEchoSettings,
} from '../electron/lib/echo/storage'
import { loadProfile, saveProfile, profilePathFor, DEFAULT_PROFILE } from '../electron/lib/library-data'
import { getEchoCodexHome } from '../electron/lib/echo/team/codex-home'
import { getRuntimeBaseDir } from '../electron/lib/echo/team/skills-mounter'
import { listPeople } from '../electron/lib/echo/people-store'
import { renamePersonInLibrary } from '../electron/lib/echo/person-rename'
import { scanRecordingDirectory, validateScanDirectory } from '../electron/lib/echo/scan-directory'
import { listAgents, getAgent, getAgentMemoryBundle } from '../electron/lib/echo/team/agent-store'
import { getAgentPaths } from '../electron/lib/echo/team/paths'
import { buildAgentDeveloperInstructions, buildOwnerFactsTurnContext } from '../electron/lib/echo/team/team-instructions'
import { buildPeopleTurnContext } from '../electron/lib/echo/people-store'
import { listOwnerFacts } from '../electron/lib/echo/owner-facts'
import {
  startEchoDemo,
  stopEchoDemo,
  getActiveDemoSession,
  isEchoDemoActive,
  isEchoDemoClosing,
  deleteDemoSandboxDir,
  cleanupStaleDemoSandboxes,
} from '../electron/lib/echo/demo-sandbox'

let workRoot = ''
let tmpRoot = ''
let realLib = ''
let realEchoDir = ''
let realProfileHash = ''

const sha256 = (p: string) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')
const rmQuiet = (p: string) => { try { fs.rmSync(p, { recursive: true, force: true }) } catch { /* ignore */ } }

function writeReal(file: string, content: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content, 'utf8')
}

beforeEach(() => {
  workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-demo-test-'))
  tmpRoot = path.join(workRoot, 'tmp')
  fs.mkdirSync(tmpRoot, { recursive: true })
  realLib = path.join(workRoot, 'real-library')
  realEchoDir = path.join(realLib, '点亮灯火')

  writeReal(path.join(realLib, '.profile.json'), JSON.stringify({ name: '真实老板', profile_text: '真实卷宗', preferred_topics: ['产品'] }))
  writeReal(path.join(realLib, '.profile.json.bak'), JSON.stringify({ name: '旧真实老板', profile_text: '', preferred_topics: [] }))
  writeReal(path.join(realEchoDir, 'settings.json'), JSON.stringify({
    followGlobalModel: false,
    llmConfigId: 'cfg-demo',
    model: 'kimi-k3.2-demo',
    reasoningEffort: 'medium',
    asrProvider: 'dashscope',
    asrModel: 'qwen-audio-3.1-asr-flash-filetrans',
    asrBaseUrl: 'https://dashscope.example.com/api/v1',
    teamCodexCommand: '/custom/codex',
    recordingScanDir: 'C:/Users/real/Scans',
    recordingScanAutoEnabled: true,
    briefingDailySyncEnabled: true,
    briefingDailySyncCatchUp: true,
    briefingDailyTriggerEnabled: true,
    recordingEventTriggerEnabled: true,
  }))
  writeReal(path.join(realEchoDir, 'owner-facts.json'), JSON.stringify([{ id: 'f1', fact: '老板真实事实', status: 'confirmed' }]))
  writeReal(path.join(realEchoDir, 'people.json'), JSON.stringify([{ name: '真实熟人' }]))
  writeReal(path.join(realEchoDir, 'rooms', 'main-items.json'), JSON.stringify([{ id: 'm1', text: '真实消息' }]))
  writeReal(path.join(realEchoDir, 'cards', 'c1.json'), JSON.stringify({ id: 'c1', title: '真实卡' }))
  writeReal(path.join(realEchoDir, 'todos.json'), JSON.stringify([{ id: 't1', text: '真实待办' }]))
  writeReal(path.join(realEchoDir, 'runtime', 'codex-home', 'auth.json'), JSON.stringify({ token: 'fake-auth-token' }))
  writeReal(path.join(realEchoDir, 'runtime', 'codex-home', 'config.toml'), '[model]\nmodel = "gpt-test"\n[windows]\nsandbox = "elevated"\n')
  writeReal(path.join(realEchoDir, 'runtime', 'codex-home', 'installation_id'), 'inst-123')
  writeReal(path.join(realEchoDir, 'runtime', 'codex-home', 'sessions', 'rollout.jsonl'), '{"real":"session"}')
  writeReal(path.join(realEchoDir, 'runtime', 'codex-home', 'state_5.sqlite'), 'sqlite-bytes')
  writeReal(path.join(realEchoDir, 'runtime', 'codex-home', 'memories', 'raw.json'), '{"real":"memory"}')
  realProfileHash = sha256(path.join(realLib, '.profile.json'))
})

afterEach(async () => {
  await stopEchoDemo({ tmpDir: tmpRoot })
  rmQuiet(workRoot)
})

describe('Echo demo sandbox 主进程隔离与清空契约', () => {
  it('start 后 getEchoDir / profilePathFor / assertInsideEchoDir / codex-home / runtime 全部指向沙盒，stop 后字节级恢复', async () => {
    const startRes = await startEchoDemo({ realLibraryPath: realLib, tmpDir: tmpRoot })
    expect(startRes.ok).toBe(true)
    const session = getActiveDemoSession()
    expect(session).not.toBeNull()
    expect(isEchoDemoActive()).toBe(true)

    const sandboxLib = session!.sandboxLibRoot
    const sandboxEcho = session!.sandboxEchoDir
    expect(path.dirname(sandboxLib)).toBe(path.resolve(tmpRoot))
    expect(path.basename(sandboxLib)).toMatch(/^studyparlor-echo-demo-[A-Za-z0-9_-]+$/)

    expect(getEchoDir(realLib)).toBe(sandboxEcho)
    expect(getEchoDir('/any/other/library')).toBe(sandboxEcho)
    expect(assertInsideEchoDir(realLib, path.join(sandboxEcho, 'cards', 'a.json'))).toBe(path.resolve(sandboxEcho, 'cards', 'a.json'))
    expect(profilePathFor(realLib)).toBe(path.join(sandboxLib, '.profile.json'))
    expect(profilePathFor('/any/other/library')).toBe(path.join(sandboxLib, '.profile.json'))
    expect(getEchoCodexHome(realLib)).toBe(path.join(sandboxEcho, 'runtime', 'codex-home'))
    expect(getRuntimeBaseDir(realLib)).toBe(path.join(sandboxEcho, 'runtime'))

    // 沙盒 profile 初始为空默认，老板称呼不泄漏
    expect(loadProfile(realLib)).toEqual(DEFAULT_PROFILE)
    expect(fs.existsSync(path.join(sandboxLib, '.profile.json'))).toBe(false)

    // 模拟完整业务落盘
    const filesToWrite: Record<string, unknown> = {
      'onboarding.json': { status: 'done', userConfirmed: true },
      'people.json': [{ name: '演示熟人' }],
      'recordings/r1/transcript.json': { segments: [{ text: '演示逐字稿' }] },
      'cards/x.json': { id: 'x', title: '演示卡' },
      'todos.json': [{ id: 'dt1', text: '演示待办' }],
      'owner-facts.json': [{ id: 'of1', fact: '演示事实' }],
      'rooms/main.json': { id: 'main' },
      'team-threads/t1.json': { id: 't1' },
    }
    for (const [rel, val] of Object.entries(filesToWrite)) {
      writeJsonAtomic(path.join(getEchoDir(realLib), rel), val)
    }
    saveProfile(realLib, { name: '演示访客', profile_text: '演示卷宗', preferred_topics: ['演示'] })
    saveProfile(realLib, { name: '演示访客2', profile_text: '演示卷宗', preferred_topics: ['演示'] })

    for (const rel of Object.keys(filesToWrite)) {
      expect(fs.existsSync(path.join(sandboxEcho, rel))).toBe(true)
    }
    expect(fs.existsSync(path.join(sandboxLib, '.profile.json'))).toBe(true)
    expect(fs.existsSync(path.join(sandboxLib, '.profile.json.bak'))).toBe(true)
    expect(loadProfile(realLib).name).toBe('演示访客2')

    // 老板真实文件哈希不变
    expect(sha256(path.join(realLib, '.profile.json'))).toBe(realProfileHash)

    await stopEchoDemo({ tmpDir: tmpRoot })
    expect(fs.existsSync(sandboxLib)).toBe(false)
    expect(getActiveDemoSession()).toBeNull()
    expect(isEchoDemoActive()).toBe(false)
    expect(getEchoDir(realLib)).toBe(realEchoDir)
    expect(profilePathFor(realLib)).toBe(path.join(realLib, '.profile.json'))
    expect(sha256(path.join(realLib, '.profile.json'))).toBe(realProfileHash)
    expect(fs.existsSync(path.join(realEchoDir, 'onboarding.json'))).toBe(false)
    expect(fs.existsSync(path.join(realEchoDir, 'late.json'))).toBe(false)
    expect(loadProfile(realLib).name).toBe('真实老板')
  })

  it('再次 start 是全新空沙盒，且上一轮沙盒被清理；无 activeDemo 时 stop 幂等不动盘', async () => {
    const r1 = await startEchoDemo({ realLibraryPath: realLib, tmpDir: tmpRoot })
    const first = getActiveDemoSession()!
    expect(r1.ok).toBe(true)
    saveProfile(realLib, { name: '第一轮名字', profile_text: '', preferred_topics: [] })
    writeJsonAtomic(path.join(first.sandboxEchoDir, 'onboarding.json'), { status: 'done' })

    const r2 = await startEchoDemo({ realLibraryPath: realLib, tmpDir: tmpRoot })
    expect(r2.ok).toBe(true)
    const second = getActiveDemoSession()!
    expect(second.sandboxLibRoot).not.toBe(first.sandboxLibRoot)
    expect(fs.existsSync(first.sandboxLibRoot)).toBe(false)
    expect(fs.existsSync(path.join(second.sandboxEchoDir, 'onboarding.json'))).toBe(false)
    expect(fs.existsSync(path.join(second.sandboxLibRoot, '.profile.json'))).toBe(false)
    expect(loadProfile(realLib).name).toBe('')

    // 停掉后再 stop 幂等
    await stopEchoDemo({ tmpDir: tmpRoot })
    const r3 = await stopEchoDemo({ tmpDir: tmpRoot })
    expect(r3).toEqual({ ok: true, stopped: false })
    expect(sha256(path.join(realLib, '.profile.json'))).toBe(realProfileHash)
  })

  it('沙盒 settings.json 关闭无人值守后台开关但保留模型/ASR 配置与手动录音事件链路', async () => {
    await startEchoDemo({ realLibraryPath: realLib, tmpDir: tmpRoot })
    const s = readEchoSettings(realLib)
    const sandboxLib = getActiveDemoSession()!.sandboxLibRoot
    expect(s.recordingScanAutoEnabled).toBe(false)
    expect(s.recordingScanDir).toBe(path.join(sandboxLib, 'scan-inbox'))
    expect(s.recordingScanDir.startsWith(sandboxLib + path.sep)).toBe(true)
    expect(s.recordingScanDir).not.toContain(realLib)
    expect(fs.existsSync(s.recordingScanDir)).toBe(true)
    expect(fs.readdirSync(s.recordingScanDir)).toEqual([])
    expect(s.briefingDailySyncEnabled).toBe(false)
    expect(s.briefingDailySyncCatchUp).toBe(false)
    expect(s.briefingDailyTriggerEnabled).toBe(false)
    // 手动上传录音后生成事件卡/主助理研判的开关必须保留开启
    expect(s.recordingEventTriggerEnabled).toBe(true)
    // 模型与 ASR 连接配置白名单继承
    expect(s.asrProvider).toBe('dashscope')
    expect(s.asrModel).toBe('qwen-audio-3.1-asr-flash-filetrans')
    expect(s.followGlobalModel).toBe(false)
    expect(s.model).toBe('kimi-k3.2-demo')
    expect(s.llmConfigId).toBe('cfg-demo')
    expect(s.teamCodexCommand).toBe('/custom/codex')
  })

  it('Codex home 种子只复制凭证与配置，强制 unelevated，绝不复制 sessions/sqlite/memories，真实目录不动', async () => {
    const realTomlBefore = fs.readFileSync(path.join(realEchoDir, 'runtime', 'codex-home', 'config.toml'), 'utf8')
    await startEchoDemo({ realLibraryPath: realLib, tmpDir: tmpRoot })
    const ch = path.join(getEchoDir(realLib), 'runtime', 'codex-home')
    expect(JSON.parse(fs.readFileSync(path.join(ch, 'auth.json'), 'utf8'))).toEqual({ token: 'fake-auth-token' })
    const toml = fs.readFileSync(path.join(ch, 'config.toml'), 'utf8')
    expect(toml).toContain('sandbox = "unelevated"')
    expect(toml).not.toContain('sandbox = "elevated"')
    expect(fs.existsSync(path.join(ch, 'installation_id'))).toBe(true)
    expect(fs.existsSync(path.join(ch, 'sessions'))).toBe(false)
    expect(fs.existsSync(path.join(ch, 'state_5.sqlite'))).toBe(false)
    expect(fs.existsSync(path.join(ch, 'memories'))).toBe(false)
    expect(fs.readFileSync(path.join(realEchoDir, 'runtime', 'codex-home', 'config.toml'), 'utf8')).toBe(realTomlBefore)
  })

  it('closing 阶段迟到的 demo 写操作只落沙盒/被拦截，绝不写进真实点亮灯火与真实 .profile.json', async () => {
    await startEchoDemo({ realLibraryPath: realLib, tmpDir: tmpRoot })
    const sandboxLib = getActiveDemoSession()!.sandboxLibRoot
    let closingChecked = false
    await stopEchoDemo({
      tmpDir: tmpRoot,
      onClosing: async () => {
        closingChecked = true
        expect(isEchoDemoClosing()).toBe(true)
        // closing 期间路径仍指向沙盒：迟到写入进沙盒而非真实库
        expect(getEchoDir(realLib)).not.toBe(realEchoDir)
        saveProfile(realLib, { name: '迟到老板名', profile_text: '', preferred_topics: [] })
        writeJsonAtomic(path.join(getEchoDir(realLib), 'late.json'), { late: true })
        // 若某个迟到回调直接拼真实路径写文件（绕过 getEchoDir），writeJsonAtomic/saveProfile 硬拒绝
        expect(() => writeJsonAtomic(path.join(realEchoDir, 'direct-late.json'), { bad: 1 })).toThrow()
        expect(() => writeJsonAtomic(path.join(realLib, '.profile.json'), { name: '污染' })).toThrow()
      },
    })
    expect(closingChecked).toBe(true)
    expect(fs.existsSync(sandboxLib)).toBe(false)
    expect(fs.existsSync(path.join(realLib, '.profile.json.bak'))).toBe(true)
    expect(sha256(path.join(realLib, '.profile.json'))).toBe(realProfileHash)
    expect(loadProfile(realLib).name).toBe('真实老板')
    expect(fs.existsSync(path.join(realEchoDir, 'late.json'))).toBe(false)
  })

  it('安全删除硬边界：学习库、tmpdir 本身、home、空串、非法名、非直接子目录一律拒绝且不删任何文件', async () => {
    const fakeKeep = path.join(tmpRoot, 'non-demo-parent-folder')
    const nestedDemo = path.join(fakeKeep, 'studyparlor-echo-demo-child')
    writeReal(path.join(nestedDemo, 'keep.txt'), 'keep')
    writeReal(path.join(tmpRoot, 'studyparlor-other-keep', 'keep.txt'), 'keep')
    writeReal(path.join(tmpRoot, 'studyparlor-echo-demo-bad.name', 'keep.txt'), 'keep')

    const badTargets = [
      realLib,
      realEchoDir,
      tmpRoot,
      os.tmpdir(),
      os.homedir(),
      '',
      fakeKeep,
      nestedDemo,
      path.join(tmpRoot, 'studyparlor-other-keep'),
      path.join(tmpRoot, 'studyparlor-echo-demo-bad.name'),
    ]
    for (const target of badTargets) {
      await expect(deleteDemoSandboxDir(target, tmpRoot)).rejects.toThrow()
    }
    expect(fs.existsSync(path.join(nestedDemo, 'keep.txt'))).toBe(true)
    expect(fs.existsSync(path.join(tmpRoot, 'studyparlor-other-keep', 'keep.txt'))).toBe(true)
    expect(fs.existsSync(path.join(tmpRoot, 'studyparlor-echo-demo-bad.name', 'keep.txt'))).toBe(true)
    expect(sha256(path.join(realLib, '.profile.json'))).toBe(realProfileHash)
  })

  it('janitor 只清严格匹配前缀且非活跃沙盒的直接子目录，跳过无关目录与活跃目录', async () => {
    const old1 = path.join(tmpRoot, 'studyparlor-echo-demo-old1')
    const old2 = path.join(tmpRoot, 'studyparlor-echo-demo-abc_123')
    const keepA = path.join(tmpRoot, 'studyparlor-other-keep')
    const keepB = path.join(tmpRoot, 'studyparlor-echo-demo-with.dot')
    for (const d of [old1, old2, keepA, keepB]) writeReal(path.join(d, 'x.txt'), 'x')

    await startEchoDemo({ realLibraryPath: realLib, tmpDir: tmpRoot })
    const activeSandbox = getActiveDemoSession()!.sandboxLibRoot

    const removed = await cleanupStaleDemoSandboxes({ tmpDir: tmpRoot })
    expect(removed.map(p => path.basename(p)).sort()).toEqual(['studyparlor-echo-demo-abc_123', 'studyparlor-echo-demo-old1'])
    expect(fs.existsSync(old1)).toBe(false)
    expect(fs.existsSync(old2)).toBe(false)
    expect(fs.existsSync(keepA)).toBe(true)
    expect(fs.existsSync(keepB)).toBe(true)
    expect(fs.existsSync(activeSandbox)).toBe(true)
  })

  it('人名库快捷改名真实函数 renamePersonInLibrary 与自动扫描全部落在沙盒内，不碰真实学习库与真实扫描目录', async () => {
    // 真实库也放同名文件与候选音频，用来哈希比对绝不串写
    const realCard = { id: 'card-r1', recordingId: 'm-real', title: 'Harver 真实会议卡', summary: 'Harver 真实摘要', category: 'event', createdAt: '2026-12-31T10:00:00.000Z' }
    writeReal(path.join(realEchoDir, 'cards', 'card-r1.json'), JSON.stringify(realCard))
    const realScanDir = path.join(workRoot, 'boss-scan-source')
    writeReal(path.join(realScanDir, 'meeting.wav'), 'FAKE_REAL_AUDIO_BYTES')
    const oldTime = new Date(Date.now() - 120_000)
    fs.utimesSync(path.join(realScanDir, 'meeting.wav'), oldTime, oldTime)
    const realCardHash = sha256(path.join(realEchoDir, 'cards', 'card-r1.json'))
    const realPeopleHash = sha256(path.join(realEchoDir, 'people.json'))
    const realTodosHash = sha256(path.join(realEchoDir, 'todos.json'))
    const realRoomsHash = sha256(path.join(realEchoDir, 'rooms', 'main-items.json'))
    const audioHashBefore = sha256(path.join(realScanDir, 'meeting.wav'))

    await startEchoDemo({ realLibraryPath: realLib, tmpDir: tmpRoot })
    const s = readEchoSettings(realLib)
    const sandboxLib = getActiveDemoSession()!.sandboxLibRoot
    const sandboxEcho = getEchoDir(realLib)

    // 沙盒内种子一份带 Harver 的卡、todos、room item、thread
    const card = {
      id: 'card-1', recordingId: 'm1', title: 'Harver 的方案讨论', summary: 'Harver 提出方向', category: 'event',
      createdAt: '2026-12-31T10:00:00.000Z',
      topics: [{ title: 'Harver 方案', conclusions: ['Harver 认为要简化'], ownerName: 'Harver', todos: [{ text: 'Harver 出初稿', owner: 'Harver' }] }],
      quoteRefs: [{ quote: 'Harver 原话', startSec: 12 }],
    }
    writeJsonAtomic(path.join(sandboxEcho, 'cards', 'card-1.json'), card)
    writeJsonAtomic(path.join(sandboxEcho, 'todos.json'), [{ id: 'td1', card_id: 'card-1', text: 'Harver 出初稿', owner: 'Harver', done: false }])
    writeJsonAtomic(path.join(sandboxEcho, 'rooms', 'main-items.json'), [
      {
        id: 'agent-1', seq: 2, createdAt: 1, kind: 'agent', authorName: '主助理', text: 'Harver 今天讲了卡片方向', status: 'done',
        resultCardId: 'card-1',
        childTurn: { id: 'turn-1', userMessage: 'u', startedAt: 1, status: 'done', blocks: [{ kind: 'assistant_text', text: 'Harver 今天讲了卡片方向' }] },
      },
    ])
    writeJsonAtomic(path.join(sandboxEcho, 'team-threads', 'room-main-assistant.json'), {
      id: 'room-main-assistant', agentId: 'main-assistant', scope: 'room', title: '群聊',
      createdAt: '2026-12-31T10:00:00.000Z', updatedAt: '2026-12-31T10:00:00.000Z', lastRoomSeqDelivered: 2, history: [],
      turns: [{ id: 'turn-1', userMessage: 'u', startedAt: 1, status: 'done', blocks: [{ kind: 'assistant_text', text: 'Harver 今天讲了卡片方向' }] }],
    })

    // 直接传真实 libraryPath（模拟团队工具上下文仍传原 lib 参数），验证内部收口自动重定向
    const res = renamePersonInLibrary(realLib, { cardId: 'card-1', materialId: 'm1', from: 'Harver', to: '哈珀' })
    expect(res.ok).toBe(true)
    expect(listPeople(realLib).some(p => p.name === '哈珀' && p.aliases?.includes('Harver'))).toBe(true)
    expect(fs.existsSync(path.join(sandboxEcho, 'cards', 'card-1.md'))).toBe(true)
    expect(JSON.parse(fs.readFileSync(path.join(sandboxEcho, 'cards', 'card-1.json'), 'utf8')).summary).toContain('哈珀')
    expect(JSON.parse(fs.readFileSync(path.join(sandboxEcho, 'todos.json'), 'utf8'))[0].text).toBe('哈珀 出初稿')
    expect(JSON.parse(fs.readFileSync(path.join(sandboxEcho, 'rooms', 'main-items.json'), 'utf8'))[0].text).toContain('哈珀')
    expect(JSON.parse(fs.readFileSync(path.join(sandboxEcho, 'team-threads', 'room-main-assistant.json'), 'utf8')).turns[0].blocks[0].text).toContain('哈珀')

    // 自动扫描：沙盒 scanDir 是沙盒内空目录，跑扫描找不到/移走任何真实文件
    expect(s.recordingScanDir).toBe(path.join(sandboxLib, 'scan-inbox'))
    expect(s.recordingScanAutoEnabled).toBe(false)
    const stubEngine = { listMaterials: () => [], enqueuePathsWithReport: () => ({ materialIds: [], failed: [] }) }
    const report = await scanRecordingDirectory(stubEngine as never, { libraryPath: realLib, scanDir: s.recordingScanDir })
    expect(report.ingested).toBe(0)
    expect(report.moved).toBe(0)
    expect(validateScanDirectory(realLib, realScanDir).ok).toBe(true) // 真实扫描目录本身合法但沙盒从不指向它
    expect(fs.existsSync(path.join(realScanDir, 'meeting.wav'))).toBe(true)
    expect(sha256(path.join(realScanDir, 'meeting.wav'))).toBe(audioHashBefore)

    // 真实库所有对应文件哈希不变、没有新增 card-1 / thread
    expect(sha256(path.join(realEchoDir, 'cards', 'card-r1.json'))).toBe(realCardHash)
    expect(sha256(path.join(realEchoDir, 'people.json'))).toBe(realPeopleHash)
    expect(sha256(path.join(realEchoDir, 'todos.json'))).toBe(realTodosHash)
    expect(sha256(path.join(realEchoDir, 'rooms', 'main-items.json'))).toBe(realRoomsHash)
    expect(fs.existsSync(path.join(realEchoDir, 'cards', 'card-1.json'))).toBe(false)
    expect(fs.existsSync(path.join(realEchoDir, 'cards', 'card-1.md'))).toBe(false)
    expect(fs.existsSync(path.join(realEchoDir, 'team-threads', 'room-main-assistant.json'))).toBe(false)
  })

  it('完全的新助理硬口径：预置全套老板非默认痕迹后，初始化助理/记忆/prompt/profile/词表/事实均零泄漏且真实库 100% 不变', async () => {
    const MARKERS = [
      '旧人设标记XYZ', '旧记忆标记ABC', '旧助理名老王', '旧称呼老板甲', '旧卷宗背景标记QWE',
      '旧偏好话题', '旧熟人丙', '旧事实标记', '旧自定义基础提示标记PROMPT', 'thread-boss-external-OLD',
    ]
    const mainDir = path.join(realEchoDir, 'agents', 'main-assistant')
    writeReal(path.join(mainDir, 'agent.json'), JSON.stringify({
      id: 'main-assistant', name: '旧助理名老王', avatarId: 'nailong', avatarPath: `${realLib}/custom-avatar.png`,
      specialty: '老板定制领域', isMain: true, harness: 'codex', model: null, reasoningEffort: null,
      soul: '旧人设标记XYZ', skillNames: [], permissionPreset: 'workspace', includeGlobalProfile: true, createdAt: '1', updatedAt: '1',
    }))
    writeReal(path.join(mainDir, 'SOUL.md'), '旧人设标记XYZ 专属人格描述')
    writeReal(path.join(mainDir, 'MEMORY.md'), '# 记忆\n旧记忆标记ABC')
    writeReal(path.join(mainDir, 'memory', 'note1.md'), '旧记忆标记ABC 详细笔记')
    writeReal(path.join(mainDir, 'workspace', '旧产物.txt'), '老板旧工作区文件')
    writeReal(path.join(mainDir, 'artifacts', 'old-artifact.md'), '旧产物文档')
    writeReal(path.join(realLib, '.profile.json'), JSON.stringify({ name: '旧称呼老板甲', profile_text: '旧卷宗背景标记QWE', preferred_topics: ['旧偏好话题'] }))
    writeReal(path.join(realEchoDir, 'people.json'), JSON.stringify({ version: 1, people: [{ name: '旧熟人丙', updatedAt: '2026-01-01' }], speakerMap: {} }))
    writeReal(path.join(realEchoDir, 'owner-facts.json'), JSON.stringify([{ id: 'f-old', topicKey: 'name', fact: '旧事实标记', status: 'confirmed', createdAt: '2026-01-01', updatedAt: '2026-01-01' }]))
    writeReal(path.join(realEchoDir, 'rooms', 'main-items.json'), JSON.stringify([{ id: 'old-msg', text: '旧群消息' }]))
    writeReal(path.join(realEchoDir, 'team-threads', 'room-main-assistant.json'), JSON.stringify({ id: 'room-main-assistant', externalThreadId: 'thread-boss-external-OLD', turns: [] }))
    writeReal(path.join(realEchoDir, 'sessions', 'old.json'), JSON.stringify({ id: 'old' }))
    writeReal(path.join(realEchoDir, 'onboarding.json'), JSON.stringify({ status: 'done', userConfirmed: true }))
    writeReal(path.join(realEchoDir, 'materials.json'), JSON.stringify([{ id: 'old-mat' }]))
    writeReal(path.join(realEchoDir, 'prompts', 'base.md'), '旧自定义基础提示标记PROMPT')
    writeReal(path.join(realEchoDir, 'runtime', 'codex-home', 'memories_1.sqlite'), 'codex-memory-db')
    writeReal(path.join(realEchoDir, 'runtime', 'codex-home', 'state_3.sqlite'), 'codex-state-db')
    writeReal(path.join(realEchoDir, 'runtime', 'codex-home', 'thread_history_1.sqlite'), 'codex-thread-db')
    writeReal(path.join(realEchoDir, 'runtime', 'codex-home', 'logs_1.sqlite'), 'codex-log-db')
    writeReal(path.join(realEchoDir, 'runtime', 'codex-home', 'lockfile.lock'), 'lock')
    // settings 加非默认停用列表
    const realSettingsPath = path.join(realEchoDir, 'settings.json')
    const realSettings = JSON.parse(fs.readFileSync(realSettingsPath, 'utf8'))
    fs.writeFileSync(realSettingsPath, JSON.stringify({ ...realSettings, disabledTools: ['save_event_card'], disabledDomains: ['writing'], disabledSkills: ['ingest-recording'] }), 'utf8')

    // 记录真实库全树相对路径 → sha256 清单
    const snapshotTree = (root: string): Map<string, string> => {
      const out = new Map<string, string>()
      const walk = (dir: string) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = path.join(dir, e.name)
          if (e.isDirectory()) walk(p)
          else if (e.isFile()) out.set(path.relative(root, p), sha256(p))
        }
      }
      walk(root)
      return out
    }
    const beforeTree = snapshotTree(realLib)

    await startEchoDemo({ realLibraryPath: realLib, tmpDir: tmpRoot })
    const sandboxLib = getActiveDemoSession()!.sandboxLibRoot
    const sandboxEcho = getEchoDir(realLib)

    // 1-3. 触发真实团队初始化并读取主助理 agent.json / SOUL.md / MEMORY.md / memory / workspace / artifacts
    const agents = listAgents(realLib)
    expect(agents).toHaveLength(1)
    const main = getAgent(realLib, 'main-assistant')!
    const p = getAgentPaths(realLib, 'main-assistant')
    expect(main.name).toBe('主助理')
    expect(main.avatarId).toBe('dengdeng')
    expect((main as { avatarPath?: string }).avatarPath).toBeUndefined()
    expect(main.name).not.toBe('旧助理名老王')
    const soulText = fs.readFileSync(p.soulPath, 'utf8')
    const memoryBundle = getAgentMemoryBundle(realLib, 'main-assistant')
    expect(fs.readFileSync(p.memoryIndexPath, 'utf8').trim()).toBe('# 主助理 的长期记忆')
    expect(fs.readdirSync(p.memoryDir)).toEqual([])
    expect(fs.readdirSync(p.workspaceDir)).toEqual([])
    expect(fs.readdirSync(p.artifactsDir)).toEqual([])
    expect(memoryBundle).not.toContain('旧记忆标记ABC')

    // 4. codex-home / runtime 都是真实目录（非 junction/symlink），无任何 sqlite 记忆库/sessions/lock 与旧 externalThreadId
    expect(fs.lstatSync(path.join(sandboxEcho, 'runtime')).isSymbolicLink()).toBe(false)
    expect(fs.lstatSync(path.join(sandboxEcho, 'runtime', 'codex-home')).isSymbolicLink()).toBe(false)
    const ch = path.join(sandboxEcho, 'runtime', 'codex-home')
    for (const entry of fs.readdirSync(ch)) {
      expect(fs.lstatSync(path.join(ch, entry)).isSymbolicLink()).toBe(false)
    }
    for (const forbidden of ['memories_1.sqlite', 'state_3.sqlite', 'thread_history_1.sqlite', 'logs_1.sqlite', 'sessions', 'memories', 'lockfile.lock']) {
      expect(fs.existsSync(path.join(ch, forbidden))).toBe(false)
    }
    const threadsDir = path.join(sandboxEcho, 'team-threads')
    expect(!fs.existsSync(threadsDir) || fs.readdirSync(threadsDir).length === 0).toBe(true)

    // 6-8. profile / people / owner-facts / 对话卡片待办引导初始全空
    expect(fs.existsSync(path.join(sandboxLib, '.profile.json'))).toBe(false)
    expect(loadProfile(realLib)).toEqual({ name: '', profile_text: '', preferred_topics: [] })
    expect(listPeople(realLib)).toEqual([])
    expect(listOwnerFacts(realLib)).toEqual([])
    expect(fs.existsSync(path.join(sandboxEcho, 'onboarding.json'))).toBe(false)
    expect(!fs.existsSync(path.join(sandboxEcho, 'cards')) || fs.readdirSync(path.join(sandboxEcho, 'cards')).length === 0).toBe(true)
    expect(!fs.existsSync(path.join(sandboxEcho, 'rooms')) || fs.readdirSync(path.join(sandboxEcho, 'rooms')).length === 0).toBe(true)
    expect(!fs.existsSync(path.join(sandboxEcho, 'sessions')) || fs.readdirSync(path.join(sandboxEcho, 'sessions')).length === 0).toBe(true)
    expect(!fs.existsSync(path.join(sandboxEcho, 'todos.json')) || JSON.parse(fs.readFileSync(path.join(sandboxEcho, 'todos.json'), 'utf8')).length === 0).toBe(true)
    expect(!fs.existsSync(path.join(sandboxEcho, 'materials.json')) || JSON.parse(fs.readFileSync(path.join(sandboxEcho, 'materials.json'), 'utf8')).length === 0).toBe(true)

    // settings 不继承老板个性化停用列表，使用代码默认空数组
    const s = readEchoSettings(realLib)
    expect(s.disabledTools).toEqual([])
    expect(s.disabledDomains).toEqual([])
    expect(s.disabledSkills).toEqual([])

    // 拼真实 developer instructions + 熟人上下文 + 长期事实上下文：零标记
    const assembled = [
      buildAgentDeveloperInstructions(realLib, main, { scope: 'room', allAgents: agents }),
      buildPeopleTurnContext(realLib),
      buildOwnerFactsTurnContext(realLib),
      soulText,
      memoryBundle,
    ].join('\n')
    for (const marker of MARKERS) expect(assembled).not.toContain(marker)

    // 兜底全树扫描：沙盒内所有文本/字节内容均不含任何一个标记字符串
    const afterTree = snapshotTree(sandboxLib)
    for (const rel of afterTree.keys()) {
      const content = fs.readFileSync(path.join(sandboxLib, rel), 'utf8')
      for (const marker of MARKERS) expect(content).not.toContain(marker)
    }

    // 退出后真实库全树文件集合与每个文件 sha256 100% 不变
    await stopEchoDemo({ tmpDir: tmpRoot })
    const realAfter = snapshotTree(realLib)
    expect([...realAfter.keys()].sort()).toEqual([...beforeTree.keys()].sort())
    for (const [rel, hash] of beforeTree) expect(realAfter.get(rel)).toBe(hash)
  })

  it('start 中途失败时清理半成品且 activeDemo 保持 null', async () => {
    await expect(startEchoDemo({
      realLibraryPath: realLib,
      tmpDir: tmpRoot,
      onBeforeStart: () => { throw new Error('模拟启动前清理失败') },
    })).rejects.toThrow('模拟启动前清理失败')
    expect(getActiveDemoSession()).toBeNull()
    expect(getEchoDir(realLib)).toBe(realEchoDir)
    const leftovers = fs.readdirSync(tmpRoot).filter(f => f.startsWith('studyparlor-echo-demo-'))
    expect(leftovers).toEqual([])
  })
})

import { describe, expect, it, vi, beforeEach, afterEach, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'

const capturedIpc = vi.hoisted(() => new Map<string, (...args: any[]) => unknown>())
const ipcMock = vi.hoisted(() => ({
  echoIngestPaths: vi.fn(),
  echoPickAndIngestAudio: vi.fn(),
  echoListMaterials: vi.fn(),
  echoTeamSend: vi.fn(),
  echoTeamStop: vi.fn(),
  echoTeamApprovalRespond: vi.fn(),
  echoOnTeamEvent: vi.fn(() => () => {}),
  echoTeamSnapshot: vi.fn(),
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: (...args: any[]) => unknown) => { capturedIpc.set(channel, fn) }, on: () => {} },
  ipcRenderer: { invoke: vi.fn(), on: () => {}, removeListener: () => {} },
  contextBridge: { exposeInMainWorld: () => {} },
  dialog: { showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })) },
  shell: { openPath: vi.fn(async () => '') },
  protocol: { handle: vi.fn(), registerSchemesAsPrivileged: vi.fn() },
  net: { fetch: vi.fn() },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from(s),
    decryptString: (b: Buffer) => b.toString(),
  },
}))

vi.mock('@/lib/ipc', () => ({ ipc: ipcMock }))
vi.mock('@electron/ipc/state', () => ({
  getCurrentState: () => ({ llmConfigs: [], activeLlmConfigId: null }),
  patchState: vi.fn(),
}))
vi.mock('@electron/lib/briefing/runtime', () => ({
  configureBriefingSyncRuntime: vi.fn(),
  getBriefingSyncService: vi.fn(),
  dispatchBriefingAgentEvent: vi.fn(),
}))

import { ApprovalBroker, mapApprovalLabelToDecision } from '@electron/lib/echo/team/approval-broker'
import { EchoTeamEngine, closeAllTeamEngines } from '@electron/lib/echo/team/team-engine'
import * as codexClient from '@electron/lib/echo/team/codex-client'
import { buildAgentDeveloperInstructions } from '@electron/lib/echo/team/team-instructions'
import { toolsForRole } from '@electron/lib/echo/team/mcp/tools-defs'
import { listAgents } from '@electron/lib/echo/team/agent-store'
import { IngestEngine } from '@electron/lib/echo/ingest'
import { ensureEchoWorkspace, getEchoDir, saveEchoSettings } from '@electron/lib/echo/storage'
import { registerEchoIpc } from '@electron/ipc/echo'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'
import type { EchoPromptBundle, RecordingMaterial } from '@shared/echo'

function postJson(url: string, token: string, pathname: string, body: unknown): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const u = new URL(url)
    const payload = Buffer.from(JSON.stringify(body))
    const req = http.request({
      hostname: u.hostname, port: u.port, path: pathname, method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': String(payload.length), authorization: `Bearer ${token}` },
    }, res => {
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(Buffer.from(c)))
      res.on('end', () => {
        try { resolve({ status: res.statusCode || 0, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }) } catch (e) { reject(e) }
      })
    })
    req.on('error', reject)
    req.end(payload)
  })
}

function makeMaterial(id: string, overrides: Partial<RecordingMaterial> = {}): RecordingMaterial {
  return {
    id, title: id, fileName: `${id}.wav`, format: 'wav', sizeBytes: 10, durationSec: 1, sourceType: 'drop',
    status: 'ready', tags: [], cardIds: [], createdAt: new Date().toISOString(), ...overrides,
  }
}

const tempDirs: string[] = []
function tempDir(prefix: string): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(d)
  return d
}

function makeIngestEngine(lib: string, overrides: Partial<ConstructorParameters<typeof IngestEngine>[0]> = {}) {
  return new IngestEngine({
    libraryPath: lib,
    transcribe: vi.fn(async () => ({ text: '测试转写。', segments: [{ index: 1, startSec: 0, endSec: 1, text: '测试转写。' }], durationSec: 1, estimatedTimestamps: false })),
    convert: vi.fn(async (src: string) => src),
    summarize: vi.fn(async () => ({ title: '标题', summary: '摘要', tags: [] })),
    ...overrides,
  })
}

async function callIpc<T = any>(channel: string, ...args: unknown[]): Promise<T> {
  const fn = capturedIpc.get(channel)
  if (!fn) throw new Error(`未注册 IPC: ${channel}`)
  return await fn({}, ...args) as T
}

afterAll(async () => {
  await closeAllTeamEngines()
})

afterEach(() => {
  vi.restoreAllMocks()
  while (tempDirs.length) {
    const d = tempDirs.pop()!
    fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

describe('F2 审批信任链路：拒绝自由文本与模糊映射', () => {
  it('审批 block 标记 approval:true，问题为 false；审批拒绝自由文本且不消费 pending', async () => {
    const broker = new ApprovalBroker({ timeoutMs: 5000 })
    let approvalBlock: any
    let questionBlock: any
    const approvalP = broker.askQuestion({
      scopeKey: 'room', question: '允许执行？', kind: 'approval-command',
      options: [{ label: '本次允许' }, { label: '拒绝' }],
      onBlockAdded: b => { approvalBlock = b }, onMutate: () => {},
    })
    const questionP = broker.askQuestion({
      scopeKey: 'room', question: '选哪个？', kind: 'question',
      onBlockAdded: b => { questionBlock = b }, onMutate: () => {},
    })
    expect(approvalBlock.approval).toBe(true)
    expect(questionBlock.approval).toBe(false)
    expect(broker.answer(approvalBlock.callId, '只允许读取当前目录')).toBe(false)
    expect(broker.answer(approvalBlock.callId, 'do not allow')).toBe(false)
    expect(approvalBlock.answered).toBeUndefined()
    expect(broker.listPending()).toHaveLength(2)
    expect(broker.answer(questionBlock.callId, '自定义自由回答')).toBe(true)
    expect(await questionP).toBe('自定义自由回答')
    expect(broker.answer(approvalBlock.callId, 'decline')).toBe(true)
    expect(await approvalP).toBe('拒绝')
    expect(approvalBlock.answered).toBe('拒绝')
  })

  it('mapApprovalLabelToDecision 精确映射，子串 do not allow 绝不映射为 accept', () => {
    expect(mapApprovalLabelToDecision('本次允许')).toBe('accept')
    expect(mapApprovalLabelToDecision('acceptForSession')).toBe('acceptForSession')
    expect(mapApprovalLabelToDecision('decline')).toBe('decline')
    expect(mapApprovalLabelToDecision('cancel')).toBe('cancel')
    expect(mapApprovalLabelToDecision('do not allow')).not.toBe('accept')
    expect(mapApprovalLabelToDecision('please accept this')).not.toBe('accept')
    expect(mapApprovalLabelToDecision('（用户未在时限内回答，按跳过处理）')).toBe('decline')
  })

  it('respondApproval 空输入、非法 decision 与非法文本返回 ok:false，合法 decision 正确解析', async () => {
    const lib = tempDir('echo-approval-lib-')
    const engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
    try {
      let block: any
      const p = engine.broker.askQuestion({
        scopeKey: 'room', question: '允许运行？', kind: 'approval-command',
        onBlockAdded: b => { block = b }, onMutate: () => {},
      })
      expect(engine.respondApproval(block.callId)).toEqual({ ok: false })
      expect(engine.respondApproval(block.callId, {})).toEqual({ ok: false })
      expect(engine.respondApproval(block.callId, { decision: 'bogus' })).toEqual({ ok: false })
      expect(engine.respondApproval(block.callId, { answer: '只允许读取当前目录' })).toEqual({ ok: false })
      expect(engine.broker.count()).toBe(1)
      expect(engine.respondApproval(block.callId, { decision: 'acceptForSession' })).toEqual({ ok: true })
      expect(await p).toBe('本会话允许')
      expect(block.answered).toBe('本会话允许')
    } finally {
      await engine.close()
    }
  })
})

describe('F3/F4/F35 录音导入幂等、容错报告与删除', () => {
  it('同批次重复路径与紧接着的重复导入只创建 1 条素材', async () => {
    const lib = tempDir('echo-dedupe-lib-')
    const srcDir = tempDir('echo-dedupe-src-')
    ensureEchoWorkspace(lib)
    const wav = path.join(srcDir, '会议.wav')
    fs.writeFileSync(wav, Buffer.from('same-audio-content'))
    let release!: () => void
    const gate = new Promise<void>(r => { release = r })
    const transcribe = vi.fn(async () => {
      await gate
      return { text: '内容。', segments: [], durationSec: 1, estimatedTimestamps: false }
    })
    const engine = makeIngestEngine(lib, { transcribe })
    const first = engine.enqueuePaths([wav, wav], 'drop')
    const second = engine.enqueuePaths([wav], 'drop')
    expect(first).toHaveLength(1)
    expect(second).toHaveLength(0)
    expect(engine.listMaterials()).toHaveLength(1)
    expect(new Set(engine.listMaterials().map(m => m.id)).size).toBe(1)
    release()
    await engine.waitForIdle()
    expect(transcribe).toHaveBeenCalledTimes(1)
  })

  it('enqueuePathsWithReport 预校验每个文件，坏文件不中断好文件也不产生孤儿文件', async () => {
    const lib = tempDir('echo-report-lib-')
    const srcDir = tempDir('echo-report-src-')
    ensureEchoWorkspace(lib)
    const good1 = path.join(srcDir, 'good1.wav')
    const good2 = path.join(srcDir, 'good2.mp3')
    const badExt = path.join(srcDir, 'bad.txt')
    fs.writeFileSync(good1, Buffer.from('one'))
    fs.writeFileSync(good2, Buffer.from('two'))
    fs.writeFileSync(badExt, Buffer.from('not audio'))
    const missing = path.join(srcDir, 'missing.wav')
    const engine = makeIngestEngine(lib)
    const report = engine.enqueuePathsWithReport([missing, good1, badExt, good2])
    expect(report.added).toHaveLength(2)
    expect(report.failed).toHaveLength(2)
    expect(report.failed.map(f => f.path)).toEqual(expect.arrayContaining([missing, badExt]))
    await engine.waitForIdle()
    expect(engine.listMaterials()).toHaveLength(2)
    expect(fs.readdirSync(path.join(getEchoDir(lib), 'recordings'))).toHaveLength(2)
    expect(() => engine.enqueuePaths([missing, good1])).not.toThrow()
    expect(() => makeIngestEngine(tempDir('echo-single-lib-')).enqueuePaths([missing])).toThrow(/文件不存在/)
  })

  it('IPC echoIngestPaths 返回 materialIds 与 failed 明细', async () => {
    const lib = tempDir('echo-ipc-ingest-lib-')
    const { applyOnboardingUpdate } = await import('@electron/lib/echo/onboarding')
    applyOnboardingUpdate(lib, { userName: '老板', assistantName: '灯芯', avatarId: 'yier', peopleOffered: true, ownerAliases: ['老板'], complete: true })
    registerEchoIpc({ apiKey: 'k', baseUrl: 'https://x', model: 'm', libraryPath: lib } as any, () => null)
    const spy = vi.spyOn(IngestEngine.prototype, 'enqueuePathsWithReport').mockReturnValue({
      added: [makeMaterial('m-ok')],
      failed: [{ path: '/bad.wav', reason: '不支持的音频格式' }],
    })
    const res = await callIpc('echo:ingest-paths', ['/ok.wav', '/bad.wav'])
    expect(res).toEqual({ materialIds: ['m-ok'], failed: [{ path: '/bad.wav', reason: '不支持的音频格式' }] })
    expect(spy).toHaveBeenCalledWith(['/ok.wav', '/bad.wav'], 'drop')
  })

  it('deleteMaterial 删除记录、音频与逐字稿但保留事件卡；未知 ID 返回 ok:false', async () => {
    const lib = tempDir('echo-delete-lib-')
    ensureEchoWorkspace(lib)
    const srcDir = tempDir('echo-delete-src-')
    const wav = path.join(srcDir, '保留卡片测试.wav')
    fs.writeFileSync(wav, Buffer.from('audio-bytes'))
    const engine = makeIngestEngine(lib)
    const [m] = engine.enqueuePaths([wav], 'pick')
    await engine.waitForIdle()
    const echoDir = getEchoDir(lib)
    expect(fs.existsSync(path.join(echoDir, 'transcripts', `${m.id}.json`))).toBe(true)
    const cardPath = path.join(echoDir, 'cards', `card-${m.id}.json`)
    fs.writeFileSync(cardPath, JSON.stringify({ id: 'c1' }))
    const extraAudio = path.join(echoDir, 'audio', `${m.id}-16k.mp3`)
    fs.writeFileSync(extraAudio, Buffer.from('converted'))
    expect(engine.deleteMaterial('does-not-exist')).toEqual({ ok: false, error: expect.any(String) })
    expect(engine.deleteMaterial(m.id)).toEqual({ ok: true })
    expect(engine.listMaterials().find(x => x.id === m.id)).toBeUndefined()
    expect(fs.existsSync(path.join(echoDir, 'audio', `${m.id}.wav`))).toBe(false)
    expect(fs.existsSync(extraAudio)).toBe(false)
    expect(fs.existsSync(path.join(echoDir, 'transcripts', `${m.id}.json`))).toBe(false)
    expect(fs.existsSync(path.join(echoDir, 'transcripts', `${m.id}.md`))).toBe(false)
    expect(fs.existsSync(cardPath)).toBe(true)
  })

  it('删除排队中的素材后队列泵不再处理它', async () => {
    const lib = tempDir('echo-delete-queued-lib-')
    const srcDir = tempDir('echo-delete-queued-src-')
    ensureEchoWorkspace(lib)
    const a = path.join(srcDir, 'a.wav')
    const b = path.join(srcDir, 'b.wav')
    fs.writeFileSync(a, 'a')
    fs.writeFileSync(b, 'b')
    let release!: () => void
    const gate = new Promise<void>(r => { release = r })
    const transcribe = vi.fn(async () => {
      await gate
      return { text: 'ok', segments: [], durationSec: 1, estimatedTimestamps: false }
    })
    const engine = makeIngestEngine(lib, { transcribe })
    const [ma, mb] = engine.enqueuePaths([a, b])
    expect(ma && mb).toBeTruthy()
    expect(engine.deleteMaterial(mb.id)).toEqual({ ok: true })
    release()
    await engine.waitForIdle()
    expect(transcribe).toHaveBeenCalledTimes(1)
    expect(engine.listMaterials().map(m => m.id)).toEqual([ma.id])
  })
})

describe('F4/F15/F46 store ingestPaths、send 布尔返回与 organizeMaterial', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ipcMock.echoListMaterials.mockResolvedValue([])
    ipcMock.echoTeamSend.mockResolvedValue({ ok: true })
    useEchoStore.setState({ tab: 'chat', materials: [makeMaterial('m-1')], mountedMaterialId: null, mountedMaterialTitle: '', error: null })
    useEchoTeamStore.setState({
      activeTarget: 'room', runningByKey: {}, draftsByTarget: { room: '保留草稿' },
      mentionsByTarget: {}, quotedRefsByTarget: {}, error: null,
    })
    useStore.setState({ currentPage: 'echo', toast: null })
  })

  it('send 在 busy、空输入和 res.ok=false 时返回 false，成功时清草稿并返回 true', async () => {
    useEchoTeamStore.setState({ runningByKey: { room: true } })
    expect(await useEchoTeamStore.getState().send()).toBe(false)
    expect(useEchoTeamStore.getState().draftsByTarget.room).toBe('保留草稿')
    useEchoTeamStore.setState({ runningByKey: {} })
    ipcMock.echoTeamSend.mockResolvedValueOnce({ ok: false, error: '主群聊忙' })
    expect(await useEchoTeamStore.getState().send()).toBe(false)
    expect(useEchoTeamStore.getState().error).toBe('主群聊忙')
    expect(useEchoTeamStore.getState().draftsByTarget.room).toBe('保留草稿')
    ipcMock.echoTeamSend.mockResolvedValueOnce({ ok: true })
    expect(await useEchoTeamStore.getState().send()).toBe(true)
    expect(useEchoTeamStore.getState().draftsByTarget.room).toBe('')
    useEchoTeamStore.setState({ draftsByTarget: { room: '   ' } })
    expect(await useEchoTeamStore.getState().send()).toBe(false)
  })

  it('ingestPaths 成功留在当前页并记入 recentImportIds、保留 Team 草稿，部分失败与全部失败提示具体原因', async () => {
    useEchoStore.setState({ onboardingStatus: 'completed' })
    vi.mocked(ipc.echoIngestPaths).mockResolvedValueOnce({ materialIds: ['m1', 'm2'] })
    await useEchoStore.getState().ingestPaths(['/a.wav', '/b.wav'])
    expect(useEchoStore.getState().tab).toBe('chat')
    expect(useEchoStore.getState().recentImportIds).toEqual(expect.arrayContaining(['m1', 'm2']))
    expect(useEchoTeamStore.getState().draftsByTarget.room).toBe('保留草稿')
    expect(useStore.getState().toast?.message).toContain('2')
    expect(useStore.getState().toast?.message).not.toContain('可在')
    useStore.setState({ currentPage: 'settings' })
    vi.mocked(ipc.echoIngestPaths).mockResolvedValueOnce({
      materialIds: ['m3'],
      failed: [{ path: '/bad.txt', reason: '不支持的音频格式 .txt' }],
    })
    await useEchoStore.getState().ingestPaths(['/ok.wav', '/bad.txt'])
    expect(useStore.getState().currentPage).toBe('settings')
    expect(useEchoStore.getState().recentImportIds).toContain('m3')
    expect(useStore.getState().toast?.message).toContain('1')
    expect(useStore.getState().toast?.message).toContain('不支持的音频格式 .txt')
    useEchoStore.setState({ tab: 'chat' })
    vi.mocked(ipc.echoIngestPaths).mockResolvedValueOnce({
      materialIds: [],
      failed: [{ path: '/missing.wav', reason: '文件不存在：/missing.wav' }],
    })
    await useEchoStore.getState().ingestPaths(['/missing.wav'])
    expect(useStore.getState().toast?.message).toContain('文件不存在')
  })

  it('organizeMaterial 在群聊忙时不跳页也不发送，send 返回 false 时保留 chip', async () => {
    useEchoTeamStore.setState({ runningByKey: { room: true } })
    await useEchoStore.getState().organizeMaterial('m-1')
    expect(useEchoStore.getState().tab).toBe('chat')
    expect(useEchoStore.getState().mountedMaterialId).toBeNull()
    expect(ipcMock.echoTeamSend).not.toHaveBeenCalled()
    expect(useStore.getState().toast?.message).toContain('正在回复')
    useEchoTeamStore.setState({ runningByKey: {} })
    ipcMock.echoTeamSend.mockResolvedValueOnce({ ok: false, error: '忙' })
    await useEchoStore.getState().organizeMaterial('m-1')
    expect(useEchoStore.getState().mountedMaterialId).toBe('m-1')
    expect(useStore.getState().toast?.message).toBeTruthy()
    ipcMock.echoTeamSend.mockResolvedValueOnce({ ok: true })
    await useEchoStore.getState().organizeMaterial('m-1')
    expect(useEchoStore.getState().mountedMaterialId).toBeNull()
  })
})

describe('F5 工具开关对 Team 实时生效且列表只含可控工具', () => {
  it('echoToolsList 仅返回 Team MCP 工具并正确反映 disabledTools', async () => {
    const lib = tempDir('echo-tools-list-lib-')
    saveEchoSettings(lib, { disabledTools: ['save_artifact'] })
    registerEchoIpc({ apiKey: 'k', baseUrl: 'https://x', model: 'm', libraryPath: lib } as any, () => null)
    const tools = await callIpc('echo:tools-list')
    const names = tools.map((t: any) => t.name)
    for (const n of ['get_transcript', 'search_echo', 'save_artifact', 'save_memory_note']) expect(names).toContain(n)
    for (const legacy of ['web_search', 'update_plan', 'ask_user_question', 'load_skill']) expect(names).not.toContain(legacy)
    expect(tools.find((t: any) => t.name === 'save_artifact')).toMatchObject({ enabled: false })
    expect(tools.every((t: any) => typeof t.label === 'string' && t.label.length > 0)).toBe(true)
  })

  it('已有 token 会话在开关切换后无需重建即可禁用、拒绝执行并重新启用', async () => {
    const lib = tempDir('echo-live-tools-lib-')
    ensureEchoWorkspace(lib)
    const engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
    try {
      await engine.bridge.start()
      const mainAgent = listAgents(lib).find(a => a.isMain)!
      const session = engine.bridge.registerSession({
        role: 'main', agentId: mainAgent.id, threadKey: 't-live', scopeKey: 'room', rootTurnId: 'r1', disabledTools: [],
      })
      const callSave = (name: string) => postJson(engine.bridge.getUrl(), session.token, '/tools/call', {
        name: 'save_artifact', arguments: { filename: name, markdown: '正文内容' },
      })
      expect((await callSave('before.md')).status).toBe(200)
      saveEchoSettings(lib, { disabledTools: ['save_artifact'] })
      expect((await callSave('blocked.md')).status).toBe(403)
      expect(fs.existsSync(path.join(lib, '点亮灯火', 'agents', mainAgent.id, 'artifacts', 'blocked.md'))).toBe(false)
      const listRes = await postJson(engine.bridge.getUrl(), session.token, '/tools/list', {})
      expect(listRes.body.tools.map((t: any) => t.name)).not.toContain('save_artifact')
      saveEchoSettings(lib, { disabledTools: [] })
      expect((await callSave('restored.md')).status).toBe(200)
      expect(fs.existsSync(path.join(lib, '点亮灯火', 'agents', mainAgent.id, 'artifacts', 'restored.md'))).toBe(true)
    } finally {
      await engine.close()
    }
  })

  it('toolsForRole 支持禁用 invoke_agent', () => {
    expect(toolsForRole('main', ['invoke_agent']).some(t => t.name === 'invoke_agent')).toBe(false)
  })
})

describe('F6 基础规则编辑与 Team 指令、提示预览一致', () => {
  it('保存基础规则后 builder 与 echoPromptPreview 都包含标记、Agent 名称与 SAFETY_PROMPT', async () => {
    const lib = tempDir('echo-prompt-lib-')
    registerEchoIpc({ apiKey: 'k', baseUrl: 'https://x', model: 'm', libraryPath: lib } as any, () => null)
    const marker = `BASE_MARKER_${Date.now()}_自定义铁律`
    const bundle: EchoPromptBundle = await callIpc('echo:prompt-save-base', marker)
    expect(bundle.layers.find(l => l.key === 'base')?.content).toContain(marker)
    const allAgents = listAgents(lib)
    const main = allAgents.find(a => a.isMain)!
    const direct = buildAgentDeveloperInstructions(lib, main, { scope: 'room', allAgents })
    expect(direct).toContain(marker)
    expect(direct).toContain(main.soul)
    expect(direct).toContain(main.name)
    expect(direct).toContain('# 安全与数据边界')
    const preview = await callIpc('echo:prompt-preview', undefined)
    expect(preview.systemPrompt).toBe(direct)
    expect(preview.systemPrompt).toContain(marker)
    expect(preview.messages[0]).toEqual({ role: 'system', content: direct })
    expect(preview.estimatedTokens).toBeGreaterThan(0)
  })
})

describe('Bonus codexStatus JS 入口环境变量', () => {
  it('isJsEntry 时 codexStatus spawn env 带 ELECTRON_RUN_AS_NODE 与 PATH', async () => {
    const lib = tempDir('echo-codex-status-lib-')
    const fakeHome = tempDir('echo-codex-source-home-')
    const codexHome = path.join(tempDir('echo-codex-home-parent-'), 'codex-home')
    fs.writeFileSync(path.join(fakeHome, 'auth.json'), JSON.stringify({ OPENAI_API_KEY: 'k' }))
    fs.writeFileSync(path.join(fakeHome, 'config.toml'), 'model = "m"\n')
    const prevSrc = process.env.ECHO_SOURCE_CODEX_HOME
    process.env.ECHO_SOURCE_CODEX_HOME = fakeHome
    const scriptPath = path.join(tempDir('echo-fake-js-'), 'fake-codex.mjs')
    fs.writeFileSync(scriptPath, '')
    saveEchoSettings(lib, { teamCodexCommand: scriptPath })
    const fakeClient = { request: vi.fn(async () => ({ data: [] })), close: vi.fn() }
    const spy = vi.spyOn(codexClient, 'spawnCodexAppServer').mockResolvedValue(fakeClient as any)
    const engine = new EchoTeamEngine({ libraryPath: lib, codexHomeOverride: codexHome, emit: () => {} })
    try {
      const st = await engine.codexStatus()
      expect(st.installed).toBe(true)
      expect(spy).toHaveBeenCalled()
      const env = spy.mock.calls[0][0].env as Record<string, string>
      expect(env.ELECTRON_RUN_AS_NODE).toBe('1')
      expect(typeof env.PATH).toBe('string')
    } finally {
      await engine.close()
      if (prevSrc === undefined) delete process.env.ECHO_SOURCE_CODEX_HOME
      else process.env.ECHO_SOURCE_CODEX_HOME = prevSrc
    }
  })
})

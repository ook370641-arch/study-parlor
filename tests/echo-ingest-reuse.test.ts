import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { RecordingMaterial, TranscriptData } from '@shared/echo'
import { IngestEngine } from '@electron/lib/echo/ingest'
import { ensureEchoWorkspace, getEchoDir, readJsonSafe, saveEchoSettings } from '@electron/lib/echo/storage'
import { readMaterialRecords } from '@electron/lib/echo/recording-store'
import { EchoTeamEngine } from '@electron/lib/echo/team/team-engine'
import { appendRoomItem as storageAppendRoomItem, listRoomItems } from '@electron/lib/echo/team/team-storage'
import { scanRecordingDirectory } from '@electron/lib/echo/scan-directory'

const ipcMock = vi.hoisted(() => ({
  echoPickAndIngestAudio: vi.fn(),
  echoIngestPaths: vi.fn(),
  echoListMaterials: vi.fn(),
}))
vi.mock('@/lib/ipc', () => ({ ipc: ipcMock }))

import { useEchoStore } from '@/store/echo'
import { useStore } from '@/store'

const tempDirs: string[] = []
function tempDir(prefix: string): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(d)
  return d
}

afterEach(() => {
  vi.restoreAllMocks()
  while (tempDirs.length) fs.rmSync(tempDirs.pop()!, { recursive: true, force: true, maxRetries: 5 })
})

function makeAudioFile(dir: string, name: string, content = 'same-audio-content'): string {
  fs.mkdirSync(dir, { recursive: true })
  const p = path.join(dir, name)
  fs.writeFileSync(p, Buffer.from(content))
  return p
}

/** 用真实 EchoTeamEngine.prototype.emitAgentEvent（含 eventId 幂等去重与 room item 落盘）模拟最小可用团队引擎 */
function createRealEmitAgentEvent(lib: string) {
  const eventQueue: string[] = []
  const fakeThis = {
    closed: false,
    opts: { libraryPath: lib, onMaterialsChanged: vi.fn() },
    eventQueue,
    scheduleEventDrain: () => {},
    appendRoomItem: (l: string, item: Parameters<typeof storageAppendRoomItem>[1]) => storageAppendRoomItem(l, item),
    emitRoom: () => {},
  }
  return (input: Parameters<EchoTeamEngine['emitAgentEvent']>[0]) =>
    EchoTeamEngine.prototype.emitAgentEvent.call(fakeThis as unknown as EchoTeamEngine, input)
}

/** 模拟 ipc/echo.ts onMaterialReady 的 eventId 规则，验证 forceNewEventId 不被旧事件吞掉 */
function makeIpcLikeOnMaterialReady(lib: string) {
  const emit = createRealEmitAgentEvent(lib)
  const calls: Array<{ material: RecordingMaterial; forceNewEventId?: boolean }> = []
  const cb = vi.fn(async (material: RecordingMaterial, _tr: TranscriptData, opts?: { forceNewEventId?: boolean }) => {
    calls.push({ material, forceNewEventId: opts?.forceNewEventId })
    const force = opts?.forceNewEventId === true
    const res = await emit({
      eventId: force ? `recording:${material.id}:rerun:${Date.now()}:${Math.random().toString(36).slice(2, 7)}` : `recording:${material.id}`,
      type: 'recording.ready',
      title: force ? `重新解析：《${material.title}》` : `录音转写就绪：《${material.title}》`,
      summary: material.summary || '录音转写已完成，可读取原文做进一步研判。',
      occurredAt: new Date().toISOString(),
      materialId: material.id,
    })
    return !res.duplicate
  })
  return { cb, calls }
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 5))
}

describe('重复上传同一音频复用本地转写（不重调 ASR，只重跑主助理 LLM）', () => {
  let lib: string
  let srcDir: string
  beforeEach(() => {
    lib = tempDir('echo-reuse-lib-')
    srcDir = tempDir('echo-reuse-src-')
    ensureEchoWorkspace(lib)
  })

  function makeEngine(onMaterialReady: ReturnType<typeof makeIpcLikeOnMaterialReady>['cb']) {
    const transcribe = vi.fn(async () => ({
      text: '讨论产品排期。预算五万。',
      segments: [
        { index: 1, startSec: 0, endSec: 3, text: '讨论产品排期。', speaker: '说话人1' },
        { index: 2, startSec: 3, endSec: 5, text: '预算五万。', speaker: '说话人2' },
      ],
      durationSec: 5, estimatedTimestamps: false,
    }))
    const summarize = vi.fn(async () => ({ title: 'LLM标题', summary: 'LLM概要', tags: ['x'] }))
    const convert = vi.fn(async (src: string, dst: string) => { fs.copyFileSync(src, dst); return dst })
    const engine = new IngestEngine({ libraryPath: lib, transcribe, convert, summarize, onMaterialReady, retryDelaysMs: [] })
    return { engine, transcribe, summarize, convert }
  }

  it('二次导入 ready 同文件：ASR 调用 0 次新增、素材数不增加、不复制 original、触发唯一 eventId 主助理重解析', async () => {
    const { cb, calls } = makeIpcLikeOnMaterialReady(lib)
    const { engine, transcribe, summarize, convert } = makeEngine(cb)
    const f = makeAudioFile(srcDir, '2026年12月23日 12点08分.m4a')

    const first = engine.enqueuePathsWithReport([f], 'pick')
    expect(first.added).toHaveLength(1)
    expect(first.reusedMaterialIds).toBeUndefined()
    await engine.waitForIdle()
    await flushMicrotasks()
    expect(transcribe).toHaveBeenCalledTimes(1)
    const matId = first.added[0].id
    expect(engine.listMaterials()).toHaveLength(1)
    expect(engine.listMaterials()[0].title).toBe('2026年12月23日 12点08分')
    expect(summarize).not.toHaveBeenCalled()
    expect(calls).toHaveLength(1)
    expect(calls[0].forceNewEventId).toBeUndefined()

    const origRecordingsFiles = fs.readdirSync(path.join(getEchoDir(lib), 'recordings'))
    // 第二次重复导入同一文件
    const second = engine.enqueuePathsWithReport([f], 'pick')
    expect(second.added).toEqual([])
    expect(second.reusedMaterialIds).toEqual([matId])
    expect(second.failed).toEqual([])
    await flushMicrotasks()

    expect(transcribe).toHaveBeenCalledTimes(1) // 全程只 ASR 一次
    expect(convert).toHaveBeenCalledTimes(1)
    expect(summarize).not.toHaveBeenCalled()
    expect(engine.listMaterials()).toHaveLength(1) // 素材数不增加
    expect(engine.listMaterials()[0].id).toBe(matId)
    expect(fs.readdirSync(path.join(getEchoDir(lib), 'recordings'))).toEqual(origRecordingsFiles) // 没新建 recordings/<id> 目录
    expect(calls).toHaveLength(2)
    expect(calls[1].forceNewEventId).toBe(true)
    expect(readMaterialRecords(lib)[0].status).toBe('ready')
    expect(readMaterialRecords(lib)[0].agentEventStatus).not.toBe('error')

    // 两个不同 eventId 的事件都落进主群 event room items，未被 recording:<id> 去重吞掉
    const events = listRoomItems(lib).filter(i => i.kind === 'event')
    expect(events).toHaveLength(2)
    expect(events[0].event?.eventId).toBe(`recording:${matId}`)
    expect(events[1].event?.eventId).not.toBe(events[0].event?.eventId)
    expect(events[1].event?.eventId).toMatch(new RegExp(`^recording:${matId}:rerun:`))
    expect(events[1].event?.title).toBe('重新解析：《2026年12月23日 12点08分》')
  })

  it('对照：若复用仍用固定 recording:<id> eventId，会被真实 emitAgentEvent 去重吞掉', async () => {
    const emit = createRealEmitAgentEvent(lib)
    const m = { id: 'mat-fixed-1' } as RecordingMaterial
    const input = { eventId: `recording:${m.id}`, type: 'recording.ready' as const, title: '录音转写就绪', summary: '', occurredAt: new Date().toISOString(), materialId: m.id }
    const r1 = await emit(input)
    const r2 = await emit(input)
    expect(r1.duplicate).toBeUndefined()
    expect(r2.duplicate).toBe(true)
    expect(listRoomItems(lib).filter(i => i.kind === 'event')).toHaveLength(1)
  })

  it('recordingEventTriggerEnabled 关闭时：素材仍复用保留并返回 reusedMaterialIds，但不自动触发主助理', async () => {
    saveEchoSettings(lib, { recordingEventTriggerEnabled: true })
    const { cb } = makeIpcLikeOnMaterialReady(lib)
    const { engine, transcribe } = makeEngine(cb)
    const f = makeAudioFile(srcDir, 'quiet-a.m4a')
    engine.enqueuePaths([f], 'pick')
    await engine.waitForIdle()
    await flushMicrotasks()
    expect(cb).toHaveBeenCalledTimes(1) // 开关开时首次正常触发

    saveEchoSettings(lib, { recordingEventTriggerEnabled: false })
    cb.mockClear()
    const beforeAt = engine.listMaterials()[0].agentEventAt
    const beforeStatus = engine.listMaterials()[0].agentEventStatus
    const r = engine.enqueuePathsWithReport([f], 'pick')
    expect(r.reusedMaterialIds).toHaveLength(1)
    await flushMicrotasks()
    expect(cb).not.toHaveBeenCalled() // 开关关时复用不触发
    expect(transcribe).toHaveBeenCalledTimes(1)
    expect(engine.listMaterials()[0].status).toBe('ready')
    expect(engine.listMaterials()[0].agentEventAt).toBe(beforeAt)
    expect(engine.listMaterials()[0].agentEventStatus).toBe(beforeStatus)
  })

  it('同一文件瞬间连点两次：recentFingerprints 防止排两次复用重跑', async () => {
    const { cb } = makeIpcLikeOnMaterialReady(lib)
    const { engine, transcribe } = makeEngine(cb)
    const f = makeAudioFile(srcDir, 'double-click.m4a')
    engine.enqueuePaths([f], 'pick')
    await engine.waitForIdle()
    await flushMicrotasks()
    cb.mockClear()

    const r1 = engine.enqueuePathsWithReport([f], 'pick')
    const r2 = engine.enqueuePathsWithReport([f], 'pick')
    expect(r1.reusedMaterialIds).toHaveLength(1)
    expect(r2.reusedMaterialIds).toBeUndefined()
    await flushMicrotasks()
    expect(cb).toHaveBeenCalledTimes(1)
    expect(transcribe).toHaveBeenCalledTimes(1)
  })

  it('扫描目录内的重复文件复用本地转写后移走源文件并记录 sha256，不反复触发', async () => {
    const scanDir = tempDir('echo-reuse-scan-')
    const f = makeAudioFile(scanDir, 'scan-repeat.m4a', 'scan-audio-bytes')
    // 先在外部目录预导入同文件名+同大小同内容文件
    const pre = makeAudioFile(srcDir, 'scan-repeat.m4a', 'scan-audio-bytes')
    const { engine, transcribe } = makeEngine(makeIpcLikeOnMaterialReady(lib).cb)
    engine.enqueuePaths([pre], 'pick')
    await engine.waitForIdle()
    await flushMicrotasks()
    expect(fs.existsSync(f)).toBe(true)

    const report1 = await scanRecordingDirectory(engine, { libraryPath: lib, scanDir, stabilityWindowMs: 0 })
    expect(fs.existsSync(f)).toBe(false) // 复用成功也移走扫描目录源文件
    expect(report1.warnings || []).toEqual([])
    expect(fs.existsSync(path.join(getEchoDir(lib), 'recordings', engine.listMaterials()[0].id, 'original.m4a'))).toBe(true)
    expect(engine.listMaterials()).toHaveLength(1)
    expect(transcribe).toHaveBeenCalledTimes(1)

    const scanState = readJsonSafe<{ hashes: Record<string, string> }>(path.join(getEchoDir(lib), 'recording-scan-state.json'), { hashes: {} })
    expect(Object.keys(scanState.hashes)).toHaveLength(1)
  })
})

describe('复用本地转写的前端 toast 提示', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useStore.setState({ toast: null } as never)
    useEchoStore.setState({ recentImportIds: [], onboardingStatus: 'completed' })
    ipcMock.echoListMaterials.mockResolvedValue([])
  })

  it('importAudioFromSidebar 纯复用时提示未重复语音转写，部分新建部分复用时合并且不误报「正在后台转写」', async () => {
    ipcMock.echoPickAndIngestAudio.mockResolvedValueOnce({ materialIds: [], reusedMaterialIds: ['r1', 'r2'] })
    await useEchoStore.getState().importAudioFromSidebar()
    expect((useStore.getState().toast as unknown as { message: string })?.message).toBe('已复用 2 段本地转写重新解析（未重复语音转写）')
    expect(useEchoStore.getState().recentImportIds).toEqual(expect.arrayContaining(['r1', 'r2']))

    ipcMock.echoPickAndIngestAudio.mockResolvedValueOnce({ materialIds: ['new-1'], reusedMaterialIds: ['r1'] })
    await useEchoStore.getState().importAudioFromSidebar()
    const mixedMsg = (useStore.getState().toast as unknown as { message: string })?.message || ''
    expect(mixedMsg).toContain('1')
    expect(mixedMsg).toContain('复用')
    expect(mixedMsg).not.toContain('正在后台转写')
  })

  it('ingestPaths 纯复用时不显示「无需重复导入」，提示复用本地转写', async () => {
    ipcMock.echoIngestPaths.mockResolvedValueOnce({ materialIds: [], reusedMaterialIds: ['r9'] })
    await useEchoStore.getState().ingestPaths(['/tmp/r9.m4a'])
    expect((useStore.getState().toast as unknown as { message: string })?.message).toBe('已复用 1 段本地转写重新解析（未重复语音转写）')
    expect(useEchoStore.getState().recentImportIds).toContain('r9')
  })
})

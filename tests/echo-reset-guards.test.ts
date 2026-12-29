import { afterEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EchoTeamEngine } from '../electron/lib/echo/team/team-engine'
import { appendRoomItem, listRoomItems } from '../electron/lib/echo/team/team-storage'
import { IngestEngine } from '../electron/lib/echo/ingest'
import { writeAudioInsights } from '../electron/lib/echo/audio-service'
import { getEchoDir, writeJsonAtomic, readJsonSafe } from '../electron/lib/echo/storage'
import type { AudioInsightReport } from '@shared/echo'
import {
  beginEchoReset, endEchoReset, getEchoResetEpoch, isEchoResetting, shouldSuppressEchoAgentEvent, ECHO_RESET_BUSY_MESSAGE,
} from '../electron/lib/echo/reset-state'

const tempDirs: string[] = []
function makeTemp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-reset-guard-'))
  tempDirs.push(d)
  return d
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

afterEach(() => {
  if (isEchoResetting()) endEchoReset()
  vi.restoreAllMocks()
  for (const d of tempDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

describe('重置代际号与简报事件抑制窗口', () => {
  it('begin/end 管理 resetting 与 epoch，并在结束后保留短暂事件抑制窗口', () => {
    expect(isEchoResetting()).toBe(false)
    const before = getEchoResetEpoch()
    const epoch = beginEchoReset()
    expect(epoch).toBe(before + 1)
    expect(getEchoResetEpoch()).toBe(epoch)
    expect(isEchoResetting()).toBe(true)
    expect(shouldSuppressEchoAgentEvent()).toBe(true)
    endEchoReset()
    expect(isEchoResetting()).toBe(false)
    expect(shouldSuppressEchoAgentEvent()).toBe(true)
    expect(ECHO_RESET_BUSY_MESSAGE).toContain('正在重置点亮灯火')
  })
})

describe('EchoTeamEngine close 防复活', () => {
  it('close 中止全部活跃 turn、取消 broker 审批与 scope、关闭 client，closed 后不再 emit 或写盘', async () => {
    const lib = makeTemp()
    const events: unknown[] = []
    const engine = new EchoTeamEngine({ libraryPath: lib, emit: e => events.push(e) })
    const ctl1 = new AbortController()
    const ctl2 = new AbortController()
    const internals = engine as unknown as {
      activeTurns: Map<string, { controller: AbortController; scopeKey: string }>
      clients: Map<string, { client: { close: () => Promise<void> } }>
    }
    internals.activeTurns.set('thread:t1', { controller: ctl1, scopeKey: 'room' })
    internals.activeTurns.set('scope:private:a', { controller: ctl2, scopeKey: 'private:a' })
    const closeClient = vi.fn().mockResolvedValue(undefined)
    internals.clients.set('t1', { client: { close: closeClient } })

    const cancelSpy = vi.spyOn(engine.broker, 'cancelScope')
    void engine.broker.askQuestion({
      scopeKey: 'room', question: '允许吗', kind: 'approval-command',
      onBlockAdded: () => {}, onMutate: () => {},
    })
    expect(engine.broker.count()).toBe(1)

    const existing = appendRoomItem(lib, { id: 'r-old', createdAt: 1, kind: 'user', text: '旧消息' })
    await engine.close()

    expect(ctl1.signal.aborted).toBe(true)
    expect(ctl2.signal.aborted).toBe(true)
    expect(internals.activeTurns.size).toBe(0)
    expect(cancelSpy).toHaveBeenCalledWith('room')
    expect(cancelSpy).toHaveBeenCalledWith('private:a')
    expect(engine.broker.count()).toBe(0)
    expect(closeClient).toHaveBeenCalledTimes(1)

    const beforeCount = events.length
    const roomBefore = JSON.stringify(listRoomItems(lib))
    engine.emitRoom({ ...existing, seq: existing.seq + 1 }, true)
    engine.patchRoom(existing.id, { text: 'late overwrite' })
    engine.appendRoomItem(lib, { id: 'r-late', createdAt: 2, kind: 'user', text: '迟到写入' })
    engine.saveTeamThread(lib, { id: 'room-main', turns: [{ id: 'x' }] } as never)
    await engine.emitAgentEvent({ eventId: 'late-ev', type: 'briefing.update', title: '迟到', summary: '迟到', occurredAt: new Date().toISOString() } as never)
    expect(events.length).toBe(beforeCount)
    expect(JSON.stringify(listRoomItems(lib))).toBe(roomBefore)
  })
})

describe('IngestEngine 与声学洞察 epoch 写盘守卫', () => {
  it('转写在重置前开始、重置后才返回时，不重建 recordings 目录也不写 materials.json', async () => {
    const lib = makeTemp()
    const src = path.join(makeTemp(), 'sample.mp3')
    fs.writeFileSync(src, 'fake-mp3')
    let releaseTranscribe!: (v: { text: string; segments: never[]; durationSec: number }) => void
    let transcribeStarted = false
    const engine = new IngestEngine({
      libraryPath: lib,
      resolveAsrProvider: () => 'local',
      convert: async (s) => s,
      transcribe: () => {
        transcribeStarted = true
        return new Promise(resolve => { releaseTranscribe = resolve as never })
      },
      summarize: async () => ({ title: '新标题', summary: '摘要', tags: [] }),
    })
    const { added } = engine.enqueuePathsWithReport([src], 'pick')
    expect(added).toHaveLength(1)
    for (let i = 0; i < 100 && !transcribeStarted; i++) await sleep(10)
    expect(transcribeStarted).toBe(true)

    beginEchoReset()
    const recDir = path.join(getEchoDir(lib), 'recordings', added[0].id)
    fs.rmSync(path.join(getEchoDir(lib), 'recordings'), { recursive: true, force: true })
    writeJsonAtomic(path.join(getEchoDir(lib), 'materials.json'), [])
    releaseTranscribe({ text: '晚到逐字稿', segments: [], durationSec: 3 })
    await engine.waitForIdle()
    endEchoReset()

    expect(fs.existsSync(recDir)).toBe(false)
    expect(readJsonSafe(path.join(getEchoDir(lib), 'materials.json'), null)).toEqual([])
  })

  it('epoch 已变化时 writeAudioInsights 丢弃结果不落盘', () => {
    const lib = makeTemp()
    const report = { recordingId: 'mat-epoch-1', speakers: [], events: [], model: 'm', generatedAt: new Date().toISOString(), overview: 'ok' } as unknown as AudioInsightReport
    const epochAtStart = getEchoResetEpoch()
    beginEchoReset()
    writeAudioInsights(lib, report, '标题', epochAtStart)
    endEchoReset()
    expect(fs.existsSync(path.join(getEchoDir(lib), 'audio-insights', 'mat-epoch-1.json'))).toBe(false)

    writeAudioInsights(lib, report, '标题', getEchoResetEpoch())
    expect(fs.existsSync(path.join(getEchoDir(lib), 'audio-insights', 'mat-epoch-1.json'))).toBe(true)
  })
})

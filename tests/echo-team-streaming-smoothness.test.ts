import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('@electron/lib/credentials', () => ({
  getSearchApiKey: vi.fn(async () => ''),
  getAsrApiKey: vi.fn(async () => null),
}))

const runCodexTurnMock = vi.hoisted(() => vi.fn())
vi.mock('@electron/lib/echo/team/turn-runner', async importOriginal => {
  const actual = await importOriginal<typeof import('@electron/lib/echo/team/turn-runner')>()
  return { ...actual, runCodexTurn: (...args: unknown[]) => runCodexTurnMock(...args) }
})

import { EchoTeamEngine } from '@electron/lib/echo/team/team-engine'
import { updateRoomItem } from '@electron/lib/echo/team/team-storage'
import type { EchoTurn } from '@shared/echo'

const realRunCodexTurn = (await vi.importActual<typeof import('../electron/lib/echo/team/turn-runner')>('../electron/lib/echo/team/turn-runner')).runCodexTurn

function assistantText(turn: EchoTurn): string {
  return turn.blocks.filter(b => b.kind === 'assistant_text').map(b => (b as Extract<EchoTurn['blocks'][number], { kind: 'assistant_text' }>).text).join('')
}

function legacy60msThrottleSim(arrivals: number[], tokens: string[], completeAt?: number) {
  let lastEmit = 0
  let acc = ''
  const emitted: Array<{ at: number; text: string }> = [{ at: 0, text: '' }]
  arrivals.forEach((t, i) => {
    acc += tokens[i]
    if (t - lastEmit < 60) return
    lastEmit = t
    emitted.push({ at: t, text: acc })
  })
  if (completeAt !== undefined) emitted.push({ at: completeAt, text: acc })
  return { emitted, finalPartialAtEnd: acc }
}

function maxGap(ts: number[]): number {
  let m = 0
  for (let i = 1; i < ts.length; i++) m = Math.max(m, ts[i] - ts[i - 1])
  return m
}

async function startTurn(onUpdate: (turn: EchoTurn) => void) {
  let notify: ((method: string, params: any) => void) | undefined
  const client = {
    request: vi.fn(async (method: string) => {
      if (method === 'thread/start') return { thread: { id: 'ext-stream' } }
      if (method === 'thread/resume') return {}
      if (method === 'turn/start') return { turn: { id: 'turn-1' } }
      return {}
    }),
    addNotificationListener: vi.fn((fn: (method: string, params: any) => void) => { notify = fn; return () => {} }),
  }
  const runP = realRunCodexTurn({
    client: client as never,
    thread: {} as never,
    agent: { permissionPreset: 'trusted-workspace' } as never,
    displayText: 'hi', promptText: 'hi', cwd: 'C:/tmp', writableRoots: [], threadConfig: {}, developerInstructions: '',
    approvalBroker: { cancelScope: () => {} } as never,
    scopeKey: 'room', signal: new AbortController().signal,
    onUpdate,
    registerServerRequestHandler: () => {},
    unregisterServerRequestHandler: () => {},
  })
  await vi.advanceTimersByTimeAsync(0)
  expect(notify).toBeTruthy()
  return {
    runP,
    pushDelta: (delta: string) => notify!('item/agentMessage/delta', { threadId: 'ext-stream', delta }),
    toolStart: () => notify!('item/started', { threadId: 'ext-stream', item: { id: 'tool-a', type: 'commandExecution', command: 'ls' } }),
    complete: () => notify!('turn/completed', { threadId: 'ext-stream', turn: { id: 'turn-1', status: 'completed' } }),
  }
}

describe('R3-1 turn-runner 均匀批节拍 + trailing 尾包必发', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('模型停顿期间 trailing 定时 flush 把窗口内未发 delta 全发出去，不丢尾、不跳字', async () => {
    const updates: Array<{ at: number; text: string }> = []
    const t = await startTurn(turn => updates.push({ at: Date.now(), text: assistantText(turn) }))
    await vi.advanceTimersByTimeAsync(100)
    const tokens = Array.from({ length: 20 }, (_, i) => `w${i}-`)
    for (const tok of tokens) { t.pushDelta(tok); await vi.advanceTimersByTimeAsync(2) }
    // 模型停顿 110ms：不再发 delta 也未 turn/completed，推进 60ms 检查 trailing flush
    await vi.advanceTimersByTimeAsync(60)
    const lastBeforePauseEnd = updates.at(-1)!.text
    t.complete()
    const res = await t.runP
    expect(lastBeforePauseEnd).toBe(tokens.join(''))
    expect(assistantText(res.turn)).toBe(tokens.join(''))
    expect(res.finalText).toBe(tokens.join(''))
    expect(vi.getTimerCount()).toBe(0)
  })

  it('100 个不规则间隔 delta：相邻 onUpdate 间隔均匀（最大间隔 ≤150ms）且文本完整有序', async () => {
    const updates: Array<{ at: number; text: string }> = []
    const t = await startTurn(turn => updates.push({ at: Date.now(), text: assistantText(turn) }))
    const gaps = [5, 15, 30, 5, 40, 12, 8, 22]
    const arrivals: number[] = []
    const tokens = Array.from({ length: 100 }, (_, i) => `[${i}]`)
    for (let i = 0; i < tokens.length; i++) {
      await vi.advanceTimersByTimeAsync(gaps[i % gaps.length])
      arrivals.push(Date.now() - 2000)
      t.pushDelta(tokens[i])
    }
    t.complete()
    const res = await t.runP
    expect(assistantText(res.turn)).toBe(tokens.join(''))
    const newTimes = updates.slice(1).map(u => u.at)
    const legacy = legacy60msThrottleSim(arrivals.map(a => a - arrivals[0]), tokens)
    const legacyTimes = legacy.emitted.map(e => e.at).slice(1)
    console.log('[R3-bench turn-runner]', JSON.stringify({
      legacyEmitCount: legacy.emitted.length, newEmitCount: updates.length,
      legacyMaxIntervalMs: maxGap(legacyTimes), newMaxIntervalMs: maxGap(newTimes),
    }))
    expect(maxGap(newTimes)).toBeLessThanOrEqual(150)
  })

  it('基准对比：10 段 10-token 突发 + 段间 110ms 停顿，旧窗口丢尾与间隔对比', async () => {
    const updates: Array<{ at: number; text: string }> = []
    const t = await startTurn(turn => updates.push({ at: Date.now(), text: assistantText(turn) }))
    const arrivals: number[] = []
    const tokens: string[] = []
    for (let burst = 0; burst < 10; burst++) {
      for (let k = 0; k < 10; k++) {
        await vi.advanceTimersByTimeAsync(k === 0 && burst === 0 ? 0 : 3)
        arrivals.push(Date.now())
        const tok = `b${burst}t${k} `
        tokens.push(tok)
        t.pushDelta(tok)
      }
      await vi.advanceTimersByTimeAsync(110)
    }
    t.complete()
    await t.runP

    const completeAt = arrivals.at(-1)! + 110
    const legacy = legacy60msThrottleSim(arrivals, tokens, completeAt)
    // 每一段突发末尾累计目标串，统计「突发最后一字到达 → 屏幕已显示该突发全部文本」的滞留尾包延迟
    const burstEndIndices = Array.from({ length: 10 }, (_, i) => i * 10 + 9)
    let legacyMaxTailLag = 0
    let newMaxTailLag = 0
    for (const endIdx of burstEndIndices) {
      const targetLen = tokens.slice(0, endIdx + 1).join('').length
      const endAt = arrivals[endIdx]
      const legacyHit = legacy.emitted.find(e => e.at >= endAt && e.text.length >= targetLen)!
      const newHit = updates.slice(1).find(u => u.at >= endAt && u.text.length >= targetLen)!
      legacyMaxTailLag = Math.max(legacyMaxTailLag, legacyHit.at - endAt)
      newMaxTailLag = Math.max(newMaxTailLag, newHit.at - endAt)
    }
    console.log('[R3-bench burst-10x10]', JSON.stringify({
      legacyEmits: legacy.emitted.length, newEmits: updates.length,
      legacyMaxEmitGapMs: maxGap(legacy.emitted.map(e => e.at).slice(1)), newMaxEmitGapMs: maxGap(updates.slice(1).map(u => u.at)),
      legacyMaxTailLagMs: legacyMaxTailLag, newMaxTailLagMs: newMaxTailLag,
    }))
    expect(maxGap(updates.slice(1).map(u => u.at))).toBeLessThanOrEqual(150)
    expect(newMaxTailLag).toBeLessThanOrEqual(50)
    expect(legacyMaxTailLag).toBeGreaterThan(newMaxTailLag)
  })

  it('item/started 工具事件到达时立即 flush 未发出的缓冲 delta', async () => {
    const updates: string[] = []
    const t = await startTurn(turn => updates.push(assistantText(turn)))
    await vi.advanceTimersByTimeAsync(50)
    t.pushDelta('前半句')
    t.pushDelta('后半句')
    t.toolStart()
    expect(updates.at(-1)).toBe('前半句后半句')
    t.complete()
    await t.runP
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('R3-2 team-engine 流式内存缓冲 + 节流 checkpoint + 完成落盘', () => {
  let lib: string
  let prevScriptEnv: string | undefined
  const liveEngines: EchoTeamEngine[] = []

  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-r3-stream-'))
    runCodexTurnMock.mockReset()
    prevScriptEnv = process.env.ECHO_MCP_SERVER_SCRIPT
    const dummy = path.join(lib, 'dummy-mcp.js')
    fs.writeFileSync(dummy, '// dummy', 'utf8')
    process.env.ECHO_MCP_SERVER_SCRIPT = dummy
  })

  afterEach(async () => {
    for (const e of liveEngines.splice(0)) await e.close().catch(() => {})
    vi.restoreAllMocks()
    if (prevScriptEnv === undefined) delete process.env.ECHO_MCP_SERVER_SCRIPT
    else process.env.ECHO_MCP_SERVER_SCRIPT = prevScriptEnv
    try { fs.rmSync(lib, { recursive: true, force: true }) } catch { /* ignore */ }
  })

  it('200 次流式 onUpdate 不逐帧写 main-items.json、内存读取最新文本、onDone 后磁盘完整落盘且无 timer 泄漏', async () => {
    const writesDuringStream: string[] = []
    let countRoomWrites = false
    const isRoomFile = (p: unknown) => String(p).includes('main-items.json')
    const realWriteSync = fs.writeFileSync
    const spySync = vi.spyOn(fs, 'writeFileSync').mockImplementation((file: fs.PathOrFileDescriptor, data: string | NodeJS.ArrayBufferView, options?: fs.WriteFileOptions) => {
      if (countRoomWrites && isRoomFile(file)) writesDuringStream.push('sync')
      return realWriteSync(file, data, options)
    })
    const realWriteAsync = fs.promises.writeFile
    const spyAsync = vi.spyOn(fs.promises, 'writeFile').mockImplementation((async (file: fs.PathLike | fs.promises.FileHandle, data: string | NodeJS.ArrayBufferView, options?: fs.WriteFileOptions) => {
      if (countRoomWrites && isRoomFile(file)) writesDuringStream.push('async')
      return realWriteAsync(file as fs.PathLike, data, options)
    }) as typeof fs.promises.writeFile)

    const engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
    liveEngines.push(engine)
    vi.spyOn(engine as any, 'getClientHolder').mockResolvedValue({ client: {}, runningCount: 0, lastUsedAt: Date.now(), skillRoot: '', serverHandlers: new Map() })

    let midStreamSnapshotText = ''
    let lastReferenceSame = false
    runCodexTurnMock.mockImplementation(async (args: any) => {
      let turn: EchoTurn = { id: 'turn-live-1', userMessage: '问一句', startedAt: Date.now(), status: 'running', blocks: [{ kind: 'assistant_text', text: '' }] }
      countRoomWrites = true
      for (let i = 1; i <= 200; i++) {
        turn.blocks[0] = { kind: 'assistant_text', text: '句' + i }
        args.onUpdate(turn, args.thread)
        if (i === 100) {
          countRoomWrites = false
          const snap = await engine.getSnapshot()
          const liveItem = snap.roomItems.filter(i => i.kind === 'agent' && i.status === 'running').at(-1)
          midStreamSnapshotText = liveItem?.text || ''
          const threadTurn = (args.thread.turns as EchoTurn[]).find(t => t.id === turn.id)
          lastReferenceSame = threadTurn === turn
          countRoomWrites = true
        }
      }
      countRoomWrites = false
      const doneTurn: EchoTurn = { ...turn, status: 'done', blocks: [{ kind: 'assistant_text', text: '最终完整回复全文' }] }
      args.onUpdate(doneTurn, args.thread)
      return { turn: doneTurn, externalThreadId: 'ext-1', finalText: '最终完整回复全文', plan: undefined, status: 'done' }
    })

    await engine.sendUserMessage({ target: 'room', text: '测试流式' })
    const roomFile = path.join(lib, '点亮灯火', 'rooms', 'main-items.json')
    const t0 = Date.now()
    while (Date.now() - t0 < 3000) {
      const items = fs.existsSync(roomFile) ? JSON.parse(fs.readFileSync(roomFile, 'utf8')) : []
      if (items.some((i: any) => i.kind === 'agent' && i.status === 'done' && i.text === '最终完整回复全文')) break
      await new Promise(r => setTimeout(r, 20))
    }

    const rawDisk = JSON.parse(fs.readFileSync(roomFile, 'utf8'))
    const doneItem = rawDisk.find((i: any) => i.kind === 'agent')
    const threadDisk = JSON.parse(fs.readFileSync(path.join(lib, '点亮灯火', 'team-threads', 'room-main-assistant.json'), 'utf8'))

    // 基准：旧 updateRoomItem 路径做同样 200 次流式 patch 的磁盘写次数
    let legacyDiskWrites = 0
    const spyCountLegacy = vi.spyOn(fs, 'writeFileSync').mockImplementation((f: fs.PathOrFileDescriptor, d: string | NodeJS.ArrayBufferView, o?: fs.WriteFileOptions) => {
      if (isRoomFile(f)) legacyDiskWrites += 1
      return realWriteSync(f, d, o)
    })
    const baselineItem = rawDisk.find((i: any) => i.kind === 'user')
    for (let i = 1; i <= 200; i++) updateRoomItem(lib, baselineItem.id, { text: '旧路径第' + i + '帧' })
    spyCountLegacy.mockRestore()

    console.log('[R3-bench team-engine disk writes]', JSON.stringify({ legacy200UpdatesWrites: legacyDiskWrites, new200UpdatesDuringStreamWrites: writesDuringStream.length }))

    expect(writesDuringStream.length).toBeLessThanOrEqual(5)
    expect(legacyDiskWrites).toBe(200)
    expect(midStreamSnapshotText).toBe('句100')
    expect(lastReferenceSame).toBe(true)
    expect(doneItem.status).toBe('done')
    expect(doneItem.text).toBe('最终完整回复全文')
    expect(threadDisk.turns.some((t: EchoTurn) => t.status === 'done' && assistantText(t) === '最终完整回复全文')).toBe(true)

    await engine.close()
    liveEngines.splice(liveEngines.indexOf(engine), 1)
    spySync.mockRestore()
    spyAsync.mockRestore()
  })

  it('close 时强制同步 flush 未落盘的流式缓冲；reset 清目录后新引擎实例不读回旧内存缓存', async () => {
    const engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
    liveEngines.push(engine)
    vi.spyOn(engine as any, 'getClientHolder').mockResolvedValue({ client: {}, runningCount: 0, lastUsedAt: Date.now(), skillRoot: '', serverHandlers: new Map() })
    let closedDiskOk = false
    runCodexTurnMock.mockImplementation(async (args: any) => {
      const t: EchoTurn = { id: 'turn-close-1', userMessage: 'u', startedAt: Date.now(), status: 'running', blocks: [{ kind: 'assistant_text', text: '关机前最后一帧文字' }] }
      args.onUpdate(t, args.thread)
      await engine.close()
      const roomFile0 = path.join(lib, '点亮灯火', 'rooms', 'main-items.json')
      const disk0 = JSON.parse(fs.readFileSync(roomFile0, 'utf8'))
      closedDiskOk = disk0.some((i: any) => i.text === '关机前最后一帧文字')
      return { turn: { ...t, status: 'stopped' }, externalThreadId: 'ext-c', finalText: '', plan: undefined, status: 'stopped' }
    })
    await engine.sendUserMessage({ target: 'room', text: '测关闭落盘' })
    const t0 = Date.now()
    while (!closedDiskOk && Date.now() - t0 < 2000) await new Promise(r => setTimeout(r, 20))
    expect(closedDiskOk).toBe(true)
    liveEngines.splice(liveEngines.indexOf(engine), 1)

    // 模拟 reset 清目录后再建全新引擎实例：内存缓存随旧实例销毁，不会把已清空 room items 读回来
    fs.rmSync(path.join(lib, '点亮灯火', 'rooms'), { recursive: true, force: true })
    const engine2 = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
    liveEngines.push(engine2)
    const snap = await engine2.getSnapshot()
    expect(snap.roomItems).toEqual([])
    await engine2.close()
    liveEngines.splice(liveEngines.indexOf(engine2), 1)
  })

  it('后台节流 checkpoint 在流式进行中把内存缓冲异步写入磁盘（无需等 onDone）', async () => {
    const engine = new EchoTeamEngine({ libraryPath: lib, emit: () => {} })
    liveEngines.push(engine)
    vi.spyOn(engine as any, 'getClientHolder').mockResolvedValue({ client: {}, runningCount: 0, lastUsedAt: Date.now(), skillRoot: '', serverHandlers: new Map() })
    let releaseTurn!: () => void
    const gate = new Promise<void>(r => { releaseTurn = r })
    runCodexTurnMock.mockImplementation(async (args: any) => {
      for (let i = 1; i <= 30; i++) {
        const t: EchoTurn = { id: 'turn-ckpt-1', userMessage: 'u', startedAt: Date.now(), status: 'running', blocks: [{ kind: 'assistant_text', text: '第' + i + '段中间文本' }] }
        args.onUpdate(t, args.thread)
      }
      await gate
      const doneTurn: EchoTurn = { id: 'turn-ckpt-1', userMessage: 'u', startedAt: Date.now(), durationMs: 10, status: 'done', blocks: [{ kind: 'assistant_text', text: '完成全文' }] }
      args.onUpdate(doneTurn, args.thread)
      return { turn: doneTurn, externalThreadId: 'ext-k', finalText: '完成全文', plan: undefined, status: 'done' }
    })
    await engine.sendUserMessage({ target: 'room', text: '测 checkpoint' })
    await new Promise(r => setTimeout(r, 30))
    expect((engine as any).persistTimer).not.toBeNull()
    ;(engine as any).flushPersistAsync()
    await (engine as any).roomWriteChain
    const roomFile = path.join(lib, '点亮灯火', 'rooms', 'main-items.json')
    const midDisk = JSON.parse(fs.readFileSync(roomFile, 'utf8'))
    expect(midDisk.some((i: any) => i.kind === 'agent' && i.status === 'running' && i.text === '第30段中间文本')).toBe(true)
    releaseTurn()
    const t1 = Date.now()
    while (Date.now() - t1 < 3000) {
      const items = JSON.parse(fs.readFileSync(roomFile, 'utf8'))
      if (items.some((i: any) => i.kind === 'agent' && i.status === 'done' && i.text === '完成全文')) break
      await new Promise(r => setTimeout(r, 20))
    }
    await engine.close()
    liveEngines.splice(liveEngines.indexOf(engine), 1)
  })
})

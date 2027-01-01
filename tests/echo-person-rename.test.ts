import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { EchoEventCard, EchoTodo, TeamRoomItem } from '@shared/echo'
import {
  renamePersonInLibrary, listRecordingSpeakers, findTargetCard,
} from '../electron/lib/echo/person-rename'
import { replaceCardDisplayNames, isSpeakerLabel, applySpeakerDisplayMap, normalizeCardPeopleForDisplay } from '../src/lib/echo-person-rename-text'
import { listPeople, getSpeakerMap, upsertPeople, setSpeakerDisplayName, formatPeopleForPrompt } from '../electron/lib/echo/people-store'
import { writeRecordingTranscript, writeMaterialRecords } from '../electron/lib/echo/recording-store'
import { ensureRoomMeta } from '../electron/lib/echo/team/team-storage'
import { getTeamThreadPath } from '../electron/lib/echo/team/paths'
import { assertInsideEchoDir, getEchoDir, writeJsonAtomic } from '../electron/lib/echo/storage'

function seedCard(lib: string, card: EchoEventCard): void {
  writeJsonAtomic(path.join(assertInsideEchoDir(lib, path.join(getEchoDir(lib), 'cards')), `${card.id}.json`), card)
}

function makeCard(over: Partial<EchoEventCard> = {}): EchoEventCard {
  return {
    id: 'card-1',
    recordingId: 'm1',
    title: 'Harver 的卡片方案讨论',
    summary: 'Harver（为音译待核）提出五种方案，李正补充意见。',
    category: 'event',
    createdAt: '2026-12-31T10:00:00.000Z',
    brief: {
      oneLiner: 'Harver 提出卡片视觉方向',
      keyPoints: ['Harver（音近字待核）强调克制', '说话人4 持有录音豆'],
      decisionsNeeded: ['Harver 与方迪谁先出稿'],
      suggestedNextStep: 'Harver 明天先出草图',
    },
    topics: [{
      title: 'Harver 方案',
      conclusions: ['Harver 认为要简化'],
      pending: ['Harver 报价待定'],
      insights: ['Harver 偏好极简'],
      startSec: 10, endSec: 90,
      ownerAgentId: 'agent-harver', ownerName: 'Harver助手', collaboratorIds: ['sub-1'], collaboratorNames: ['Harver协作者'],
      todos: [{ text: 'Harver 出初稿', owner: 'Harver', due: '周五' }],
    }],
    todos: [{ text: 'Harver 确认排期', owner: 'Harver' }],
    quoteRefs: [{ quote: 'Harver 说话人4 的原话不能动', startSec: 12 }],
    ignoredSummary: 'Harver 点外卖闲聊',
    ...over,
  }
}

function seedBubbleAndThread(lib: string, card: EchoEventCard) {
  ensureRoomMeta(lib, [])
  const now = Date.now()
  const items: TeamRoomItem[] = [
    {
      id: 'ev-item-1', seq: 1, createdAt: now, kind: 'event', authorName: '系统', text: '录音就绪',
      event: { eventId: 'recording:m1', type: 'recording.ready', title: '录音', summary: 's', occurredAt: '2026-12-31T10:00:00.000Z', materialId: 'm1' },
    },
    {
      id: 'agent-item-1', seq: 2, createdAt: now + 1, kind: 'agent', authorId: 'main-assistant', authorName: '主助理',
      text: 'Harver 今天讲了卡片方向，日常那句打动了人。',
      status: 'done',
      resultCardId: card.id,
      childTurn: {
        id: 'turn-summary-1', userMessage: '[主动事件] 录音', startedAt: now, status: 'done',
        blocks: [
          { kind: 'reasoning', text: 'Harver 的推理过程不改' },
          {
            kind: 'tool_group', id: 'tg-1', items: [{
              callId: 'c1', name: 'save_event_card', label: '保存卡片', risk: 'write-own', phase: 'done',
              args: { recording_id: 'm1', title: 'Harver 工具参数不改' }, startedAt: now,
              modelText: 'Harver 工具输出不改',
            }],
          },
          { kind: 'assistant_text', text: 'Harver 今天讲了卡片方向，那句打动人。' },
        ],
      },
    },
    {
      id: 'agent-item-other', seq: 3, createdAt: now + 2, kind: 'agent', authorId: 'main-assistant', authorName: '主助理',
      text: '闲聊里提到 Harver 不改这条（其他轮）', status: 'done',
      childTurn: { id: 'turn-other', userMessage: '闲聊', startedAt: now, status: 'done', blocks: [{ kind: 'assistant_text', text: '闲聊里提到 Harver 不改这条' }] },
    },
    {
      id: 'agent-item-running', seq: 4, createdAt: now + 3, kind: 'agent', authorId: 'main-assistant', authorName: '主助理',
      text: 'Harver 正在输出', status: 'running', resultCardId: card.id,
      childTurn: { id: 'turn-running', userMessage: '', startedAt: now, status: 'running', blocks: [{ kind: 'assistant_text', text: 'Harver 正在输出' }] },
    },
  ]
  writeJsonAtomic(path.join(getEchoDir(lib), 'rooms', 'main-items.json'), items)

  const thread = {
    id: 'room-main-assistant', agentId: 'main-assistant', scope: 'room' as const, title: '主助理群聊线程',
    lastRoomSeqDelivered: 0, createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(),
    history: [
      { role: 'user', content: 'Harver 相关用户发言不改' },
      { role: 'assistant', content: 'Harver 历史回复同步替换' },
      { role: 'tool', tool_call_id: 'c1', name: 'save_event_card', content: 'Harver 工具返回不改' },
    ],
    turns: [
      items[1].childTurn!,
      (items[2] as TeamRoomItem).childTurn!,
      {
        id: 'turn-summary-2', userMessage: '[主动事件] 重跑', startedAt: now, status: 'done',
        blocks: [
          { kind: 'assistant_text', text: 'Harver 第二轮重跑摘要也引用 speaker' },
          { kind: 'tool_group', id: 'tg-2', items: [{ callId: 'c2', name: 'get_transcript', label: '读稿', risk: 'read', phase: 'done', args: { recording_id: 'm1' }, startedAt: now }] },
        ],
      },
    ],
  }
  writeJsonAtomic(getTeamThreadPath(lib, thread.id), thread)
  return { items, thread }
}

describe('person-rename：GUI/通用改名只改展示层，绝不改原话与 transcript', () => {
  let lib: string
  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-person-rename-'))
  })
  afterEach(() => { fs.rmSync(lib, { recursive: true, force: true }) })

  it('isSpeakerLabel 识别说话人N / speaker N 格式', () => {
    expect(isSpeakerLabel('说话人4')).toBe(true)
    expect(isSpeakerLabel('说话人 12')).toBe(true)
    expect(isSpeakerLabel('speaker 2')).toBe(true)
    expect(isSpeakerLabel('Harver')).toBe(false)
    expect(isSpeakerLabel('李正')).toBe(false)
  })

  it('renamePersonInLibrary：更新卡片展示字段与 todos.json，quoteRefs、evidenceQuote、transcript.json 字节完全不变', () => {
    const card = makeCard()
    seedCard(lib, card)
    seedBubbleAndThread(lib, card)
    upsertPeople(lib, [{ name: 'Harver 工具参数不改', note: '无关同名不碰' }])
    const cardPath = path.join(getEchoDir(lib), 'cards', 'card-1.json')
    const originalCardRaw = JSON.parse(fs.readFileSync(cardPath, 'utf8'))

    const transcriptDir = path.join(getEchoDir(lib), 'recordings', 'm1')
    fs.mkdirSync(transcriptDir, { recursive: true })
    writeMaterialRecords(lib, [{
      id: 'm1', title: '测试录音', fileName: 'a.m4a', format: 'm4a', sizeBytes: 10, durationSec: 100,
      sourceType: 'pick', status: 'ready', provider: 'p', model: 'm', summary: '', tags: [], cardIds: ['card-1'], createdAt: new Date().toISOString(),
    }])
    writeRecordingTranscript(lib, {
      recordingId: 'm1', title: '测试录音', sourceType: 'pick', provider: 'p', model: 'm', durationSec: 100,
      createdAt: new Date().toISOString(),
      segments: [
        { index: 1, startSec: 0, endSec: 5, speaker: '说话人4', text: '我是Harver，原话不动' },
        { index: 2, startSec: 5, endSec: 10, speaker: '说话人2', text: '李正插话' },
      ],
    })
    const transcriptPath = path.join(transcriptDir, 'transcript.json')
    const transcriptBefore = fs.readFileSync(transcriptPath)

    const todos: EchoTodo[] = [
      { id: 'td-1', text: 'Harver 出初稿', done: true, owner: 'Harver', created_at: '2026-12-01T00:00:00.000Z', card_id: 'card-1', source_recording_id: 'm1' },
      { id: 'td-2', text: '其他卡 Harver 待办不改', done: false, owner: 'Harver', created_at: '2026-12-01T00:00:00.000Z', card_id: 'other-card' },
    ]
    writeJsonAtomic(path.join(getEchoDir(lib), 'todos.json'), todos)

    const res = renamePersonInLibrary(lib, { cardId: 'card-1', materialId: 'm1', from: 'Harver', to: '哈珀', note: '外部顾问', rememberAlias: true })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.replacedCount).toBeGreaterThan(5)

    const afterRaw = fs.readFileSync(cardPath, 'utf8')
    const afterCard: EchoEventCard & Record<string, unknown> = JSON.parse(afterRaw)
    // 原话与逐字稿字节不变
    expect(fs.readFileSync(transcriptPath)).toEqual(transcriptBefore)
    expect(afterCard.quoteRefs).toEqual(originalCardRaw.quoteRefs)
    expect(Buffer.from(JSON.stringify(afterCard.quoteRefs), 'utf8').equals(Buffer.from(JSON.stringify(originalCardRaw.quoteRefs), 'utf8'))).toBe(true)
    // 卡片正文、brief、topics、todos、ignoredSummary 人名全部替换
    expect(afterCard.title).toBe('哈珀 的卡片方案讨论')
    expect(afterCard.summary).toContain('哈珀')
    expect(afterCard.brief!.oneLiner).toContain('哈珀')
    expect(afterCard.brief!.keyPoints![0]).toContain('哈珀')
    expect(afterCard.brief!.keyPoints![1]).toBe('说话人4 持有录音豆')
    expect(afterCard.topics![0].todos![0]).toEqual({ text: '哈珀 出初稿', owner: '哈珀', due: '周五' })
    expect(afterCard.todos![0].owner).toBe('哈珀')
    expect(afterCard.ignoredSummary).toBe('哈珀 点外卖闲聊')
    expect(afterCard.updatedAt).not.toBe(card.createdAt)
    // 团队 Agent 负责人字段与时间区间不动
    expect(afterCard.topics![0].ownerAgentId).toBe('agent-harver')
    expect(afterCard.topics![0].ownerName).toBe('Harver助手')
    expect(afterCard.topics![0].collaboratorIds).toEqual(['sub-1'])
    expect(afterCard.topics![0].collaboratorNames).toEqual(['Harver协作者'])
    expect(afterCard.topics![0].startSec).toBe(10)
    expect(afterCard.topics![0].endSec).toBe(90)
    expect(afterCard.id).toBe('card-1')
    expect(afterCard.createdAt).toBe(card.createdAt)

    // todos.json 只改 card_id 匹配项且保留 done
    const afterTodos: EchoTodo[] = JSON.parse(fs.readFileSync(path.join(getEchoDir(lib), 'todos.json'), 'utf8'))
    expect(afterTodos[0]).toEqual({ ...todos[0], text: '哈珀 出初稿', owner: '哈珀' })
    expect(afterTodos[1]).toEqual(todos[1])

    // 词表 alias 记忆 + 非说话人标签不写 speakerMap
    const people = listPeople(lib)
    const haEntry = people.find(p => p.name === '哈珀')!
    expect(haEntry.aliases).toContain('Harver')
    expect(haEntry.note).toBe('外部顾问')
    expect(haEntry.source).toBe('rename-gui')
    expect(getSpeakerMap(lib, 'm1')).toEqual({})

    // 摘要气泡：只改目标轮 assistant_text 与 item.text，不改工具块/reasoning/其他轮/running 轮
    const roomItems: TeamRoomItem[] = JSON.parse(fs.readFileSync(path.join(getEchoDir(lib), 'rooms', 'main-items.json'), 'utf8'))
    const target = roomItems.find(i => i.id === 'agent-item-1')!
    expect(target.text).toBe('哈珀 今天讲了卡片方向，日常那句打动了人。')
    expect(target.childTurn!.blocks[2]).toEqual({ kind: 'assistant_text', text: '哈珀 今天讲了卡片方向，那句打动人。' })
    expect(target.childTurn!.blocks[0]).toEqual({ kind: 'reasoning', text: 'Harver 的推理过程不改' })
    expect((target.childTurn!.blocks[1] as any).items[0].args.title).toBe('Harver 工具参数不改')
    expect(roomItems.find(i => i.id === 'agent-item-other')!.text).toBe('闲聊里提到 Harver 不改这条（其他轮）')
    expect(roomItems.find(i => i.id === 'agent-item-running')!.text).toBe('Harver 正在输出')

    // 团队线程持久化文件同样更新
    const threadAfter = JSON.parse(fs.readFileSync(getTeamThreadPath(lib, 'room-main-assistant'), 'utf8'))
    expect(threadAfter.turns[0].blocks[2].text).toContain('哈珀')
    expect(threadAfter.turns[1].blocks[0].text).toBe('闲聊里提到 Harver 不改这条')
    // 无 anchor 但通过工具参数 recording_id 关联到本录音的 turn 也被更新
    expect(threadAfter.turns[2].blocks[0].text).toContain('哈珀')
    // thread.history 仅 assistant 消息同步替换，user / tool 内容保持原样
    expect(threadAfter.history[0].content).toBe('Harver 相关用户发言不改')
    expect(threadAfter.history[1].content).toBe('哈珀 历史回复同步替换')
    expect(threadAfter.history[2].content).toBe('Harver 工具返回不改')
  })

  it('说话人标签改名：只写当前录音 speakerMap（老板「我」提示），不进全局 aliases，正文与显示名映射同步', () => {
    const card = makeCard()
    seedCard(lib, card)
    setSpeakerDisplayName(lib, 'm1', '说话人4', '我')
    setSpeakerDisplayName(lib, 'm1', '说话人4', '李正') // 旧显示名是李正
    const res = renamePersonInLibrary(lib, { materialId: 'm1', from: '说话人4', to: '老板', rememberAlias: true })
    expect(res.ok).toBe(true)
    expect(getSpeakerMap(lib, 'm1')['说话人4']).toBe('老板')
    expect(listPeople(lib).find(p => p.name === '老板')?.aliases || []).not.toContain('说话人4')
    expect(res.ok && res.card?.brief?.keyPoints[1]).toBe('老板 持有录音豆')

    // 再测老板「我」格式化的提示由 formatPeopleForPrompt 提供
    setSpeakerDisplayName(lib, 'm1', '说话人4', '我')
    expect(formatPeopleForPrompt(lib, { materialId: 'm1' })).toContain('说话人4 → 老板本人（摘要中自然用「你」指代，无需解释推断依据）')
  })

  it('非说话人原显示名改名时同步更新 speakerMap 中指向旧显示名的条目；rememberAlias=false 不加别名', () => {
    setSpeakerDisplayName(lib, 'm1', '说话人6', 'Harver')
    const res = renamePersonInLibrary(lib, { materialId: 'm1', from: 'Harver', to: '哈珀', rememberAlias: false })
    expect(res.ok).toBe(true)
    expect(getSpeakerMap(lib, 'm1')['说话人6']).toBe('哈珀')
    expect(listPeople(lib).find(p => p.name === '哈珀')?.aliases || []).not.toContain('Harver')
  })

  it('按 materialId 无 cardId 时定位最新一张卡；cardId 不存在或参数为空返回 ok:false 不抛异常', () => {
    const c1 = makeCard({ id: 'card-old', createdAt: '2026-12-01T00:00:00.000Z' })
    const c2 = makeCard({ id: 'card-new', createdAt: '2026-12-30T00:00:00.000Z' })
    seedCard(lib, c1)
    seedCard(lib, c2)
    expect(findTargetCard(lib, { recordingId: 'm1' })?.id).toBe('card-new')
    const r1 = renamePersonInLibrary(lib, { materialId: 'm1', from: 'Harver', to: '哈珀' })
    expect(r1.ok && r1.card?.id).toBe('card-new')
    expect(findTargetCard(lib, { cardId: 'card-old' })?.title).toContain('Harver')

    const bad1 = renamePersonInLibrary(lib, { cardId: 'no-such-card', from: 'a', to: 'b' })
    expect(bad1).toEqual({ ok: false, error: expect.any(String) })
    const bad2 = renamePersonInLibrary(lib, { from: '  ', to: 'b' })
    expect(bad2.ok).toBe(false)
    const bad3 = renamePersonInLibrary(lib, { from: 'a', to: '  ' })
    expect(bad3.ok).toBe(false)
    const bad4 = renamePersonInLibrary(lib, undefined as any)
    expect(bad4.ok).toBe(false)
  })

  it('deps 回调（引擎内存缓存与落盘钩子）被调用而不是绕过引擎直写 room items', () => {
    const card = makeCard()
    seedCard(lib, card)
    seedBubbleAndThread(lib, card)
    const patched: Array<{ id: string; patch: any }> = []
    const savedThreads: string[] = []
    const res = renamePersonInLibrary(lib, { cardId: 'card-1', from: 'Harver', to: '哈珀' }, {
      readRoomItems: () => JSON.parse(fs.readFileSync(path.join(getEchoDir(lib), 'rooms', 'main-items.json'), 'utf8')),
      patchRoomItem: (id, patch) => patched.push({ id, patch }),
      saveThread: t => savedThreads.push(t.id),
    })
    expect(res.ok).toBe(true)
    expect(patched.map(p => p.id)).toContain('agent-item-1')
    expect(savedThreads).toContain('room-main-assistant')
    // 因为传了 patchRoomItem，standalone 函数不会直接写 main-items.json（交由引擎 patchRoom 落盘）
    const diskItems: TeamRoomItem[] = JSON.parse(fs.readFileSync(path.join(getEchoDir(lib), 'rooms', 'main-items.json'), 'utf8'))
    expect(diskItems.find(i => i.id === 'agent-item-1')!.text).toContain('Harver')
  })

  it('listRecordingSpeakers 合并逐字稿标签与 speakerMap 返回显示名；纯函数 replaceCardDisplayNames 不改 quoteRefs 引用', () => {
    seedCard(lib, makeCard())
    writeRecordingTranscript(lib, {
      recordingId: 'm1', title: 't', sourceType: 'pick', provider: 'p', model: 'm', durationSec: 10, createdAt: new Date().toISOString(),
      segments: [
        { index: 1, startSec: 0, endSec: 5, speaker: '说话人4', text: '你好' },
        { index: 2, startSec: 5, endSec: 10, speaker: '说话人2', text: '嗯' },
        { index: 3, startSec: 10, endSec: 12, speaker: '说话人4', text: '再说' },
      ],
    })
    setSpeakerDisplayName(lib, 'm1', '说话人4', '哈珀')
    expect(listRecordingSpeakers(lib, 'm1')).toEqual([
      { label: '说话人4', displayName: '哈珀' },
      { label: '说话人2', displayName: '说话人2' },
    ])
    expect(listRecordingSpeakers(lib, 'invalid id/../')).toEqual([])

    const card = makeCard({ evidenceQuote: 'Harver 证据字段不在白名单' } as any)
    const out = replaceCardDisplayNames(card, 'Harver', '哈珀', '2027-01-01T00:00:00.000Z')
    expect(out.card.quoteRefs).toBe(card.quoteRefs)
    expect((out.card as any).evidenceQuote).toBe('Harver 证据字段不在白名单')
  })

  it('applySpeakerDisplayMap：key 长度降序防「说话人1」拆坏「说话人11」，空 key/非字符串忽略，非字符串或空 map 原样返回', () => {
    expect(applySpeakerDisplayMap('说话人11 与 说话人1', { '说话人1': '甲', '说话人11': '乙' })).toBe('乙 与 甲')
    expect(applySpeakerDisplayMap('说话人1 原话', { '': '坏', '说话人1': undefined as any })).toBe('说话人1 原话')
    expect(applySpeakerDisplayMap('原文')).toBe('原文')
    expect(applySpeakerDisplayMap('原文', {})).toBe('原文')
    expect(applySpeakerDisplayMap(undefined as any, { a: 'b' })).toBeUndefined()
  })

  it('normalizeCardPeopleForDisplay：speakerMap「我」→「老板」第三人称、别名按长度降序归一，quoteRefs/ownerAgent 与 updatedAt 不动', () => {
    const card = makeCard({ updatedAt: '2026-12-31T11:00:00.000Z' })
    card.title = '说话人11 与 邦迪邦迪 的讨论'
    card.brief!.keyPoints = ['邦迪邦迪 发言，邦迪 也说了']
    card.draftMarkdown = '邦迪邦迪 草稿不改'
    const out = normalizeCardPeopleForDisplay(
      card,
      [{ name: '方笛', aliases: ['邦迪邦迪', '邦迪', '方'], updatedAt: '' }],
      { '说话人11': '我', '说话人1': '方笛' },
    )
    expect(out.title).toBe('老板 与 方笛 的讨论')
    expect(out.brief!.keyPoints).toEqual(['方笛 发言，方笛 也说了'])
    expect(out.quoteRefs).toEqual(card.quoteRefs)
    expect(out.draftMarkdown).toBe('邦迪邦迪 草稿不改')
    expect(out.updatedAt).toBe('2026-12-31T11:00:00.000Z')
  })

  it('改名同步重写卡片同名 .md 副本且与 .json 一致、原话引用区仍保留原引用', () => {
    const card = makeCard()
    seedCard(lib, card)
    fs.writeFileSync(path.join(getEchoDir(lib), 'cards', 'card-1.md'), '旧 md 内容', 'utf8')
    const res = renamePersonInLibrary(lib, { cardId: 'card-1', from: 'Harver', to: '哈珀' })
    expect(res.ok).toBe(true)
    const md = fs.readFileSync(path.join(getEchoDir(lib), 'cards', 'card-1.md'), 'utf8')
    expect(md).not.toBe('旧 md 内容')
    expect(md).toContain('# 哈珀 的卡片方案讨论')
    expect(md).toContain('Harver 说话人4 的原话不能动')
    expect(md).toContain('负责人：@Harver助手')
  })
})


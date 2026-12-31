import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  listOwnerFacts, setOwnerFactStatus, deleteOwnerFact, addPendingOwnerFactCandidates,
} from '@electron/lib/echo/owner-facts'
import {
  normalizeQuoteText, isQuoteInTranscript,
} from '@electron/lib/echo/transcript-quote'
import type { TranscriptSegment } from '@shared/echo'

describe('owner-facts 候选确认制存储', () => {
  let lib: string
  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-owner-facts-'))
  })
  afterEach(() => {
    fs.rmSync(lib, { recursive: true, force: true })
  })

  it('候选写入为 pending 并落盘到 点亮灯火/owner-facts.json，同 topicKey+fact 规范化去重', () => {
    const r1 = addPendingOwnerFactCandidates(lib, 'rec-1', [
      { topicKey: 'identity.role', category: 'identity', fact: '老板是快手 AI Agent 产品经理', evidenceQuote: '我管产品线这块', startSec: 12 },
      { topicKey: 'identity.role', category: 'identity', fact: '老板是快手AI Agent产品经理', evidenceQuote: '我管产品线这块', startSec: 12 },
    ])
    expect(r1.added).toHaveLength(1)
    expect(r1.added[0].status).toBe('pending')
    expect(r1.added[0].evidence).toEqual({ recordingId: 'rec-1', startSec: 12, quote: '我管产品线这块' })

    const file = path.join(lib, '点亮灯火', 'owner-facts.json')
    expect(fs.existsSync(file)).toBe(true)
    expect(listOwnerFacts(lib)).toHaveLength(1)

    // 同 topicKey 同 fact 再次提交不重复；不同 fact 可新增候选
    const r2 = addPendingOwnerFactCandidates(lib, 'rec-1', [
      { topicKey: 'identity.role', category: 'identity', fact: '老板是 快手 AI-Agent 产品经理', evidenceQuote: '我管产品线这块', startSec: 12 },
      { topicKey: 'pref.sleep', category: 'habit', fact: '老板习惯晚睡', evidenceQuote: '我一般两点睡', startSec: 80 },
    ])
    expect(r2.added).toHaveLength(1)
    expect(listOwnerFacts(lib)).toHaveLength(2)
  })

  it('确认新 fact 时旧 confirmed 被移除并记 supersedesId，confirmedAt 写入；rejected 与删除生效', () => {
    const { added } = addPendingOwnerFactCandidates(lib, 'rec-1', [
      { topicKey: 'goal.2027', category: 'goal', fact: '老板今年目标是做独立产品', evidenceQuote: '今年我想自己出来做', startSec: 100 },
      { topicKey: 'goal.2027', category: 'goal', fact: '老板今年目标转为深耕现岗位', evidenceQuote: '今年我打算先不动', startSec: 200 },
      { topicKey: 'pref.tea', category: 'preference', fact: '老板喜欢喝茶', evidenceQuote: '我爱喝茶', startSec: 300 },
    ])
    const s1 = setOwnerFactStatus(lib, added[0].id, 'confirmed')
    expect(s1.find(f => f.id === added[0].id)?.status).toBe('confirmed')
    expect(s1.find(f => f.id === added[0].id)?.confirmedAt).toBeTruthy()

    const s2 = setOwnerFactStatus(lib, added[1].id, 'confirmed')
    expect(s2.some(f => f.id === added[0].id)).toBe(false)
    const cur = s2.find(f => f.id === added[1].id)!
    expect(cur.status).toBe('confirmed')
    expect(cur.supersedesId).toBe(added[0].id)

    const s3 = setOwnerFactStatus(lib, added[2].id, 'rejected')
    expect(s3.find(f => f.id === added[2].id)?.status).toBe('rejected')

    const s4 = deleteOwnerFact(lib, added[2].id)
    expect(s4.some(f => f.id === added[2].id)).toBe(false)
    expect(listOwnerFacts(lib)).toHaveLength(1)

    // 无效参数/不存在 id 不报错不破坏数据
    expect(setOwnerFactStatus(lib, 'missing', 'confirmed')).toHaveLength(1)
  })
})

describe('逐字稿引文规范化与真实性匹配', () => {
  const segs: TranscriptSegment[] = [
    { index: 1, startSec: 10, endSec: 14, speaker: '说话人1', text: '我觉得，这个方案（PDE）可以先跑起来！' },
    { index: 2, startSec: 14, endSec: 18, speaker: '说话人1', text: '但是１月４号之前得把原型做出来。' },
    { index: 3, startSec: 18, endSec: 22, speaker: '说话人2', text: '同步杨海洋的事情我们另说。' },
    { index: 4, startSec: 65, endSec: 70, speaker: '说话人1', text: '我习惯晚上两点以后才睡。' },
  ]

  it('去标点/空白/全半角规范化，允许句内子串与相邻同 speaker 句拼接', () => {
    expect(normalizeQuoteText('ＰＤＥ， 方案！')).toBe(normalizeQuoteText('pde方案'))
    expect(isQuoteInTranscript(segs, '这个方案(PDE)可以先跑起来')).toBe(true)
    // 跨相邻同 speaker 两句拼接
    expect(isQuoteInTranscript(segs, '可以先跑起来！但是1月4号之前得把原型做出来')).toBe(true)
    // 不能跨 speaker 拼句
    expect(isQuoteInTranscript(segs, '把原型做出来同步杨海洋')).toBe(false)
    // 编造内容拒绝
    expect(isQuoteInTranscript(segs, '我们决定立刻让杨海洋负责采购')).toBe(false)
  })

  it('startSec 附近窗口与整篇容错', () => {
    expect(isQuoteInTranscript(segs, '我习惯晚上两点以后才睡', { startSec: 67, windowSec: 60 })).toBe(true)
    expect(isQuoteInTranscript(segs, '我习惯晚上两点以后才睡', { startSec: 400, windowSec: 60 })).toBe(true)
    expect(isQuoteInTranscript(segs, '根本不存在的原话', { startSec: 67, windowSec: 60 })).toBe(false)
  })
})

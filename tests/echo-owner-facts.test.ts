import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EchoEventCard, TeamRoomItem } from '@shared/echo'
import { deleteOwnerFact, listOwnerFacts, setOwnerFactStatus, subscribeOrganizedChanged, type EchoOwnerFact } from '@/lib/echo-owner-facts'
import { getCardOneLiner, getResultCardId, getTodoCardId, getTodoDueLabel, partitionQuoteRefs, sortTopicsNeedsUserFirst, todoMatchesCard } from '@/lib/echo-digest-helpers'

const sampleFact: EchoOwnerFact = {
  id: 'f1', topicKey: 'identity.role', fact: '老板是产品经理', category: 'role', status: 'pending',
  evidence: { recordingId: 'm1', startSec: 65, quote: '我负责产品方案' }, createdAt: '2026-12-31T00:00:00Z',
}

afterEach(() => {
  delete (window as unknown as { api?: unknown }).api
  vi.restoreAllMocks()
})

describe('echo-owner-facts typed bridge', () => {
  it('window.api 不存在或方法缺失时返回空数组 / noop，不抛错', async () => {
    expect(await listOwnerFacts()).toEqual([])
    expect(await setOwnerFactStatus('f1', 'confirmed')).toEqual([])
    expect(await deleteOwnerFact('f1')).toEqual([])
    const unsub = subscribeOrganizedChanged(() => {})
    expect(typeof unsub).toBe('function')
    expect(() => unsub()).not.toThrow()

    ;(window as unknown as { api: Record<string, unknown> }).api = {}
    expect(await listOwnerFacts()).toEqual([])
    expect(() => subscribeOrganizedChanged(() => {})()).not.toThrow()
  })

  it('preload 提供接口时正确透传参数与取消订阅', async () => {
    const facts = [sampleFact]
    const setSpy = vi.fn(async () => [{ ...sampleFact, status: 'confirmed' as const }])
    const delSpy = vi.fn(async () => [])
    let cbHolder: ((p: { cardId?: string }) => void) | null = null
    const unsubSpy = vi.fn()
    ;(window as unknown as { api: Record<string, unknown> }).api = {
      echoListOwnerFacts: vi.fn(async () => facts),
      echoSetOwnerFactStatus: setSpy,
      echoDeleteOwnerFact: delSpy,
      onEchoOrganizedChanged: vi.fn((cb: (p: { cardId?: string }) => void) => { cbHolder = cb; return unsubSpy }),
    }

    expect(await listOwnerFacts()).toEqual(facts)
    const confirmed = await setOwnerFactStatus('f1', 'confirmed')
    expect(setSpy).toHaveBeenCalledWith('f1', 'confirmed')
    expect(confirmed[0].status).toBe('confirmed')
    expect(await deleteOwnerFact('f1')).toEqual([])
    expect(delSpy).toHaveBeenCalledWith('f1')

    const cb = vi.fn()
    const unsub = subscribeOrganizedChanged(cb)
    cbHolder!({ cardId: 'c1' })
    expect(cb).toHaveBeenCalledWith({ cardId: 'c1' })
    unsub()
    expect(unsubSpy).toHaveBeenCalled()
  })

  it('后端 IPC reject 时优雅兜底不抛出未处理异常', async () => {
    ;(window as unknown as { api: Record<string, unknown> }).api = {
      echoListOwnerFacts: vi.fn(async () => { throw new Error('ipc down') }),
      onEchoOrganizedChanged: vi.fn(() => { throw new Error('no channel') }),
    }
    expect(await listOwnerFacts()).toEqual([])
    expect(() => subscribeOrganizedChanged(() => {})()).not.toThrow()
  })
})

describe('echo-digest-helpers 结构兼容与兜底', () => {
  it('resultCardId 顶层优先、其次 event.resultCardId，缺省返回 undefined', () => {
    const top = { id: 'i1', resultCardId: 'c-top', event: { resultCardId: 'c-ev' } } as unknown as TeamRoomItem
    const evOnly = { id: 'i2', event: { resultCardId: 'c-ev' } } as unknown as TeamRoomItem
    expect(getResultCardId(top)).toBe('c-top')
    expect(getResultCardId(evOnly)).toBe('c-ev')
    expect(getResultCardId({ id: 'i3' } as TeamRoomItem)).toBeUndefined()
  })

  it('todo 兼容 card_id 与 cardId，due 兼容 due 与 remind_at', () => {
    const base = { id: 't1', text: 'todo', done: false, created_at: 'x' }
    expect(getTodoCardId({ ...base, card_id: 'c1' } as never)).toBe('c1')
    expect(getTodoCardId({ ...base, cardId: 'c2' } as never)).toBe('c2')
    expect(getTodoDueLabel({ ...base, due: '1月4日' } as never)).toBe('1月4日')
    expect(getTodoDueLabel({ ...base, remind_at: '2027-01-04' } as never)).toBe('2027-01-04')
  })

  it('todoMatchesCard 优先按卡片 ID 匹配，无卡片 ID 时回退来源录音 ID', () => {
    const card = { id: 'c1', recordingId: 'm1', title: '', summary: '', category: 'event', createdAt: '' } as EchoEventCard
    expect(todoMatchesCard({ id: 'a', text: '', done: false, created_at: '', card_id: 'c1' } as never, card)).toBe(true)
    expect(todoMatchesCard({ id: 'b', text: '', done: false, created_at: '', source_recording_id: 'm1' } as never, card)).toBe(true)
    expect(todoMatchesCard({ id: 'c', text: '', done: false, created_at: '', card_id: 'other', source_recording_id: 'm1' } as never, card)).toBe(false)
  })

  it('brief 缺失时 oneLiner 回退 summary，话题 needs_user 稳定置顶，quoteRefs 按时间段归属不重复', () => {
    const card: EchoEventCard & { brief?: { oneLiner: string; keyPoints: string[] } } = {
      id: 'c1', title: '卡', summary: '兜底摘要', category: 'event', createdAt: '2026-12-31T00:00:00Z',
      topics: [
        { title: '普通话题', status: 'in_progress', startSec: 0, endSec: 100 },
        { title: '分歧话题', status: 'needs_user', startSec: 120, endSec: 200 },
        { title: '收尾话题', status: 'done', startSec: 210, endSec: 300 },
      ],
      quoteRefs: [
        { startSec: 130, quote: '这句待定' },
        { startSec: 50, quote: '普通话题原话' },
        { startSec: 500, quote: '区间外原话' },
      ],
    }
    expect(getCardOneLiner(card)).toBe('兜底摘要')
    card.brief = { oneLiner: '一句话研判', keyPoints: ['要点1'] }
    expect(getCardOneLiner(card)).toBe('一句话研判')

    expect(sortTopicsNeedsUserFirst(card.topics).map(t => t.title)).toEqual(['分歧话题', '普通话题', '收尾话题'])
    const { byTopicTitle, rest } = partitionQuoteRefs(card)
    expect(byTopicTitle.get('分歧话题')).toEqual([{ startSec: 130, quote: '这句待定' }])
    expect(byTopicTitle.get('普通话题')).toEqual([{ startSec: 50, quote: '普通话题原话' }])
    expect(rest).toEqual([{ startSec: 500, quote: '区间外原话' }])
  })
})

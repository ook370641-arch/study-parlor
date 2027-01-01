import { describe, expect, it } from 'vitest'
import type { EchoEventCard, EchoTodo, EchoTopic } from '@shared/echo'
import {
  buildCardQuoteText, buildSegmentQuoteText, buildTodoQuoteText, buildTopicQuoteText,
  findTopicIndexForTodo, normalizeAssetText, partitionCardTodos, todoMatchesTopic,
} from '@/lib/echo-asset-helpers'
import { sortTopicsNeedsUserFirst } from '@/lib/echo-digest-helpers'

function makeCard(overrides?: Partial<EchoEventCard>): EchoEventCard {
  return {
    id: 'c1',
    recordingId: 'm-1',
    title: '午餐长聊整理卡',
    summary: '一句话总结',
    category: 'event',
    createdAt: '2026-12-30T10:00:00Z',
    brief: { oneLiner: '主线一句话研判', keyPoints: ['要点一', '要点二'], decisionsNeeded: ['拍板 A 还是 B'] },
    topics: [
      { title: '普通话题甲', status: 'in_progress', startSec: 60, endSec: 180, conclusions: ['结论 **加粗** 句子'], todos: [{ text: '做原型 MVP', due: '1月4日前' }, { text: '纯文本未入清单事项', owner: '方迪' }] },
      { title: '拍板话题乙', status: 'needs_user', startSec: 200, endSec: 300, pending: ['价格怎么定'], todos: [{ text: '确认订阅方案' }] },
      { title: '同名重复话题', status: 'done' },
      { title: '同名重复话题', status: 'done' },
    ],
    todos: [{ text: '卡级单独待办' }],
    ...overrides,
  } as EchoEventCard
}

function todo(partial: Partial<EchoTodo> & { id: string; text: string }): EchoTodo {
  return { done: false, created_at: '2026-12-30T10:00:00Z', ...partial }
}

describe('echo-asset-helpers 待办归属纯函数', () => {
  it('normalizeAssetText 去标点空白、全半角统一并转小写', () => {
    expect(normalizeAssetText('  Hello，世界！（A/B） ')).toBe(normalizeAssetText('hello世界ab'))
    expect(normalizeAssetText('Ｖｉｂｅ Ｃｏｄｉｎｇ')).toBe('vibecoding')
  })

  it('todoMatchesTopic 优先 source_key 原始下标（不受 needs_user 置顶排序影响）', () => {
    const card = makeCard()
    const sorted = sortTopicsNeedsUserFirst(card.topics)
    expect(sorted[0].title).toBe('拍板话题乙') // 排序后置顶是原始 index 1
    const t = todo({ id: 't1', text: '做原型 MVP', card_id: 'c1', source_key: 'c1:topic:0:0', topic_title: '普通话题甲' })
    expect(todoMatchesTopic(t, card.topics![0], 0, card)).toBe(true)
    expect(todoMatchesTopic(t, card.topics![1], 1, card)).toBe(false)
    // source_key 优先于 topic_title：即使 title 写错也按 source_key 归属
    const mismatchedTitle = { ...t, topic_title: '拍板话题乙' }
    expect(todoMatchesTopic(mismatchedTitle, card.topics![0], 0, card)).toBe(true)
  })

  it('todoMatchesTopic topic_title 分支与文本兜底、跨卡不误配', () => {
    const card = makeCard()
    const byTitle = todo({ id: 't2', text: '改写过的文本', card_id: 'c1', topic_title: ' 普通话题甲 ' })
    expect(todoMatchesTopic(byTitle, card.topics![0], 0, card)).toBe(true)
    expect(todoMatchesTopic(byTitle, card.topics![1], 1, card)).toBe(false)

    // 无 topic_title 时按 topic.todos 文本兜底
    const byText = todo({ id: 't3', text: '确认订阅方案！', card_id: 'c1' })
    expect(todoMatchesTopic(byText, card.topics![1], 1, card)).toBe(true)

    // 指向别的话题 topic_title 时不落入文本兜底
    const otherTopicTitle = todo({ id: 't4', text: '确认订阅方案', card_id: 'c1', topic_title: '别的topic' })
    expect(todoMatchesTopic(otherTopicTitle, card.topics![1], 1, card)).toBe(false)

    // 不属于该卡的待办一律 false（即便 source_key 偶然匹配也要 card_id 一致）
    const otherCard = todo({ id: 't5', text: '做原型 MVP', card_id: 'other-card' })
    expect(todoMatchesTopic(otherCard, card.topics![0], 0, card)).toBe(false)
  })

  it('partitionCardTodos 总数守恒、id 不重复、source_key 精确、多义文本入 unmatched、纯文本行动项去重兜底', () => {
    const card = makeCard()
    const todos: EchoTodo[] = [
      todo({ id: 'td-a', text: '确认订阅方案', card_id: 'c1', source_key: 'c1:topic:1:0', topic_title: '拍板话题乙' }),
      todo({ id: 'td-b', text: '做原型 MVP', card_id: 'c1', topic_title: '普通话题甲', source_key: 'c1:topic:0:0' }),
      // 与主题文本相同但指向不存在下标且模糊匹配唯一话题 → 文本兜底进话题桶
      todo({ id: 'td-c', text: '确认订阅方案', card_id: 'c1' }), // 重复文本无 topic_title：模糊匹配唯一话题乙
      // 两个话题下若有同文本会造成多义：构造双话题同名行动文本测试
      todo({ id: 'td-other', text: '完全不相关的录音讨论待办', card_id: 'c1', source_key: 'c1:card:0' }),
      todo({ id: 'td-other-card', text: '别的卡的待办', card_id: 'c-other' }),
    ]
    // 给两个话题加同名行动文本制造多义
    const multiCard = makeCard({
      topics: [
        { title: '话题A', todos: [{ text: '共同动作' }] },
        { title: '话题B', todos: [{ text: '共同动作' }] },
      ],
    })
    const multiRes = partitionCardTodos(multiCard, [todo({ id: 'm1', text: '共同动作', card_id: 'c1' })])
    expect(multiRes.byTopicIndex.size).toBe(0)
    expect(multiRes.unmatched.map(t => t.id)).toEqual(['m1'])
    // m1 文本已在 unmatched 展示，两个话题的纯文本兜底都不重复再画
    expect(multiRes.uncoveredTopicTexts.size).toBe(0)

    const res = partitionCardTodos(card, todos)
    const allBucketed = [...res.byTopicIndex.values()].flat()
    expect(allBucketed.length + res.unmatched.length).toBe(todos.filter(t => t.id !== 'td-other-card').length)
    const ids = [...allBucketed, ...res.unmatched].map(t => t.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(res.byTopicIndex.get(1)?.map(t => t.id)).toContain('td-a')
    expect(res.byTopicIndex.get(0)?.map(t => t.id)).toContain('td-b')
    expect(res.unmatched.map(t => t.id)).toEqual(['td-other'])
    // 话题 0 的「纯文本未入清单事项」未进 todos.json → 进入 uncoveredTopicTexts；「做原型 MVP」已有真实 td-b 不重复
    const plain0 = res.uncoveredTopicTexts.get(0) || []
    expect(plain0.map(p => p.text)).toEqual(['纯文本未入清单事项'])
    expect(res.uncoveredTopicTexts.get(1)).toBeUndefined()
  })

  it('findTopicIndexForTodo 用原始 card.topics 下标', () => {
    const card = makeCard()
    const t = todo({ id: 'x', text: '做原型 MVP', card_id: 'c1', source_key: 'c1:topic:0:0' })
    expect(findTopicIndexForTodo(t, card)).toBe(0)
  })
})

describe('引用文本构造函数', () => {
  it('buildTodoQuoteText 包含正文、已完成态、截止/负责人/出处与录音，缺失字段不出现 undefined 或空行', () => {
    const card = makeCard()
    const t = todo({ id: '1', text: '交方案', done: true, due: '周五前', owner: '老板' })
    const s = buildTodoQuoteText(t, { card, topic: card.topics![0], materialTitle: '午餐录音' })
    const lines = s.split('\n')
    expect(lines[0]).toBe('【待办】交方案（已完成）')
    expect(lines[1]).toContain('截止：周五前')
    expect(lines[1]).toContain('负责人：老板')
    expect(lines[1]).toContain('出处：事件卡《午餐长聊整理卡》 · 话题「普通话题甲」')
    expect(lines[1]).toContain('录音《午餐录音》')
    expect(s).not.toContain('undefined')

    const minimal = buildTodoQuoteText(todo({ id: '2', text: '无附加字段' }))
    expect(minimal).toBe('【待办】无附加字段')
  })

  it('buildTopicQuoteText 完整列出结论/待确认/真实勾选态行动项/原话/出处，空块省略', () => {
    const card = makeCard()
    const topic: EchoTopic = {
      title: '订阅分歧', status: 'needs_user', startSec: 61, endSec: 120,
      conclusions: ['结论一完整长句不截断', '结论二'], pending: ['待定价格'],
      todos: [{ text: '未入清单项' }],
    }
    const realTodos = [todo({ id: 'r1', text: '做原型 MVP', done: true, due: '1月4日' })]
    const s = buildTopicQuoteText(topic, {
      card, materialTitle: '录音A', todos: realTodos, quotes: [{ startSec: 65, quote: '原话一句' }],
    })
    expect(s.startsWith('【话题】订阅分歧（01:01–02:00） · 待拍板')).toBe(true)
    expect(s).toContain('结论：\n- 结论一完整长句不截断\n- 结论二')
    expect(s).toContain('待确认：\n- 待定价格')
    expect(s).toContain('- [x] 做原型 MVP')
    expect(s).toContain('- [ ] 未入清单项')
    expect(s).toContain('原话：\n- [01:05] 「原话一句」')
    expect(s).toContain('出处：事件卡《午餐长聊整理卡》 · 录音《录音A》')
    expect(s).not.toContain('undefined')

    const bare = buildTopicQuoteText({ title: '' }, {})
    expect(bare).toBe('【话题】未命名话题')
  })

  it('buildSegmentQuoteText 与 buildCardQuoteText 出处完整', () => {
    expect(buildSegmentQuoteText('这句话很重要', '午餐录音', 754)).toBe('“这句话很重要” ——《午餐录音》12:34')
    expect(buildSegmentQuoteText('这句话很重要', '午餐录音')).toBe('“这句话很重要” ——《午餐录音》')

    const s = buildCardQuoteText(makeCard(), { materialTitle: '午餐录音' })
    expect(s).toContain('【事件卡】午餐长聊整理卡')
    expect(s).toContain('研判：主线一句话研判')
    expect(s).toContain('做原型 MVP')
    expect(s).toContain('出处：事件卡《午餐长聊整理卡》 · 录音《午餐录音》')
    expect(s).not.toContain('undefined')
  })
})

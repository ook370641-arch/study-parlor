import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  buildBookGuidePlanPrompt,
  parseGuidePlan,
  assignMaterials,
  countStreamedChunks,
  isValidGuideBlogV2,
  buildBlogGuidePlanPrompt,
  buildBlogGuideV2UserPrompt,
} from '../../electron/lib/guide-v2'

describe('parseGuidePlan', () => {
  const entryCount = 14

  it('parses valid plan and keeps query->entries mapping', () => {
    const raw = '{"queries":[{"query":"Andrej Karpathy background","entries":[1],"reason":"人物履历"},{"query":"AI agent CRM landscape","entries":[7,9]}]}'
    const plan = parseGuidePlan(raw, entryCount)
    expect(plan).toHaveLength(2)
    expect(plan[0]).toMatchObject({ query: 'Andrej Karpathy background', entries: [1] })
    expect(plan[1].entries).toEqual([7, 9])
  })

  it('drops queries with out-of-range or empty entries', () => {
    const raw = '{"queries":[{"query":"ok","entries":[1,99]},{"query":"bad","entries":[99]},{"query":"empty","entries":[]}]}'
    const plan = parseGuidePlan(raw, entryCount)
    expect(plan).toHaveLength(1)
    expect(plan[0].entries).toEqual([1])
  })

  it('dedupes entries within one query', () => {
    const raw = '{"queries":[{"query":"x","entries":[2,2,3]}]}'
    expect(parseGuidePlan(raw, entryCount)[0].entries).toEqual([2, 3])
  })

  it('returns empty array for malformed JSON and wrong shapes', () => {
    expect(parseGuidePlan('not json at all', entryCount)).toEqual([])
    expect(parseGuidePlan('{"foo":1}', entryCount)).toEqual([])
    expect(parseGuidePlan('{"queries":"nope"}', entryCount)).toEqual([])
  })

  it('tolerates markdown fences around the JSON', () => {
    const raw = '```json\n{"queries":[{"query":"x","entries":[1]}]}\n```'
    expect(parseGuidePlan(raw, entryCount)).toHaveLength(1)
  })
})

describe('assignMaterials', () => {
  it('assigns each query result to its entries; shared query lands in both folders', () => {
    const queries = [
      { query: 'a', entries: [1] },
      { query: 'b', entries: [2, 3] },
    ]
    const m1 = [{ title: 'T1', url: 'https://a', snippet: 's1' }]
    const m2 = [{ title: 'T2', url: 'https://b', snippet: 's2' }]
    const folders = assignMaterials(queries, [m1, m2])
    expect(folders.get(1)).toEqual(m1)
    expect(folders.get(2)).toEqual(m2)
    expect(folders.get(3)).toEqual(m2)
  })

  it('failed query (null) leaves folders empty; entry without any query absent', () => {
    const queries = [{ query: 'a', entries: [1] }]
    const folders = assignMaterials(queries, [null])
    expect(folders.get(1)).toBeUndefined()
    expect(folders.size).toBe(0)
  })

  it('dedupes by url when two queries serve the same entry', () => {
    const queries = [{ query: 'a', entries: [1] }, { query: 'b', entries: [1] }]
    const shared = { title: 'S', url: 'https://same', snippet: 'x' }
    const folders = assignMaterials(queries, [[shared], [shared, { title: 'O', url: 'https://other', snippet: 'y' }]])
    expect(folders.get(1)).toHaveLength(2)
  })
})

describe('countStreamedChunks', () => {
  it('counts "heading" keys in accumulated partial JSON', () => {
    expect(countStreamedChunks('{"background":"x","chunks":[{"heading":"A","context":"…')).toBe(1)
    expect(countStreamedChunks('')).toBe(0)
    // 正文里提到 heading 一词但没有 JSON 键形态时不计
    expect(countStreamedChunks('the heading of this section')).toBe(0)
  })
})

describe('isValidGuideBlogV2', () => {
  it('接受 summary 形状的博客导读', () => {
    expect(isValidGuideBlogV2({
      background: 'bg',
      chunks: [{ heading: 'H', summary: '本章总结', terms: [] }],
    })).toBe(true)
  })

  it('拒绝 summary 为空 / digest context 形状', () => {
    expect(isValidGuideBlogV2({
      background: 'bg',
      chunks: [{ heading: 'H', summary: '', terms: [] }],
    })).toBe(false)
    expect(isValidGuideBlogV2({
      background: 'bg',
      chunks: [{ heading: 'H', context: '铺陈', terms: [] }],
    })).toBe(false)
  })

  it('拒绝非法 terms / 空 chunks / 缺 background', () => {
    expect(isValidGuideBlogV2({ background: 'bg', chunks: [] })).toBe(false)
    expect(isValidGuideBlogV2({ chunks: [{ heading: 'H', summary: 's', terms: [] }] })).toBe(false)
    expect(isValidGuideBlogV2({
      background: 'bg',
      chunks: [{ heading: 'H', summary: 's', terms: [{ term: 1 }] }],
    })).toBe(false)
  })
})

describe('buildBlogGuidePlanPrompt', () => {
  it('包含章节计数与 JSON schema，并避免默认逐章检索', () => {
    const p = buildBlogGuidePlanPrompt('## A\nx\n\n## B\ny', 'T')
    expect(p).toContain('2 个章节')
    expect(p).toContain('"queries"')
    expect(p).toContain('T')
    expect(p).toContain('默认不检索')
    expect(p).toContain('0-3')
    expect(p).not.toContain('默认需要')
  })
})

describe('buildBookGuidePlanPrompt', () => {
  it('书籍章节同样只在确有必要时检索', () => {
    const p = buildBookGuidePlanPrompt('## A\nx\n\n## B\ny', 'T')
    expect(p).toContain('默认不检索')
    expect(p).toContain('0-3')
    expect(p).not.toContain('默认需要')
  })
})

describe('guide system prompts', () => {
  const cases = [
    { name: 'blog', file: 'blog-guide-v2.md', valuePhrase: '为什么值得读' },
    { name: 'book', file: 'book-guide-v2.md', valuePhrase: '阅读价值' },
  ]

  it.each(cases)('$name 导读优先帮助读者进入正文，而不是堆砌摘要', ({ file, valuePhrase }) => {
    const prompt = fs.readFileSync(path.resolve(process.cwd(), 'electron/prompts', file), 'utf8')
    expect(prompt).toContain('导读不是摘要')
    expect(prompt).toContain(valuePhrase)
    expect(prompt).toContain('误读')
    expect(prompt).toContain('每节 0-3 个')
    expect(prompt).toContain('不为压缩篇幅删去必要术语')
    expect(prompt).not.toContain('密度优先')
  })
})

describe('buildBlogGuideV2UserPrompt', () => {
  it('按章节组织资料夹，无资料章节显式标注', () => {
    const p = buildBlogGuideV2UserPrompt({
      articleContent: '## A\nx',
      articleTitle: 'T',
      materials: new Map([[1, [{ title: 'm', url: 'u', snippet: 's' }]]]),
      entryCount: 2,
    })
    expect(p).toContain('各章节背景资料夹')
    expect(p).toContain('### §1\n- m\n  u\n  s')
    expect(p).toContain('### §2\n（无外部资料')
  })
})

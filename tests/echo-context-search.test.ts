import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import matter from 'gray-matter'
import { searchParlorContext, readParlorItems } from '@electron/lib/echo/context-search'

describe('夜航简报只读上下文检索', () => {
  let lib: string
  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-ctx-'))
    fs.mkdirSync(path.join(lib, 'notes'), { recursive: true })
    fs.mkdirSync(path.join(lib, 'notes', '.trash'), { recursive: true })
    fs.mkdirSync(path.join(lib, '苏格拉底对话', '知识杠杆', 's1'), { recursive: true })
    fs.mkdirSync(path.join(lib, '点亮灯火', 'transcripts'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'notes', 'naval.md'), matter.stringify('本章讨论个人杠杆与财富。杠杆放大一次产出的价值。', { title: '纳瓦尔宝典 第3章', tags: ['阅读', '杠杆'] }))
    fs.writeFileSync(path.join(lib, 'notes', 'cook.md'), '红烧肉的做法与火候，酱油少许。')
    fs.writeFileSync(path.join(lib, 'notes', '.trash', 'deleted.md'), '纳瓦尔宝典 已删除的笔记 个人杠杆')
    fs.writeFileSync(path.join(lib, '苏格拉底对话', '知识杠杆', 's1', '学习报告.md'), matter.stringify('讨论知识杠杆与时间的资产属性。', { title: '知识杠杆', progress_summary: '理解了个人杠杆与时间资产的关系', tags: ['个人杠杆'] }))
    // 回声干扰源：点亮灯火自己的转写文件
    fs.writeFileSync(path.join(lib, '点亮灯火', 'transcripts', 'decoy.md'), '纳瓦尔宝典 个人杠杆（这是刚转写的录音，不该当旧笔记搜出来）')
  })
  afterEach(() => { fs.rmSync(lib, { recursive: true, force: true }) })

  it('按关键词命中标题/标签/摘要并返回片段与相对路径', () => {
    const res = searchParlorContext(lib, '纳瓦尔宝典 个人杠杆')
    expect(res.length).toBeGreaterThan(0)
    expect(res[0].title).toContain('纳瓦尔宝典')
    expect(res[0].relativePath.replace(/\\/g, '/')).toContain('notes/naval.md')
    expect(res[0].snippet.length).toBeGreaterThan(0)
  })

  it('绝不返回点亮灯火目录或隐藏 .trash 里的文件', () => {
    const res = searchParlorContext(lib, '纳瓦尔宝典')
    for (const item of res) {
      expect(item.relativePath).not.toContain('点亮灯火')
      expect(item.relativePath).not.toContain('.trash')
    }
  })

  it('尊重上下文域开关：被禁用的域不返回结果', () => {
    const res = searchParlorContext(lib, '个人杠杆', { disabledDomains: ['notes'] })
    expect(res.every(r => r.domain !== 'notes')).toBe(true)
  })

  it('批量读取条目原文并拒绝路径穿越', () => {
    const items = readParlorItems(lib, ['notes/naval.md'])
    expect(items[0].content).toContain('杠杆放大一次产出')
    expect(() => readParlorItems(lib, ['点亮灯火/transcripts/decoy.md'])).toThrow()
    expect(() => readParlorItems(lib, ['notes/../../package.json'])).toThrow()
  })

  it('直接复用夜航简报 .catalog.json 里现成的 AI 摘要（无需重算 LLM 摘要）', () => {
    fs.mkdirSync(path.join(lib, 'writing'), { recursive: true });
    fs.writeFileSync(path.join(lib, 'writing', '.catalog.json'), JSON.stringify({
      version: 2,
      entries: { 'writing/随笔.md': { title: '随笔', summary: '独一无二的AI摘要关键词量子草莓', mtimeMs: Date.now() + 100000 } },
      groups: {}, stamped: {},
    }));
    fs.writeFileSync(path.join(lib, 'writing', '随笔.md'), '# 随笔\n正文里完全没有那个关键词，讲的是日常生活琐事。');
    const res = searchParlorContext(lib, '量子草莓');
    expect(res.some(r => r.relativePath === 'writing/随笔.md')).toBe(true);
    expect(res.find(r => r.relativePath === 'writing/随笔.md')?.summary).toContain('量子草莓');
  });

  it('章节 .guide.md 不单独作为检索 item，而是并入父章节摘要', () => {
    const dir = path.join(lib, 'books', '测试书', 'chapters');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '01.md'), '# 第一章 概率\n讲基础概率模型。');
    fs.writeFileSync(path.join(dir, '01.guide.md'), '---\ntitle: 导读\n---\n# 背景\n\n独特导读背景词星穹贝叶斯。\n\n## §1 概念\n细节');
    const res = searchParlorContext(lib, '星穹贝叶斯');
    expect(res.some(r => r.relativePath?.endsWith('.guide.md'))).toBe(false);
    expect(res.some(r => r.relativePath === 'books/测试书/chapters/01.md')).toBe(true);
  });

})

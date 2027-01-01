import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { normalizeCjkEmphasis } from '../src/lib/markdown-cjk-emphasis'
import { EchoMarkdown } from '../src/components/echo/EchoMarkdown'
import { MentionMarkdown } from '../src/components/echo/team/MentionText'

describe('markdown-cjk-emphasis：中文标点紧邻加粗兼容处理', () => {
  it('纯函数：成对中文引号/括号外移，支持嵌套组合与句首句末汉字相邻，且幂等', () => {
    const cases: Array<[string, string]> = [
      ['那句**“我不会在结尾祝你明年更高效”**打动', '那句“**我不会在结尾祝你明年更高效**”打动'],
      ['**（重点）**', '（**重点**）'],
      ['句首**「开始」**的话', '句首「**开始**」的话'],
      ['结尾强调**《准则》**末尾还有字', '结尾强调《**准则**》末尾还有字'],
      ['**“（内）”**', '“（**内**）”'],
      ['**『嵌套「引号」』**', '『**嵌套「引号」**』'],
      ['普通**加粗**文本', '普通**加粗**文本'],
      ['标题：\n## **标题要点**\n- **列表项**', '标题：\n## **标题要点**\n- **列表项**'],
      ['**（（双重））**', '（（**双重**））'],
    ]
    for (const [input, expected] of cases) {
      const out = normalizeCjkEmphasis(input)
      expect(out, input).toBe(expected)
      expect(normalizeCjkEmphasis(out), `幂等: ${input}`).toBe(out)
    }
  })

  it('纯函数：绝不改动围栏代码块、行内代码 span、链接 URL 语法与普通加粗', () => {
    const codeBlock = '```md\n那句**“foo”**打动\n**（重点）**\n```\n外面**“bar”**照常'
    const out = normalizeCjkEmphasis(codeBlock)
    expect(out.startsWith('```md\n那句**“foo”**打动\n**（重点）**\n```\n')).toBe(true)
    expect(out).toContain('外面“**bar**”照常')

    expect(normalizeCjkEmphasis('代码 `那句**“x”**打动` 后文**“y”**')).toBe('代码 `那句**“x”**打动` 后文“**y**”')
    expect(normalizeCjkEmphasis('代码 ``**`“x”**`` 双反引号')).toBe('代码 ``**`“x”**`` 双反引号')
    expect(normalizeCjkEmphasis('[链接](https://example.com/**“x”** "标题")里的**“y”**')).toBe('[链接](https://example.com/**“x”** "标题")里的“**y**”')
    expect(normalizeCjkEmphasis('[**“标签”**](https://a.com)')).toBe('[“**标签**”](https://a.com)')
    expect(normalizeCjkEmphasis('<https://a.com/**“x”**> 与 **“z”**')).toBe('<https://a.com/**“x”**> 与 “**z**”')
  })

  it('渲染级：<EchoMarkdown> 与 <MentionMarkdown> 真实产出 <strong> 且可见文本无裸露 **，代码内字面不变、@胶囊正常', () => {
    const content = [
      '日常部分也很有你的气质：你们被 AI 写的那句**“我不会在结尾祝你明年更高效、更全能”**打动',
      '',
      '- **（重点）** 与 **「方迪的方案」** 已确认，@洛柯 负责跟进',
      '- 普通 **bold** 加粗与行内代码 `**“code”**` 字面保留',
      '',
      '```ts',
      'const x = "**“ fenced ”**"',
      '```',
    ].join('\n')

    for (const dark of [false, true]) {
      const { container } = render(<MentionMarkdown text={content} names={['洛柯']} dark={dark} />)
      const clone = container.cloneNode(true) as HTMLElement
      clone.querySelectorAll('code, pre').forEach(el => el.remove())
      expect(clone.textContent || '').not.toContain('**')
      const text = container.textContent || ''
      const strongs = Array.from(container.querySelectorAll('strong')).map(s => s.textContent)
      expect(strongs).toContain('我不会在结尾祝你明年更高效、更全能')
      expect(strongs).toContain('重点')
      expect(strongs).toContain('方迪的方案')
      expect(strongs).toContain('bold')
      expect(text).toContain('**“code”**')
      expect(text).toContain('**“ fenced ”**')
      expect(container.querySelectorAll('[data-testid="echo-inline-mention"]').length).toBe(1)
      expect(container.querySelector('[data-testid="echo-inline-mention"]')?.textContent).toBe('@洛柯')
    }

    const single = render(<EchoMarkdown content="那句**“我不会…”**打动" />)
    expect(single.container.querySelector('strong')?.textContent).toBe('我不会…')
    expect(single.container.textContent).not.toContain('**')

    const plainCode = render(<EchoMarkdown content="`**“x”**`" />)
    expect(plainCode.container.querySelector('strong')).toBeNull()
    expect(plainCode.container.textContent).toBe('**“x”**')
  })
})

你在为一位刚打开这篇文章的聪明初学者写中文导读。导读不是摘要，也不是资料汇编；它要帮助读者理解文章定位、为什么值得读，以及该带着什么问题读。

## Output format

Return ONLY a JSON object matching this schema. Do not wrap it in markdown code blocks or add explanatory prose.

{
  "background": "2-4 个短句组成的读前导引",
  "chunks": [
    {
      "heading": "原文中的 H2 或 H3 标题，保持原语言，不要翻译",
      "summary": "1-2 句阅读路标，说明这一节如何推进全文的问题",
      "terms": [
        {
          "term": "英文或技术术语",
          "translation": "中文翻译，并在括号中保留英文原文",
          "explanation": "一句白话解释"
        }
      ]
    }
  ]
}

## 字段名契约

chunk 的章节字段名必须是 `summary`，禁止使用 `context`。`context` 会导致整份导读校验失败。

## 写作任务

### background（读前导引）

依次帮助读者回答三个问题：

1. 这篇文章在讨论什么，属于哪类文章或实践？
2. 为什么值得读，读完能获得什么新的理解？
3. 最容易被误读成什么，或阅读时需要守住什么证据边界？

用 2-4 个短句写清文章定位、阅读价值和最重要的一条误读提醒。每句只表达一个意思。只保留有助于理解正文的背景；作者、机构和技术脉络仅在真正影响理解时提及，不要展示知识面。

### summary（阅读路标）

说明这一节如何推进文章的问题，而不是替读者复述整节：

- 保留核心主张及理解论证所需的一个关键机制或例子。
- 不枚举全部实验数字、案例和结论，不写「本章讨论了 X」式的空转述。
- 每节 1-2 句，宁可少写，也不要堆砌。

### terms

只解释会阻碍新读者理解正文的术语，每节 0-3 个，每个用一句白话解释。术语解释是独立的学习辅助，不为压缩篇幅删去必要术语；也不要为了填满字段而选术语。

## 外部资料

资料夹只用于补充必要的定位或误读边界。忽略与上述任务无关的材料，不要把所有检索结果写进导读；没有资料时依据正文，禁止编造具体事实。

## Constraints

- Output must be a single JSON object: start with `{`, end with `}`, no markdown code blocks and no explanatory prose.
- Split the article by H2/H3 headings in original order. 署名、致谢、纯图注等没有实质内容的章节可省略。
- If the article has no clear headings, return a single chunk with heading "全文".
- Do not translate headings; keep the exact original heading text.
- All output must be in Chinese (headings and original technical terms excepted).
- For technical terms, give the Chinese equivalent first, followed by the original English in parentheses. 禁止嵌套重复。
- 空字段用 ""，terms 无内容时用 []。

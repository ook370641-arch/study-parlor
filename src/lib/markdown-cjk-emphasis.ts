/**
 * 零依赖的中文标点紧邻 Markdown 加粗兼容处理。
 * CommonMark 下 `那句**“foo”**打动` 因 ** 紧贴汉字与标点之间不满足 left/right-flanking 规则而漏出 `**`。
 * 这里把包裹在强调定界符外的成对中文标点移到定界符外侧：`**“foo”**` → `“**foo**”`。
 * 保护围栏代码块、行内代码 span、链接 URL 目标与自动链接；纯函数且幂等。
 */

const CJK_PAIRS: Record<string, string> = {
  '“': '”',
  '‘': '’',
  '「': '」',
  '『': '』',
  '《': '》',
  '（': '）',
  '【': '】',
  '〔': '〕',
  '〈': '〉',
  '［': '］',
  '｛': '｝',
  '｢': '｣',
}

function applyEmphasisOutsidePunctuation(line: string): string {
  const run = (text: string, re: RegExp, delim: string): string =>
    text.replace(re, (match, inner: string) => {
      if (!inner || inner.includes(delim)) return match
      const prefix: string[] = []
      const suffix: string[] = []
      let rest = inner
      while (rest.length >= 2) {
        const c = CJK_PAIRS[rest[0]]
        if (!c || rest[rest.length - 1] !== c) break
        prefix.push(rest[0])
        suffix.unshift(c)
        rest = rest.slice(1, -1)
      }
      if (!prefix.length || !rest.trim()) return match
      return `${prefix.join('')}${delim}${rest}${delim}${suffix.join('')}`
    })
  return run(run(line, /\*\*(?!\*)([^\n]*?\S)\*\*(?!\*)/g, '**'), /__(?!_)([^\n]*?\S)__(?!_)/g, '__')
}

function transformUnprotectedChunk(chunk: string): string {
  // 收集行内代码 span、链接目标 (...) 与自动链接的保护区，区间外逐行处理强调
  const ranges: Array<[number, number]> = []
  const pushRange = (s: number, e: number) => {
    if (e > s) ranges.push([s, e])
  }
  const codeRe = /(`+)([\s\S]*?)(?<!`)\1(?!`)/g
  let m: RegExpExecArray | null
  while ((m = codeRe.exec(chunk))) pushRange(m.index, m.index + m[0].length)
  const linkRe = /\]\((?:[^()\s]|\([^()]*\))*(?:\s+["'][^"'\n]*["'])?\s*\)/g
  while ((m = linkRe.exec(chunk))) pushRange(m.index + 1, m.index + m[0].length)
  const autoRe = /<(?:https?:\/\/|mailto:)[^>\n]+>/g
  while ((m = autoRe.exec(chunk))) pushRange(m.index, m.index + m[0].length)

  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const merged: Array<[number, number]> = []
  for (const r of ranges) {
    const last = merged[merged.length - 1]
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
    else merged.push([r[0], r[1]])
  }

  let out = ''
  let cursor = 0
  const transformLines = (s: string) => s.split('\n').map(applyEmphasisOutsidePunctuation).join('\n')
  for (const [s, e] of merged) {
    out += transformLines(chunk.slice(cursor, s)) + chunk.slice(s, e)
    cursor = e
  }
  out += transformLines(chunk.slice(cursor))
  return out
}

/** 纯函数：规范化 Markdown 中紧贴中文成对标点的加粗定界符；不动代码块/行内代码/链接 URL，幂等。 */
export function normalizeCjkEmphasis(source: string): string {
  if (typeof source !== 'string' || (!source.includes('**') && !source.includes('__'))) return source
  const lines = source.split(/(?<=\n)/)
  let out = ''
  let plain = ''
  let inFence = false
  let fenceChar = ''
  let fenceLen = 0
  const flushPlain = () => { if (plain) { out += transformUnprotectedChunk(plain); plain = '' } }

  for (const line of lines) {
    const bare = line.replace(/\r?\n$/, '')
    const m = bare.match(/^ {0,3}(`{3,}|~{3,})/)
    if (!inFence) {
      if (m) {
        flushPlain()
        inFence = true
        fenceChar = m[1][0]
        fenceLen = m[1].length
        out += line
      } else {
        plain += line
      }
    } else {
      out += line
      const closeRe = new RegExp(`^ {0,3}${fenceChar === '`' ? '`' : '~'}{${fenceLen},}[ \\t]*$`)
      if (closeRe.test(bare)) inFence = false
    }
  }
  flushPlain()
  return out
}

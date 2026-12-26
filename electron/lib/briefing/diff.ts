/** 轻量行级 diff（公共前后缀裁剪 + LCS；超大块回退逐段替换），零新增依赖。 */
export function buildLineDiff(beforeText: string, afterText: string): string {
  const a = beforeText.replace(/\r\n/g, '\n').split('\n')
  const b = afterText.replace(/\r\n/g, '\n').split('\n')
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB-- }

  const midA = a.slice(start, endA)
  const midB = b.slice(start, endB)
  const middle: string[] = []
  if (midA.length * midB.length <= 250_000) {
    const rows = midA.length + 1
    const cols = midB.length + 1
    const dp = new Uint32Array(rows * cols)
    for (let i = midA.length - 1; i >= 0; i--) {
      for (let j = midB.length - 1; j >= 0; j--) {
        dp[i * cols + j] = midA[i] === midB[j] ? dp[(i + 1) * cols + j + 1] + 1 : Math.max(dp[(i + 1) * cols + j], dp[i * cols + j + 1])
      }
    }
    let i = 0
    let j = 0
    while (i < midA.length || j < midB.length) {
      if (i < midA.length && j < midB.length && midA[i] === midB[j]) { middle.push(' ' + midA[i]); i++; j++ }
      else if (i < midA.length && (j >= midB.length || dp[(i + 1) * cols + j] >= dp[i * cols + j + 1])) { middle.push('-' + midA[i]); i++ }
      else { middle.push('+' + midB[j]); j++ }
    }
  } else {
    for (const line of midA) middle.push('-' + line)
    for (const line of midB) middle.push('+' + line)
  }

  const lines: string[] = []
  for (let i = 0; i < start; i++) lines.push(' ' + a[i])
  lines.push(...middle)
  for (let i = endA; i < a.length; i++) lines.push(' ' + a[i])
  return lines.join('\n')
}

/**
 * 从用户文本中提取 @成员提及。
 * 规则：@ 前必须是行首/空白或常见标点（避免把普通英文 email 或紧贴汉字的转述误判）；
 * 名字后不能紧跟字母数字下划线或汉字（避免 @资料 误命中 @资料专家）。
 */
export function extractTextMentionIds(text: string, agents: { id: string; name: string }[]): string[] {
  const out: string[] = []
  const sorted = agents.filter(a => a.name && a.name.trim()).sort((a, b) => b.name.length - a.name.length)
  for (const a of sorted) {
    const name = a.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`(^|[\\s，。、：:（(\\[【「『"'“‘])@${name}(?![\\u4e00-\\u9fffA-Za-z0-9_])`, 'g')
    if (re.test(text)) out.push(a.id)
  }
  return out
}

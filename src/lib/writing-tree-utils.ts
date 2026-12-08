import { isImageExt, isNonMdExt } from '@shared/index'
import type { WritingTreeNode, WritingRoot, WritingErrorCode, WritingPreviewKind } from '@shared/index'

const DATE_PREFIX_RE = /^(\d{1,2})\.(\d{1,2})(?=[.\s])/

/** 递归统计 WritingTreeNode 树中 file 节点的数量。 */
export function countFiles(nodes: WritingTreeNode[] | undefined): number {
  if (!nodes) return 0
  return nodes.reduce((sum, n) => sum + (n.kind === 'file' ? 1 : countFiles(n.children)), 0)
}

/** 判断 path 是否为写作树相对路径（库内三根 writing/repository/notes 均视为可读写）。
 *  写作树节点 path 是库根相对路径，博客文章是绝对路径——文章对照槽按此分流 IO 通道：
 *  相对路径走 writingRead/writingWrite（写作专属守卫），绝对路径走 readMd/writeArticleBody。 */
export function isWritingTreePath(p: string): boolean {
  return p.startsWith('writing/') || p.startsWith('repository/') || p.startsWith('notes/')
}

/** 按路径前缀归所属根；库外/未知前缀返回 null */
export function writingRootOf(p: string): 'writing' | 'repository' | 'notes' | null {
  if (p.startsWith('writing/')) return 'writing'
  if (p.startsWith('repository/')) return 'repository'
  if (p.startsWith('notes/')) return 'notes'
  return null
}

/** Sort nodes by a recorded order array, but always render directories before
 *  files (invariant): [ordered dirs] → [unordered dirs] → [ordered files] →
 *  [unordered files]. Nodes in the order list appear first in recorded sequence;
 *  nodes not in the list keep their original scan order within each kind. */
export function sortNodesByOrder<T extends { path: string; kind?: 'dir' | 'file' }>(nodes: T[], order: string[] | undefined): T[] {
  const fileNodes = nodes.filter(n => n.kind !== 'dir')
  // 全日历目录（如 日记/Hermes）：scanDir 已按 M.D 日期排好，忽略 state.json 里陈旧的 writingOrder
  if (fileNodes.length > 0 && fileNodes.every(n => DATE_PREFIX_RE.test(n.path.split('/').pop()!))) {
    return nodes
  }
  const rank = new Map((order ?? []).map((p, i) => [p, i]))
  const byRank = (a: T, b: T) => {
    const ra = rank.get(a.path)
    const rb = rank.get(b.path)
    if (ra === undefined && rb === undefined) return 0
    if (ra === undefined) return 1
    if (rb === undefined) return -1
    return ra - rb
  }
  const dirs = nodes.filter(n => n.kind === 'dir').sort(byRank)
  const files = nodes.filter(n => n.kind !== 'dir').sort(byRank)
  return [...dirs, ...files]
}

/** 深度优先（按树顺序）找 nodes 中第一个 file 节点的 path；找不到返回 null。 */
export function firstWritingFilePath(nodes: WritingTreeNode[] | undefined): string | null {
  if (!nodes) return null
  for (const n of nodes) {
    if (n.kind === 'file') return n.path
    const found = firstWritingFilePath(n.children)
    if (found) return found
  }
  return null
}

/** 取 dirPath 直接子节点的 path 列表(按 order 排序)。根级传 'writing'/'repository'。 */
export function childrenPathsOf(
  tree: { writing: WritingTreeNode[]; repository: WritingTreeNode[] } | null,
  dirPath: string,
  order?: string[],
): string[] | null {
  if (!tree) return null
  let children: WritingTreeNode[] | null = null
  if (dirPath === 'writing') children = tree.writing
  else if (dirPath === 'repository') children = tree.repository
  else {
    const walk = (nodes: WritingTreeNode[]): WritingTreeNode[] | null => {
      for (const n of nodes) {
        if (n.path === dirPath) return n.children ?? []
        if (n.children) { const r = walk(n.children); if (r) return r }
      }
      return null
    }
    children = walk(tree.writing) ?? walk(tree.repository)
  }
  if (!children) return null
  return sortNodesByOrder(children, order).map(n => n.path)
}

/** 判断 path 是否仍存在于写作树（writing 或 repository 任意深度）。 */
export function writingTreeContainsPath(
  tree: { writing: WritingTreeNode[]; repository: WritingTreeNode[] } | null,
  path: string
): boolean {
  if (!tree) return false
  const walk = (nodes?: WritingTreeNode[]): boolean =>
    !!nodes?.some((n) => n.path === path || walk(n.children))
  return walk(tree.writing) || walk(tree.repository)
}

/** 文件显示名：去掉 .md/.html 后缀（大小写不敏感）；目录名与其他后缀原样返回。 */
export function displayWritingName(node: { name: string; kind: 'file' | 'dir' }): string {
  if (node.kind !== 'file') return node.name
  const lower = node.name.toLowerCase()
  if (lower.endsWith('.md')) return node.name.slice(0, -3)
  if (lower.endsWith('.html')) return node.name.slice(0, -5)
  return node.name
}

/** 文件重命名/新建名归一化：文件补 .md（防 renameNode 丢扩展名），目录原样。 */
export function normalizeWritingFileName(name: string, isFile: boolean): string {
  if (!isFile) return name
  return name.endsWith('.md') ? name : `${name}.md`
}

/**
 * 非 md 文件重命名归一化：保留原扩展名（调用方传入原节点扩展名）。
 * 非 md 补 .md 会破坏二进制文件；无扩展名输入时回退到原扩展名。
 */
export function normalizeWritingFileRename(name: string, currentExt: string): string {
  const trimmed = name.trim()
  const dot = trimmed.lastIndexOf('.')
  // 仅当小数点后是纯字母段才算「用户显式带了扩展名」（如 a.PDF）；
  // 日记 M.D 命名（9.7 / 9.7 数据策略）的点是日期，不能误判，否则会丢扩展名从树里消失
  if (dot > 0 && /^[a-z]+$/i.test(trimmed.slice(dot + 1))) return trimmed
  const ext = currentExt.startsWith('.') ? currentExt : `.${currentExt}`
  return `${trimmed}${ext}`
}

/** 从文件路径推断预览类型：.xlsx/.pdf/.docx → 对应类型，其余 → 'md'。 */
export function writingPreviewKindOf(filePath: string): WritingPreviewKind {
  const dot = filePath.lastIndexOf('.')
  const ext = dot === -1 ? '' : filePath.slice(dot + 1).toLowerCase()
  if (isNonMdExt(ext) || isImageExt(ext)) return ext
  return 'md'
}

/** 日记分组新建预填：仅 writing 根级「日记」分组直接子级，返回当天 M.D；已存在同名文件返回空串。 */
export function diaryPrefillName(
  root: WritingRoot,
  dir: string,
  children: WritingTreeNode[] | undefined,
  now = new Date(),
): string {
  if (root !== 'writing' || dir !== '日记') return ''
  const candidate = `${now.getMonth() + 1}.${now.getDate()}`
  const exists = children?.some(c => c.kind === 'file' && c.name === `${candidate}.md`)
  return exists ? '' : candidate
}

/**
 * 新建文件（无序 file）在显示列表中的落盘槽位：始终为容器末尾。
 * 与 sortNodesByOrder 的「目录在前」不变量配合，新建文章落在列表最后。
 */
export function sortedInsertIndexForFile(children: WritingTreeNode[], _order: string[] | undefined, _value: string): number {
  return children.length
}

/** 写作错误码 → 中文文案。 */
export function writingErrorText(code: WritingErrorCode): string {
  switch (code) {
    case 'WRITING_NAME_CONFLICT': return '同名文件已存在'
    case 'WRITING_PATH_FORBIDDEN': return '名称无效'
    case 'WRITING_NOT_FOUND': return '文件不存在'
    case 'WRITING_IO_ERROR': return '写入失败，请重试'
    default: return '操作失败'
  }
}

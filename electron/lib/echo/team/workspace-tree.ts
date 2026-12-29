import fs from 'node:fs'
import path from 'node:path'

export type WorkspaceTreeNode = {
  name: string
  relPath: string
  type: 'dir' | 'file'
  children?: WorkspaceTreeNode[]
}

/** 只读列出工作区目录树：跳过隐藏项与 node_modules，目录在前文件在后，深度最多 maxDepth。 */
export function listWorkspaceTree(rootDir: string, maxDepth = 4): WorkspaceTreeNode[] {
  if (!fs.existsSync(rootDir)) return []
  const walk = (dir: string, depth: number, relBase: string): WorkspaceTreeNode[] => {
    let entries: fs.Dirent[]
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return [] }
    const visible = entries.filter(e => !e.name.startsWith('.') && e.name !== 'node_modules' && (e.isDirectory() || e.isFile()))
    const dirs = visible.filter(e => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))
    const rootFilePriority: Record<string, number> = { 'SOUL.md': 0, 'MEMORY.md': 1 }
    const files = visible.filter(e => e.isFile()).sort((a, b) => {
      if (!relBase) {
        const pa = rootFilePriority[a.name] ?? 10
        const pb = rootFilePriority[b.name] ?? 10
        if (pa !== pb) return pa - pb
      }
      return a.name.localeCompare(b.name)
    })
    const out: WorkspaceTreeNode[] = dirs.map(e => {
      const relPath = relBase ? `${relBase}/${e.name}` : e.name
      const children = depth < maxDepth ? walk(path.join(dir, e.name), depth + 1, relPath) : undefined
      return { name: e.name, relPath, type: 'dir', ...(children ? { children } : {}) }
    })
    for (const f of files) out.push({ name: f.name, relPath: relBase ? `${relBase}/${f.name}` : f.name, type: 'file' })
    return out
  }
  return walk(rootDir, 1, '')
}

const WORKSPACE_READ_MAX_BYTES = 256 * 1024

/** 严格限制在「点亮灯火」目录内只读读取文本文件，防 ../ 越出到学习库 notes/ 等目录与超大文件。 */
export function resolveReadableFilePath(echoRootDir: string, relName: string): { content: string } {
  if (!relName || relName.includes('\0')) throw new Error('非法文件路径')
  const root = path.resolve(echoRootDir)
  const full = path.resolve(root, relName)
  if (full === root || !full.startsWith(root + path.sep)) throw new Error('禁止访问点亮灯火目录外的文件')
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) throw new Error('文件不存在')
  const stat = fs.statSync(full)
  if (stat.size > WORKSPACE_READ_MAX_BYTES) throw new Error('文件过大（超过 256KB），请在文件夹中查看')
  return { content: fs.readFileSync(full, 'utf8') }
}

import fs from 'node:fs/promises'
import path from 'node:path'
import template from './library-readme.md?raw'

/** 识别程序生成 README 的管理标记；无此标记的人工 README 绝不覆盖。 */
export const LIBRARY_README_MARKER = '<!-- study-parlor:library-readme'

export const LIBRARY_README_CONTENT: string = template.replace(/\r\n/g, '\n')

/**
 * 确保学习库根目录有最新一份 README.md（幂等、异步、绝不 throw）：
 * - 不存在则写入；含管理标记且内容不同则更新；内容已相同不写盘（保留 mtime）。
 * - 不含管理标记的人工 README 原样保留；学习库目录本身不存在时不创建目录。
 */
export async function ensureLibraryReadme(libraryRoot: string | null | undefined): Promise<void> {
  if (typeof libraryRoot !== 'string' || !libraryRoot.trim()) return
  try {
    const root = path.resolve(libraryRoot.trim())
    const st = await fs.stat(root).catch(() => null)
    if (!st || !st.isDirectory()) return

    const target = path.join(root, 'README.md')
    const existing = await fs.readFile(target, 'utf8').catch((err: NodeJS.ErrnoException) => {
      if (err?.code === 'ENOENT') return null
      throw err
    })
    if (existing !== null && !existing.includes(LIBRARY_README_MARKER)) return
    if (existing === LIBRARY_README_CONTENT) return

    await fs.writeFile(target, LIBRARY_README_CONTENT, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return
    console.warn('[library-readme] ensure README failed:', err)
  }
}

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  scanRoot,
  compareWritingNames,
  createFile,
  createFolder,
  renameNode,
  moveNode,
  deleteNode,
  readWritingFile,
  writeWritingFile,
  ensureRoots,
} from '../electron/lib/writing-tree'

let lib: string
beforeEach(() => { lib = fs.mkdtempSync(path.join(os.tmpdir(), 'wlib-')) })
afterEach(() => { fs.rmSync(lib, { recursive: true, force: true }) })

describe('scanRoot', () => {
  it('扫描嵌套树，隐藏伴生文件', () => {
    fs.mkdirSync(path.join(lib, 'writing/随笔'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'writing/随笔/a.md'), '# a')
    fs.writeFileSync(path.join(lib, 'writing/随笔/a.assistant.md'), 'x')
    fs.writeFileSync(path.join(lib, 'writing/.catalog.json'), '{}')
    const tree = scanRoot(lib, 'writing')
    expect(tree).toHaveLength(1)
    expect(tree[0].children!.map(c => c.name)).toEqual(['a.md'])
  })

  it('空目录返回空数组', () => {
    fs.mkdirSync(path.join(lib, 'writing'), { recursive: true })
    const tree = scanRoot(lib, 'writing')
    expect(tree).toEqual([])
  })

  it('目录不存在返回空数组', () => {
    const tree = scanRoot(lib, 'writing')
    expect(tree).toEqual([])
  })

  it('忽略非 md 文件', () => {
    fs.mkdirSync(path.join(lib, 'writing'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'writing/a.md'), '# a')
    fs.writeFileSync(path.join(lib, 'writing/b.txt'), 'b')
    fs.writeFileSync(path.join(lib, 'writing/c.png'), '')
    const tree = scanRoot(lib, 'writing')
    expect(tree).toHaveLength(1)
    expect(tree[0].name).toBe('a.md')
  })

  it('repository 扫描 JPG/JPEG/PNG 图片，其它根仍忽略图片', () => {
    fs.mkdirSync(path.join(lib, 'repository/参考'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'repository/参考/a.jpg'), 'jpg')
    fs.writeFileSync(path.join(lib, 'repository/参考/b.JPEG'), 'jpeg')
    fs.writeFileSync(path.join(lib, 'repository/参考/c.png'), 'png')
    fs.writeFileSync(path.join(lib, 'repository/参考/d.gif'), 'gif')

    expect(scanRoot(lib, 'repository')[0].children?.map(n => n.name)).toEqual(['a.jpg', 'b.JPEG', 'c.png'])
    expect(scanRoot(lib, 'writing')).toEqual([])
  })

  it('隐藏 .assistant.md / .annotations.md / .guide.md 伴生文件', () => {
    fs.mkdirSync(path.join(lib, 'writing'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'writing/doc.md'), '# doc')
    fs.writeFileSync(path.join(lib, 'writing/doc.assistant.md'), 'x')
    fs.writeFileSync(path.join(lib, 'writing/doc.annotations.md'), 'x')
    fs.writeFileSync(path.join(lib, 'writing/doc.guide.md'), 'x')
    const tree = scanRoot(lib, 'writing')
    expect(tree).toHaveLength(1)
    expect(tree[0].name).toBe('doc.md')
  })

  it('隐藏 .catalog.json 和 .assets 目录', () => {
    fs.mkdirSync(path.join(lib, 'writing/.assets'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'writing/.catalog.json'), '{}')
    fs.writeFileSync(path.join(lib, 'writing/main.md'), '# main')
    const tree = scanRoot(lib, 'writing')
    expect(tree).toHaveLength(1)
    expect(tree[0].name).toBe('main.md')
  })

  it('目录在前，文件在后，按名称排序', () => {
    fs.mkdirSync(path.join(lib, 'writing/随笔'), { recursive: true })
    fs.mkdirSync(path.join(lib, 'writing/日记'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'writing/a.md'), '# a')
    fs.writeFileSync(path.join(lib, 'writing/b.md'), '# b')
    const tree = scanRoot(lib, 'writing')
    expect(tree.map(n => n.name)).toEqual(['日记', '随笔', 'a.md', 'b.md'])
  })

  it('隐藏 Office/WPS 锁文件（~$ 前缀）', () => {
    fs.mkdirSync(path.join(lib, 'writing'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'writing/报表.xlsx'), 'data')
    fs.writeFileSync(path.join(lib, 'writing/~$报表.xlsx'), 'lock')
    const tree = scanRoot(lib, 'writing')
    expect(tree.map(n => n.name)).toEqual(['报表.xlsx'])
  })
})

describe('assertInsideRoots / 越界保护', () => {
  it('createFile 拒绝 .. 路径', () => {
    expect(() => createFile(lib, 'writing', '../../etc', 'x.md')).toThrowError(/WRITING_PATH_FORBIDDEN/)
  })

  it('createFolder 拒绝 .. 路径', () => {
    expect(() => createFolder(lib, 'writing', '../../etc', 'x')).toThrowError(/WRITING_PATH_FORBIDDEN/)
  })

  it('renameNode 拒绝 .. 路径', () => {
    fs.mkdirSync(path.join(lib, 'writing'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'writing/a.md'), '# a')
    expect(() => renameNode(lib, 'writing/a.md', '../escape.md')).toThrowError(/WRITING_PATH_FORBIDDEN/)
  })

  it('moveNode 拒绝 .. 路径', () => {
    fs.mkdirSync(path.join(lib, 'writing'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'writing/a.md'), '# a')
    expect(() => moveNode(lib, 'writing/a.md', '../../etc')).toThrowError(/WRITING_PATH_FORBIDDEN/)
  })
})

describe('createFile', () => {
  it('创建文件并写入 type: writing frontmatter', () => {
    const p = createFile(lib, 'writing', '', 'test.md')
    expect(p).toBe('writing/test.md')
    const content = fs.readFileSync(path.join(lib, 'writing/test.md'), 'utf-8')
    expect(content).toContain('type: writing')
  })

  it('重名自动加 -HHMM 后缀', () => {
    fs.mkdirSync(path.join(lib, 'writing'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'writing/a.md'), '1')
    const p = createFile(lib, 'writing', '', 'a.md')
    expect(p).toMatch(/writing\/a-\d{4}\.md$/)
    expect(fs.existsSync(path.join(lib, 'writing/a.md'))).toBe(true)
    expect(fs.existsSync(path.join(lib, p))).toBe(true)
  })

  it('自动创建中间目录', () => {
    const p = createFile(lib, 'writing', 'deep/nested', 'note.md')
    expect(p).toBe('writing/deep/nested/note.md')
    expect(fs.existsSync(path.join(lib, 'writing/deep/nested/note.md'))).toBe(true)
  })
})

describe('createFolder', () => {
  it('创建目录', () => {
    const p = createFolder(lib, 'writing', '', '随笔')
    expect(p).toBe('writing/随笔')
    expect(fs.statSync(path.join(lib, 'writing/随笔')).isDirectory()).toBe(true)
  })

  it('创建嵌套目录', () => {
    const p = createFolder(lib, 'repository', 'projects', 'sub')
    expect(p).toBe('repository/projects/sub')
    expect(fs.statSync(path.join(lib, 'repository/projects/sub')).isDirectory()).toBe(true)
  })
})

describe('renameNode', () => {
  it('重命名文件', () => {
    fs.mkdirSync(path.join(lib, 'writing'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'writing/old.md'), '# old')
    const np = renameNode(lib, 'writing/old.md', 'new.md')
    expect(np).toBe('writing/new.md')
    expect(fs.existsSync(path.join(lib, 'writing/old.md'))).toBe(false)
    expect(fs.existsSync(path.join(lib, 'writing/new.md'))).toBe(true)
  })

  it('重命名目录', () => {
    fs.mkdirSync(path.join(lib, 'writing/old-dir'), { recursive: true })
    const np = renameNode(lib, 'writing/old-dir', 'new-dir')
    expect(np).toBe('writing/new-dir')
    expect(fs.statSync(path.join(lib, 'writing/new-dir')).isDirectory()).toBe(true)
  })

  it('目标已存在则抛 WRITING_NAME_CONFLICT', () => {
    fs.mkdirSync(path.join(lib, 'writing'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'writing/a.md'), '# a')
    fs.writeFileSync(path.join(lib, 'writing/b.md'), '# b')
    expect(() => renameNode(lib, 'writing/a.md', 'b.md')).toThrowError(/WRITING_NAME_CONFLICT/)
  })

  it('源不存在则抛 WRITING_NOT_FOUND', () => {
    expect(() => renameNode(lib, 'writing/nope.md', 'x.md')).toThrowError(/WRITING_NOT_FOUND/)
  })
})

describe('moveNode', () => {
  it('移动文件到另一个目录', () => {
    fs.mkdirSync(path.join(lib, 'writing/A'), { recursive: true })
    fs.mkdirSync(path.join(lib, 'writing/B'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'writing/A/f.md'), '# f')
    const np = moveNode(lib, 'writing/A/f.md', 'writing/B')
    expect(np).toBe('writing/B/f.md')
    expect(fs.existsSync(path.join(lib, 'writing/A/f.md'))).toBe(false)
    expect(fs.existsSync(path.join(lib, 'writing/B/f.md'))).toBe(true)
  })

  it('目标已有同名则自动加 -HHMM 后缀', () => {
    fs.mkdirSync(path.join(lib, 'writing/A'), { recursive: true })
    fs.mkdirSync(path.join(lib, 'writing/B'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'writing/A/f.md'), '# f1')
    fs.writeFileSync(path.join(lib, 'writing/B/f.md'), '# f2')
    const np = moveNode(lib, 'writing/A/f.md', 'writing/B')
    expect(np).toMatch(/writing\/B\/f-\d{4}\.md$/)
  })

  it('不能移动到自身所在目录', () => {
    fs.mkdirSync(path.join(lib, 'writing/A'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'writing/A/f.md'), '# f')
    expect(() => moveNode(lib, 'writing/A/f.md', 'writing/A')).toThrowError(/WRITING_PATH_FORBIDDEN/)
  })

  it('源不存在则抛 WRITING_NOT_FOUND', () => {
    expect(() => moveNode(lib, 'writing/ghost.md', 'writing')).toThrowError(/WRITING_NOT_FOUND/)
  })
})

describe('deleteNode', () => {
  it('删除文件', () => {
    fs.mkdirSync(path.join(lib, 'writing'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'writing/x.md'), '# x')
    deleteNode(lib, 'writing/x.md')
    expect(fs.existsSync(path.join(lib, 'writing/x.md'))).toBe(false)
  })

  it('递归删除目录', () => {
    fs.mkdirSync(path.join(lib, 'writing/deep/nested'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'writing/deep/f.md'), '# f')
    deleteNode(lib, 'writing/deep')
    expect(fs.existsSync(path.join(lib, 'writing/deep'))).toBe(false)
  })

  it('源不存在则抛 WRITING_NOT_FOUND', () => {
    expect(() => deleteNode(lib, 'writing/nope.md')).toThrowError(/WRITING_NOT_FOUND/)
  })
})

describe('readWritingFile / writeWritingFile', () => {
  it('write 合并 frontmatter 并更新 updated', () => {
    fs.mkdirSync(path.join(lib, 'writing'), { recursive: true })
    const p = createFile(lib, 'writing', '', 'b.md')
    writeWritingFile(lib, p, '# 正文\n')
    const { frontmatter, body } = readWritingFile(lib, p)
    expect(frontmatter.type).toBe('writing')
    expect(body).toBe('# 正文\n')
  })

  it('write 保留已有 frontmatter 字段', () => {
    fs.mkdirSync(path.join(lib, 'writing'), { recursive: true })
    const p = createFile(lib, 'writing', '', 'c.md')
    // First write adds some custom frontmatter
    writeWritingFile(lib, p, '# 第一版\n')
    // Second write should preserve type and update 'updated'
    writeWritingFile(lib, p, '# 第二版\n')
    const { frontmatter, body } = readWritingFile(lib, p)
    expect(frontmatter.type).toBe('writing')
    expect(body).toBe('# 第二版\n')
    // updated should be set to today's date
    expect(frontmatter.updated).toBeDefined()
    expect(frontmatter.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('read 无 frontmatter 文件仍返回默认值', () => {
    fs.mkdirSync(path.join(lib, 'writing'), { recursive: true })
    fs.writeFileSync(path.join(lib, 'writing/plain.md'), '# plain')
    const { frontmatter, body } = readWritingFile(lib, 'writing/plain.md')
    expect(body).toBe('# plain')
    // gray-matter returns empty object when no frontmatter
    expect(frontmatter).toBeDefined()
  })
})

describe('ensureRoots', () => {
  it('创建 writing 和 repository 目录', () => {
    ensureRoots(lib)
    expect(fs.statSync(path.join(lib, 'writing')).isDirectory()).toBe(true)
    expect(fs.statSync(path.join(lib, 'repository')).isDirectory()).toBe(true)
  })

  it('幂等调用不报错', () => {
    ensureRoots(lib)
    ensureRoots(lib)
    expect(fs.statSync(path.join(lib, 'writing')).isDirectory()).toBe(true)
  })
})

describe('compareWritingNames / 日记 M.D 日期排序', () => {
  const DIARY_NAMES = ['10.12.html', '8.30 多Agent系统.html', '9.17.html', '9.28.html', '9.7 数据策略.html']
  const EXPECTED = ['8.30 多Agent系统.html', '9.7 数据策略.html', '9.17.html', '9.28.html', '10.12.html']

  it('M.D 前缀按 (month, day) 数值排序', () => {
    expect([...DIARY_NAMES].sort(compareWritingNames)).toEqual(EXPECTED)
  })

  it('一方无日期前缀时回退 zh localeCompare', () => {
    expect(compareWritingNames('9.7 数据策略.html', '随笔.md')).toBe('9.7 数据策略.html'.localeCompare('随笔.md', 'zh'))
    expect(compareWritingNames('a.md', 'b.md')).toBe('a.md'.localeCompare('b.md', 'zh'))
  })

  it('同日期时回退 localeCompare 决胜（全序，不依赖 readdir 顺序）', () => {
    expect(compareWritingNames('9.7 b.html', '9.7 a.html')).toBe('9.7 b.html'.localeCompare('9.7 a.html', 'zh'))
    expect(['9.7 b.html', '9.7 a.html'].sort(compareWritingNames)).toEqual(['9.7 a.html', '9.7 b.html'])
  })

  it('入参为相对路径时按 basename 比较', () => {
    expect(compareWritingNames('writing/日记/9.7.md', 'writing/日记/9.28.md')).toBeLessThan(0)
    expect(compareWritingNames('writing/日记/10.12.md', 'writing/日记/9.28.md')).toBeGreaterThan(0)
  })

  it('scanRoot 对日记目录按日期排序（真实文件名用例）', () => {
    fs.mkdirSync(path.join(lib, 'writing/日记/Hermes'), { recursive: true })
    for (const name of DIARY_NAMES) {
      fs.writeFileSync(path.join(lib, 'writing/日记/Hermes', name), '<html></html>')
    }
    const tree = scanRoot(lib, 'writing')
    const hermes = tree[0].children![0]
    expect(hermes.name).toBe('Hermes')
    expect(hermes.children!.map(c => c.name)).toEqual(EXPECTED)
  })
})

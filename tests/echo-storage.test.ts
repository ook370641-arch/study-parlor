import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  ensureEchoWorkspace,
  getEchoDir,
  assertInsideEchoDir,
  writeJsonAtomic,
  readJsonSafe,
  readEchoSettings,
  saveEchoSettings,
  assertAllowedLibraryRead,
} from '@electron/lib/echo/storage'

describe('Echo 专属目录隔离存储', () => {
  let lib: string
  beforeEach(() => {
    lib = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-lib-'))
    for (const d of ['notes', 'writing', '苏格拉底对话']) fs.mkdirSync(path.join(lib, d))
    fs.writeFileSync(path.join(lib, 'notes', 'keep.md'), 'original')
  })
  afterEach(() => {
    fs.rmSync(lib, { recursive: true, force: true })
  })

  it('幂等创建专属目录树且不改动原有目录', () => {
    const info = ensureEchoWorkspace(lib)
    expect(info.rootPath).toBe(path.join(lib, '点亮灯火'))
    for (const sub of ['audio', 'transcripts', 'cards', 'drafts', 'skills', 'prompts', 'sessions', 'index']) {
      expect(fs.existsSync(path.join(lib, '点亮灯火', sub))).toBe(true)
    }
    expect(fs.readFileSync(path.join(lib, 'notes', 'keep.md'), 'utf8')).toBe('original')
    expect(fs.readdirSync(lib).sort()).toEqual(['notes', 'writing', '点亮灯火', '苏格拉底对话'].sort())
    // 再次调用不覆盖已有文件
    writeJsonAtomic(path.join(info.rootPath, 'todos.json'), [{ id: 't1', text: 'a', done: false, created_at: 'x' }])
    ensureEchoWorkspace(lib)
    expect(readJsonSafe(path.join(info.rootPath, 'todos.json'), [])).toHaveLength(1)
  })

  it('assertInsideEchoDir 拒绝越界、.. 穿越以及回写 notes', () => {
    ensureEchoWorkspace(lib)
    expect(() => assertInsideEchoDir(lib, path.join(lib, 'notes', 'x.md'))).toThrow()
    expect(() => assertInsideEchoDir(lib, path.join(getEchoDir(lib), '..', 'notes', 'x.md'))).toThrow()
    expect(() => assertInsideEchoDir(lib, path.join(getEchoDir(lib), 'cards', 'ok.json'))).not.toThrow()
  })

  it('writeJsonAtomic 写合法 JSON 且不残留 .tmp', () => {
    ensureEchoWorkspace(lib)
    const p = path.join(getEchoDir(lib), 'materials.json')
    writeJsonAtomic(p, [{ id: 'm1' }])
    expect(readJsonSafe(p, [])).toEqual([{ id: 'm1' }])
    expect(fs.existsSync(p + '.tmp')).toBe(false)
  })

  it('writeJsonAtomic 使用独立临时文件并对瞬时 EPERM/EBUSY rename 失败重试', () => {
    ensureEchoWorkspace(lib)
    const p = path.join(getEchoDir(lib), 'sessions', 'echo-main.json')
    writeJsonAtomic(p, { turn: 0 })
    const origRename = fs.renameSync.bind(fs)
    const tmpNames: string[] = []
    let epermCount = 0
    const spy = vi.spyOn(fs, 'renameSync').mockImplementation((src, dest) => {
      tmpNames.push(String(src))
      if (epermCount < 3) {
        epermCount++
        throw Object.assign(new Error('EPERM mock'), { code: 'EPERM' })
      }
      return origRename(src, dest)
    })
    try {
      writeJsonAtomic(p, { turn: 1 })
      writeJsonAtomic(p, { turn: 2 })
    } finally { spy.mockRestore() }
    expect(epermCount).toBe(3)
    expect(tmpNames.length).toBe(5)
    expect(new Set(tmpNames.slice(0, 4)).size).toBe(1) // 同一次写入的重试复用同一临时文件
    expect(tmpNames[4]).not.toBe(tmpNames[0]) // 两次独立写入临时名不同，杜绝并发互撞
    expect(readJsonSafe(p, null)).toEqual({ turn: 2 })
    expect(fs.readdirSync(path.dirname(p)).filter(f => f.endsWith('.tmp'))).toHaveLength(0)
  })

  it('writeJsonAtomic 持续 EPERM 超过重试上限后抛错并清理临时文件、不破坏旧文件', () => {
    ensureEchoWorkspace(lib)
    const p = path.join(getEchoDir(lib), 'sessions', 'echo-main.json')
    writeJsonAtomic(p, { keep: true })
    const spy = vi.spyOn(fs, 'renameSync').mockImplementation(() => { throw Object.assign(new Error('locked'), { code: 'EPERM' }) })
    try {
      expect(() => writeJsonAtomic(p, { keep: false })).toThrow()
    } finally { spy.mockRestore() }
    expect(readJsonSafe(p, null)).toEqual({ keep: true })
    expect(fs.readdirSync(path.dirname(p)).filter(f => f.endsWith('.tmp'))).toHaveLength(0)
  })

  it('默认 Echo 设置跟随全局模型且不自动整理，可被局部覆盖保存', () => {
    ensureEchoWorkspace(lib)
    const s0 = readEchoSettings(lib)
    expect(s0.followGlobalModel).toBe(true)
    expect(s0.autoOrganizeOnReady).toBe(false)
    saveEchoSettings(lib, { autoOrganizeOnReady: true, disabledDomains: ['writing'] })
    const s1 = readEchoSettings(lib)
    expect(s1.autoOrganizeOnReady).toBe(true)
    expect(s1.disabledDomains).toEqual(['writing'])
  })

  it('只读检索路径白名单排除点亮灯火与目录外路径', () => {
    ensureEchoWorkspace(lib)
    expect(() => assertAllowedLibraryRead(lib, 'notes/keep.md')).not.toThrow()
    expect(() => assertAllowedLibraryRead(lib, 'notes/../../outside.md')).toThrow()
    expect(() => assertAllowedLibraryRead(lib, '点亮灯火/transcripts/a.json')).toThrow()
  })
})

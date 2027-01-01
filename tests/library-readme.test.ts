import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => ({}) as Record<string, (event: unknown, arg: any) => Promise<any>>)

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, arg: any) => Promise<any>) => {
      handlers[channel] = handler
    },
    on: () => {},
  },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from('enc:' + s),
    decryptString: (b: Buffer) => b.toString(),
  },
}))

vi.mock('../electron/lib/llm-configs', () => ({
  createLlmConfigActions: () => ({}),
}))
vi.mock('../electron/lib/kimi', () => ({
  listModelsWithCredentials: vi.fn(),
}))

import template from '../electron/lib/library-readme.md?raw'
import {
  ensureLibraryReadme,
  LIBRARY_README_MARKER,
  LIBRARY_README_CONTENT,
} from '../electron/lib/library-readme'
import { registerConfigIpc } from '../electron/ipc/config'
import { registerStateIpc } from '../electron/ipc/state'
import { setConfigDir, setStateDir, type AppConfig } from '../electron/env'

let root: string
let lib: string
const OLD_LIBRARY_ENV = process.env.STUDY_LIBRARY_PATH

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-readme-test-'))
  lib = path.join(root, 'lib')
  fs.mkdirSync(lib)
  setConfigDir(path.join(root, 'config'))
  setStateDir(path.join(root, 'state'))
  process.env.STUDY_LIBRARY_PATH = lib
})

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
  setConfigDir(null)
  setStateDir(null)
  if (OLD_LIBRARY_ENV === undefined) delete process.env.STUDY_LIBRARY_PATH
  else process.env.STUDY_LIBRARY_PATH = OLD_LIBRARY_ENV
})

describe('ensureLibraryReadme', () => {
  it('首次在空目录创建 README.md，内容与导入模板严格相等', async () => {
    await ensureLibraryReadme(lib)
    const target = path.join(lib, 'README.md')
    expect(fs.existsSync(target)).toBe(true)
    expect(fs.readFileSync(target, 'utf8')).toBe(template)
    expect(template).toBe(LIBRARY_README_CONTENT)
    expect(template).toContain(LIBRARY_README_MARKER)
  })

  it('幂等：内容已相同时不重写（mtimeMs 不变）', async () => {
    await ensureLibraryReadme(lib)
    const target = path.join(lib, 'README.md')
    const past = new Date(Date.now() - 60_000)
    fs.utimesSync(target, past, past)
    const before = fs.statSync(target).mtimeMs
    await ensureLibraryReadme(lib)
    expect(fs.statSync(target).mtimeMs).toBe(before)
    expect(fs.readFileSync(target, 'utf8')).toBe(template)
  })

  it('带管理标记的旧版/不同内容会被更新为新模板', async () => {
    const target = path.join(lib, 'README.md')
    fs.writeFileSync(target, `${LIBRARY_README_MARKER} v0 -->\n旧内容\n`, 'utf8')
    await ensureLibraryReadme(lib)
    expect(fs.readFileSync(target, 'utf8')).toBe(template)
  })

  it('不带管理标记的人工 README 原样保留不被覆盖', async () => {
    const target = path.join(lib, 'README.md')
    const manual = '# 我自己的说明\n请勿覆盖\n'
    fs.writeFileSync(target, manual, 'utf8')
    await ensureLibraryReadme(lib)
    expect(fs.readFileSync(target, 'utf8')).toBe(manual)
  })

  it('空值/非法 libraryRoot 与不存在的目录安全返回，不乱建学习库目录', async () => {
    await expect(ensureLibraryReadme('')).resolves.toBeUndefined()
    await expect(ensureLibraryReadme('   ')).resolves.toBeUndefined()
    await expect(ensureLibraryReadme(null)).resolves.toBeUndefined()
    await expect(ensureLibraryReadme(undefined)).resolves.toBeUndefined()
    const missing = path.join(root, 'does-not-exist')
    await expect(ensureLibraryReadme(missing)).resolves.toBeUndefined()
    expect(fs.existsSync(missing)).toBe(false)
  })

  it('写入失败时只记 warn 不 throw', async () => {
    // README.md 位置被同名目录占用 → readFile 抛 EISDIR/EPERM，模拟不可写场景
    fs.mkdirSync(path.join(lib, 'README.md'))
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(ensureLibraryReadme(lib)).resolves.toBeUndefined()
    expect(warnSpy).toHaveBeenCalled()
    warnSpy.mockRestore()
  })
})

describe('挂载点：指定/启动解析学习库时自动 ensure README', () => {
  it('config:setLibraryPath 指定学习库路径后自动创建同一份 README', async () => {
    const nextLib = path.join(root, 'next-lib')
    fs.mkdirSync(nextLib)
    registerConfigIpc({ libraryPath: lib } as AppConfig)
    const handler = handlers['config:setLibraryPath']
    expect(handler).toBeTypeOf('function')
    const res = await handler({}, nextLib)
    expect(res).toEqual({ ok: true })
    expect(fs.readFileSync(path.join(nextLib, 'README.md'), 'utf8')).toBe(template)
  })

  it('config:setLibraryPath 在目录不存在时不抛错，设置仍生效', async () => {
    registerConfigIpc({ libraryPath: lib } as AppConfig)
    const missing = path.join(root, 'missing-target')
    await expect(handlers['config:setLibraryPath']({}, missing)).resolves.toEqual({ ok: true })
  })

  it('registerStateIpc 启动解析/初始化学习库根时自动补上 README', async () => {
    expect(fs.existsSync(path.join(lib, 'README.md'))).toBe(false)
    registerStateIpc({ libraryPath: lib } as AppConfig)
    await vi.waitFor(() => {
      expect(fs.existsSync(path.join(lib, 'README.md'))).toBe(true)
    })
    expect(fs.readFileSync(path.join(lib, 'README.md'), 'utf8')).toBe(template)
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { collectObservedBriefingItems } from '@electron/lib/briefing/source-scanner'

let lib: string
beforeEach(() => {
  lib = fs.mkdtempSync(path.join(os.tmpdir(), 'src-scan-'))
  fs.mkdirSync(path.join(lib, 'notes'), { recursive: true })
  fs.mkdirSync(path.join(lib, 'repository'), { recursive: true })
  fs.writeFileSync(path.join(lib, 'notes', 'n.md'), '笔记正文')
  fs.writeFileSync(path.join(lib, 'repository', 'r.md'), '仓库正文')
})
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(lib, { recursive: true, force: true }) })

describe('共享变更扫描的完整性保护', () => {
  it('notes 目录读取失败时不把 local:notes 标为完整扫描，repository 成功时也不借用同一域 key 放行删除', () => {
    const orig = fs.readdirSync.bind(fs)
    vi.spyOn(fs, 'readdirSync').mockImplementation(((p: fs.PathLike, ...args: unknown[]) => {
      if (String(p) === path.join(lib, 'notes')) throw new Error('EACCES simulated')
      return (orig as (...a: unknown[]) => unknown)(p, ...args)
    }) as typeof fs.readdirSync)
    const r = collectObservedBriefingItems(lib)
    expect(r.completeLocalScopes).not.toContain('local:notes')
  })
})

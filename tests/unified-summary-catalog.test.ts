import { afterEach, beforeEach, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  catalogPath, loadCatalog, saveCatalog, updateEntry,
  updateBriefingSummaryEntry, loadUnifiedSummaryEntries,
} from '@electron/lib/writing-catalog'

let lib: string
beforeEach(() => {
  lib = fs.mkdtempSync(path.join(os.tmpdir(), 'unified-cat-'))
  fs.mkdirSync(path.join(lib, 'writing'), { recursive: true })
  fs.mkdirSync(path.join(lib, 'repository'), { recursive: true })
})
afterEach(() => { fs.rmSync(lib, { recursive: true, force: true }) })

it('写作与仓库摘要迁移到学习库根目录同一个 .catalog.json，迁移成功后删除旧文件', () => {
  const wPath = path.join(lib, 'writing', '.catalog.json')
  const rPath = path.join(lib, 'repository', '.catalog.json')
  fs.writeFileSync(wPath, JSON.stringify({
    version: 2, entries: { 'writing/a.md': { title: 'A', summary: '写作旧摘要', mtimeMs: 11 } },
    groups: { 'writing/g': { summary: '写作组摘要', signature: 's1' } }, stamped: {},
  }))
  fs.writeFileSync(rPath, JSON.stringify({
    version: 2, entries: { 'repository/b.md': { title: 'B', summary: '仓库旧摘要', mtimeMs: 22 } },
    groups: {}, stamped: { 'repository/b.md': 22 },
  }))

  expect(catalogPath(lib, 'writing')).toBe(path.join(lib, '.catalog.json'))
  expect(loadCatalog(lib, 'writing').entries['writing/a.md']?.summary).toBe('写作旧摘要')
  expect(loadCatalog(lib, 'repository').entries['repository/b.md']?.summary).toBe('仓库旧摘要')
  expect(fs.existsSync(wPath)).toBe(false)
  expect(fs.existsSync(rPath)).toBe(false)

  const onDisk = JSON.parse(fs.readFileSync(catalogPath(lib, 'writing'), 'utf8'))
  expect(onDisk.version).toBe(3)
})

it('写作/仓库/其他域摘要读写同一根文件时互不覆盖，并汇总为统一视图', () => {
  updateEntry(lib, 'writing', 'writing/a.md', { title: 'A', summary: '写作AI摘要', mtimeMs: 10, contentHash: 'h1' })
  updateEntry(lib, 'repository', 'repository/b.md', { title: 'B', summary: '仓库AI摘要', mtimeMs: 20 })
  updateBriefingSummaryEntry(lib, 'notes/c.md', {
    itemId: 'notes/c.md', relativePath: 'notes/c.md', domain: 'notes', title: 'C', summary: '笔记AI摘要',
    mtimeMs: 30, contentHash: 'h3', summarySource: 'llm', summaryUpdatedAt: '2026-12-26T01:00:00.000Z',
  })

  expect(catalogPath(lib, 'repository')).toBe(path.join(lib, '.catalog.json'))
  expect(loadCatalog(lib, 'writing').entries['writing/a.md']?.summary).toBe('写作AI摘要')
  expect(loadCatalog(lib, 'repository').entries['repository/b.md']?.summary).toBe('仓库AI摘要')
  const all = loadUnifiedSummaryEntries(lib)
  expect(all.map(e => e.itemId).sort()).toEqual(['notes/c.md', 'repository/b.md', 'writing/a.md'])
  expect(all.find(e => e.itemId === 'writing/a.md')?.domain).toBe('writing')
  expect(all.find(e => e.itemId === 'repository/b.md')?.domain).toBe('notes')
  expect(all.find(e => e.itemId === 'notes/c.md')?.summary).toBe('笔记AI摘要')

  const c = loadCatalog(lib, 'writing')
  saveCatalog(lib, 'writing', { ...c, entries: {} })
  expect(loadBriefingIntact()).toBe(true)
})

function loadBriefingIntact(): boolean {
  return loadUnifiedSummaryEntries(lib).some(e => e.itemId === 'notes/c.md')
}

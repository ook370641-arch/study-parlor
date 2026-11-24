import { describe, expect, it } from 'vitest'
import {
  canPinWritingPath,
  createEmptyContentPins,
  globalPinnedItems,
  normalItems,
  normalizeContentPins,
  removeContentPinKey,
  renameContentPinPathPrefix,
  reorderContentPins,
  toggleContentPin,
} from '../src/lib/content-pins'

describe('content pins', () => {
  it('only allows concrete markdown and html writing files', () => {
    expect(canPinWritingPath('writing/a.md')).toBe(true)
    expect(canPinWritingPath('repository/a.HTML')).toBe(true)
    expect(canPinWritingPath('repository/a.pdf')).toBe(false)
    expect(canPinWritingPath('repository/a.xlsx')).toBe(false)
    expect(canPinWritingPath('writing/a.md/child.md')).toBe(false)
  })

  it('splits global pinned items from normal items without duplicates', () => {
    let pins = createEmptyContentPins()
    pins = toggleContentPin(pins, 'studyTopics', 'a')
    pins = toggleContentPin(pins, 'studyTopics', 'c')
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]
    const key = (item: { id: string }) => item.id
    expect(globalPinnedItems(items, pins, 'studyTopics', key)).toEqual([{ id: 'a' }, { id: 'c' }])
    expect(normalItems(items, pins, 'studyTopics', key)).toEqual([{ id: 'b' }, { id: 'd' }])
  })

  it('keeps manual pinned order independent and appends new pins to it', () => {
    let pins = createEmptyContentPins()
    for (const key of ['a', 'b', 'c']) pins = toggleContentPin(pins, 'books', key)
    pins = reorderContentPins(pins, 'books', ['c', 'a', 'b'])
    pins = toggleContentPin(pins, 'books', 'd')
    const items = ['a', 'b', 'c', 'd'].map(id => ({ id }))
    expect(globalPinnedItems(items, pins, 'books', x => x.id).map(x => x.id)).toEqual(['c', 'a', 'b', 'd'])
    pins = toggleContentPin(pins, 'books', 'a')
    expect(pins.order.books).toEqual(['c', 'b', 'd'])
    expect(globalPinnedItems(items, pins, 'books', x => x.id).map(x => x.id)).toEqual(['c', 'b', 'd'])
  })

  it('migrates only exact path prefixes and preserves pinned order', () => {
    let pins = createEmptyContentPins()
    for (const key of ['writing/foo/a.md', 'writing/foo/bar/b.md', 'writing/foobar/c.md']) {
      pins = toggleContentPin(pins, 'writingFiles', key)
    }
    pins = reorderContentPins(pins, 'writingFiles', ['writing/foo/bar/b.md', 'writing/foo/a.md', 'writing/foobar/c.md'])
    const next = renameContentPinPathPrefix(pins, 'writingFiles', 'writing/foo', 'writing/new')
    expect(next.writingFiles.sort()).toEqual(['writing/new/a.md', 'writing/foobar/c.md', 'writing/new/bar/b.md'].sort())
    expect(next.order.writingFiles).toEqual(['writing/new/bar/b.md', 'writing/new/a.md', 'writing/foobar/c.md'])
  })

  it('removes a key and normalizes malformed persisted data', () => {
    const raw = {
      version: 1,
      studyTopics: ['a', 'a', '', 3],
      writingFiles: ['writing/a.md'],
      notes: [],
      blogArticles: ['https://a'],
      books: [],
      order: { studyTopics: ['a', 'ghost', 'a'], writingFiles: 'bad' },
    }
    const normalized = normalizeContentPins(raw)
    expect(normalized.studyTopics).toEqual(['a'])
    expect(normalized.order.studyTopics).toEqual(['a'])
    expect(normalized.order.writingFiles).toEqual([])
    const removed = removeContentPinKey(normalized, 'studyTopics', 'a')
    expect(removed.studyTopics).toEqual([])
    expect(removed.order.studyTopics).toEqual([])
    expect(removed.writingFiles).toEqual(['writing/a.md'])
    expect(removed.blogArticles).toEqual(['https://a'])
  })
})

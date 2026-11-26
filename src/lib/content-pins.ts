import type { ContentPins, ContentPinScope } from '@shared/index'

export const CONTENT_PIN_SCOPES = ['studyTopics', 'writingFiles', 'notes', 'blogArticles', 'books'] as const

export function createEmptyContentPins(): ContentPins {
  return {
    version: 1,
    studyTopics: [],
    writingFiles: [],
    notes: [],
    blogArticles: [],
    books: [],
    order: { studyTopics: [], writingFiles: [], notes: [], blogArticles: [], books: [] },
  }
}

function strings(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0))]
}

export function normalizeContentPins(input: unknown): ContentPins {
  const raw = (input && typeof input === 'object' ? input : {}) as Partial<ContentPins>
  const empty = createEmptyContentPins()
  for (const scope of CONTENT_PIN_SCOPES) empty[scope] = strings(raw[scope])
  const rawOrder = raw.order && typeof raw.order === 'object' ? raw.order : createEmptyContentPins().order
  for (const scope of CONTENT_PIN_SCOPES) {
    const allowed = new Set(empty[scope])
    empty.order[scope] = strings(rawOrder[scope]).filter(key => allowed.has(key))
  }
  return empty
}

export function canPinWritingPath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/')
  const parts = normalized.split('/')
  if (parts.length < 2 || !['writing', 'repository'].includes(parts[0])) return false
  if (parts.slice(1, -1).some(part => /\.(md|html)$/i.test(part))) return false
  return /\.(md|html)$/i.test(parts[parts.length - 1])
}

export function isContentPinned(pins: ContentPins, scope: ContentPinScope, key: string): boolean {
  return pins[scope].includes(key)
}

export function toggleContentPin(pins: ContentPins, scope: ContentPinScope, key: string): ContentPins {
  if (!key) return pins
  if (pins[scope].includes(key)) return removeContentPinKey(pins, scope, key)
  const next = normalizeContentPins(pins)
  next[scope] = [...next[scope], key]
  if (next.order[scope].length > 0) next.order[scope] = [...next.order[scope], key]
  return next
}

export function removeContentPinKey(pins: ContentPins, scope: ContentPinScope, key: string): ContentPins {
  const next = normalizeContentPins(pins)
  next[scope] = next[scope].filter(item => item !== key)
  next.order[scope] = next.order[scope].filter(item => item !== key)
  return next
}

export function reorderContentPins(pins: ContentPins, scope: ContentPinScope, orderedKeys: string[]): ContentPins {
  const next = normalizeContentPins(pins)
  const allowed = new Set(next[scope])
  const reordered = strings(orderedKeys).filter(key => allowed.has(key))
  next.order[scope] = [...reordered, ...next[scope].filter(key => !reordered.includes(key))]
  return next
}

export function moveOrderedKey(keys: string[], source: string, target: string, placement: 'before' | 'after'): string[] {
  if (source === target || !keys.includes(source) || !keys.includes(target)) return keys
  const next = keys.filter(key => key !== source)
  const targetIndex = next.indexOf(target)
  next.splice(targetIndex + (placement === 'after' ? 1 : 0), 0, source)
  return next
}

export function globalPinnedItems<T>(items: T[], pins: ContentPins, scope: ContentPinScope, keyOf: (item: T) => string): T[] {
  const pinned = items.filter(item => isContentPinned(pins, scope, keyOf(item)))
  const order = pins.order[scope]
  if (order.length === 0) return pinned
  const rank = new Map(order.map((key, index) => [key, index]))
  return pinned.map((item, index) => ({ item, index })).sort((a, b) => {
    const ai = rank.get(keyOf(a.item))
    const bi = rank.get(keyOf(b.item))
    if (ai !== undefined && bi !== undefined) return ai - bi
    if (ai !== undefined) return -1
    if (bi !== undefined) return 1
    return a.index - b.index
  }).map(({ item }) => item)
}

export function normalItems<T>(items: T[], pins: ContentPins, scope: ContentPinScope, keyOf: (item: T) => string): T[] {
  return items.filter(item => !isContentPinned(pins, scope, keyOf(item)))
}

function renameKey(key: string, oldPrefix: string, newPrefix: string): string {
  if (key === oldPrefix) return newPrefix
  return key.startsWith(oldPrefix + '/') ? newPrefix + key.slice(oldPrefix.length) : key
}

export function renameContentPinPathPrefix(pins: ContentPins, scope: ContentPinScope, oldPrefix: string, newPrefix: string): ContentPins {
  const next = normalizeContentPins(pins)
  next[scope] = next[scope].map(key => renameKey(key, oldPrefix, newPrefix))
  next.order[scope] = next.order[scope].map(key => renameKey(key, oldPrefix, newPrefix))
  return normalizeContentPins(next)
}

export function removeContentPinPathPrefix(pins: ContentPins, scope: ContentPinScope, prefix: string): ContentPins {
  const next = normalizeContentPins(pins)
  const keep = (key: string) => key !== prefix && !key.startsWith(prefix + '/')
  next[scope] = next[scope].filter(keep)
  next.order[scope] = next.order[scope].filter(keep)
  return next
}

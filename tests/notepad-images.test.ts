import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

import {
  NOTEPAD_IMAGE_SCHEME,
  NOTEPAD_IMAGE_FILE_RE,
  notepadImageDisplayUrl,
  parseNotepadImageRef,
  dehydrateImagesInData,
  hydrateImagesInData,
  hasInlineBase64Images,
} from '../electron/lib/notepad-images'
import { loadNotepadData, saveNotepadData } from '../electron/lib/notepad-data'
import { setConfigDir, setStateDir } from '../electron/env'
import type { AppConfig } from '../electron/env'
import { registerStateIpc, getCurrentState, patchState } from '../electron/ipc/state'

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const JPG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7])
const GIF_BYTES = Buffer.from('GIF89a-test-bytes')
const WEBP_BYTES = Buffer.from('RIFF....WEBPVP8 ')

function toDataUrl(mime: string, buf: Buffer): string {
  return `data:${mime};base64,${buf.toString('base64')}`
}

function hashFile(buf: Buffer, ext: string): string {
  return `${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16)}${ext}`
}

const dirs: string[] = []
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-notepad-img-'))
  dirs.push(dir)
  return dir
}

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  setConfigDir(null)
  setStateDir(null)
  vi.restoreAllMocks()
  while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('parseNotepadImageRef / notepadImageDisplayUrl', () => {
  const file = '0123456789abcdef.png'

  it('accepts exact relative ref and protocol URL (case-insensitive scheme/host)', () => {
    expect(parseNotepadImageRef(`notepad-images/${file}`)).toEqual({ file })
    expect(parseNotepadImageRef(`sp-notepad-img://local/${file}`)).toEqual({ file })
    expect(parseNotepadImageRef(`SP-NOTEPAD-IMG://LOCAL/${file}`)).toEqual({ file })
    expect(NOTEPAD_IMAGE_SCHEME).toBe('sp-notepad-img')
    expect(notepadImageDisplayUrl(file)).toBe(`sp-notepad-img://local/${file}`)
  })

  it('rejects traversal, encoding tricks, wrong host/ext/path, and non-strings', () => {
    const bad = [
      '',
      'notepad-images/',
      'notepad-images/../0123456789abcdef.png',
      'notepad-images/..\\0123456789abcdef.png',
      'notepad-images/sub/0123456789abcdef.png',
      'notepad-images/%2e%2e%2f0123456789abcdef.png',
      'notepad-images/0123456789abcdef%2f.png',
      'notepad-images/%zz0123456789abcdef.png',
      'notepad-images/0123456789ABCDEFF.png',
      'notepad-images/0123456789abcdef.svg',
      'notepad-images/0123456789abcdef.png.exe',
      'Notepad-Images/0123456789abcdef.png',
      'sp-notepad-img://other/0123456789abcdef.png',
      'sp-notepad-img://local/sub/0123456789abcdef.png',
      'sp-notepad-img://local/../0123456789abcdef.png',
      'sp-notepad-img://local/..%2f0123456789abcdef.png',
      'sp-notepad-img://local/%2e%2e%2f0123456789abcdef.png',
      'sp-notepad-img://local/%5c0123456789abcdef.png',
      'sp-notepad-img://local/%zz.png',
      'file:///0123456789abcdef.png',
      123,
      null,
      undefined,
    ]
    for (const value of bad) expect(parseNotepadImageRef(value)).toBeNull()
    expect(NOTEPAD_IMAGE_FILE_RE.test('0123456789abcdef.jpeg')).toBe(true)
  })
})

describe('dehydrateImagesInData / hydrateImagesInData', () => {
  it('writes content-addressed files for all four image fields, dedupes, and roundtrips idempotently', () => {
    const configDir = tempDir()
    const pngUrl = toDataUrl('image/png', PNG_BYTES)
    const data = {
      notepadItems: [{
        id: 'i1', images: [pngUrl, toDataUrl('image/jpeg', JPG_BYTES), 'not-a-valid-image', ''],
        comments: [{ id: 'c1', text: 'hi', images: [pngUrl, toDataUrl('image/gif', GIF_BYTES)] }],
      }],
      notepadLog: [{
        id: 'l1', images: [toDataUrl('image/webp', WEBP_BYTES)],
        comments: [{ id: 'c2', text: 'c', images: [pngUrl] }],
      }],
    }

    const dehydrated = dehydrateImagesInData(configDir, data)
    const imagesDir = path.join(configDir, 'notepad-images')
    const filesOnDisk = fs.readdirSync(imagesDir).sort()
    expect(filesOnDisk).toHaveLength(4)

    const pngName = hashFile(PNG_BYTES, '.png')
    expect(dehydrated.notepadItems[0].images).toEqual([
      `notepad-images/${pngName}`,
      `notepad-images/${hashFile(JPG_BYTES, '.jpg')}`,
    ])
    expect(dehydrated.notepadItems[0].comments[0].images).toEqual([
      `notepad-images/${pngName}`,
      `notepad-images/${hashFile(GIF_BYTES, '.gif')}`,
    ])
    expect(dehydrated.notepadLog[0].images).toEqual([
      `notepad-images/${hashFile(WEBP_BYTES, '.webp')}`,
    ])
    expect(dehydrated.notepadLog[0].comments[0].images).toEqual([`notepad-images/${pngName}`])
    expect(fs.readFileSync(path.join(imagesDir, pngName))).toEqual(PNG_BYTES)
    expect(hasInlineBase64Images(dehydrated)).toBe(false)

    const hydrated = hydrateImagesInData(configDir, dehydrated)
    expect(hydrated.notepadItems[0].images![0]).toBe(`sp-notepad-img://local/${pngName}`)
    // Round-trip UI display URLs back through dehydrate: disk JSON and image dir unchanged
    const again = dehydrateImagesInData(configDir, hydrated)
    expect(again).toEqual(dehydrated)
    expect(fs.readdirSync(imagesDir).sort()).toEqual(filesOnDisk)
  })

  it('hydrate keeps legacy data: URLs intact and normalizes valid refs', () => {
    const configDir = tempDir()
    const dataUrl = toDataUrl('image/png', PNG_BYTES)
    const hydrated = hydrateImagesInData(configDir, {
      notepadItems: [{ id: 'a', images: ['notepad-images/0123456789abcdef.png', dataUrl, 'bad'] }],
      notepadLog: [],
    })
    expect(hydrated.notepadItems[0].images).toEqual([
      'sp-notepad-img://local/0123456789abcdef.png',
      dataUrl,
    ])
  })
})

describe('notepad-data lazy migration and load/save roundtrip', () => {
  it('migrates legacy base64 on first load, rewrites .bak to small refs, and stays idempotent', () => {
    const configDir = tempDir()
    const dataUrl = toDataUrl('image/png', PNG_BYTES)
    const legacy = {
      notepadItems: [{ id: 'i1', text: 'a', images: [dataUrl] }],
      notepadLog: [{ id: 'l1', text: 'b', images: [dataUrl], comments: [{ id: 'c', text: '', images: [dataUrl] }] }],
    }
    const jsonPath = path.join(configDir, 'notepad.json')
    fs.writeFileSync(jsonPath, JSON.stringify(legacy, null, 2))
    fs.writeFileSync(jsonPath + '.bak', JSON.stringify(legacy))

    const loaded = loadNotepadData(configDir)
    const expectedUrl = notepadImageDisplayUrl(hashFile(PNG_BYTES, '.png'))
    expect(loaded.notepadItems[0].images).toEqual([expectedUrl])
    expect(loaded.notepadLog[0].comments![0].images).toEqual([expectedUrl])

    const onDiskText = fs.readFileSync(jsonPath, 'utf8')
    expect(onDiskText).not.toContain('data:image')
    expect(onDiskText).toContain('notepad-images/')
    expect(fs.readFileSync(jsonPath + '.bak', 'utf8')).toBe(onDiskText)

    const mtimeBefore = fs.statSync(jsonPath).mtimeMs
    const loaded2 = loadNotepadData(configDir)
    expect(loaded2).toEqual(loaded)
    expect(fs.statSync(jsonPath).mtimeMs).toBe(mtimeBefore)
  })

  it('falls back to hydrated raw data (data: URLs intact) without throwing when migration write fails', () => {
    const configDir = tempDir()
    const dataUrl = toDataUrl('image/png', PNG_BYTES)
    fs.writeFileSync(path.join(configDir, 'notepad.json'), JSON.stringify({
      notepadItems: [{ id: 'i1', images: [dataUrl] }], notepadLog: [],
    }))
    // Occupy the atomic temp path with a directory so safeWriteJson's writeFileSync fails
    fs.mkdirSync(path.join(configDir, 'notepad.json.tmp'))
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const loaded = loadNotepadData(configDir)
    expect(loaded.notepadItems[0].images).toEqual([dataUrl])
    expect(errSpy).toHaveBeenCalled()
    expect(fs.existsSync(path.join(configDir, 'notepad.json'))).toBe(true)
  })

  it('saveNotepadData dehydrates new base64 and writes small JSON via safeWriteJson', () => {
    const configDir = tempDir()
    saveNotepadData(configDir, {
      notepadItems: [{ id: 'x', text: 't', category: 'bug', createdAt: '2026-01-01', images: [toDataUrl('image/png', PNG_BYTES)] }],
      notepadLog: [],
    })
    const disk = JSON.parse(fs.readFileSync(path.join(configDir, 'notepad.json'), 'utf8'))
    expect(disk.notepadItems[0].images[0]).toMatch(/^notepad-images\/[a-f0-9]{16}\.png$/)
  })
})

describe('patchState / getCurrentState integration', () => {
  it('roundtrips hydrated protocol URLs with zero disk churn and accepts new base64 images', () => {
    const configDir = tempDir()
    const stateDir = tempDir()
    const lib = tempDir()
    setConfigDir(configDir)
    setStateDir(stateDir)
    registerStateIpc({ libraryPath: lib } as AppConfig)

    const pngUrl = toDataUrl('image/png', PNG_BYTES)
    saveNotepadData(configDir, {
      notepadItems: [{ id: 'n1', text: 't', category: 'improvement', createdAt: '2026-01-01', images: [pngUrl] }],
      notepadLog: [],
    })
    const beforeDisk = fs.readFileSync(path.join(configDir, 'notepad.json'), 'utf8')

    const s1 = getCurrentState()
    expect(s1.notepadItems?.[0].images?.[0]).toBe(notepadImageDisplayUrl(hashFile(PNG_BYTES, '.png')))

    patchState({ notepadItems: s1.notepadItems, notepadLog: s1.notepadLog })
    expect(fs.readFileSync(path.join(configDir, 'notepad.json'), 'utf8')).toBe(beforeDisk)

    const newJpg = toDataUrl('image/jpeg', JPG_BYTES)
    patchState({
      notepadItems: [{ ...s1.notepadItems![0], images: [...s1.notepadItems![0].images!, newJpg] }],
    })
    const disk = JSON.parse(fs.readFileSync(path.join(configDir, 'notepad.json'), 'utf8'))
    expect(disk.notepadItems[0].images).toHaveLength(2)
    expect(disk.notepadItems[0].images[1]).toBe(`notepad-images/${hashFile(JPG_BYTES, '.jpg')}`)
    expect(fs.readdirSync(path.join(configDir, 'notepad-images'))).toHaveLength(2)
    expect(getCurrentState().notepadItems?.[0].images?.[1]).toBe(
      notepadImageDisplayUrl(`${crypto.createHash('sha256').update(JPG_BYTES).digest('hex').slice(0, 16)}.jpg`),
    )
  })
})

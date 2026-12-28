import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { protocol } from 'electron'

import {
  NOTEPAD_IMAGE_SCHEME,
  registerNotepadImageSchemePrivileges,
  registerNotepadImageProtocol,
  handleNotepadImageRequest,
} from '../electron/lib/notepad-image-protocol'
import { notepadImageDisplayUrl } from '../electron/lib/notepad-images'
import { setConfigDir } from '../electron/env'

vi.mock('electron', () => ({
  protocol: {
    registerSchemesAsPrivileged: vi.fn(),
    handle: vi.fn(),
  },
}))

let imagesDir: string
let rootDir: string

beforeEach(() => {
  rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-notepad-proto-'))
  imagesDir = path.join(rootDir, 'notepad-images')
  fs.mkdirSync(imagesDir, { recursive: true })
  vi.clearAllMocks()
})

afterEach(() => {
  setConfigDir(null)
  fs.rmSync(rootDir, { recursive: true, force: true })
})

describe('handleNotepadImageRequest', () => {
  it('serves valid image bytes with immutable cache headers and content-type by extension', async () => {
    const cases = [
      ['0123456789abcdef.png', 'image/png'],
      ['0123456789abcdef.jpg', 'image/jpeg'],
      ['0123456789abcdef.jpeg', 'image/jpeg'],
      ['0123456789abcdef.gif', 'image/gif'],
      ['0123456789abcdef.webp', 'image/webp'],
    ] as const
    for (const [file, mime] of cases) {
      const bytes = Buffer.from(`bytes-for-${file}`)
      fs.writeFileSync(path.join(imagesDir, file), bytes)
      const res = handleNotepadImageRequest(notepadImageDisplayUrl(file), imagesDir)
      expect(res.status).toBe(200)
      expect(res.headers.get('Content-Type')).toBe(mime)
      expect(res.headers.get('Content-Length')).toBe(String(bytes.byteLength))
      expect(res.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable')
      expect(Buffer.from(await res.arrayBuffer())).toEqual(bytes)
    }
  })

  it('returns 404 for missing files, non-local hosts, and traversal attempts', () => {
    const outsidePng = path.join(rootDir, 'secret.png')
    fs.writeFileSync(outsidePng, 'secret-bytes')
    const badUrls = [
      notepadImageDisplayUrl('ffffffffffffffff.png'), // missing
      'sp-notepad-img://other/0123456789abcdef.png',
      'sp-notepad-img://local/../secret.png',
      'sp-notepad-img://local/..%2fsecret.png',
      'sp-notepad-img://local/%2e%2e%2fsecret.png',
      'sp-notepad-img://local/sub/0123456789abcdef.png',
      'notepad-images/0123456789abcdef.png',
      'sp-notepad-img://local/not-a-hash.png',
      'not-a-url',
    ]
    for (const u of badUrls) {
      const res = handleNotepadImageRequest(u, imagesDir)
      expect(res.status).toBe(404)
    }
  })
})

describe('protocol registration wrappers', () => {
  it('registers scheme privileges before ready and handles requests using getConfigDir()', async () => {
    registerNotepadImageSchemePrivileges()
    expect(protocol.registerSchemesAsPrivileged).toHaveBeenCalledWith([
      {
        scheme: NOTEPAD_IMAGE_SCHEME,
        privileges: { standard: true, secure: true, supportFetchAPI: false, stream: true },
      },
    ])

    const file = 'fedcba9876543210.webp'
    const bytes = Buffer.from('webp-data')
    fs.writeFileSync(path.join(imagesDir, file), bytes)
    setConfigDir(rootDir)

    registerNotepadImageProtocol()
    expect(protocol.handle).toHaveBeenCalledWith(NOTEPAD_IMAGE_SCHEME, expect.any(Function))
    const handler = vi.mocked(protocol.handle).mock.calls[0][1] as (req: { url: string }) => Promise<Response> | Response
    const res = await handler({ url: notepadImageDisplayUrl(file) })
    expect(res.status).toBe(200)
    expect(Buffer.from(await res.arrayBuffer())).toEqual(bytes)
  })
})

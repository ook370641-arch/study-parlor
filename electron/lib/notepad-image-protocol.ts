import { protocol } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { getConfigDir } from '../env'
import {
  NOTEPAD_IMAGE_SCHEME,
  NOTEPAD_IMAGE_DIR_NAME,
  notepadImageDisplayUrl,
  parseNotepadImageRef,
} from './notepad-images'

export { NOTEPAD_IMAGE_SCHEME, notepadImageDisplayUrl, parseNotepadImageRef }

const CONTENT_TYPE_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
}

function notFound(): Response {
  return new Response('Not Found', { status: 404 })
}

export function handleNotepadImageRequest(url: string, imagesDir: string): Response {
  if (typeof url !== 'string' || !url.toLowerCase().startsWith(`${NOTEPAD_IMAGE_SCHEME.toLowerCase()}:`)) {
    return notFound()
  }
  const ref = parseNotepadImageRef(url)
  if (!ref) return notFound()
  const absPath = path.join(imagesDir, ref.file)
  if (path.resolve(path.dirname(absPath)) !== path.resolve(imagesDir)) return notFound()
  try {
    if (!fs.existsSync(absPath)) return notFound()
    const buf = fs.readFileSync(absPath)
    const ext = path.extname(ref.file).toLowerCase()
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': CONTENT_TYPE_BY_EXT[ext] ?? 'application/octet-stream',
        'Content-Length': String(buf.byteLength),
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    })
  } catch {
    return notFound()
  }
}

export function registerNotepadImageSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: NOTEPAD_IMAGE_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: false, stream: true },
    },
  ])
}

export function registerNotepadImageProtocol(): void {
  protocol.handle(NOTEPAD_IMAGE_SCHEME, (request) => {
    return handleNotepadImageRequest(request.url, path.join(getConfigDir(), NOTEPAD_IMAGE_DIR_NAME))
  })
}

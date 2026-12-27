import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'

const MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.webm': 'audio/webm',
  '.ogg': 'audio/ogg', '.mp4': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac',
}

export function createAudioFileResponse(filePath: string, rangeHeader?: string | null): Response {
  const size = fs.statSync(filePath).size
  const mime = MIME_BY_EXT[path.extname(filePath).toLowerCase()] || 'application/octet-stream'
  const baseHeaders: Record<string, string> = {
    'Content-Type': mime,
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  }
  if (size <= 0) return new Response(null, { status: 204, headers: baseHeaders })

  let start = 0
  let end = size - 1
  let partial = false
  const m = rangeHeader ? /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim()) : null
  if (m && (m[1] || m[2])) {
    partial = true
    if (!m[1]) {
      // suffix range: 最后 N 字节
      const suffix = Math.min(size, Math.max(1, Number(m[2])));
      start = Math.max(0, size - suffix)
    } else {
      start = Number(m[1])
      if (m[2]) end = Math.min(end, Number(m[2]))
    }
    if (start >= size || start < 0 || end < start) {
      return new Response(null, { status: 416, headers: { ...baseHeaders, 'Content-Range': `bytes */${size}` } })
    }
  }
  const len = end - start + 1
  const body = Readable.toWeb(fs.createReadStream(filePath, { start, end })) as unknown as ReadableStream
  return new Response(body, {
    status: partial ? 206 : 200,
    headers: {
      ...baseHeaders,
      'Content-Length': String(len),
      ...(partial ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
    },
  })
}

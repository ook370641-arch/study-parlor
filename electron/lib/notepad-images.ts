import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export const NOTEPAD_IMAGE_SCHEME = 'sp-notepad-img'
export const NOTEPAD_IMAGE_DIR_NAME = 'notepad-images'
export const NOTEPAD_IMAGE_URL_PREFIX = `${NOTEPAD_IMAGE_SCHEME}://local/`
export const NOTEPAD_IMAGE_REF_PREFIX = `${NOTEPAD_IMAGE_DIR_NAME}/`

/** 内容寻址文件名白名单：三层（引用解析 / hydrate / 协议）共用，天然杜绝路径穿越 */
export const NOTEPAD_IMAGE_FILE_RE = /^[a-f0-9]{16}\.(png|jpe?g|gif|webp)$/

export function notepadImageDisplayUrl(file: string): string {
  return `${NOTEPAD_IMAGE_URL_PREFIX}${file}`
}

function safeDecodeSegment(raw: string): string | null {
  try {
    return decodeURIComponent(raw)
  } catch {
    return null
  }
}

function fileFromSegment(raw: string): { file: string } | null {
  if (!raw || raw.includes('/') || raw.includes('\\')) return null
  const decoded = safeDecodeSegment(raw)
  if (!decoded || !NOTEPAD_IMAGE_FILE_RE.test(decoded)) return null
  return { file: decoded }
}

/** 同时识别磁盘相对引用 `notepad-images/<file>` 与展示协议地址 `sp-notepad-img://local/<file>` */
export function parseNotepadImageRef(value: unknown): { file: string } | null {
  // Reject traversal segments before URL parsing can normalize `/../` away
  if (typeof value !== 'string' || !value || value.includes('..') || value.includes('\\')) return null
  if (value.startsWith(NOTEPAD_IMAGE_REF_PREFIX)) {
    return fileFromSegment(value.slice(NOTEPAD_IMAGE_REF_PREFIX.length))
  }
  if (value.toLowerCase().startsWith(`${NOTEPAD_IMAGE_SCHEME.toLowerCase()}://`)) {
    try {
      const url = new URL(value)
      if (url.protocol !== `${NOTEPAD_IMAGE_SCHEME}:`) return null
      if (url.hostname.toLowerCase() !== 'local') return null
      if (url.username || url.password || url.port) return null
      if (!url.pathname.startsWith('/') || url.search || url.hash) return null
      return fileFromSegment(url.pathname.slice(1))
    } catch {
      return null
    }
  }
  return null
}

const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
}

function decodeDataImage(value: string): { buf: Buffer; ext: string } | null {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]*)$/i.exec(value)
  if (!match) return null
  const b64 = match[2].replace(/\s+/g, '')
  if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null
  const buf = Buffer.from(b64, 'base64')
  if (buf.byteLength === 0) return null
  const ext = MIME_TO_EXT[match[1].toLowerCase()] ?? '.png'
  return { buf, ext }
}

function writeImageFileAtomic(imagesDir: string, file: string, buf: Buffer): void {
  fs.mkdirSync(imagesDir, { recursive: true })
  const absPath = path.join(imagesDir, file)
  if (fs.existsSync(absPath)) {
    try {
      if (fs.statSync(absPath).size === buf.byteLength) return
    } catch { /* fallthrough: overwrite safely */ }
  }
  const tmpPath = `${absPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  try {
    fs.writeFileSync(tmpPath, buf)
    fs.renameSync(tmpPath, absPath)
  } finally {
    if (fs.existsSync(tmpPath)) {
      try { fs.rmSync(tmpPath, { force: true }) } catch { /* ignore cleanup failure */ }
    }
  }
}

function convertImagesField(
  images: unknown,
  convert: (value: unknown) => string | null,
): unknown {
  if (!Array.isArray(images)) return images
  const next: string[] = []
  for (const item of images) {
    const result = convert(item)
    if (result !== null) next.push(result)
  }
  return next
}

function mapEntryImages(
  entry: unknown,
  convert: (value: unknown) => string | null,
): unknown {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry
  const obj = entry as Record<string, unknown>
  const hasImages = 'images' in obj && Array.isArray(obj.images)
  const comments = Array.isArray(obj.comments) ? obj.comments : null
  const hasCommentsWithImages = comments?.some(
    (c) => c && typeof c === 'object' && !Array.isArray(c) && Array.isArray((c as Record<string, unknown>).images),
  ) ?? false

  if (!hasImages && !hasCommentsWithImages) return entry

  const next: Record<string, unknown> = { ...obj }
  if (hasImages) next.images = convertImagesField(obj.images, convert)
  if (comments && hasCommentsWithImages) {
    next.comments = comments.map((c) => {
      if (!c || typeof c !== 'object' || Array.isArray(c) || !Array.isArray((c as Record<string, unknown>).images)) {
        return c
      }
      const co = c as Record<string, unknown>
      return { ...co, images: convertImagesField(co.images, convert) }
    })
  }
  return next
}

function mapDataImages<T>(
  data: T,
  convert: (value: unknown) => string | null,
): T {
  if (!data || typeof data !== 'object') return data
  const obj = data as Record<string, unknown>
  const next: Record<string, unknown> = { ...obj }
  for (const key of ['notepadItems', 'notepadLog'] as const) {
    if (Array.isArray(obj[key])) {
      next[key] = (obj[key] as unknown[]).map((entry) => mapEntryImages(entry, convert))
    }
  }
  return next as T
}

export function hasInlineBase64Images(data: unknown): boolean {
  let found = false
  mapDataImages(data, (value) => {
    if (typeof value === 'string' && value.startsWith('data:image/')) found = true
    return typeof value === 'string' ? value : null
  })
  return found
}

/** 把展示地址 / data URL 统一脱水为磁盘 `notepad-images/<hash>.<ext>` 引用，并原子落盘图片 */
export function dehydrateImagesInData<T>(configDir: string, data: T): T {
  const imagesDir = path.join(configDir, NOTEPAD_IMAGE_DIR_NAME)
  return mapDataImages(data, (value) => {
    if (typeof value !== 'string' || value.length === 0) {
      console.warn('[notepad-images] dropping non-string or empty image entry')
      return null
    }
    if (value.startsWith('data:image/')) {
      const decoded = decodeDataImage(value)
      if (!decoded) {
        console.warn('[notepad-images] dropping malformed data:image URL')
        return null
      }
      const hash = crypto.createHash('sha256').update(decoded.buf).digest('hex').slice(0, 16)
      const file = `${hash}${decoded.ext}`
      writeImageFileAtomic(imagesDir, file, decoded.buf)
      return `${NOTEPAD_IMAGE_REF_PREFIX}${file}`
    }
    const ref = parseNotepadImageRef(value)
    if (ref) return `${NOTEPAD_IMAGE_REF_PREFIX}${ref.file}`
    console.warn('[notepad-images] dropping unrecognized image reference')
    return null
  })
}

/** 把磁盘引用 hydrate 为 UI 可直接渲染的协议地址；`data:` 原样保留用于懒迁移兜底 */
export function hydrateImagesInData<T>(_configDir: string, data: T): T {
  return mapDataImages(data, (value) => {
    if (typeof value !== 'string') return null
    if (value.startsWith('data:image/')) return value
    const ref = parseNotepadImageRef(value)
    if (ref) return notepadImageDisplayUrl(ref.file)
    console.warn('[notepad-images] dropping invalid stored image reference during hydrate')
    return null
  })
}

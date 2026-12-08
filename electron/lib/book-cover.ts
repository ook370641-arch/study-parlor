import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import * as electron from 'electron'
import { createCanvas, DOMMatrix, ImageData, Path2D } from '@napi-rs/canvas'
import { readBookJson, withBookWriteLock, writeBookJson, type BookJson } from './books'

const COVER_WIDTH = 360
const COVER_FILE = 'cover.png'

interface PdfjsPage {
  getViewport(opts: { scale: number }): { width: number; height: number }
  render(opts: Record<string, unknown>): { promise: Promise<void> }
  cleanup(): void
}

interface PdfjsDocument {
  numPages: number
  getPage(n: number): Promise<PdfjsPage>
  destroy(): Promise<void>
}

interface PdfjsModule {
  getDocument(src: Record<string, unknown>): { promise: Promise<PdfjsDocument> }
}

export function dependencyDir(packageName: string): string {
  try {
    const app = (electron as unknown as { app?: { getAppPath?: () => string } }).app
    const base = typeof app?.getAppPath === 'function' ? app.getAppPath() : ''
    if (base) return path.join(base, 'node_modules', packageName)
  } catch {
    /* Vitest 使用 cwd 兜底 */
  }
  return path.join(process.cwd(), 'node_modules', packageName)
}

let pdfjsPromise: Promise<PdfjsModule> | null = null
export function loadPdfjs(): Promise<PdfjsModule> {
  Object.assign(globalThis, {
    DOMMatrix: globalThis.DOMMatrix ?? DOMMatrix,
    ImageData: globalThis.ImageData ?? ImageData,
    Path2D: globalThis.Path2D ?? Path2D,
  })
  if (!pdfjsPromise) {
    const entry = path.join(dependencyDir('pdfjs-dist'), 'legacy', 'build', 'pdf.mjs')
    pdfjsPromise = import(pathToFileURL(entry).href).then((m: { default?: PdfjsModule } & PdfjsModule) => m.default ?? m)
  }
  return pdfjsPromise
}

class NapiCanvasFactory {
  create(width: number, height: number) {
    if (width <= 0 || height <= 0) throw new Error('Invalid canvas size')
    const canvas = createCanvas(width, height)
    return { canvas, context: canvas.getContext('2d') }
  }

  reset(pair: { canvas: ReturnType<typeof createCanvas> }, width: number, height: number) {
    if (!pair.canvas || width <= 0 || height <= 0) throw new Error('Invalid canvas size')
    pair.canvas.width = width
    pair.canvas.height = height
  }

  destroy(pair: { canvas: ReturnType<typeof createCanvas> | null; context: unknown }) {
    if (!pair.canvas) throw new Error('Canvas is not specified')
    pair.canvas.width = 0
    pair.canvas.height = 0
    pair.canvas = null
    pair.context = null
  }
}

// Electron 30 的 Node 没有 process.getBuiltinModule；本地工厂直接读文件，
// 避免 PDF.js 默认 Node 工厂在该版本上加载字体/CMap 失败。
class LocalCMapReaderFactory {
  constructor(private options: { baseUrl: string; isCompressed: boolean }) {}

  async fetch({ name }: { name: string }) {
    const filename = name + (this.options.isCompressed ? '.bcmap' : '')
    const cMapData = new Uint8Array(await fs.promises.readFile(path.join(this.options.baseUrl, filename)))
    return { cMapData, isCompressed: this.options.isCompressed }
  }
}

class LocalStandardFontDataFactory {
  constructor(private options: { baseUrl: string }) {}

  async fetch({ filename }: { filename: string }) {
    return new Uint8Array(await fs.promises.readFile(path.join(this.options.baseUrl, filename)))
  }
}

/** 完整渲染指定 PDF 页面，保留文字、图片与矢量图形。 */
export async function renderPdfPage(pdfPath: string, pageNumber: number, width: number): Promise<Buffer> {
  if (!Number.isInteger(pageNumber) || pageNumber < 1) throw new Error('Invalid PDF page number')
  const pdfjs = await loadPdfjs()
  const distDir = dependencyDir('pdfjs-dist')
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(fs.readFileSync(pdfPath)),
    disableWorker: true,
    CanvasFactory: NapiCanvasFactory,
    CMapReaderFactory: LocalCMapReaderFactory,
    StandardFontDataFactory: LocalStandardFontDataFactory,
    cMapUrl: path.join(distDir, 'cmaps') + path.sep,
    cMapPacked: true,
    standardFontDataUrl: path.join(distDir, 'standard_fonts') + path.sep,
  }).promise
  try {
    if (pageNumber > doc.numPages) throw new Error('PDF page out of range')
    const page = await doc.getPage(pageNumber)
    try {
      const initial = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: width / initial.width })
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
      const context = canvas.getContext('2d')
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvasContext: context, viewport }).promise
      return canvas.toBuffer('image/png')
    } finally {
      page.cleanup()
    }
  } finally {
    await doc.destroy()
  }
}

/** 完整渲染 PDF 首页，覆盖图片、文字与矢量封面。 */
export async function renderPdfCover(pdfPath: string, outputPath: string): Promise<void> {
  const png = await renderPdfPage(pdfPath, 1, COVER_WIDTH)
  const tmp = outputPath + '.tmp'
  fs.writeFileSync(tmp, png)
  fs.renameSync(tmp, outputPath)
}

export function bookCoverDataUrl(dirAbs: string, cover: BookJson['cover']): string | null {
  if (!cover || cover.file !== COVER_FILE || cover.sourcePage !== 1) return null
  const file = path.join(dirAbs, COVER_FILE)
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return null
  return `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`
}

/** 已有 PDF 书惰性补封面；任何失败都保留书籍本身。 */
export async function ensureBookCover<T extends BookJson & { dir: string }>(book: T): Promise<T> {
  if (book.cover) return book
  try {
    return await withBookWriteLock(book.dir, async () => {
    const pdfPath = path.join(book.dir, book.sourceFile || 'source.pdf')
    if (!fs.existsSync(pdfPath)) return book
    try {
      await renderPdfCover(pdfPath, path.join(book.dir, COVER_FILE))
      const cover = { file: COVER_FILE, sourcePage: 1 }
      const current = readBookJson(book.dir)
      if (!current) return book
      writeBookJson(book.dir, { ...current, cover })
      return { ...book, cover }
    } catch {
      return book
    }
    })
  } catch {
    // 锁竞争或封面补齐失败都只跳过封面，不阻断书籍和笔记列表。
    return book
  }
}

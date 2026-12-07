import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { itemsToRows, type RawTextItem, type TextRow } from './book-parse'
import { renderPdfPage } from './book-cover'

export interface FigureDetection {
  caption: string
  captionRowIndex: number
  bodyRowIndex: number
  bodyStartText: string
  pageWidth: number
  pageHeight: number
  /** PDF 坐标：原点在左下，y1 为区域顶部。 */
  bounds: { x0: number; y0: number; x1: number; y1: number }
}

/**
 * Spike：只识别「图题在上方、图题后紧跟标题、下方接正文长行」的保守版式。
 * 无法确认正文边界时返回 null，不冒险裁剪或删除正文。
 */
export function detectTopCaptionFigure(
  rows: TextRow[],
  { pageWidth, pageHeight }: { pageWidth: number; pageHeight: number },
): FigureDetection | null {
  const captionRowIndex = rows.findIndex(row => /^Figure\s+\d+[\-–—]\d+$/i.test(row.text.trim()))
  if (captionRowIndex < 0 || captionRowIndex + 2 >= rows.length) return null
  const widths = rows.map(row => row.x1 - row.x0).filter(width => width > 0)
  const maxWidth = Math.max(...widths, 0)
  if (!maxWidth) return null

  // caption + 1 是图名；从再下一行开始找正文。正文必须同时具备较长文本与接近栏宽。
  let bodyRowIndex = -1
  for (let i = captionRowIndex + 2; i < rows.length; i++) {
    const row = rows[i]
    if (row.text.length >= 50 && row.x1 - row.x0 >= maxWidth * 0.72) {
      bodyRowIndex = i
      break
    }
  }
  if (bodyRowIndex < 0) return null

  const caption = rows[captionRowIndex]
  const body = rows[bodyRowIndex]
  const bodyLines = rows.slice(bodyRowIndex, bodyRowIndex + 8)
    .filter(row => row.x1 - row.x0 >= maxWidth * 0.6)
  const margin = 12
  const x0 = Math.max(0, Math.min(...bodyLines.map(row => row.x0), body.x0) - margin)
  const x1 = Math.min(pageWidth, Math.max(...bodyLines.map(row => row.x1), body.x1) + margin)
  const y1 = Math.min(pageHeight, caption.y + caption.h + margin)
  const y0 = body.y + body.h + margin * 1.5
  if (x1 <= x0 || y1 <= y0) return null

  return {
    caption: caption.text.trim(),
    captionRowIndex,
    bodyRowIndex,
    bodyStartText: body.text,
    pageWidth,
    pageHeight,
    bounds: { x0, y0, x1, y1 },
  }
}

export async function renderFigureRegion(
  pdfPath: string,
  pageNumber: number,
  figure: FigureDetection,
  outputPath: string,
  renderWidth = 1800,
): Promise<{ dataUrl: string; pixelBounds: { x: number; y: number; width: number; height: number } }> {
  const pagePng = await renderPdfPage(pdfPath, pageNumber, renderWidth)
  const cropped = await cropRenderedPage(pagePng, figure)
  fs.writeFileSync(outputPath, cropped.png)
  return { dataUrl: cropped.dataUrl, pixelBounds: cropped.pixelBounds }
}

export async function cropRenderedPage(
  pagePng: Buffer,
  figure: FigureDetection,
): Promise<{ png: Buffer; dataUrl: string; pixelBounds: { x: number; y: number; width: number; height: number } }> {
  // new Image().src = Buffer 在当前 canvas 版本只保证宽高，像素可能仍为空；loadImage 才完成解码。
  const image = await loadImage(pagePng)
  const scaleX = image.width / figure.pageWidth
  const scaleY = image.height / figure.pageHeight
  const x = Math.max(0, Math.floor(figure.bounds.x0 * scaleX))
  const y = Math.max(0, Math.floor((figure.pageHeight - figure.bounds.y1) * scaleY))
  const right = Math.min(image.width, Math.ceil(figure.bounds.x1 * scaleX))
  const bottom = Math.min(image.height, Math.ceil((figure.pageHeight - figure.bounds.y0) * scaleY))
  const width = right - x
  const height = bottom - y
  if (width <= 0 || height <= 0) throw new Error('Invalid figure crop bounds')

  const canvas = createCanvas(width, height)
  const context = canvas.getContext('2d')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  context.drawImage(image, x, y, width, height, 0, 0, width, height)
  const png = canvas.toBuffer('image/png')
  return { png, dataUrl: `data:image/png;base64,${png.toString('base64')}`, pixelBounds: { x, y, width, height } }
}

export function replaceFigureTextWithImage(
  markdown: string,
  caption: string,
  bodyStartText: string,
  imageSrc: string,
): string {
  const block = `\n\n${caption}\n\n`
  const blockIndex = markdown.indexOf(block)
  const captionIndex = blockIndex >= 0 ? blockIndex + 2 : markdown.indexOf(caption)
  if (captionIndex < 0) throw new Error(`Figure caption not found in markdown: ${caption}`)
  let bodyIndex = markdown.indexOf(bodyStartText, captionIndex + caption.length)
  if (bodyIndex < 0) {
    // 段落重建可能合并连字符；用正文行首做保守定位，仍要求命中完整前缀。
    bodyIndex = markdown.indexOf(bodyStartText.slice(0, 50), captionIndex + caption.length)
  }
  if (bodyIndex < 0) throw new Error(`Figure body boundary not found in markdown: ${caption}`)
  return `${markdown.slice(0, captionIndex)}![${caption}](${imageSrc})\n\n${markdown.slice(bodyIndex)}`
}

export interface BookFigureAsset {
  file: string
  data: Buffer
}

export function figureAssetPath(pageNumber: number, caption: string): string {
  const slug = caption.toLowerCase().replace(/\s+/g, '-').replace(/[–—]/g, '-').replace(/[^a-z0-9.-]/g, '')
  return `assets/p${pageNumber}-${slug}.png`
}

/** 高置信度图片提取；任何单页失败都保留该页原文，不阻断整本书。 */
export async function extractBookFigures(
  pdfPath: string,
  pages: string[],
): Promise<{ pages: string[]; assets: BookFigureAsset[] }> {
  const output = [...pages]
  const assets: BookFigureAsset[] = []
  const pdfjsPath = path.join(process.cwd(), 'node_modules/pdfjs-dist/legacy/build/pdf.mjs')
  const pdfjs = await import(pathToFileURL(pdfjsPath).href)
  const standardFontDataUrl = pathToFileURL(path.join(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts')).href + '/'
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(fs.readFileSync(pdfPath)), disableWorker: true, standardFontDataUrl,
  }).promise
  try {
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      try {
        const page = await doc.getPage(pageNumber)
        const text = await page.getTextContent()
        const rows = itemsToRows(text.items as RawTextItem[])
        const viewport = page.getViewport({ scale: 1 })
        const figure = detectTopCaptionFigure(rows, { pageWidth: viewport.width, pageHeight: viewport.height })
        if (!figure || !output[pageNumber - 1]) continue
        const pagePng = await renderPdfPage(pdfPath, pageNumber, 1800)
        const cropped = await cropRenderedPage(pagePng, figure)
        const file = figureAssetPath(pageNumber, figure.caption)
        const replaced = replaceFigureTextWithImage(
          output[pageNumber - 1], figure.caption, figure.bodyStartText, `../${file}`,
        )
        output[pageNumber - 1] = replaced
        assets.push({ file, data: cropped.png })
      } catch {
        // 保守降级：图题、正文边界或渲染不可靠时保留原始文字层。
      }
    }
  } finally {
    await doc.destroy()
  }
  return { pages: output, assets }
}

import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { extractPagesTextWithStructure, __test__importFromPages } from '../electron/lib/books'
import { itemsToRows, type RawTextItem } from '../electron/lib/book-parse'
import { detectTopCaptionFigure, renderFigureRegion, replaceFigureTextWithImage } from '../electron/lib/book-figure-spike'

const [pdfPath, outDir, pageArg] = process.argv.slice(2)
if (!pdfPath || !outDir) throw new Error('Usage: spike-book-figure-inline <pdf> <out-dir> [physical-page=29]')
const pageNumber = Number(pageArg ?? 29)
fs.mkdirSync(outDir, { recursive: true })

const { pages, rawPages } = await extractPagesTextWithStructure(pdfPath)
const pdfjs = await import(pathToFileURL(path.join(process.cwd(), 'node_modules/pdfjs-dist/legacy/build/pdf.mjs')).href)
const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(pdfPath)), disableWorker: true }).promise
let detection
try {
  const page = await doc.getPage(pageNumber)
  const text = await page.getTextContent()
  const rows = itemsToRows(text.items as RawTextItem[])
  const viewport = page.getViewport({ scale: 1 })
  detection = detectTopCaptionFigure(rows, { pageWidth: viewport.width, pageHeight: viewport.height })
  if (!detection) {
    fs.writeFileSync(path.join(outDir, `page-${pageNumber}-rows.json`), JSON.stringify(rows, null, 2))
    throw new Error(`No confident figure detected on physical page ${pageNumber}`)
  }
} finally {
  await doc.destroy()
}

const figureName = detection.caption.toLowerCase().replace(/\s+/g, '-').replace(/[–—]/g, '-') + '.png'
const figurePath = path.join(outDir, figureName)
const rendered = await renderFigureRegion(pdfPath, pageNumber, detection, figurePath)
pages[pageNumber - 1] = replaceFigureTextWithImage(
  pages[pageNumber - 1],
  detection.caption,
  detection.bodyStartText,
  rendered.dataUrl,
)

const title = path.basename(pdfPath, path.extname(pdfPath)).replace(/_/g, ' ')
const book = await __test__importFromPages(path.join(outDir, 'library'), pdfPath, title, pages, rawPages)
const chapter = book.toc.find(item => item.title.startsWith('Chapter 2'))
if (!chapter) throw new Error('Rebuilt Chapter 2 not found')
const chapterPath = path.join(book.dir, chapter.chapterFile)
const chapterMarkdown = fs.readFileSync(chapterPath, 'utf8')
const previewPath = path.join(outDir, 'chapter-2-preview.md')
fs.writeFileSync(previewPath, chapterMarkdown.replace(rendered.dataUrl, `./${figureName}`), 'utf8')

const checks = {
  imageEmbedded: chapterMarkdown.includes(`![${detection.caption}](data:image/png;base64,`),
  duplicateLabelsRemoved: !chapterMarkdown.includes('aa ProfitProfit') && !chapterMarkdown.includes('AnodeAnode BidBid'),
  precedingDiscussionKept: chapterMarkdown.includes('The team then asked if there were other relevant uncertainties'),
  followingBodyKept: chapterMarkdown.includes('Anode’s bid and Positronics’ cost, there would be no remaining uncertainty'),
  openingParagraphsMerged: chapterMarkdown.includes('Uncertainty is a fact of life in the modern world. Both in business and in personal life, there is an almost universal realization')
    && chapterMarkdown.includes('In this chapter, we concentrate on describing and communicating about uncertainty. In Chapter 3, we deal with how to make decisions under uncertainty.'),
  numberedListsMerged: chapterMarkdown.includes('1. If we compare the probability ranges of the group for any one term, the ranges vary greatly.')
    && chapterMarkdown.includes('While these people may think they are effectively communicating about the likelihood of an uncertain event'),
}
const summary = { pageNumber, detection, pixelBounds: rendered.pixelBounds, figurePath, previewPath, rebuiltChapterPath: chapterPath, checks }
fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8')
console.log(JSON.stringify(summary, null, 2))
if (Object.values(checks).some(value => !value)) throw new Error('One or more inline figure checks failed')

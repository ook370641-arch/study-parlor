import { describe, expect, it } from 'vitest'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import path from 'node:path'
import { cropRenderedPage, detectTopCaptionFigure, extractBookFigures, figureAssetPath, replaceFigureTextWithImage } from '@electron/lib/book-figures'
import type { TextRow } from '@electron/lib/book-parse'

const row = (text: string, y: number, h: number, x0: number, x1: number): TextRow => ({ text, y, h, x0, x1 })

describe('book figure spike', () => {
  it('正式资产使用书目录 assets，并从章节目录以相对路径引用', () => {
    expect(figureAssetPath(29, 'Figure 2–1')).toBe('assets/p29-figure-2-1.png')
  })

  it('没有高置信度 figure 时保留输入正文且不产生资产', async () => {
    const fixture = path.resolve(__dirname, 'fixtures/sample.pdf')
    const pages = ['Hello PDF from Study Parlor spike']
    const result = await extractBookFigures(fixture, pages)
    expect(result.pages).toEqual(pages)
    expect(result.assets).toEqual([])
  })

  it('用图题、图内短标签和正文长行确定图形区域及需移除的文字行', () => {
    const rows = [
      row('15', 748, 9, 300, 320),
      row('A BODY SECTION', 728, 10, 80, 220),
      row('Figure 2–1', 690, 12, 290, 350),
      row('Development of the Influence Diagram of the Positronics Bid Venture', 664, 11, 120, 520),
      row('a Profit', 620, 10, 180, 240),
      row('b Anode Bid Profit', 570, 10, 170, 360),
      row('c Positronics Cost Profit', 500, 10, 160, 380),
      row('Anode’s bid and Positronics’ cost, there would be no remaining uncertainty—', 420, 10, 80, 520),
      row('it would be simple to calculate profit. The meeting made it clear that there were two key areas.', 400, 10, 80, 520),
    ]

    const figure = detectTopCaptionFigure(rows, { pageWidth: 600, pageHeight: 792 })

    expect(figure).toMatchObject({
      caption: 'Figure 2–1',
      captionRowIndex: 2,
      bodyRowIndex: 7,
      bodyStartText: rows[7].text,
    })
    expect(figure?.bounds.x0).toBeLessThan(80)
    expect(figure?.bounds.x1).toBeGreaterThan(520)
    expect(figure?.bounds.y1).toBeGreaterThan(690)
    expect(figure?.bounds.y0).toBeGreaterThan(430)
    expect(figure?.bounds.y0).toBeLessThan(500)
  })

  it('找不到图题或无法确认正文边界时保守返回 null', () => {
    expect(detectTopCaptionFigure([row('ordinary paragraph', 400, 10, 80, 300)], { pageWidth: 600, pageHeight: 792 })).toBeNull()
    expect(detectTopCaptionFigure([
      row('Figure 2–1', 690, 12, 290, 350),
      row('a Profit', 620, 10, 180, 240),
    ], { pageWidth: 600, pageHeight: 792 })).toBeNull()
  })

  it('用图片替换图内乱码，保留图题之前的论述和正文起点', () => {
    const markdown = [
      'The team drew Profit in an oval (Figure 2–1a).',
      'Figure 2–1',
      'Development of the Influence Diagram',
      'aa ProfitProfit',
      'AnodeAnode BidBid',
      'Anode’s bid and Positronics’ cost, there would be no remaining uncertainty— it would be simple to calculate profit.',
    ].join('\n\n')

    const result = replaceFigureTextWithImage(
      markdown,
      'Figure 2–1',
      'Anode’s bid and Positronics’ cost, there would be no remaining uncertainty—',
      'data:image/png;base64,figure',
    )

    expect(result).toContain('The team drew Profit in an oval (Figure 2–1a).')
    expect(result).toContain('![Figure 2–1](data:image/png;base64,figure)')
    expect(result).toContain('Anode’s bid and Positronics’ cost, there would be no remaining uncertainty— it would be simple to calculate profit.')
    expect(result).not.toContain('aa ProfitProfit')
    expect(result).not.toContain('AnodeAnode BidBid')
  })

  it('前文引用图题但没有独立图题块时拒绝替换，避免误删正文', () => {
    const markdown = 'See (Figure 2–1a) for the background.\n\nAnode’s bid and Positronics’ cost, there would be no remaining uncertainty.'
    expect(() => replaceFigureTextWithImage(
      markdown,
      'Figure 2–1',
      'Anode’s bid and Positronics’ cost, there would be no remaining uncertainty.',
      '../assets/p29-figure-2-1.png',
    )).toThrow(/caption not found/)
  })

  it('裁剪后的 PNG 保留源图实际像素，不是只有宽高的透明图', async () => {
    const source = createCanvas(200, 100)
    const context = source.getContext('2d')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, 200, 100)
    context.fillStyle = '#000000'
    context.fillRect(20, 20, 80, 50)

    const result = await cropRenderedPage(source.toBuffer('image/png'), {
      caption: 'Figure 1–1', captionRowIndex: 0, bodyRowIndex: 1, bodyStartText: 'body',
      pageWidth: 200, pageHeight: 100, bounds: { x0: 0, y0: 0, x1: 200, y1: 100 },
    })
    const image = await loadImage(Buffer.from(result.dataUrl.split(',')[1], 'base64'))
    const target = createCanvas(image.width, image.height)
    const targetContext = target.getContext('2d')
    targetContext.drawImage(image, 0, 0)
    const pixels = targetContext.getImageData(0, 0, image.width, image.height).data
    let darkPixels = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] < 20 && pixels[i + 1] < 20 && pixels[i + 2] < 20 && pixels[i + 3] > 200) darkPixels++
    }
    expect(darkPixels).toBeGreaterThan(1_000)
  })
})

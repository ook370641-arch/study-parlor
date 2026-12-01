import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MarkdownRenderer } from '@/components/md/MarkdownRenderer'

const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
const POSTER = 'data:image/png;base64,c3RhdGljLWZpcnN0LWZyYW1l'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Markdown GIF', () => {
  it('默认显示静态首帧，只有用户点击后才播放动画', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(POSTER)

    render(
      <MarkdownRenderer
        content={`![diagram](${GIF})`}
        fileName="article.md"
        hideHeader
        briefingStyle="academic"
      />
    )

    const image = screen.getByTestId('md-image')
    Object.defineProperties(image, {
      naturalWidth: { configurable: true, value: 1200 },
      naturalHeight: { configurable: true, value: 675 },
    })
    fireEvent.load(image)

    await waitFor(() => expect(screen.getByTestId('md-image')).toHaveAttribute('src', POSTER))
    fireEvent.click(screen.getByRole('button', { name: '播放动画' }))
    expect(screen.getByTestId('md-image')).toHaveAttribute('src', GIF)

    fireEvent.click(screen.getByRole('button', { name: '显示静态图' }))
    expect(screen.getByTestId('md-image')).toHaveAttribute('src', POSTER)
  })
})

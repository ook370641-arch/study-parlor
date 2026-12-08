import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { useBookChapterImages } from '@/components/books/use-book-chapter-images'
import { ipc } from '@/lib/ipc'

vi.mock('@/lib/ipc', () => ({ ipc: { readAssetAsDataUrl: vi.fn() } }))

function Preview({ chapter }: { chapter: { path: string; content: string } }) {
  return <div data-testid="preview">{useBookChapterImages(chapter)}</div>
}

describe('book chapter images', () => {
  beforeEach(() => { cleanup(); vi.clearAllMocks() })

  it('只在显示层把本地相对图片解析为 data URL', async () => {
    vi.mocked(ipc.readAssetAsDataUrl).mockResolvedValue('data:image/png;base64,figure')
    const chapter = {
      path: 'library/books/a/chapters/01.md',
      content: 'Before\n\n![Figure 1–1](../assets/p1-figure-1-1.png)\n\nAfter',
    }
    render(<Preview chapter={chapter} />)

    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('data:image/png;base64,figure'))
    expect(ipc.readAssetAsDataUrl).toHaveBeenCalledWith(chapter.path, '../assets/p1-figure-1-1.png')
    expect(chapter.content).toContain('../assets/p1-figure-1-1.png')
  })

  it('远程和 data URL 图片不经过本地文件 IPC', () => {
    const chapter = { path: 'book/chapters/01.md', content: '![remote](https://x.com/a.png)\n\n![data](data:image/png;base64,a)' }
    render(<Preview chapter={chapter} />)
    expect(screen.getByTestId('preview')).toHaveTextContent('https://x.com/a.png')
    expect(ipc.readAssetAsDataUrl).not.toHaveBeenCalled()
  })
})

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CopyFullTextButton } from '@/components/CopyFullTextButton'
import { useStore } from '@/store'

const writeText = vi.fn()

beforeEach(() => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  writeText.mockResolvedValue(undefined)
  useStore.setState({ toast: null })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('CopyFullTextButton', () => {
  it('复制传入的完整 Markdown 并提示成功', async () => {
    render(<CopyFullTextButton content={'# 标题\n\n完整正文'} theme="academic" />)
    fireEvent.click(screen.getByRole('button', { name: '复制全文' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('# 标题\n\n完整正文'))
    expect(useStore.getState().toast?.message).toBe('已复制全文')
  })

  it('剪贴板失败时提示失败', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    render(<CopyFullTextButton content="正文" theme="academic" />)
    fireEvent.click(screen.getByRole('button', { name: '复制全文' }))

    await waitFor(() => expect(useStore.getState().toast?.message).toBe('复制全文失败'))
  })

  it('工具栏紧凑模式只显示复制图标并保留无障碍名称', () => {
    render(<CopyFullTextButton content="正文" theme="academic" compact />)
    const button = screen.getByRole('button', { name: '复制全文' })

    expect(button).toHaveClass('swap-btn')
    expect(button).toHaveTextContent('')
  })
})

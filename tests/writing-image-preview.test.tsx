import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ReadonlyPreview } from '@/components/writing/ReadonlyPreview'

describe('仓库图片预览', () => {
  it('直接显示图片并标明格式', () => {
    const content = 'data:image/png;base64,iVBORw=='

    render(<ReadonlyPreview file={{
      path: 'repository/pixel.png', body: content, kind: 'png', truncated: false,
    }} />)

    expect(screen.getByRole('img', { name: 'pixel.png' })).toHaveAttribute('src', content)
    expect(screen.getByTestId('writing-preview-kind')).toHaveTextContent('PNG')
    expect(screen.getByTestId('writing-preview-open')).toHaveTextContent('用系统程序打开')
  })
})

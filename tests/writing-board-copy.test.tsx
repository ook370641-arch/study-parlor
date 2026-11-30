import { cleanup, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { WritingBoard } from '@/components/writing/WritingBoard'
import { useStore } from '@/store'

vi.mock('@/components/writing/WritingEditor', () => ({ WritingEditor: () => <div /> }))
vi.mock('@/components/writing/WritingToolbar', () => ({ WritingToolbar: () => <div /> }))

beforeEach(() => {
  cleanup()
  useStore.setState({
    writingFile: { path: 'writing/a.md', body: '# 完整正文', kind: 'md', dirty: false, saving: 'idle' },
    writingUIFontSize: 'base',
    briefingTheme: 'academic',
    saveWritingFile: vi.fn(),
    saveAllDirtyWriting: vi.fn(),
  } as any)
})

describe('WritingBoard 全文复制', () => {
  it('写作页提供全文复制入口', () => {
    render(<WritingBoard />)
    expect(screen.getByTestId('writing-copy-full-text')).toHaveTextContent('复制全文')
  })
})

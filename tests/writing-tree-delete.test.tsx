import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const writingDelete = vi.fn()
vi.mock('@/lib/ipc', () => ({
  ipc: {
    writingDelete: (...args: unknown[]) => writingDelete(...args),
    writingRename: vi.fn(), writingCreateFile: vi.fn(), writingCreateFolder: vi.fn(), writingMove: vi.fn(),
  },
}))

import { useStore } from '@/store'
import { WritingTree } from '@/components/writing/WritingTree'
import { createEmptyContentPins, toggleContentPin } from '@/lib/content-pins'

describe('WritingTree delete', () => {
  beforeEach(() => {
    cleanup()
    writingDelete.mockReset()
    writingDelete.mockResolvedValue({ ok: true })
    useStore.setState({
      writingTree: { writing: [{ kind: 'file', name: 'a.md', path: 'writing/a.md' }], repository: [] },
      writingFile: null, selectWritingFile: vi.fn(), loadWritingTree: vi.fn(),
      contentPins: createEmptyContentPins(),
    } as any)
  })

  it('asks via ConfirmDialog and deletes on confirm', async () => {
    render(<WritingTree root="writing" />)
    fireEvent.click(screen.getByTestId('writing-node-more'))
    fireEvent.click(screen.getByTestId('writing-node-delete'))
    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    expect(writingDelete).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'))
    await waitFor(() => expect(writingDelete).toHaveBeenCalledWith({ path: 'writing/a.md' }))
  })

  it('does not delete on cancel', () => {
    render(<WritingTree root="writing" />)
    fireEvent.click(screen.getByTestId('writing-node-more'))
    fireEvent.click(screen.getByTestId('writing-node-delete'))
    fireEvent.click(screen.getByTestId('confirm-dialog-cancel'))
    expect(writingDelete).not.toHaveBeenCalled()
  })

  it('puts rename and delete behind the overflow menu and only pins md/html', () => {
    useStore.setState({ writingTree: { writing: [
      { kind: 'file', name: 'a.md', path: 'writing/a.md' },
      { kind: 'file', name: 'b.html', path: 'writing/b.html' },
      { kind: 'file', name: 'c.pdf', path: 'writing/c.pdf' },
    ], repository: [] } } as any)
    render(<WritingTree root="writing" />)
    expect(screen.getByTestId('pin-writing-tree-writing/a.md')).toBeInTheDocument()
    expect(screen.getByTestId('pin-writing-tree-writing/b.html')).toBeInTheDocument()
    expect(screen.queryByTestId('pin-writing-tree-writing/c.pdf')).not.toBeInTheDocument()
    expect(screen.queryByTestId('writing-node-delete')).not.toBeInTheDocument()
    fireEvent.click(screen.getAllByTestId('writing-node-more')[0])
    expect(screen.getByTestId('writing-node-rename')).toBeVisible()
    expect(screen.getByTestId('writing-node-delete')).toBeVisible()
  })

  it('lifts a pinned file into the global tree section without duplication', () => {
    useStore.setState({ contentPins: toggleContentPin(createEmptyContentPins(), 'writingFiles', 'writing/a.md') })
    render(<WritingTree root="writing" />)
    expect(screen.getByTestId('pinned-section-writingFiles')).toBeVisible()
    expect(screen.getAllByTestId('writing-tree-node')).toHaveLength(1)
  })
})

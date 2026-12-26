import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    writingCreateFile: vi.fn(), writingCreateFolder: vi.fn(), writingImportFiles: vi.fn(),
    writingRefreshCatalog: vi.fn(),
    patchState: vi.fn(),
  },
}))

import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { WritingListColumn } from '@/components/writing/WritingListColumn'

describe('WritingListColumn', () => {
  beforeEach(() => {
    cleanup()
    useStore.setState({
      writingListTab: 'articles',
      writingTree: { writing: [], repository: [] },
      writingFile: null,
      loadWritingTree: vi.fn(),
      selectWritingFile: vi.fn(),
    } as any)
  })

  it('labels the repository tab as 仓库', () => {
    render(<WritingListColumn theme="academic" />)
    expect(screen.getByTestId('writing-list-tab-repository')).toHaveTextContent('仓库')
    expect(screen.queryByText('repository')).not.toBeInTheDocument()
  })

  it('switch indicator moves with active tab', () => {
    render(<WritingListColumn theme="academic" />)
    expect(screen.getByTestId('writing-list-tab-articles').getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByTestId('writing-list-tab-repository'))
    expect(screen.getByTestId('writing-list-tab-repository').getAttribute('aria-selected')).toBe('true')
  })

  it('uses dark text classes in newspaper theme', () => {
    render(<WritingListColumn theme="newspaper" />)
    expect(screen.getByTestId('writing-new-file').className).not.toContain('text-parchment')
  })

  it('collapsed renders empty content (收起即空)', () => {
    useStore.setState({
      writingListTab: 'articles',
      writingTree: {
        writing: [
          { kind: 'file', name: 'a.md', path: 'writing/a.md' },
          { kind: 'dir', name: '随笔', path: 'writing/随笔', children: [{ kind: 'file', name: 'b.md', path: 'writing/随笔/b.md' }] },
        ],
        repository: [{ kind: 'file', name: 'r.md', path: 'repository/r.md' }],
      },
    } as any)
    render(<WritingListColumn theme="academic" collapsed />)
    expect(screen.getByTestId('writing-list-collapsed-empty')).toBeInTheDocument()
    expect(screen.queryByTestId('writing-tree-node')).not.toBeInTheDocument()
    expect(screen.queryByTestId('writing-list-tab-articles')).not.toBeInTheDocument()
  })

  it('repo tab refresh button renders and triggers a rescan', async () => {
    render(<WritingListColumn theme="academic" />)
    fireEvent.click(screen.getByTestId('writing-list-tab-repository'))

    const refreshBtn = screen.getByTestId('writing-repo-refresh')
    expect(refreshBtn).toBeInTheDocument()
    expect(refreshBtn.getAttribute('aria-label')).toBe('重新扫描仓库（外部移入的文件）')

    const loadWritingTree = vi.mocked(useStore.getState().loadWritingTree)
    const refreshCatalog = vi.mocked(ipc.writingRefreshCatalog)
    loadWritingTree.mockClear()
    refreshCatalog.mockClear()

    fireEvent.click(refreshBtn)
    expect(loadWritingTree).toHaveBeenCalledTimes(1)

    await waitFor(() => {
      expect(refreshCatalog).toHaveBeenCalledTimes(1)
      expect(useStore.getState().toast?.message).toBe('已扫描，没有新文件')
    })
  })

  it('显式专辑墙模式下不自动打开第一篇文章', async () => {
    const selectWritingFile = vi.fn()
    useStore.setState({
      writingTree: { writing: [{ kind: 'file', name: 'a.md', path: 'writing/a.md' }], repository: [] },
      writingWallVisible: { writing: true, repository: false },
      selectWritingFile,
    } as any)
    render(<WritingListColumn theme="academic" />)
    await waitFor(() => expect(useStore.getState().loadWritingTree).toHaveBeenCalled())
    expect(selectWritingFile).not.toHaveBeenCalled()
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { WritingTreeNode } from '@shared/index'
import { buildWritingPinnedFiles, buildWritingWallGroups } from '@/lib/writing-wall'
import { WritingWall } from '@/components/writing/WritingWall'
import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'
import { createEmptyContentPins, toggleContentPin } from '@/lib/content-pins'

vi.mock('@/lib/ipc', () => ({ ipc: { writingDelete: vi.fn(), patchState: vi.fn() } }))

const nestedTree: WritingTreeNode[] = [{
  kind: 'dir', name: '研究', path: 'writing/研究', children: [{
    kind: 'dir', name: '访谈', path: 'writing/研究/访谈', children: [
      { kind: 'file', name: '短.md', path: 'writing/研究/访谈/短.md', wordCount: 20, mtimeMs: 10 },
      { kind: 'file', name: '长.md', path: 'writing/研究/访谈/长.md', wordCount: 120, mtimeMs: 20 },
    ],
  }],
}, { kind: 'file', name: '根.md', path: 'writing/根.md', wordCount: 5, mtimeMs: 30 }]

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  useStore.setState({
    writingTree: { writing: nestedTree, repository: [] },
    writingOrder: {},
    contentPins: createEmptyContentPins(),
    writingUIFontSize: 'base',
    writingWallViewMode: { writing: 'card', repository: 'card' },
    selectWritingFile: vi.fn(),
    loadWritingTree: vi.fn(),
    showToast: vi.fn(),
  } as any)
})

describe('buildWritingWallGroups', () => {
  it('保留父子层级，文件只进入实际目录，根文件进未分组', () => {
    const groups = buildWritingWallGroups(nestedTree, 'default', {})
    expect(groups.map(group => group.label)).toEqual(['研究', '未分组'])
    expect(groups[0].files).toHaveLength(0)
    expect(groups[0].children.map(group => group.label)).toEqual(['访谈'])
    expect(groups[0].children[0].files).toHaveLength(2)
  })

  it('最近修改和字数只在组内排序', () => {
    expect(buildWritingWallGroups(nestedTree, 'modified', {})[0].children[0].files.map(file => file.name)).toEqual(['长.md', '短.md'])
    expect(buildWritingWallGroups(nestedTree, 'words', {})[0].children[0].files.map(file => file.name)).toEqual(['长.md', '短.md'])
  })
})

describe('writing pinned files', () => {
  it('lifts pinned files across directories and removes them from normal groups', () => {
    let pins = createEmptyContentPins()
    pins = toggleContentPin(pins, 'writingFiles', 'writing/研究/访谈/短.md')
    pins = toggleContentPin(pins, 'writingFiles', 'writing/根.md')
    expect(buildWritingPinnedFiles(nestedTree, 'default', {}, pins).map(file => file.path)).toEqual(['writing/研究/访谈/短.md', 'writing/根.md'])
    const groups = buildWritingWallGroups(nestedTree, 'default', {}, pins)
    expect(groups[0].children[0].files.map(file => file.path)).toEqual(['writing/研究/访谈/长.md'])
    expect(groups.some(group => group.files.some(file => file.path === 'writing/根.md'))).toBe(false)
  })
})

describe('WritingWall', () => {
  it('shows a global pinned section and only offers pin actions to md/html files', () => {
    useStore.setState({
      writingTree: { writing: [
        { kind: 'file', name: '根.md', path: 'writing/根.md' },
        { kind: 'file', name: '网页.html', path: 'writing/网页.html' },
        { kind: 'file', name: '资料.pdf', path: 'writing/资料.pdf' },
      ], repository: [] },
      contentPins: toggleContentPin(createEmptyContentPins(), 'writingFiles', 'writing/根.md'),
    } as any)
    render(<WritingWall root="writing" />)
    expect(screen.getByTestId('pinned-section-writingFiles')).toBeVisible()
    expect(screen.getByTestId('writing-pinned-file-list')).toHaveClass('grid', 'grid-cols-1', 'xl:grid-cols-2')
    expect(screen.getAllByTestId('writing-wall-row-writing/根.md')).toHaveLength(1)
    expect(screen.getByTestId('pin-writing-wall-writing/网页.html')).toBeInTheDocument()
    expect(screen.queryByTestId('pin-writing-wall-writing/资料.pdf')).not.toBeInTheDocument()
  })

  it('文章固定使用列表，没有卡片切换或封面生成入口', () => {
    render(<WritingWall root="writing" />)
    expect(screen.getByTestId('writing-wall-row-writing/根.md')).toBeInTheDocument()
    expect(screen.queryByTestId('writing-wall-card-writing/根.md')).not.toBeInTheDocument()
    expect(screen.queryByTestId('writing-cover-generate')).not.toBeInTheDocument()
    expect(screen.queryByTestId('writing-wall-view-list-writing')).not.toBeInTheDocument()
    expect(screen.queryByTestId('writing-wall-view-card-writing')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('writing-wall-open-writing/根.md'))
    expect(useStore.getState().selectWritingFile).toHaveBeenCalledWith('writing/根.md')
  })

  it('文章列表不显示 MD 占位标识和文件路径', () => {
    render(<WritingWall root="writing" />)
    const row = screen.getByTestId('writing-wall-row-writing/根.md')

    expect(within(row).getByText('根')).toBeInTheDocument()
    expect(within(row).queryByText('文章')).not.toBeInTheDocument()
    expect(within(row).queryByText('writing/根.md')).not.toBeInTheDocument()
    expect(within(row).getByTestId('writing-wall-word-count-writing/根.md')).toHaveTextContent('5 字')
    expect(within(screen.getByTestId('writing-wall-open-writing/根.md')).getByTestId('writing-wall-word-count-writing/根.md')).toBeInTheDocument()
    expect(within(screen.getByTestId('writing-wall-open-writing/根.md')).getByTestId('writing-wall-mtime-writing/根.md')).toBeInTheDocument()
    expect(within(row).getByTestId('writing-wall-delete-writing/根.md')).toBeInTheDocument()
  })

  it('仓库子组嵌套且默认收起，展开后显示文章列表', () => {
    const repositoryTree = [{ ...nestedTree[0], path: 'repository/研究', children: [{ ...nestedTree[0].children![0], path: 'repository/研究/访谈', children: nestedTree[0].children![0].children!.map(file => ({ ...file, path: file.path.replace('writing/', 'repository/') })) }] }]
    useStore.setState({ writingTree: { writing: [], repository: repositoryTree } } as any)
    render(<WritingWall root="repository" />)

    expect(screen.getByTestId('writing-wall-repository-group-header-repository/研究')).toHaveTextContent('研究2')
    expect(screen.queryByTestId('writing-wall-row-repository/研究/访谈/短.md')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '展开访谈' }))
    expect(screen.getByTestId('writing-wall-row-repository/研究/访谈/短.md')).toBeInTheDocument()
    expect(screen.queryByTestId('writing-wall-view-list-repository')).not.toBeInTheDocument()
  })

  it('支持打开、分组折叠和组内排序，排序控件下移避开阅读工具', () => {
    render(<WritingWall root="writing" />)
    expect(screen.getByTestId('writing-wall-writing')).toHaveAttribute('data-album-wall', 'writing')
    expect(screen.getAllByTestId(/^writing-wall-row-/)).toHaveLength(1)
    expect(screen.getByTestId('writing-wall-writing-group-header-writing/研究')).toHaveTextContent('研究2')
    fireEvent.click(screen.getByRole('button', { name: '展开访谈' }))
    expect(screen.getAllByTestId(/^writing-wall-row-/)).toHaveLength(3)
    expect(screen.getByTestId('writing-wall-list-writing/研究/访谈')).toHaveClass('grid', 'grid-cols-1', 'xl:grid-cols-2')
    expect(screen.getByTestId('writing-wall-word-count-writing/研究/访谈/长.md')).toHaveTextContent('120 字')
    expect(screen.getByTestId('writing-wall-toolbar-writing')).toHaveClass('pt-10')
    expect(screen.getByTestId('writing-wall-toolbar-writing')).not.toHaveClass('pr-32')

    fireEvent.click(screen.getByTestId('writing-wall-open-writing/研究/访谈/短.md'))
    expect(useStore.getState().selectWritingFile).toHaveBeenCalledWith('writing/研究/访谈/短.md')

    fireEvent.click(screen.getByRole('button', { name: '收起访谈' }))
    expect(screen.queryByTestId('writing-wall-row-writing/研究/访谈/短.md')).not.toBeInTheDocument()
    expect(screen.getByTestId('writing-wall-row-writing/根.md')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '展开访谈' }))

    fireEvent.change(screen.getByTestId('writing-wall-sort-writing'), { target: { value: 'words' } })
    expect(screen.getByTestId('writing-wall-list-writing/研究/访谈')).toHaveAttribute('data-order', 'writing/研究/访谈/长.md,writing/研究/访谈/短.md')
  })

  it('用逐级减弱的容器区分分组、子分组和文件列表', () => {
    render(<WritingWall root="writing" />)

    const parent = screen.getByTestId('writing-wall-group-writing/研究')
    expect(parent).toHaveAttribute('data-depth', '0')
    expect(parent).toHaveClass('rounded-xl', 'border', 'shadow-sm')

    fireEvent.click(screen.getByRole('button', { name: '展开访谈' }))
    const child = screen.getByTestId('writing-wall-group-writing/研究/访谈')
    expect(child).toHaveAttribute('data-depth', '1')
    expect(child).toHaveClass('rounded-lg', 'border')
    expect(screen.getByTestId('writing-wall-list-writing/研究/访谈')).toHaveClass('rounded-md', 'border', 'm-3')
  })

  it('删除列表文章需要确认，成功后刷新且保持墙模式', async () => {
    vi.mocked(ipc.writingDelete).mockResolvedValue({ ok: true, value: { moved: [] } })
    render(<WritingWall root="writing" />)
    fireEvent.click(screen.getByTestId('writing-wall-delete-writing/根.md'))
    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('confirm-dialog-cancel'))
    expect(ipc.writingDelete).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('writing-wall-delete-writing/根.md'))
    fireEvent.click(screen.getByTestId('confirm-dialog-confirm'))
    expect(ipc.writingDelete).toHaveBeenCalledWith({ path: 'writing/根.md' })
    expect(await vi.waitFor(() => expect(useStore.getState().loadWritingTree).toHaveBeenCalled()))
  })

  it('列表显示已有安全封面，不再提供 AI 封面生成', () => {
    useStore.setState({ writingTree: { writing: [
      { kind: 'file', name: '封面.md', path: 'writing/封面.md', coverUrl: 'data:image/svg+xml;base64,safe' },
      { kind: 'file', name: '网页.html', path: 'writing/网页.html' },
      { kind: 'file', name: '资料.pdf', path: 'writing/资料.pdf' },
    ], repository: [] } })
    render(<WritingWall root="writing" />)
    const covered = screen.getByTestId('writing-wall-row-writing/封面.md')
    const html = screen.getByTestId('writing-wall-row-writing/网页.html')
    const pdf = screen.getByTestId('writing-wall-row-writing/资料.pdf')
    expect(within(covered).getByRole('img', { name: '封面.md 封面' })).toHaveAttribute('src', 'data:image/svg+xml;base64,safe')
    expect(within(covered).queryByTestId('writing-cover-generate')).not.toBeInTheDocument()
    expect(within(html).queryByTestId('writing-cover-generate')).not.toBeInTheDocument()
    expect(within(pdf).queryByTestId('writing-cover-generate')).not.toBeInTheDocument()
  })
})

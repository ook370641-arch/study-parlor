import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ItemActionMenu } from '../src/components/ItemActionMenu'
import { PinToggleButton } from '../src/components/PinToggleButton'
import { PinnedSection } from '../src/components/PinnedSection'

describe('shared pin UI', () => {
  beforeEach(cleanup)

  it('toggles a pin without opening the parent item', () => {
    const onToggle = vi.fn()
    const onOpen = vi.fn()
    render(<div onClick={onOpen}><PinToggleButton pinned={false} title="主题 A" onToggle={onToggle} /></div>)
    const button = screen.getByRole('button', { name: '置顶《主题 A》' })
    fireEvent.click(button)
    expect(onToggle).toHaveBeenCalledOnce()
    expect(onOpen).not.toHaveBeenCalled()
    expect(button).toHaveAttribute('aria-pressed', 'false')
  })

  it('renders the pinned section only when it has items', () => {
    const { rerender } = render(<PinnedSection scope="books" count={0}><div /></PinnedSection>)
    expect(screen.queryByTestId('pinned-section-books')).not.toBeInTheDocument()
    rerender(<PinnedSection scope="books" count={1}><div>book</div></PinnedSection>)
    expect(screen.getByTestId('pinned-section-books')).toBeVisible()
  })

  it('uses one quiet neutral pinned section for every source', () => {
    render(<PinnedSection scope="blogArticles" count={2}><div>article</div></PinnedSection>)
    const section = screen.getByTestId('pinned-section-blogArticles')
    expect(section.className).not.toMatch(/border-ember|bg-ember/)
    expect(section).toHaveClass('border-b')
    expect(screen.getByText('置顶').parentElement).toHaveClass('text-parchment/50')
    expect(screen.queryByText('先于分组 · 可拖拽排序')).not.toBeInTheDocument()
  })

  it('opens a click menu and closes it on escape', () => {
    render(<ItemActionMenu mode="click" label="更多操作" items={[{ label: '删除', danger: true, onSelect: vi.fn() }]}><span>⋯</span></ItemActionMenu>)
    fireEvent.click(screen.getByRole('button', { name: '更多操作' }))
    expect(screen.getByRole('button', { name: '删除' })).toBeVisible()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('button', { name: '删除' })).not.toBeInTheDocument()
  })

  it('opens a context menu without selecting the item', () => {
    const onOpen = vi.fn()
    render(<ItemActionMenu mode="contextmenu" items={[{ label: '从书架移除', onSelect: vi.fn() }]}><div onClick={onOpen}>book</div></ItemActionMenu>)
    fireEvent.contextMenu(screen.getByText('book'))
    expect(onOpen).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '从书架移除' })).toBeVisible()
  })
})

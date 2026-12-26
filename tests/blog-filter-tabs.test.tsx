import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { BlogFilterTabs } from '@/components/anthropic/BlogFilterTabs'
import { DEFAULT_BLOG_FILTER } from '@/lib/section-filter'

afterEach(cleanup)

function IndependentFilters() {
  const [list, setList] = useState(DEFAULT_BLOG_FILTER)
  const [wall, setWall] = useState(DEFAULT_BLOG_FILTER)
  return (
    <>
      <BlogFilterTabs area="list" value={list} onChange={setList} />
      <BlogFilterTabs area="wall" value={wall} onChange={setWall} />
    </>
  )
}

describe('BlogFilterTabs', () => {
  it('两侧视图与来源筛选互不影响', () => {
    render(<IndependentFilters />)

    fireEvent.click(screen.getByTestId('wall-view-all'))
    expect(screen.getByTestId('wall-view-all')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('list-view-mine')).toHaveAttribute('aria-selected', 'true')

    fireEvent.change(screen.getByTestId('list-source-select'), { target: { value: 'research' } })
    expect(screen.getByTestId('list-source-select')).toHaveValue('research')
    expect(screen.getByTestId('wall-source-select')).toHaveValue('all')
    expect(screen.getByTestId('wall-view-all')).toHaveAttribute('aria-selected', 'true')
  })

  it('我的/全部与来源下拉框同排，不显示固定来源标签', () => {
    render(<BlogFilterTabs area="list" value={DEFAULT_BLOG_FILTER} onChange={() => {}} />)

    const filters = screen.getByTestId('list-blog-filter-tabs')
    expect(filters).toHaveClass('flex', 'items-center')
    expect(screen.getByTestId('list-view-mine')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('list-view-filter-row')).toHaveAttribute('role', 'tablist')
    expect(screen.getByTestId('list-source-select')).toHaveValue('all')
    expect(screen.getByTestId('list-source-all')).toBeInTheDocument()
    expect(screen.getByTestId('list-source-research')).toBeInTheDocument()
    expect(screen.queryByText('来源', { exact: true })).not.toBeInTheDocument()
    expect(screen.queryByTestId('list-source-archived')).not.toBeInTheDocument()
  })

  it('全部的类型下拉将已归档放在最后', () => {
    render(<BlogFilterTabs area="list" value={{ view: 'all', source: 'all' }} onChange={() => {}} />)

    expect(screen.getByTestId('list-source-archived')).toHaveTextContent('已归档')
    expect(screen.getByTestId('list-source-filter-row')).toHaveClass('flex', 'items-center')
    const options = Array.from(screen.getByTestId('list-source-select').querySelectorAll('option'), option => option.getAttribute('value'))
    expect(options).toEqual(['all', 'engineering', 'research', 'alignment', 'interpretability', 'product', 'archived'])
  })
})

import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { BriefingListColumn } from '../src/components/BriefingListColumn'

function renderColumn(collapsed: boolean) {
  return render(
    <BriefingListColumn collapsed={collapsed} onToggle={() => {}} theme="academic" width={64} title="书架">
      <div data-testid="inside">卡片内容</div>
    </BriefingListColumn>
  )
}

describe('BriefingListColumn', () => {
  beforeEach(() => {
    cleanup()
  })

  it('does not render children while collapsed', () => {
    renderColumn(true)
    expect(screen.queryByTestId('inside')).not.toBeInTheDocument()
    expect(screen.getByTestId('briefing-list-column-toggle')).toBeInTheDocument()
  })

  it('renders children while expanded', () => {
    renderColumn(false)
    expect(screen.getByTestId('inside')).toBeInTheDocument()
    expect(screen.getByText('卡片内容')).toBeInTheDocument()
  })

  it('reserves scrollbar space when requested', () => {
    render(
      <BriefingListColumn collapsed={false} theme="academic" title="博客" stableScrollbar>
        <div data-testid="inside">卡片内容</div>
      </BriefingListColumn>
    )

    expect(screen.getByTestId('inside').parentElement).toHaveStyle({ scrollbarGutter: 'stable' })
  })

  it('renders a vertical title label on the collapsed strip', () => {
    renderColumn(true)
    expect(screen.getByTestId('briefing-list-collapsed-label')).toHaveTextContent('书架')
    expect(screen.getByTestId('briefing-list-collapsed-label').className).toContain('[writing-mode:vertical-rl]')
  })
})

import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    patchState: vi.fn(),
    getState: vi.fn(),
    scanLibrary: vi.fn(),
    loadGroups: vi.fn(),
    loadSessions: vi.fn(),
    llmWildcardInspiration: vi.fn(),
    searchPrepare: vi.fn(),
  }
}))

vi.mock('@/lib/paintings', () => ({
  manifest: [],
  pickRandom: vi.fn(() => null)
}))

import { useStore } from '@/store'
import { BriefingSourceSidebar } from '@/components/BriefingSourceSidebar'

describe('BriefingSourceSidebar', () => {
  beforeEach(() => {
    cleanup()
    useStore.setState({ currentPage: 'briefing', briefingSource: 'writing', writingCompanionPicker: null })
  })

  it('renders newspaper theme colors when theme is newspaper', () => {
    render(<BriefingSourceSidebar theme="newspaper" collapsed={false} onToggle={() => {}} />)
    const aside = screen.getByTestId('briefing-source-sidebar')
    expect(aside).toHaveClass('bg-[#e8e4de]')
    expect(aside).toHaveClass('border-[#c9c3b8]')
  })

  it('renders academic theme colors when theme is academic', () => {
    render(<BriefingSourceSidebar theme="academic" collapsed={false} onToggle={() => {}} />)
    const aside = screen.getByTestId('briefing-source-sidebar')
    expect(aside).toHaveClass('rounded-xl')
    expect(aside).toHaveClass('border')
    expect(aside).toHaveClass('border-parchment/15')
    expect(aside).not.toHaveClass('border-r')
  })

  it('shows SVG icon instead of text when collapsed', () => {
    render(<BriefingSourceSidebar theme="academic" collapsed={true} onToggle={() => {}} />)
    expect(screen.queryByText('博客')).not.toBeInTheDocument()
    expect(screen.getByTestId('briefing-source-icon-anthropic')).toBeInTheDocument()
  })

  it('renders study as the selected warm book-and-flame mark', () => {
    render(<BriefingSourceSidebar theme="academic" collapsed={true} onToggle={() => {}} />)

    const icon = screen.getByTestId('briefing-source-icon-study')
    expect(icon.tagName).toBe('svg')
    expect(icon).toHaveAttribute('aria-hidden', 'true')
    expect(icon).toHaveAttribute('width', '20')
    expect(icon).toHaveAttribute('height', '20')
    expect(icon.querySelectorAll('linearGradient')).toHaveLength(1)
    expect(icon.querySelector('[data-testid="study-icon-book"]')).toBeInTheDocument()
    expect(icon.querySelector('[data-testid="study-icon-flame"]')).toBeInTheDocument()
    expect(icon.querySelector('radialGradient')).not.toBeInTheDocument()
    expect(icon.querySelector('filter')).not.toBeInTheDocument()
    expect(icon.innerHTML).not.toContain('#7dd3fc')
    expect(screen.queryByText('✦')).not.toBeInTheDocument()
  })

  it('renders writing and anthropic labels in expanded mode', () => {
    render(<BriefingSourceSidebar theme="academic" collapsed={false} onToggle={() => {}} />)
    expect(screen.getByText('写作')).toBeInTheDocument()
    expect(screen.getByText('博客')).toBeInTheDocument()
  })

  it('applies academic active button styles', () => {
    useStore.setState({ briefingSource: 'anthropic' })
    render(<BriefingSourceSidebar theme="academic" collapsed={false} onToggle={() => {}} />)
    const button = screen.getByTestId('briefing-source-anthropic')
    expect(button).toHaveClass('bg-[#f6e3d3]')
    expect(button).toHaveClass('text-[#a84326]')
    expect(button).toHaveClass('border-l-[3px]')
    expect(button).toHaveClass('border-[#d97757]')
    expect(button).toHaveClass('rounded-none')
  })

  it('uses the same warm active treatment for study and the other sources', () => {
    useStore.setState({ briefingSource: 'study' })
    render(<BriefingSourceSidebar theme="academic" collapsed={false} onToggle={() => {}} />)
    const button = screen.getByTestId('briefing-source-study')
    expect(button).toHaveClass('bg-[#f6e3d3]', 'text-[#a84326]')
    expect(button).not.toHaveClass('bg-[rgba(232,213,183,0.1)]', 'text-parchment')
  })

  it('marks only the current source and keeps keyboard focus from looking like a second selection', () => {
    useStore.setState({ briefingSource: 'book' })
    render(<BriefingSourceSidebar theme="academic" collapsed={false} onToggle={() => {}} />)

    expect(screen.getByTestId('briefing-source-book')).toHaveAttribute('aria-current', 'page')
    for (const source of ['study', 'writing', 'anthropic']) {
      expect(screen.getByTestId(`briefing-source-${source}`)).not.toHaveAttribute('aria-current')
    }
    expect(screen.getByTestId('briefing-source-study').className).not.toContain('focus-visible:ring-0')
    expect(screen.getByTestId('briefing-source-study').className).not.toContain('focus-visible:underline')
  })

  it('marks study as the current source on the formal study route even if another source was persisted', () => {
    useStore.setState({ currentPage: 'study', briefingSource: 'book' })
    render(<BriefingSourceSidebar theme="academic" collapsed={false} onToggle={() => {}} />)

    expect(screen.getByTestId('briefing-source-study')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByTestId('briefing-source-book')).not.toHaveAttribute('aria-current')
    expect(screen.getByTestId('briefing-source-book')).toHaveClass('border-transparent')
  })

  it('keeps aria-current on the real source while the companion picker highlights writing', () => {
    useStore.setState({ briefingSource: 'anthropic', writingCompanionPicker: 'anthropic' })
    render(<BriefingSourceSidebar theme="academic" collapsed={false} onToggle={() => {}} />)

    expect(screen.getByTestId('briefing-source-writing')).toHaveClass('bg-[#f6e3d3]', 'text-[#a84326]')
    expect(screen.getByTestId('briefing-source-writing')).not.toHaveAttribute('aria-current')
    expect(screen.getByTestId('briefing-source-anthropic')).toHaveAttribute('aria-current', 'page')
  })

  it('applies newspaper active button styles', () => {
    useStore.setState({ briefingSource: 'anthropic' })
    render(<BriefingSourceSidebar theme="newspaper" collapsed={false} onToggle={() => {}} />)
    const button = screen.getByTestId('briefing-source-anthropic')
    expect(button).toHaveClass('bg-[#8a3a3a]/10')
    expect(button).toHaveClass('text-[#8a3a3a]')
    expect(button).toHaveClass('border-l-[3px]')
    expect(button).toHaveClass('border-[#8a3a3a]')
    expect(button).toHaveClass('rounded-none')
  })

  it('shows border active indicator in collapsed mode', () => {
    useStore.setState({ briefingSource: 'anthropic' })
    render(<BriefingSourceSidebar theme="academic" collapsed={true} onToggle={() => {}} />)
    const button = screen.getByTestId('briefing-source-anthropic')
    expect(button).toHaveClass('border-l-[3px]')
    expect(button).toHaveClass('border-[#d97757]')
  })

  it('switches source on click', () => {
    render(<BriefingSourceSidebar theme="academic" collapsed={false} onToggle={() => {}} />)
    fireEvent.click(screen.getByTestId('briefing-source-anthropic'))
    expect(useStore.getState().briefingSource).toBe('anthropic')
  })

  it('has z-index above surface background', () => {
    render(<BriefingSourceSidebar theme="academic" collapsed={false} onToggle={() => {}} />)
    const aside = screen.getByTestId('briefing-source-sidebar')
    expect(aside).toHaveClass('z-[5]')
  })

  it('hosts back-to-cover and theme toggle in the rail bottom cluster', () => {
    render(<BriefingSourceSidebar collapsed={false} onToggle={vi.fn()} theme="academic" />)
    const cluster = screen.getByTestId('briefing-rail-controls')
    expect(cluster).toBeInTheDocument()
    expect(within(cluster).getByTestId('briefing-back-to-cover')).toBeInTheDocument()
    expect(within(cluster).getByTestId('briefing-theme-toggle')).toBeInTheDocument()
  })

  it('在原烛光位置提供设置入口并返回简报', () => {
    render(<BriefingSourceSidebar collapsed={false} onToggle={vi.fn()} theme="academic" />)
    const cluster = screen.getByTestId('briefing-rail-controls')
    expect(within(cluster).queryByTestId('briefing-candlelight-toggle')).not.toBeInTheDocument()
    fireEvent.click(within(cluster).getByTestId('briefing-settings-button'))
    expect(useStore.getState().currentPage).toBe('settings')
  })

  it('报纸主题也保留设置入口', () => {
    render(<BriefingSourceSidebar collapsed={false} onToggle={vi.fn()} theme="newspaper" />)
    expect(screen.getByTestId('briefing-settings-button')).toBeInTheDocument()
  })
})

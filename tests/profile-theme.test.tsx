import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'

vi.mock('@/lib/ipc', () => ({
  ipc: {
    getConfig: vi.fn(),
    searchCheckConfig: vi.fn(),
    llmConfigList: vi.fn(),
    patchState: vi.fn().mockResolvedValue(undefined),
  },
}))

import { useStore } from '@/store'
import { Settings } from '@/pages/Settings'
import { SettingsNav } from '@/components/settings/SettingsNav'
import { ipc } from '@/lib/ipc'

function renderProfile() {
  render(<div className="flex h-full"><SettingsNav /><Settings /></div>)
  fireEvent.click(screen.getByTestId('settings-primary-profile'))
}

beforeEach(() => {
  cleanup()
  vi.mocked(ipc.getConfig).mockResolvedValue({
    apiKey: 'sk-kimi-test', baseUrl: 'https://api.kimi.com/coding/v1',
    model: 'kimi-k3', libraryPath: 'C:/test-library'
  })
  vi.mocked(ipc.searchCheckConfig).mockResolvedValue({ configured: false })
  vi.mocked(ipc.llmConfigList).mockResolvedValue({ configs: [], activeId: '' })
  useStore.setState({
    briefingTheme: 'academic',
    settingsSection: 'ai',
    settingsTarget: null,
    profile: { name: '测试', profile_text: '一个求知者', preferred_topics: ['哲学', '认知科学'] },
    lastUsed: { difficulty: 'mid' as const, temperature: 0.7 },
    currentPaintings: {
      home: { id: 'test', url: '/test.jpg', painter: 'Mark Rothko' as const, title: 'Test' },
      study: { id: 'test', url: '/test.jpg', painter: 'Mark Rothko' as const, title: 'Test' },
      cover: { id: 'test', url: '/test.jpg', painter: 'Mark Rothko' as const, title: 'Test' },
      briefing: { id: 'test', url: '/test.jpg', painter: 'Mark Rothko' as const, title: 'Test' },
    },
    groups: [],
    library: [],
    terminology: {},
  })
})

describe('Profile theme', () => {
  it('renders profile page in viewing mode', () => {
    renderProfile()
    expect(screen.getByTestId('profile-page')).toBeInTheDocument()
    expect(screen.getByTestId('settings-profile-global-note')).toHaveTextContent('卷宗将供应用内所有 AI 生成参考。')
  })

  it('纯设置内容不带旧顶栏工具按钮而保留界面字号缩放变量', () => {
    renderProfile()
    expect(screen.queryByTestId('study-controls-theme-toggle')).not.toBeInTheDocument()
    expect(screen.queryByTestId('study-controls-font-size-decrease')).not.toBeInTheDocument()
    expect(screen.queryByTestId('study-controls-font-size-increase')).not.toBeInTheDocument()
    expect(screen.getByTestId('settings-page')).toHaveClass('settings-ui-font')
  })

  it('学术模式下纯内容壳透明透出宿主 backdrop（不自带旧 SurfaceBackground）', () => {
    renderProfile()
    expect(screen.queryByTestId('surface-background')).not.toBeInTheDocument()
  })

  it('报纸模式下纯内容壳铺暖纸底色且不自带画作背景', () => {
    useStore.setState({ briefingTheme: 'newspaper' })
    renderProfile()
    expect(screen.queryByTestId('surface-background')).not.toBeInTheDocument()
    expect(screen.getByTestId('settings-page').className).toContain('bg-[#f5f2ed]')
  })

  it('renders profile name in academic mode', () => {
    renderProfile()
    expect(screen.getByTestId('profile-name-display')).toHaveTextContent('测试')
  })

  it('卷宗标题与编辑输入框使用无衬线 font-sans 而非衬线字体', () => {
    renderProfile()
    const viewTitle = screen.getByRole('heading', { name: '你' })
    expect(viewTitle.className).toContain('font-sans')
    expect(viewTitle.className).not.toContain('font-serif')
    fireEvent.click(screen.getByTestId('profile-edit-button'))
    const textarea = screen.getByTestId('profile-text-input')
    expect(textarea.className).toContain('font-sans')
    expect(textarea.className).not.toContain('font-serif')
    const editTitle = screen.getByRole('heading', { name: '改写' })
    expect(editTitle.className).toContain('font-sans')
  })

  it('renders edit button', () => {
    renderProfile()
    expect(screen.getByTestId('profile-edit-button')).toBeInTheDocument()
  })
})

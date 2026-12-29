import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { AppTitleBar } from '@/components/AppTitleBar'
import { useStore } from '@/store'

describe('AppTitleBar', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('Windows 渲染 40px 雾面暖底拖拽顶栏，带左槽与页面名，右侧避让原生三键', () => {
    render(<AppTitleBar platform="win32" />)
    const bar = screen.getByTestId('app-titlebar')
    expect(bar.className).toContain('app-drag-region')
    expect(bar.className).toContain('h-10')
    expect(bar.className).toContain('bg-[#241a13]/90')
    expect(bar.className).toContain('backdrop-blur')
    expect(bar.className).toContain('pr-[138px]')
    expect(bar.className).not.toContain('bg-ink')
    expect(bar.textContent).not.toContain('Alt 菜单')
    expect(bar.textContent?.trim()).toBe('')
    expect(bar.querySelector('.bg-ember')).toBeNull()
    expect(bar.getAttribute('title')).toBe('拖动移动窗口 · 按 Alt 键显示应用菜单')
    expect(screen.getByTestId('app-titlebar-left-slot')).toBeInTheDocument()
  })

  it('传入页面名时显示在左槽后；报纸主题切换浅暖纸底深字', () => {
    render(<AppTitleBar platform="win32" title="点亮灯火" />)
    expect(screen.getByTestId('app-titlebar-title').textContent).toBe('点亮灯火')
    cleanup()
    useStore.setState({ briefingTheme: 'newspaper' } as never)
    render(<AppTitleBar platform="win32" title="夜航简报" />)
    const bar = screen.getByTestId('app-titlebar')
    expect(bar.className).toContain('bg-[#efe9dd]/95')
    expect(bar.className).toContain('border-[#c9c3b8]')
  })

  it('非 Windows 平台不渲染（保留系统原生标题栏）', () => {
    render(<AppTitleBar platform="darwin" />)
    expect(screen.queryByTestId('app-titlebar')).toBeNull()
  })

  it('默认按 userAgent 检测 Windows', () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
    render(<AppTitleBar />)
    expect(screen.getByTestId('app-titlebar')).toBeTruthy()
  })

  it('全局样式提供 drag 与 no-drag 区域规则', () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/styles/globals.css'), 'utf8')
    expect(css).toMatch(/\.app-drag-region\s*\{\s*-webkit-app-region:\s*drag;/)
    expect(css).toMatch(/\.app-no-drag\s*\{\s*-webkit-app-region:\s*no-drag;/)
  })
})

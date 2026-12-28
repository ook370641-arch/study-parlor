import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { AppTitleBar } from '@/components/AppTitleBar'

describe('AppTitleBar', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('Windows 渲染 32px 拖拽顶栏，右侧预留原生窗口按钮区并提示 Alt 菜单', () => {
    render(<AppTitleBar platform="win32" />)
    const bar = screen.getByTestId('app-titlebar')
    expect(bar.className).toContain('app-drag-region')
    expect(bar.className).toContain('h-8')
    expect(bar.className).toContain('pr-36')
    expect(bar.textContent).toContain('学者夜话')
    expect(bar.getAttribute('title')).toContain('Alt')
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

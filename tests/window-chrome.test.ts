import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  MAIN_TITLEBAR_HEIGHT,
  TITLEBAR_OVERLAY_COLOR,
  TITLEBAR_SYMBOL_COLOR,
  applyMainWindowChrome,
  mainWindowChromeOptions,
} from '@electron/lib/window-chrome'

describe('window chrome（Windows 一体化顶栏与菜单保留）', () => {
  it('Windows 使用 hidden 标题栏 + 暖色 titleBarOverlay + autoHideMenuBar，高度与渲染层 h-8 一致', () => {
    expect(MAIN_TITLEBAR_HEIGHT).toBe(32)
    expect(mainWindowChromeOptions('win32')).toEqual({
      titleBarStyle: 'hidden',
      titleBarOverlay: {
        color: '#2a1f1a',
        symbolColor: '#e8d5b7',
        height: 32,
      },
      autoHideMenuBar: true,
    })
    expect(TITLEBAR_OVERLAY_COLOR).toBe('#2a1f1a')
    expect(TITLEBAR_SYMBOL_COLOR).toBe('#e8d5b7')
  })

  it('非 Windows 平台不改原生标题栏与菜单栏', () => {
    expect(mainWindowChromeOptions('darwin')).toEqual({})
    const win = { setAutoHideMenuBar: vi.fn(), setMenuBarVisibility: vi.fn() }
    applyMainWindowChrome(win as never, 'darwin')
    expect(win.setAutoHideMenuBar).not.toHaveBeenCalled()
    expect(win.setMenuBarVisibility).not.toHaveBeenCalled()
  })

  it('隐藏菜单栏但保留默认应用菜单（不调用 setApplicationMenu(null)），Alt 可临时唤起', () => {
    const win = {
      setAutoHideMenuBar: vi.fn(),
      setMenuBarVisibility: vi.fn(),
      setApplicationMenu: vi.fn(),
    }
    applyMainWindowChrome(win as never, 'win32')
    expect(win.setAutoHideMenuBar).toHaveBeenCalledWith(true)
    expect(win.setMenuBarVisibility).toHaveBeenCalledWith(false)
    expect(win.setApplicationMenu).not.toHaveBeenCalled()
  })

  it('main.ts 接入窗口参数与菜单隐藏，渲染层顶栏与 overlay 同色同高', () => {
    const mainSrc = fs.readFileSync(path.join(process.cwd(), 'electron/main.ts'), 'utf8')
    expect(mainSrc).toContain('...mainWindowChromeOptions()')
    expect(mainSrc).toContain('applyMainWindowChrome(mainWindow)')
    expect(mainSrc).not.toContain('setApplicationMenu(null)')

    const barSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/AppTitleBar.tsx'), 'utf8')
    expect(barSrc).toContain('h-8')
    expect(barSrc).toContain('bg-ink')
  })
})

import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  MAIN_TITLEBAR_HEIGHT,
  TITLEBAR_OVERLAY_COLOR,
  TITLEBAR_SYMBOL_COLOR,
  applyMainWindowChrome,
  mainWindowChromeOptions,
  titleBarOverlayForTheme,
} from '@electron/lib/window-chrome'

describe('window chrome（Windows 一体化顶栏与菜单保留）', () => {
  it('Windows 使用 hidden 标题栏 + 透明 titleBarOverlay + autoHideMenuBar，高度 40 与渲染层 h-10 一致', () => {
    expect(MAIN_TITLEBAR_HEIGHT).toBe(40)
    expect(mainWindowChromeOptions('win32')).toEqual({
      titleBarStyle: 'hidden',
      titleBarOverlay: {
        color: 'rgba(0,0,0,0)',
        symbolColor: '#e8d5b7',
        height: 40,
      },
      autoHideMenuBar: true,
    })
    expect(TITLEBAR_OVERLAY_COLOR).toBe('rgba(0,0,0,0)')
    expect(TITLEBAR_SYMBOL_COLOR).toBe('#e8d5b7')
  })

  it('titleBarOverlayForTheme 按深浅主题切换三键符号色并保持透明底与 40 高度', () => {
    expect(titleBarOverlayForTheme(true)).toEqual({ color: 'rgba(0,0,0,0)', symbolColor: '#e8d5b7', height: 40 })
    expect(titleBarOverlayForTheme(false)).toEqual({ color: 'rgba(0,0,0,0)', symbolColor: '#4b4239', height: 40 })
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

  it('main.ts 接入窗口参数、菜单隐藏与 window:sync-titlebar-theme，渲染层顶栏透明同高', () => {
    const mainSrc = fs.readFileSync(path.join(process.cwd(), 'electron/main.ts'), 'utf8')
    expect(mainSrc).toContain('...mainWindowChromeOptions()')
    expect(mainSrc).toContain('applyMainWindowChrome(mainWindow)')
    expect(mainSrc).toContain('window:sync-titlebar-theme')
    expect(mainSrc).toContain('setTitleBarOverlay')
    expect(mainSrc).not.toContain('setApplicationMenu(null)')

    const barSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/AppTitleBar.tsx'), 'utf8')
    expect(barSrc).toContain('h-10')
    expect(barSrc).not.toContain('bg-ink')
  })
})

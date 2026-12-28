import type { BrowserWindow, BrowserWindowConstructorOptions } from 'electron'

export const MAIN_TITLEBAR_HEIGHT = 32
export const TITLEBAR_OVERLAY_COLOR = '#2a1f1a' // 与渲染层 bg-ink 一致
export const TITLEBAR_SYMBOL_COLOR = '#e8d5b7' // 与 parchment 一致

/**
 * Windows 一体化顶栏：隐藏原生标题栏，用 WCO overlay 保留原生最小化/最大化/关闭按钮
 * （Snap Layouts、贴靠与双击拖拽区还原由系统原生处理）；macOS 保留原生红绿灯标题栏。
 */
export function mainWindowChromeOptions(
  platform: NodeJS.Platform = process.platform,
): Pick<BrowserWindowConstructorOptions, 'titleBarStyle' | 'titleBarOverlay' | 'autoHideMenuBar'> {
  if (platform !== 'win32') return {}
  return {
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: TITLEBAR_OVERLAY_COLOR,
      symbolColor: TITLEBAR_SYMBOL_COLOR,
      height: MAIN_TITLEBAR_HEIGHT,
    },
    autoHideMenuBar: true,
  }
}

/**
 * 隐藏常驻菜单栏但保留默认应用菜单，使 Ctrl+C/V/Z/A、F5、F11 等 role 快捷键继续生效；
 * autoHideMenuBar 让按 Alt 时原生临时弹出菜单栏（选中项或 Esc 后自动收起）。
 */
export function applyMainWindowChrome(
  win: BrowserWindow,
  platform: NodeJS.Platform = process.platform,
): void {
  if (platform !== 'win32') return
  win.setAutoHideMenuBar(true)
  win.setMenuBarVisibility(false)
}

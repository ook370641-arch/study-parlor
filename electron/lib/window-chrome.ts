import type { BrowserWindow, BrowserWindowConstructorOptions } from 'electron'

export const MAIN_TITLEBAR_HEIGHT = 40
export const MAIN_WINDOW_BACKGROUND = '#1a1410'
export const TITLEBAR_OVERLAY_COLOR = 'rgba(0,0,0,0)'
export const TITLEBAR_SYMBOL_COLOR = '#e8d5b7' // 与 parchment 一致

/** 窗口创建参数：不在首帧绘制前 show 裸色底，背景与 splash/LoadingScreen 的 #1a1410 对齐。 */
export function mainWindowVisibilityOptions(isE2ESilent: boolean): {
  show: false
  skipTaskbar: boolean
  backgroundColor: string
} {
  return { show: false, skipTaskbar: isE2ESilent, backgroundColor: MAIN_WINDOW_BACKGROUND }
}

type RevealWindowLike = Pick<BrowserWindow, 'show' | 'maximize' | 'isMaximized' | 'isDestroyed' | 'once' | 'on' | 'webContents'>

/**
 * 等 ready-to-show（splash 首帧已绘制）再 show；若 ready-to-show 异常缺失，
 * did-finish-load 后短超时兜底 reveal。E2E silent 保持隐藏。返回 reveal 供复用/测试。
 */
export function bindMainWindowReadyReveal(
  win: RevealWindowLike,
  opts: { isE2ESilent: boolean; fallbackDelayMs?: number },
): () => void {
  let revealed = false
  let timer: ReturnType<typeof setTimeout> | null = null
  const clear = () => { if (timer) { clearTimeout(timer); timer = null } }
  const reveal = () => {
    if (revealed || win.isDestroyed()) return
    revealed = true
    clear()
    if (!opts.isE2ESilent) {
      if (!win.isMaximized()) win.maximize()
      win.show()
    }
  }
  win.once('ready-to-show', reveal)
  win.webContents.on('did-finish-load', () => {
    if (!revealed && !timer) timer = setTimeout(reveal, opts.fallbackDelayMs ?? 1500)
  })
  win.on?.('closed', clear)
  return reveal
}

/** 按主题返回 WCO overlay 参数：背景始终透明，学术暗色用暖米符号、报纸浅底用深棕符号 */
export function titleBarOverlayForTheme(isAcademic: boolean): { color: string; symbolColor: string; height: number } {
  return {
    color: TITLEBAR_OVERLAY_COLOR,
    symbolColor: isAcademic ? TITLEBAR_SYMBOL_COLOR : '#4b4239',
    height: MAIN_TITLEBAR_HEIGHT,
  }
}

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
    titleBarOverlay: titleBarOverlayForTheme(true),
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

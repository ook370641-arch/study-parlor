interface AppTitleBarProps {
  /** 测试可显式指定平台；默认从 userAgent 判断 */
  platform?: string
}

function detectIsWindows(): boolean {
  return typeof navigator !== 'undefined' && /Windows NT|Windows\//.test(navigator.userAgent)
}

/**
 * Windows 自定义顶栏（32px，与 titleBarOverlay.height 对齐）。
 * 右侧预留 144px 给原生最小化/最大化/关闭按钮，下方页面从 y=32 开始，避免任何右上控件被原生按钮遮挡。
 */
export function AppTitleBar({ platform }: AppTitleBarProps = {}) {
  const isWindows = platform !== undefined ? platform === 'win32' : detectIsWindows()
  if (!isWindows) return null

  return (
    <header
      data-testid="app-titlebar"
      className="app-drag-region relative z-[60] flex h-8 shrink-0 select-none items-center bg-ink pl-3 pr-36 text-parchment/85"
      title="拖动移动窗口 · 双击最大化/还原 · 按 Alt 键显示应用菜单（文件 / 编辑 / 视图 / 窗口 / 帮助）"
    >
      <div className="flex items-center gap-2 text-xs tracking-wide">
        <span className="h-2 w-2 rounded-full bg-ember" aria-hidden="true" />
        <span>学者夜话</span>
        <span className="ml-2 text-[11px] text-parchment/40">Alt 菜单</span>
      </div>
    </header>
  )
}

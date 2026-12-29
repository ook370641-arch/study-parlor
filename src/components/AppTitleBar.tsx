interface AppTitleBarProps {
  /** 测试可显式指定平台；默认从 userAgent 判断 */
  platform?: string
}

function detectIsWindows(): boolean {
  return typeof navigator !== 'undefined' && /Windows NT|Windows\//.test(navigator.userAgent)
}

/**
 * Windows 薄拖拽条（40px 透明，与 titleBarOverlay.height 对齐）。
 * 右侧预留 138px 给原生最小化/最大化/关闭按钮；Echo 页与夜航简报页不渲染此组件。
 */
export function AppTitleBar({ platform }: AppTitleBarProps = {}) {
  const isWindows = platform !== undefined ? platform === 'win32' : detectIsWindows()
  if (!isWindows) return null

  return (
    <header
      data-testid="app-titlebar"
      className="app-drag-region relative z-[60] flex h-10 shrink-0 select-none items-center bg-transparent pl-3 pr-[138px]"
      title="拖动移动窗口 · 按 Alt 键显示应用菜单"
    />
  )
}

import { useStore } from '@/store'

interface AppTitleBarProps {
  /** 测试可显式指定平台；默认从 userAgent 判断 */
  platform?: string
  /** 顶栏左侧（左槽开关后）显示的当前页名 */
  title?: string
}

function detectIsWindows(): boolean {
  return typeof navigator !== 'undefined' && /Windows NT|Windows\//.test(navigator.userAgent)
}

/**
 * Windows 统一 40px 雾面薄拖拽栏（与 titleBarOverlay.height 对齐），简报与 Echo 均渲染。
 * 左侧 #app-titlebar-left-slot 供简报 ◧ / Echo 左栏开关 portal 嵌入；右侧 #app-titlebar-right-slot 供 Echo 右栏开关 portal 嵌入；最右预留 138px 给原生窗口三键。
 */
export function AppTitleBar({ platform, title }: AppTitleBarProps = {}) {
  const isWindows = platform !== undefined ? platform === 'win32' : detectIsWindows()
  const theme = useStore(s => s.briefingTheme)
  if (!isWindows) return null
  const isAcademic = theme !== 'newspaper'

  return (
    <header
      data-testid="app-titlebar"
      className={`app-drag-region relative z-[60] flex h-10 shrink-0 select-none items-center border-b pr-[138px] backdrop-blur ${
        isAcademic ? 'border-parchment/15 bg-[#241a13]/90 text-[#e8d5b7]' : 'border-[#c9c3b8] bg-[#efe9dd]/95 text-[#2a1f1a]'
      }`}
      title="拖动移动窗口 · 按 Alt 键显示应用菜单"
    >
      <div id="app-titlebar-left-slot" data-testid="app-titlebar-left-slot" className="app-no-drag flex h-full items-center" />
      {title ? (
        <span data-testid="app-titlebar-title" className={`ml-1 text-[12.5px] font-semibold tracking-wide ${isAcademic ? 'text-parchment/90' : 'text-[#2a1f1a]'}`}>{title}</span>
      ) : null}
      <div id="app-titlebar-right-slot" data-testid="app-titlebar-right-slot" className="app-no-drag ml-auto flex h-full items-center pr-2.5" />
    </header>
  )
}

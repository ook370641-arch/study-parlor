import { useState } from 'react'
import { useStore } from '@/store'
import { AcademicStageBackdrop } from '@/components/AcademicStageBackdrop'
import { SurfaceBackground } from '@/components/SurfaceBackground'

const SANS_FONT = '"Source Han Sans SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif'

function readStorageFlag(key: string): boolean {
  try { return typeof window !== 'undefined' && window.localStorage?.getItem(key) === '1' } catch { return false }
}

function readSidePanelOpen(): boolean {
  try { return typeof window === 'undefined' || window.localStorage?.getItem('studyparlor.echo.sidePanelOpen') !== '0' } catch { return true }
}

function readSidePanelWidth(): number {
  try {
    const raw = window.localStorage?.getItem('studyparlor.echo.sidePanelWidth')
    const n = raw === null ? NaN : Number(raw)
    return Number.isFinite(n) ? Math.min(880, Math.max(300, Math.round(n))) : 380
  } catch { return 380 }
}

/**
 * 夜航简报路由 chunk 加载骨架：与 Briefing 首帧几何一致
 * （64px 坞 + 256px/0 目录列 + min-h-12 工具行 + 内容卡片骨架）。
 * 只随 Suspense 存续，chunk 就绪立即替换，不引入任何延迟计时器。
 */
export function BriefingLoadSkeleton() {
  const theme = useStore(s => s.briefingTheme)
  const isAcademic = theme !== 'newspaper'
  const [dirCollapsed] = useState(() => readStorageFlag('briefing-dir-collapsed'))
  const barColor = isAcademic ? 'rgba(232,213,183,0.12)' : 'rgba(42,31,26,0.10)'
  const cardBg = isAcademic ? 'rgba(30,22,16,0.55)' : '#f5f2ed'
  const cardBorder = isAcademic ? '1px solid rgba(232,213,183,0.08)' : '1px solid #e5dfd5'

  return (
    <div
      data-testid="briefing-loading-shell"
      data-briefing-theme={theme}
      aria-busy="true"
      className={`relative z-[5] flex h-full w-full min-h-0 overflow-hidden pointer-events-none ${isAcademic ? 'text-parchment' : 'bg-white text-[#2a1f1a]'}`}
    >
      {isAcademic && <AcademicStageBackdrop surface="briefing" overlayTestId="briefing-loading-backdrop" />}
      <aside
        data-testid="briefing-loading-dock"
        style={{
          width: 64,
          ...(isAcademic
            ? { backgroundColor: 'rgba(19,14,10,0.42)', backdropFilter: 'blur(18px)', borderRight: '1px solid rgba(232,213,183,0.08)' }
            : { backgroundColor: '#e8e4de', borderRight: '1px solid #c9c3b8' }),
        }}
        className="relative z-20 h-full shrink-0 flex flex-col items-center pt-14 gap-5"
      >
        {[0, 1, 2, 3].map(i => (
          <div key={i} data-skeleton-block="1" className="rounded-lg" style={{ width: 28, height: 28, background: barColor }} />
        ))}
      </aside>
      <aside
        data-testid="briefing-loading-dir"
        style={{
          width: dirCollapsed ? 0 : 256,
          borderRight: dirCollapsed ? 'none' : (isAcademic ? '1px solid rgba(232,213,183,0.10)' : '1px solid #c9c3b8'),
          ...(isAcademic ? { backgroundColor: 'rgba(26,19,14,0.36)', backdropFilter: 'blur(16px)' } : { backgroundColor: '#efe9dd' }),
        }}
        className="relative z-10 h-full shrink-0 overflow-hidden"
      >
        <div className="h-full flex flex-col px-4 pt-4 gap-3" style={{ width: 256 }}>
          <div data-skeleton-block="1" className="rounded" style={{ height: 22, width: 96, background: barColor }} />
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} data-skeleton-block="1" className="rounded" style={{ height: 18, width: `${88 - (i % 3) * 12}%`, background: barColor }} />
          ))}
        </div>
      </aside>
      <div className="relative z-[5] flex-1 min-w-0 min-h-0 flex flex-col">
        <div
          data-testid="briefing-loading-toolbar"
          className={`flex min-h-12 shrink-0 items-center justify-end gap-2 border-b px-4 ${isAcademic ? 'border-parchment/10 bg-[#1a1310]/35' : 'border-[#c9c3b8]/60 bg-[#efe9dd]/60'}`}
        >
          {[64, 64, 28, 28].map((w, i) => (
            <div key={i} data-skeleton-block="1" className="rounded-full" style={{ width: w, height: 28, background: barColor }} />
          ))}
        </div>
        <div className="flex-1 min-h-0 min-w-0 overflow-hidden p-6 flex flex-col gap-5">
          <div data-skeleton-block="1" className="rounded" style={{ height: 26, width: 220, background: barColor }} />
          <div className="grid grid-cols-2 gap-4 max-w-[1100px] w-full">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} data-skeleton-block="1" className="rounded-xl p-4 flex flex-col gap-3" style={{ height: 112, background: cardBg, border: cardBorder }}>
                <div className="rounded" style={{ height: 18, width: '62%', background: barColor }} />
                <div className="rounded" style={{ height: 13, width: '88%', background: barColor }} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * Echo 路由 chunk 加载骨架：264px 左栏 + 48px 顶部工具行 + 流式区占位 + 48px 输入胶囊位。
 * 无假空白文案、无漂浮碎片，chunk 一到即被真实 Echo 替换。
 */
export function EchoLoadSkeleton() {
  const theme = useStore(s => s.briefingTheme)
  const isAcademic = theme !== 'newspaper'
  const [leftCollapsed] = useState(() => readStorageFlag('studyparlor.echo.leftSidebarCollapsed'))
  const [sideOpen] = useState(readSidePanelOpen)
  const [sideWidth] = useState(readSidePanelWidth)
  const barColor = isAcademic ? 'rgba(232,213,183,0.13)' : 'rgba(42,31,26,0.10)'

  return (
    <div
      data-testid="echo-loading-shell"
      data-briefing-theme={theme}
      aria-busy="true"
      className={`relative h-full w-full overflow-hidden pointer-events-none ${isAcademic ? '' : 'bg-[#f7f4ee]'}`}
    >
      {isAcademic && <AcademicStageBackdrop surface="briefing" overlayTestId="echo-loading-backdrop" />}
      <div className={`relative z-[5] flex h-full w-full ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`} style={{ fontFamily: SANS_FONT }}>
        {!leftCollapsed && (
          <aside
            data-testid="echo-loading-sidebar"
            style={{
              width: 264,
              ...(isAcademic
                ? { backgroundColor: 'rgba(18,13,10,0.48)', backdropFilter: 'blur(16px)', borderRight: '1px solid rgba(232,213,183,0.09)' }
                : { backgroundColor: '#f2ede4', borderRight: '1px solid rgba(42,31,26,0.10)' }),
            }}
            className="shrink-0 flex flex-col px-3 pt-2"
          >
            {[0, 1, 2].map(i => (
              <div key={i} data-skeleton-block="1" className="h-9 flex items-center px-2.5 mb-0.5">
                <div className="rounded" style={{ width: i === 2 ? 72 : 110, height: 15, background: barColor }} />
              </div>
            ))}
            <div data-skeleton-block="1" className="h-9 flex items-center px-2.5 mt-5">
              <div className="rounded" style={{ width: 88, height: 12, background: barColor }} />
            </div>
            <div className="mt-auto h-11" />
          </aside>
        )}
        <div className="flex-1 min-w-0 min-h-0 flex bg-transparent">
          <div className="flex-1 min-w-0 min-h-0 flex flex-col relative bg-transparent">
            <header className="px-4 flex items-center justify-end absolute top-0 inset-x-0 z-30 bg-transparent" style={{ height: 48 }}>
              <div data-skeleton-block="1" className="rounded-full" style={{ width: 120, height: 28, background: barColor }} />
            </header>
            <div className="flex-1 min-h-0 overflow-hidden px-6 pb-4 pt-[140px] bg-transparent">
              <div className="max-w-[860px] mx-auto space-y-6 pt-2">
                {[0, 1, 2].map(i => (
                  <div key={i} data-skeleton-block="1" className={`flex ${i % 2 === 1 ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className="rounded-2xl"
                      style={{
                        width: `${i === 0 ? 46 : i === 1 ? 58 : 68}%`,
                        height: i === 1 ? 96 : 76,
                        background: isAcademic ? 'rgba(27,20,14,0.48)' : '#fffdf9',
                        border: isAcademic ? '1px solid rgba(245,226,199,0.08)' : '1px solid rgba(74,52,32,0.08)',
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>
            <div className="px-5 pt-1.5 pb-4 relative shrink-0">
              <div
                data-testid="echo-loading-composer"
                className={`max-w-[860px] mx-auto flex items-center gap-2 px-[10px] py-[9px] min-h-[48px] rounded-[24px] border border-solid ${isAcademic ? 'border-[rgba(245,226,199,0.11)]' : 'border-[rgba(74,52,32,0.12)]'}`}
                style={{ backgroundColor: isAcademic ? 'rgba(34,27,21,0.96)' : '#fffdf9' }}
              >
                <div className="w-7 h-7 rounded-full shrink-0" style={{ background: barColor }} />
                <div className="flex-1 h-5 rounded" style={{ background: barColor, opacity: 0.65 }} />
              </div>
            </div>
          </div>
          {sideOpen && (
            <div className="pl-2 pr-2 pb-2 shrink-0 flex min-h-0" style={{ width: sideWidth + 16 }}>
              <div
                data-skeleton-block="1"
                className={`flex-1 rounded-xl border ${isAcademic ? 'bg-[rgba(20,14,11,0.88)] border-parchment/10' : 'bg-[#fbf8f2] border-black/10'}`}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** Cover 首屏过渡骨架：画作底/暗角 + 左下标题与按钮位，绝不裸露 body 棕色。 */
export function CoverLoadSkeleton() {
  const theme = useStore(s => s.briefingTheme)
  return (
    <div
      data-testid="cover-loading-shell"
      data-briefing-theme={theme}
      aria-busy="true"
      className="relative h-full w-full overflow-hidden bg-[#1a1410] text-parchment"
    >
      <SurfaceBackground surface="cover" />
      <div className="pointer-events-none absolute inset-0 shadow-[inset_0_0_120px_rgba(0,0,0,0.55)]" />
      <div className="absolute top-4 right-4 h-8 w-8 rounded-full bg-parchment/10" data-skeleton-block="1" />
      <div className="absolute bottom-12 left-12 flex flex-col items-start gap-4">
        <div className="h-7 w-44 rounded bg-parchment/15" data-skeleton-block="1" />
        <div className="h-10 w-28 rounded bg-ember/35" data-skeleton-block="1" />
      </div>
    </div>
  )
}

export function StudyLoadSkeleton() {
  return (
    <div data-testid="study-loading-shell" aria-busy="true" className="relative h-full w-full overflow-hidden bg-[#1a1410] text-parchment">
      <SurfaceBackground surface="study" />
      <div className="relative z-[2] mx-auto mt-24 max-w-3xl rounded-xl border border-parchment/10 bg-[#1a1410]/60 p-8 space-y-4">
        <div className="h-7 w-48 rounded bg-parchment/15" data-skeleton-block="1" />
        <div className="h-4 w-3/4 rounded bg-parchment/10" data-skeleton-block="1" />
        <div className="h-4 w-2/3 rounded bg-parchment/10" data-skeleton-block="1" />
      </div>
    </div>
  )
}

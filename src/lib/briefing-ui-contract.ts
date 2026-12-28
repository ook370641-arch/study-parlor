/** 夜航简报防回退 UI 契约：窄屏阈值、列表临时收起推导与对比度安全色单一事实源。 */

/** 右栏打开时低于此宽度自动临时收起列表栏（不含 1600 本身） */
export const BRIEFING_NARROW_VIEWPORT_LIMIT = 1600

export function isNarrowBriefingViewport(width: number): boolean {
  return width > 0 && width < BRIEFING_NARROW_VIEWPORT_LIMIT
}

/**
 * 列表栏有效收起状态 = 手动偏好 || 右栏触发的临时收起。
 * 注意：临时收起只进会话内 state，绝不写 localStorage，避免覆盖用户手动偏好或「弹不回去」。
 */
export function resolveEffectiveListCollapsed(manualCollapsed: boolean, autoCollapsedByRail: boolean): boolean {
  return manualCollapsed || autoCollapsedByRail
}

/** 经 WCAG 对比度验证的颜色 token（对应背景见 tests/briefing-p1p2-contract.test.tsx） */
export const BRIEFING_CONTRAST_TOKENS = {
  mutedAcademic: '#c9b69c',
  mutedNewspaper: '#5c5046',
  placeholderAcademic: '#cbb69c',
  placeholderNewspaper: '#5c4f44',
  assistantSurfaceNewspaper: '#faf8f5',
  inkNewspaper: '#1f1a17',
  accentNewspaper: '#8a3a22',
  /** 学术版暖陶橙软底选中胶囊（bg-ember/20）前景字 */
  activeCapsuleTextAcademic: '#f2a487',
  /** 学术版下拉/排序深暖墨底 */
  controlSurfaceAcademic: '#2b2018',
  /** 学术版主操作标准色（bg-ember 实心 + text-ink 深字，与「新学习」一致） */
  primarySurfaceAcademic: '#d97757',
  primaryTextAcademic: '#2a1f1a',
} as const

function channelLuminance(value: number): number {
  const v = value / 255
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

/** 计算两个 #rrggbb 颜色的 WCAG 相对对比度，用于防回退测试。 */
export function wcagContrastRatio(fg: string, bg: string): number {
  const hex = (s: string) => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16))
  const lum = (hexStr: string) => {
    const [r, g, b] = hex(hexStr)
    return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b)
  }
  const l1 = lum(fg)
  const l2 = lum(bg)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

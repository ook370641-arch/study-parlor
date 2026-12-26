import type { BriefingFontSize } from '@shared/index'

export const STUDY_FONT_SIZES = [
  'sm',
  'base',
  'lg',
  'xl',
  '2xl',
  '3xl',
] as const satisfies readonly BriefingFontSize[]

export type StudyFontSize = typeof STUDY_FONT_SIZES[number]

export const STUDY_FONT_STYLES: Record<StudyFontSize, string> = {
  sm: '14px',
  base: '16px',
  lg: '18px',
  xl: '20px',
  '2xl': '22px',
  '3xl': '24px',
}

export const STUDY_QUOTE_SIZES: Record<StudyFontSize, string> = {
  sm: '18px',
  base: '20px',
  lg: '22px',
  xl: '24px',
  '2xl': '26px',
  '3xl': '28px',
}

export function nextStudyFontSize(current: StudyFontSize): StudyFontSize {
  const idx = STUDY_FONT_SIZES.indexOf(current)
  return STUDY_FONT_SIZES[Math.min(idx + 1, STUDY_FONT_SIZES.length - 1)]
}

export function prevStudyFontSize(current: StudyFontSize): StudyFontSize {
  const idx = STUDY_FONT_SIZES.indexOf(current)
  return STUDY_FONT_SIZES[Math.max(idx - 1, 0)]
}

export function normalizeStudyFontSize(value: string | undefined): StudyFontSize {
  if (value && STUDY_FONT_SIZES.includes(value as StudyFontSize)) {
    return value as StudyFontSize
  }
  return 'lg'
}

// 界面字号（10 档）向学习字号（6 档）单调映射：锚点为 sm/base/lg/2xl/4xl/6xl，其余取最近 ≤ 锚点。
const UI_TO_STUDY_ANCHORS: ReadonlyArray<{ ui: BriefingFontSize; study: StudyFontSize }> = [
  { ui: 'sm', study: 'sm' },
  { ui: 'base', study: 'base' },
  { ui: 'lg', study: 'lg' },
  { ui: '2xl', study: 'xl' },
  { ui: '4xl', study: '2xl' },
  { ui: '6xl', study: '3xl' },
]

export function studyFontSizeForUi(uiSize: BriefingFontSize): StudyFontSize {
  const order: readonly BriefingFontSize[] = ['sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl']
  const idx = Math.max(0, order.indexOf(uiSize))
  let mapped: StudyFontSize = 'sm'
  for (const anchor of UI_TO_STUDY_ANCHORS) {
    if (order.indexOf(anchor.ui) <= idx) mapped = anchor.study
  }
  return mapped
}

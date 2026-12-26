import type { CSSProperties } from 'react'

export const ECHO_ACADEMIC_CARD_STYLE: CSSProperties = {
  backgroundColor: 'rgba(27,20,14,0.82)',
  backdropFilter: 'blur(14px)',
  WebkitBackdropFilter: 'blur(14px)',
  borderColor: 'rgba(245,226,199,0.10)',
  color: '#f3e7d3',
}

export function getEchoSurface(isDark: boolean) {
  return {
    isDark,
    cardStyle: isDark ? ECHO_ACADEMIC_CARD_STYLE : undefined,
    cardClass: isDark ? 'border border-solid' : 'bg-[#faf8f4] border border-solid border-black/5',
    innerClass: isDark ? 'bg-white/[0.06] border border-solid border-white/10 text-[#d8c9b2]' : 'bg-[#f0ece4] text-[#5f5952]',
    inputClass: isDark
      ? 'bg-[#17110d] text-[#f3e7d3] border border-solid border-white/15 placeholder:text-parchment/60'
      : 'bg-white text-[#262421] border border-solid border-black/10',
    text: isDark ? 'text-[#f3e7d3]' : 'text-[#262421]',
    sub: isDark ? 'text-[#d8c9b2]' : 'text-[#5f5952]',
    muted: isDark ? 'text-[#d8c9b2]' : 'text-[#6f6a62]',
    accent: isDark ? 'text-[#f2a487]' : 'text-[#9c3f1e]',
    secondaryBtn: isDark ? 'bg-white/10 text-[#f3e7d3] hover:bg-white/15' : 'bg-[#efece6] text-[#262421]',
    primaryBtn: isDark ? 'bg-[#f3e7d3] text-[#262421]' : 'bg-[#262421] text-white',
    divider: isDark ? 'border-white/10' : 'border-black/5',
  }
}

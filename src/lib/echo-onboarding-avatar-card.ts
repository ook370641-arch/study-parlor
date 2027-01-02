import type { EchoOnboardingSnapshot } from '@shared/echo'

export const ONBOARDING_BUILTIN_AVATAR_IDS = ['yier', 'bubu', 'mochi', 'tuanzi', 'dodo', 'dengdeng', 'jolly', 'nailong'] as const
export const DEFAULT_ONBOARDING_AVATAR_ID = 'dengdeng'

const BUILTIN_SET = new Set<string>(ONBOARDING_BUILTIN_AVATAR_IDS)

export function resolveBuiltinAvatarId(id?: string | null): string {
  return id && BUILTIN_SET.has(id) ? id : DEFAULT_ONBOARDING_AVATAR_ID
}

export type OnboardingAvatarCardMode = 'hidden' | 'active' | 'confirmed'

/** 纯状态派生：名字两项已确认且头像未确认时展示可交互卡；头像确认后收口；开灯完成后不再显示。 */
export function resolveOnboardingAvatarCardMode(snap?: EchoOnboardingSnapshot | null): OnboardingAvatarCardMode {
  if (!snap || snap.state.status === 'completed') return 'hidden'
  if (snap.state.avatarConfirmed) return 'confirmed'
  if (snap.state.userConfirmed && snap.state.assistantConfirmed) return 'active'
  return 'hidden'
}

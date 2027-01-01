import { ECHO_DOLL_ANIMATIONS, ECHO_DOLL_ANCHORS, type EchoDollId } from '@/lib/echo-doll-assets'
import type { EchoDollState } from '@/lib/echo-doll-state'
import { echoAvatarDisplayUrl } from '@/lib/echo-avatar-url'

export { echoAvatarDisplayUrl } from '@/lib/echo-avatar-url'

export type { EchoDollState } from '@/lib/echo-doll-state'

export interface EchoAvatarOption {
  id: string
  defaultName: string
  label: string
}

export const ECHO_AVATARS: EchoAvatarOption[] = [
  { id: 'yier', defaultName: '一二', label: '一二熊猫玩偶' },
  { id: 'bubu', defaultName: '布布', label: '布布小熊玩偶' },
  { id: 'mochi', defaultName: '麻薯', label: '麻薯小兔玩偶' },
  { id: 'tuanzi', defaultName: '团子', label: '团子小海豹玩偶' },
  { id: 'dodo', defaultName: '嘟嘟', label: '嘟嘟小鸭玩偶' },
  { id: 'dengdeng', defaultName: '灯灯', label: '灯灯烛火精灵玩偶' },
  { id: 'jolly', defaultName: '奶油团', label: '奶油毛团小精灵' },
  { id: 'nailong', defaultName: '奶黄', label: '奶黄小龙玩偶' },
]

export function getEchoAvatar(id?: string | null): EchoAvatarOption {
  return ECHO_AVATARS.find(a => a.id === id) ?? ECHO_AVATARS[0]
}

function prefersReducedMotion(): boolean {
  try {
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)
  } catch {
    return false
  }
}

export function EchoAvatar({
  id,
  size = 56,
  state = 'idle',
  animated = true,
  avatarPath,
}: {
  id?: string | null
  size?: number
  state?: EchoDollState
  animated?: boolean
  avatarPath?: string | null
}) {
  const avatar = getEchoAvatar(id)
  const dollId = (avatar.id in ECHO_DOLL_ANIMATIONS ? avatar.id : 'yier') as EchoDollId
  const useAnimated = animated !== false && !prefersReducedMotion()
  const src = useAnimated ? ECHO_DOLL_ANIMATIONS[dollId][state] : ECHO_DOLL_ANCHORS[dollId]
  const customSrc = echoAvatarDisplayUrl(avatarPath)

  if (customSrc) {
    return (
      <img
        src={customSrc}
        width={size}
        height={size}
        draggable={false}
        alt=""
        aria-hidden="true"
        data-testid="echo-avatar"
        data-custom-avatar="1"
        className="shrink-0 rounded-full"
        style={{ width: size, height: size, objectFit: 'cover' }}
      />
    )
  }

  return (
    <img
      src={src}
      width={size}
      height={size}
      draggable={false}
      alt=""
      aria-hidden="true"
      data-testid="echo-avatar"
      data-avatar-id={dollId}
      data-doll-state={state}
      className="shrink-0"
      style={{ width: size, height: size, objectFit: 'contain' }}
    />
  )
}

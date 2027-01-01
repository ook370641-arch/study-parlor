export const ECHO_AVATAR_SCHEME = 'sp-echo-avatar'

/** 将后端保存的 .../agents/<agentId>/avatar.webp 绝对路径转换为安全受控的展示协议 URL。 */
export function echoAvatarDisplayUrl(avatarPath?: string | null): string | undefined {
  if (!avatarPath || typeof avatarPath !== 'string' || avatarPath.includes('..')) return undefined
  const normalized = avatarPath.replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = normalized.split('/')
  const file = parts.at(-1)
  const agentId = parts.at(-2)
  const parentDir = parts.at(-3)
  if (file !== 'avatar.webp' || parentDir !== 'agents' || !agentId || !/^[a-zA-Z0-9_-]+$/.test(agentId)) return undefined
  return `${ECHO_AVATAR_SCHEME}://local/${agentId}/avatar.webp`
}

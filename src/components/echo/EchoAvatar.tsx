export interface EchoAvatarOption {
  id: string
  defaultName: string
  label: string
}

export const ECHO_AVATARS: EchoAvatarOption[] = [
  { id: 'yier', defaultName: '一二', label: '一二熊猫' },
  { id: 'bubu', defaultName: '布布', label: '布布小熊' },
  { id: 'mochi', defaultName: '麻薯', label: '麻薯垂耳兔' },
  { id: 'tuanzi', defaultName: '团子', label: '团子小海豹' },
  { id: 'dodo', defaultName: '嘟嘟', label: '嘟嘟鸭' },
  { id: 'dengdeng', defaultName: '灯灯', label: '灯灯烛火精灵' },
]

export function getEchoAvatar(id?: string | null): EchoAvatarOption {
  return ECHO_AVATARS.find(a => a.id === id) ?? ECHO_AVATARS[0]
}

export function EchoAvatar({ id, size = 56 }: { id?: string | null; size?: number }) {
  const avatar = getEchoAvatar(id)
  // 渐变仅由角色 id 决定，固定 id 可保证多实例并存时引用互不串色
  const bgId = `echo-av-bg-${avatar.id}`
  const bodyId = `echo-av-body-${avatar.id}`

  const backgrounds: Record<string, [string, string]> = {
    yier: ['#fff5e8', '#f6dcc3'],
    bubu: ['#fbeedd', '#eecfa8'],
    mochi: ['#f3ecff', '#dccaf7'],
    tuanzi: ['#e5f5fb', '#bde4f5'],
    dodo: ['#fff8dc', '#f9e399'],
    dengdeng: ['#ffe9d9', '#f6bd91'],
  }
  const [bgFrom, bgTo] = backgrounds[avatar.id] ?? backgrounds.yier

  return (
    <svg width={size} height={size} viewBox="0 0 80 80" fill="none" aria-hidden="true" className="shrink-0">
      <defs>
        <radialGradient id={bgId} cx="35%" cy="28%" r="75%">
          <stop offset="0%" stopColor={bgFrom} />
          <stop offset="100%" stopColor={bgTo} />
        </radialGradient>
        <linearGradient id={bodyId} x1="40" y1="18" x2="40" y2="68" gradientUnits="userSpaceOnUse">
          {avatar.id === 'bubu' ? (
            <>
              <stop offset="0%" stopColor="#c98b5e" />
              <stop offset="100%" stopColor="#a86a42" />
            </>
          ) : avatar.id === 'mochi' ? (
            <>
              <stop offset="0%" stopColor="#fffdf9" />
              <stop offset="100%" stopColor="#f2e8da" />
            </>
          ) : avatar.id === 'dodo' ? (
            <>
              <stop offset="0%" stopColor="#ffe978" />
              <stop offset="100%" stopColor="#f7c948" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="100%" stopColor="#f3eee6" />
            </>
          )}
        </linearGradient>
      </defs>
      <circle cx="40" cy="40" r="40" fill={`url(#${bgId})`} />
      <circle cx="40" cy="68" r="22" fill="rgba(120,80,50,0.06)" />

      {avatar.id === 'yier' && (
        <g>
          <circle cx="22" cy="24" r="9.5" fill="#2f2b2a" />
          <circle cx="58" cy="24" r="9.5" fill="#2f2b2a" />
          <circle cx="22" cy="24" r="4.5" fill="#4a4442" />
          <circle cx="58" cy="24" r="4.5" fill="#4a4442" />
          <path d="M15 44c0-14 11-23 25-23s25 9 25 23-10 22-25 22-25-8-25-22Z" fill={`url(#${bodyId})`} />
          <ellipse cx="29" cy="42" rx="7" ry="8.5" transform="rotate(-18 29 42)" fill="#322d2c" />
          <ellipse cx="51" cy="42" rx="7" ry="8.5" transform="rotate(18 51 42)" fill="#322d2c" />
          <circle cx="30" cy="41" r="3.4" fill="#fff" />
          <circle cx="50" cy="41" r="3.4" fill="#fff" />
          <circle cx="31" cy="40" r="1.3" fill="#2f2b2a" />
          <circle cx="49" cy="40" r="1.3" fill="#2f2b2a" />
          <ellipse cx="23" cy="51" rx="4.5" ry="2.8" fill="#f7a8a8" opacity="0.75" />
          <ellipse cx="57" cy="51" rx="4.5" ry="2.8" fill="#f7a8a8" opacity="0.75" />
          <ellipse cx="40" cy="49" rx="3.2" ry="2.3" fill="#3a3332" />
          <path d="M36.5 53c1.2 2 2.5 2.4 3.5 2.4s2.3-.4 3.5-2.4" stroke="#3a3332" strokeWidth="1.8" strokeLinecap="round" />
          {/* 一二的小围巾 */}
          <path d="M22 62c5 3 31 3 36 0l-3 5c-8 2-22 2-30 0l-3-5Z" fill="#d97757" />
        </g>
      )}

      {avatar.id === 'bubu' && (
        <g>
          <circle cx="20" cy="23" r="10" fill="#a86a42" />
          <circle cx="60" cy="23" r="10" fill="#a86a42" />
          <circle cx="20" cy="23" r="5.5" fill="#e7b98c" />
          <circle cx="60" cy="23" r="5.5" fill="#e7b98c" />
          <path d="M14 44c0-14 11-23 26-23s26 9 26 23-11 23-26 23-26-9-26-23Z" fill={`url(#${bodyId})`} />
          <circle cx="30" cy="41" r="3.2" fill="#2c1d14" />
          <circle cx="50" cy="41" r="3.2" fill="#2c1d14" />
          <circle cx="31" cy="40" r="1.1" fill="#fff" />
          <circle cx="51" cy="40" r="1.1" fill="#fff" />
          <ellipse cx="24" cy="48" rx="4.5" ry="2.6" fill="#e87a7a" opacity="0.55" />
          <ellipse cx="56" cy="48" rx="4.5" ry="2.6" fill="#e87a7a" opacity="0.55" />
          <ellipse cx="40" cy="50" rx="10" ry="7.5" fill="#f4d7b4" />
          <ellipse cx="40" cy="47.5" rx="3.5" ry="2.4" fill="#3a2519" />
          <path d="M40 50v2m0 0c-1.5 2-3.5 2.2-4.5 1.5m4.5-1.5c1.5 2 3.5 2.2 4.5 1.5" stroke="#3a2519" strokeWidth="1.6" strokeLinecap="round" />
          {/* 小领结 */}
          <path d="M40 65l-7-4v8l7-4 7 4v-8l-7 4Z" fill="#c94b64" />
        </g>
      )}

      {avatar.id === 'mochi' && (
        <g>
          {/* 长垂耳，高于头顶且外扩，轮廓清晰 */}
          <path d="M28 28C18 10 6 12 7 26c.8 9 7 17 15 18 5 .6 8-10 6-16Z" fill="#e5d7c3" />
          <path d="M52 28c10-18 22-16 21-2-.8 9-7 17-15 18-5 .6-8-10-6-16Z" fill="#e5d7c3" />
          <path d="M25 27C18 15 11 16 11.5 25c.4 6.5 4.5 12 9.5 12.5 3 .3 5.5-6.5 4-10.5Z" fill="#f3aebe" />
          <path d="M55 27c7-12 14-11 13.5-2-.4 6.5-4.5 12-9.5 12.5-3 .3-5.5-6.5-4-10.5Z" fill="#f3aebe" />
          <path d="M16 45c0-12 10-20 24-20s24 8 24 20-10 21-24 21-24-9-24-21Z" fill={`url(#${bodyId})`} />
          <ellipse cx="40" cy="26" rx="13" ry="5" fill="#ffffff" opacity="0.7" />
          <circle cx="30" cy="43" r="3" fill="#3b2f2a" />
          <circle cx="50" cy="43" r="3" fill="#3b2f2a" />
          <circle cx="31" cy="42" r="1" fill="#fff" />
          <circle cx="51" cy="42" r="1" fill="#fff" />
          <ellipse cx="25" cy="49" rx="4.5" ry="2.8" fill="#f5a3b2" opacity="0.8" />
          <ellipse cx="55" cy="49" rx="4.5" ry="2.8" fill="#f5a3b2" opacity="0.8" />
          <path d="M37.5 48h5l-2.5 2.8-2.5-2.8Z" fill="#eb8fa0" />
          <path d="M37 52.5c1 1.4 2 1.8 3 1.8s2-.4 3-1.8" stroke="#5a463f" strokeWidth="1.5" strokeLinecap="round" />
        </g>
      )}

      {avatar.id === 'tuanzi' && (
        <g>
          {/* 两侧小鳍 */}
          <path d="M17 48c-8 0-11 8-5 12 4 2.5 9-1 10-5Z" fill="#d7d2c8" />
          <path d="M63 48c8 0 11 8 5 12-4 2.5-9-1-10-5Z" fill="#d7d2c8" />
          <path d="M11 45c0-13 11-22 29-22s29 9 29 22c0 12-11 21-29 21S11 57 11 45Z" fill={`url(#${bodyId})`} />
          <ellipse cx="40" cy="27" rx="15" ry="5" fill="#ffffff" opacity="0.85" />
          <circle cx="29" cy="41" r="3.7" fill="#2e3038" />
          <circle cx="51" cy="41" r="3.7" fill="#2e3038" />
          <circle cx="31.2" cy="40.8" r="1.3" fill="#fff" />
          <circle cx="52.2" cy="40.8" r="1.3" fill="#fff" />
          <ellipse cx="22" cy="47" rx="4.8" ry="2.8" fill="#f7a8b8" opacity="0.85" />
          <ellipse cx="58" cy="47" rx="4.8" ry="2.8" fill="#f7a8b8" opacity="0.85" />
          <ellipse cx="40" cy="46.5" rx="3.6" ry="2.6" fill="#3b3d47" />
          {/* 海豹胡须 */}
          <path d="M31 48.5l-8-1.5m8.5 4.5l-7.5 1.5M49 48.5l8-1.5m-8.5 4.5l7.5 1.5" stroke="#8d877e" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M37 52c1 1.5 2 2 3 2s2-.5 3-2" stroke="#4b4d57" strokeWidth="1.6" strokeLinecap="round" />
          {/* 头顶小水滴 */}
          <path d="M40 10c3 4.2 4.8 6.2 4.8 8.4a4.8 4.8 0 1 1-9.6 0c0-2.2 1.8-4.2 4.8-8.4Z" fill="#5bb8e8" />
        </g>
      )}

      {avatar.id === 'dodo' && (
        <g>
          <path d="M37 22c-1-5 2-8 5-8-1 3 0 5 3 6-2 2-5 3-8 2Z" fill="#f5bf3d" />
          <path d="M15 45c0-13 10-22 25-22s25 9 25 22-10 21-25 21-25-8-25-21Z" fill={`url(#${bodyId})`} />
          <circle cx="30" cy="41" r="3.6" fill="#2f2618" />
          <circle cx="50" cy="41" r="3.6" fill="#2f2618" />
          <circle cx="31.2" cy="39.8" r="1.3" fill="#fff" />
          <circle cx="51.2" cy="39.8" r="1.3" fill="#fff" />
          <ellipse cx="23" cy="48" rx="4.8" ry="2.8" fill="#f28b82" opacity="0.75" />
          <ellipse cx="57" cy="48" rx="4.8" ry="2.8" fill="#f28b82" opacity="0.75" />
          <path d="M32 47c2-2 14-2 16 0 1.5 2.5-1 7-8 7s-9.5-4.5-8-7Z" fill="#f28c28" />
          <path d="M33 50.5h14" stroke="#d96b12" strokeWidth="1.4" strokeLinecap="round" />
        </g>
      )}

      {avatar.id === 'dengdeng' && (
        <g>
          <circle cx="40" cy="18" r="14" fill="#ffd166" opacity="0.22" />
          {/* 头顶小火苗 */}
          <path d="M40 7c3.5 5 7 7.8 7 12a7 7 0 1 1-14 0c0-2.5 1.2-4.6 2.8-6.8.6 2 1.8 3 3 3.4-.6-3 .2-5.8 1.2-8.6Z" fill="#e8894a" />
          <path d="M40 13c2 2.8 3.8 4.4 3.8 6.8a3.8 3.8 0 1 1-7.6 0c0-1.8 1.4-3.6 3.8-6.8Z" fill="#ffd166" />
          {/* 圆润蜡身 */}
          <path d="M21 31c0-4.5 8.5-7 19-7s19 2.5 19 7v23c0 11-8 16-19 16s-19-5-19-16V31Z" fill="#fff7ea" />
          {/* 融化蜡滴（闭合圆头形状） */}
          <path d="M21 31c3 3 7 3 11 2v4.5a3.2 3.2 0 0 1-6.4 0V35c-1.8-.3-3.2-.8-4.6-1.6V31Zm38 0v2.4c-1.4.8-2.8 1.3-4.6 1.6v6.5a3.2 3.2 0 0 1-6.4 0V32c3.6 0 7.4-.3 11-1Z" fill="#f5e4c7" />
          <ellipse cx="40" cy="29.5" rx="16" ry="3.5" fill="#fbf1df" />
          <circle cx="32" cy="46" r="3" fill="#3d2c22" />
          <circle cx="48" cy="46" r="3" fill="#3d2c22" />
          <circle cx="33" cy="45" r="1" fill="#fff" />
          <circle cx="49" cy="45" r="1" fill="#fff" />
          <ellipse cx="27" cy="52" rx="4" ry="2.4" fill="#f59d85" opacity="0.8" />
          <ellipse cx="53" cy="52" rx="4" ry="2.4" fill="#f59d85" opacity="0.8" />
          <path d="M37.5 52.5c1 1.5 1.8 2 2.5 2s1.5-.5 2.5-2" stroke="#4a3528" strokeWidth="1.7" strokeLinecap="round" />
        </g>
      )}
    </svg>
  )
}

import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import { EchoAvatar, ECHO_AVATARS, getEchoAvatar } from '@/components/echo/EchoAvatar'

describe('EchoAvatar 3D 毛绒玩偶衣柜', () => {
  beforeEach(() => {
    window.matchMedia = (query: string) => ({
      matches: false, media: query, onchange: null,
      addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
    }) as MediaQueryList
  })
  afterEach(() => cleanup())

  it('8 个玩偶齐全，前 6 个 id 与 defaultName 顺序不变，末尾追加 jolly / nailong', () => {
    expect(ECHO_AVATARS).toHaveLength(8)
    expect(ECHO_AVATARS.map(a => a.id)).toEqual(['yier', 'bubu', 'mochi', 'tuanzi', 'dodo', 'dengdeng', 'jolly', 'nailong'])
    expect(ECHO_AVATARS.map(a => a.defaultName)).toEqual(['一二', '布布', '麻薯', '团子', '嘟嘟', '灯灯', '奶油团', '奶黄'])
    expect(ECHO_AVATARS[0].id).toBe('yier')
    expect(getEchoAvatar(undefined).id).toBe('yier')
    expect(getEchoAvatar('unknown').id).toBe('yier')
  })

  it('默认渲染对应状态的动画 WebP <img>，带 data 属性与 shrink-0', () => {
    const { container } = render(<EchoAvatar id="yier" state="working" size={48} />)
    const img = container.querySelector('img')!
    expect(img).not.toBeNull()
    expect(img.getAttribute('data-testid')).toBe('echo-avatar')
    expect(img.getAttribute('data-avatar-id')).toBe('yier')
    expect(img.getAttribute('data-doll-state')).toBe('working')
    expect(img.src).toContain('yier_working.webp')
    expect(img.className).toContain('shrink-0')
    expect(img.style.width).toBe('48px')
    expect(img.style.height).toBe('48px')
    expect(img.style.objectFit).toBe('contain')
    expect((img as HTMLImageElement).draggable).toBe(false)
  })

  it('animated={false} 与未知 id 回退：静态 anchor 与 yier 资产', () => {
    const { container } = render(<>
      <EchoAvatar id="nailong" state="thinking" size={32} animated={false} />
      <EchoAvatar id="does-not-exist" state="warming" size={32} />
    </>)
    const imgs = container.querySelectorAll('img')
    expect(imgs[0].src).toContain('nailong_anchor.webp')
    expect(imgs[1].src).toContain('yier_warming.webp')
  })

  it('系统减少动态偏好 prefers-reduced-motion: reduce 时强制静态 anchor', () => {
    window.matchMedia = (query: string) => ({
      matches: query.includes('prefers-reduced-motion'), media: query, onchange: null,
      addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
    }) as MediaQueryList
    const { container } = render(<EchoAvatar id="jolly" state="celebrating" />)
    const img = container.querySelector('img')!
    expect(img.src).toContain('jolly_anchor.webp')
    expect(img.src).not.toContain('jolly_celebrating.webp')
  })

  it('8 个玩偶每个状态的资产均存在（56 张映射完整）', async () => {
    const { ECHO_DOLL_ANIMATIONS, ECHO_DOLL_ANCHORS } = await import('@/lib/echo-doll-assets')
    for (const id of ECHO_AVATARS.map(a => a.id)) {
      expect(ECHO_DOLL_ANCHORS[id]).toBeTruthy()
      for (const s of ['idle', 'warming', 'working', 'thinking', 'resting', 'celebrating'] as const) {
        expect(ECHO_DOLL_ANIMATIONS[id]?.[s]).toBeTruthy()
      }
    }
  })
})

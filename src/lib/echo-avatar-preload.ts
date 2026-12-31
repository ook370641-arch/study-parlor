import yierAnchor from '@/assets/echo-dolls/yier_anchor.webp'
import bubuAnchor from '@/assets/echo-dolls/bubu_anchor.webp'
import mochiAnchor from '@/assets/echo-dolls/mochi_anchor.webp'
import tuanziAnchor from '@/assets/echo-dolls/tuanzi_anchor.webp'
import dodoAnchor from '@/assets/echo-dolls/dodo_anchor.webp'
import dengdengAnchor from '@/assets/echo-dolls/dengdeng_anchor.webp'
import jollyAnchor from '@/assets/echo-dolls/jolly_anchor.webp'
import nailongAnchor from '@/assets/echo-dolls/nailong_anchor.webp'

/** 8 款玩偶静态定妆图（每张 ~9–20KB），提前进浏览器缓存避免成员簇先出橙圈后出头。 */
export const ECHO_ANCHOR_IMAGE_URLS: string[] = [
  dengdengAnchor, yierAnchor, bubuAnchor, mochiAnchor,
  tuanziAnchor, dodoAnchor, jollyAnchor, nailongAnchor,
]

export async function preloadEchoAnchorAvatars(): Promise<void> {
  if (typeof Image === 'undefined') return
  const jobs: Promise<unknown>[] = []
  for (const url of ECHO_ANCHOR_IMAGE_URLS) {
    try {
      const img = new Image()
      img.decoding = 'async'
      img.src = url
      if (typeof img.decode === 'function') jobs.push(img.decode().catch(() => undefined))
    } catch { /* 预加载失败不阻塞主流程 */ }
  }
  await Promise.all(jobs)
}

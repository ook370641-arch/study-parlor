import type { EchoDollState } from './echo-doll-state'

import yier_idle from '@/assets/echo-dolls/yier_idle.webp'
import yier_warming from '@/assets/echo-dolls/yier_warming.webp'
import yier_working from '@/assets/echo-dolls/yier_working.webp'
import yier_thinking from '@/assets/echo-dolls/yier_thinking.webp'
import yier_resting from '@/assets/echo-dolls/yier_resting.webp'
import yier_celebrating from '@/assets/echo-dolls/yier_celebrating.webp'
import yier_anchor from '@/assets/echo-dolls/yier_anchor.webp'

import bubu_idle from '@/assets/echo-dolls/bubu_idle.webp'
import bubu_warming from '@/assets/echo-dolls/bubu_warming.webp'
import bubu_working from '@/assets/echo-dolls/bubu_working.webp'
import bubu_thinking from '@/assets/echo-dolls/bubu_thinking.webp'
import bubu_resting from '@/assets/echo-dolls/bubu_resting.webp'
import bubu_celebrating from '@/assets/echo-dolls/bubu_celebrating.webp'
import bubu_anchor from '@/assets/echo-dolls/bubu_anchor.webp'

import mochi_idle from '@/assets/echo-dolls/mochi_idle.webp'
import mochi_warming from '@/assets/echo-dolls/mochi_warming.webp'
import mochi_working from '@/assets/echo-dolls/mochi_working.webp'
import mochi_thinking from '@/assets/echo-dolls/mochi_thinking.webp'
import mochi_resting from '@/assets/echo-dolls/mochi_resting.webp'
import mochi_celebrating from '@/assets/echo-dolls/mochi_celebrating.webp'
import mochi_anchor from '@/assets/echo-dolls/mochi_anchor.webp'

import tuanzi_idle from '@/assets/echo-dolls/tuanzi_idle.webp'
import tuanzi_warming from '@/assets/echo-dolls/tuanzi_warming.webp'
import tuanzi_working from '@/assets/echo-dolls/tuanzi_working.webp'
import tuanzi_thinking from '@/assets/echo-dolls/tuanzi_thinking.webp'
import tuanzi_resting from '@/assets/echo-dolls/tuanzi_resting.webp'
import tuanzi_celebrating from '@/assets/echo-dolls/tuanzi_celebrating.webp'
import tuanzi_anchor from '@/assets/echo-dolls/tuanzi_anchor.webp'

import dodo_idle from '@/assets/echo-dolls/dodo_idle.webp'
import dodo_warming from '@/assets/echo-dolls/dodo_warming.webp'
import dodo_working from '@/assets/echo-dolls/dodo_working.webp'
import dodo_thinking from '@/assets/echo-dolls/dodo_thinking.webp'
import dodo_resting from '@/assets/echo-dolls/dodo_resting.webp'
import dodo_celebrating from '@/assets/echo-dolls/dodo_celebrating.webp'
import dodo_anchor from '@/assets/echo-dolls/dodo_anchor.webp'

import dengdeng_idle from '@/assets/echo-dolls/dengdeng_idle.webp'
import dengdeng_warming from '@/assets/echo-dolls/dengdeng_warming.webp'
import dengdeng_working from '@/assets/echo-dolls/dengdeng_working.webp'
import dengdeng_thinking from '@/assets/echo-dolls/dengdeng_thinking.webp'
import dengdeng_resting from '@/assets/echo-dolls/dengdeng_resting.webp'
import dengdeng_celebrating from '@/assets/echo-dolls/dengdeng_celebrating.webp'
import dengdeng_anchor from '@/assets/echo-dolls/dengdeng_anchor.webp'

import jolly_idle from '@/assets/echo-dolls/jolly_idle.webp'
import jolly_warming from '@/assets/echo-dolls/jolly_warming.webp'
import jolly_working from '@/assets/echo-dolls/jolly_working.webp'
import jolly_thinking from '@/assets/echo-dolls/jolly_thinking.webp'
import jolly_resting from '@/assets/echo-dolls/jolly_resting.webp'
import jolly_celebrating from '@/assets/echo-dolls/jolly_celebrating.webp'
import jolly_anchor from '@/assets/echo-dolls/jolly_anchor.webp'

import nailong_idle from '@/assets/echo-dolls/nailong_idle.webp'
import nailong_warming from '@/assets/echo-dolls/nailong_warming.webp'
import nailong_working from '@/assets/echo-dolls/nailong_working.webp'
import nailong_thinking from '@/assets/echo-dolls/nailong_thinking.webp'
import nailong_resting from '@/assets/echo-dolls/nailong_resting.webp'
import nailong_celebrating from '@/assets/echo-dolls/nailong_celebrating.webp'
import nailong_anchor from '@/assets/echo-dolls/nailong_anchor.webp'

export type EchoDollId = 'yier' | 'bubu' | 'mochi' | 'tuanzi' | 'dodo' | 'dengdeng' | 'jolly' | 'nailong'

/** 显式静态 import 保证 Vite 开发版与打包 base 下路径均正确。 */
export const ECHO_DOLL_ANIMATIONS: Record<EchoDollId, Record<EchoDollState, string>> = {
  yier: { idle: yier_idle, warming: yier_warming, working: yier_working, thinking: yier_thinking, resting: yier_resting, celebrating: yier_celebrating },
  bubu: { idle: bubu_idle, warming: bubu_warming, working: bubu_working, thinking: bubu_thinking, resting: bubu_resting, celebrating: bubu_celebrating },
  mochi: { idle: mochi_idle, warming: mochi_warming, working: mochi_working, thinking: mochi_thinking, resting: mochi_resting, celebrating: mochi_celebrating },
  tuanzi: { idle: tuanzi_idle, warming: tuanzi_warming, working: tuanzi_working, thinking: tuanzi_thinking, resting: tuanzi_resting, celebrating: tuanzi_celebrating },
  dodo: { idle: dodo_idle, warming: dodo_warming, working: dodo_working, thinking: dodo_thinking, resting: dodo_resting, celebrating: dodo_celebrating },
  dengdeng: { idle: dengdeng_idle, warming: dengdeng_warming, working: dengdeng_working, thinking: dengdeng_thinking, resting: dengdeng_resting, celebrating: dengdeng_celebrating },
  jolly: { idle: jolly_idle, warming: jolly_warming, working: jolly_working, thinking: jolly_thinking, resting: jolly_resting, celebrating: jolly_celebrating },
  nailong: { idle: nailong_idle, warming: nailong_warming, working: nailong_working, thinking: nailong_thinking, resting: nailong_resting, celebrating: nailong_celebrating },
}

export const ECHO_DOLL_ANCHORS: Record<EchoDollId, string> = {
  yier: yier_anchor,
  bubu: bubu_anchor,
  mochi: mochi_anchor,
  tuanzi: tuanzi_anchor,
  dodo: dodo_anchor,
  dengdeng: dengdeng_anchor,
  jolly: jolly_anchor,
  nailong: nailong_anchor,
}

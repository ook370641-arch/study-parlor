import { useEffect, useMemo, useState } from 'react'
import type { EchoSideTabKind } from '@/lib/echo-side-tabs'
import { useEchoStore } from '@/store/echo'
import { subscribeOrganizedChanged } from '@/lib/echo-owner-facts'
import { getCardTimeIso } from '@/lib/echo-digest-helpers'
import {getEchoAssetColors, asArray } from './echo-asset-theme'
import { CardTopicsContent } from './CardTopicsContent'

/** 旧调用兼容壳：详情主入口已迁移到 EchoAssetModal 浮卡；此处复用同一 CardTopicsContent 渲染卡片内容。 */
export function EchoDigestCardView({ cardId, isAcademic, openSpecial, onBack, onOpenMaterial }: {
  cardId?: string
  isAcademic: boolean
  openSpecial: (kind: EchoSideTabKind, title?: string, refId?: string, meta?: Record<string, unknown>) => void
  onBack?: () => void
  onOpenMaterial?: (materialId: string, seekSec?: number) => void
}) {
  const cards = asArray(useEchoStore(s => s.cards))
  const materials = asArray(useEchoStore(s => s.materials))
  const [initialLoaded, setInitialLoaded] = useState(false)
  const colors = getEchoAssetColors(isAcademic)

  useEffect(() => {
    let alive = true
    void Promise.resolve(useEchoStore.getState().refreshOrganized?.()).finally(() => { if (alive) setInitialLoaded(true) })
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsub = subscribeOrganizedChanged(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => { timer = null; void useEchoStore.getState().refreshOrganized?.() }, 200)
    })
    return () => { alive = false; unsub(); if (timer) clearTimeout(timer) }
  }, [cardId])

  const card = useMemo(() => cards.find(c => c.id === cardId), [cards, cardId])
  const sourceMaterial = card?.recordingId ? materials.find(m => m.id === card.recordingId) : undefined

  const goBack = () => {
    if (onBack) onBack()
    else openSpecial('home')
  }

  if (!card) {
    return (
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center px-6 text-center font-sans" data-testid={!cardId || !initialLoaded ? 'echo-digest-loading' : 'echo-digest-card-missing'}>
        {!cardId || !initialLoaded ? (
          <div className={`text-[12.5px] ${colors.mutedCls}`}>整理卡加载中…</div>
        ) : (
          <>
            <div className={`text-[14px] font-medium mb-2 ${colors.titleCls}`}>这张整理卡不存在或已被更新</div>
            <div className={`text-[12px] leading-relaxed mb-5 ${colors.subText}`}>卡片可能已被重新整理替换，可回任务与事项查看最新列表。</div>
            <button
              type="button"
              data-testid="echo-digest-back-home"
              onClick={goBack}
              className={`px-3.5 py-1.5 rounded-lg border text-[12px] cursor-pointer ${isAcademic ? 'bg-white/[0.06] border-parchment/15 text-parchment hover:bg-white/10' : 'bg-[#f3ede3] border-black/10 text-[#3f3932] hover:bg-[#ebe3d6]'}`}
            >返回任务与事项</button>
          </>
        )}
      </div>
    )
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pb-6 font-sans" data-testid="echo-digest-card-view" data-card-id={card.id}>
      <div className="pt-2.5 pb-2 flex items-center justify-between">
        <button type="button" data-testid="echo-digest-top-back-home" onClick={goBack} className={`bg-transparent border-none p-0 cursor-pointer text-[12.5px] hover:underline ${colors.accentText}`}>‹ 返回任务与事项</button>
      </div>
      <h3 className={`m-0 text-[15px] font-semibold leading-[1.5] break-words ${colors.titleCls}`}>{card.title}</h3>
      <div className={`mt-1 mb-3 text-[11.5px] ${colors.subText}`}>{getCardTimeIso(card) ? `整理于 ${getCardTimeIso(card).slice(0, 10)}` : ''}</div>
      {sourceMaterial && (
        <button type="button" data-testid="echo-digest-source-material" onClick={() => onOpenMaterial ? onOpenMaterial(sourceMaterial.id) : openSpecial('material', sourceMaterial.title, sourceMaterial.id)} className={`mb-3 bg-transparent border-none p-0 text-[12px] cursor-pointer hover:underline ${colors.accentText}`}>
          来源录音：{sourceMaterial.title} · 查看逐字稿 ›
        </button>
      )}
      <CardTopicsContent card={card} isAcademic={isAcademic} materialTitle={sourceMaterial?.title} sourceMaterialId={sourceMaterial?.id} onOpenMaterial={onOpenMaterial} />
    </div>
  )
}

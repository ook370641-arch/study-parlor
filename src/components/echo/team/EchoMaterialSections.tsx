import { useEffect, useMemo, useRef, useState } from 'react'
import type { MaterialStatus, TranscriptData } from '@shared/echo'
import type { EchoSideTabKind } from '@/lib/echo-side-tabs'
import { ipc } from '@/lib/ipc'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { buildSegmentQuoteText } from '@/lib/echo-asset-helpers'
import {getEchoAssetColors, asArray } from './echo-asset-theme'
import { CardTopicsContent } from './CardTopicsContent'
import { EchoTodoRow } from './EchoTodoRow'
import { EchoQuoteRefButton } from './EchoQuoteRefButton'
import { EchoPersonRenameEntry } from '../EchoPersonRenameEntry'

export const MATERIAL_STATUS_LABEL: Record<MaterialStatus, string> = {
  queued: '排队中', transcoding: '转码中', transcribing: '转写中', summarizing: '总结中',
  ready: '已完成', failed: '失败', canceled: '已取消',
}
export const MATERIAL_ACTIVE_STATUSES: MaterialStatus[] = ['queued', 'transcoding', 'transcribing', 'summarizing']

const AGENT_EVENT_STATUS_LABEL: Record<NonNullable<import('@shared/echo').RecordingMaterial['agentEventStatus']>, string> = {
  queued: '主助理处理排队中',
  running: '主助理正在分析',
  done: '主助理已完成研判',
  error: '主助理研判投递/执行失败',
}

export function formatAudioClock(sec?: number): string {
  const n = Math.max(0, Math.floor(sec || 0))
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`
}

export function useRecordingSpeakers(materialId?: string, reloadKey = 0): Record<string, string> {
  const [map, setMap] = useState<Record<string, string>>({})
  useEffect(() => {
    setMap({})
    let alive = true
    if (!materialId || typeof window === 'undefined' || !window.api) return
    const fn = window.api.echoListRecordingSpeakers
    if (typeof fn !== 'function') return
    Promise.resolve(fn.call(window.api, materialId))
      .then(list => {
        if (!alive || !Array.isArray(list)) return
        const next: Record<string, string> = {}
        for (const item of list) {
          if (item && typeof item.label === 'string' && item.label.trim()) {
            next[item.label] = typeof item.displayName === 'string' && item.displayName.trim() ? item.displayName : item.label
          }
        }
        setMap(next)
      })
      .catch(() => {})
    return () => { alive = false }
  }, [materialId, reloadKey])
  return map
}

export function EchoTranscriptList({ materialId, materialTitle, isAcademic, seekSec }: {
  materialId: string
  materialTitle: string
  isAcademic: boolean
  seekSec?: number
}) {
  const [tr, setTr] = useState<TranscriptData | null>(null)
  const [speakerReload, setSpeakerReload] = useState(0)
  const speakers = useRecordingSpeakers(materialId, speakerReload)
  const colors = getEchoAssetColors(isAcademic)
  const hitRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let alive = true
    setTr(null)
    if (materialId && typeof ipc.echoGetTranscript === 'function') {
      void ipc.echoGetTranscript(materialId).then(r => { if (alive) setTr(r) }).catch(() => {})
    }
    return () => { alive = false }
  }, [materialId])

  const segments = tr?.segments || []
  const hitIndex = useMemo(() => {
    if (seekSec === undefined || !Number.isFinite(seekSec)) return -1
    return segments.findIndex(s => Math.abs(s.startSec - seekSec) < 1)
  }, [segments, seekSec])

  useEffect(() => {
    if (hitIndex < 0) return
    try { hitRef.current?.scrollIntoView?.({ block: 'center' }) } catch { /* jsdom */ }
  }, [hitIndex, tr, seekSec])

  return (
    <div data-testid="echo-material-transcript-list">
      {tr && <div className={`mb-1.5 text-[11px] ${colors.subText}`}>共 {segments.length} 句</div>}
      <div>
        {segments.map((seg, i) => {
          const spLabel = seg.speaker ? (speakers[seg.speaker] || seg.speaker) : ''
          const isHit = i === hitIndex
          return (
            <div
              key={seg.index}
              ref={isHit ? hitRef : undefined}
              data-testid={`echo-material-seg-${seg.index}`}
              className={`flex items-start gap-2 py-1.5 border-b last:border-b-0 ${isHit ? 'rounded-md ring-1 ring-[#e07c58]/40 bg-[#e07c58]/[0.08] px-1.5' : ''} ${colors.dividerCls}`}
            >
              <span className={`font-mono text-[11px] w-11 shrink-0 mt-[3px] tabular-nums ${colors.subText}`}>[{formatAudioClock(seg.startSec)}]</span>
              <div className={`flex-1 min-w-0 text-[12.5px] leading-[1.65] break-words ${colors.bodyCls}`}>
                {spLabel && seg.speaker && (
                  <span data-testid={`echo-material-speaker-${materialId}-${seg.index}`} className="mr-1.5 inline-flex align-middle">
                    <EchoPersonRenameEntry
                      from={seg.speaker}
                      label={spLabel}
                      materialId={materialId}
                      variant="chip"
                      onRenamed={() => setSpeakerReload(v => v + 1)}
                    />
                  </span>
                )}
                {seg.text}
              </div>
              <EchoQuoteRefButton
                text={buildSegmentQuoteText(seg.text, materialTitle, seg.startSec)}
                isAcademic={isAcademic}
                compact
                testId={`echo-material-seg-quote-${seg.index}`}
              />
            </div>
          )
        })}
        {!tr && <div className={`text-[12px] py-3 ${colors.subText}`}>逐字稿读取中或尚未生成</div>}
      </div>
    </div>
  )
}

export function MaterialTopicsPane({ materialId, isAcademic, onOpenCard, onSeekInTranscript }: {
  materialId: string
  isAcademic: boolean
  onOpenCard?: (cardId: string) => void
  onSeekInTranscript?: (seekSec?: number) => void
}) {
  const cards = asArray(useEchoStore(s => s.cards))
  const todos = asArray(useEchoStore(s => s.todos))
  const materials = asArray(useEchoStore(s => s.materials))
  const colors = getEchoAssetColors(isAcademic)
  const m = materials.find(x => x.id === materialId)

  const matCards = useMemo(
    () => cards.filter(c => c.recordingId === materialId).sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)),
    [cards, materialId],
  )
  const [selectedCardId, setSelectedCardId] = useState<string | undefined>(undefined)
  useEffect(() => { setSelectedCardId(undefined) }, [materialId])
  const activeCard = (selectedCardId ? matCards.find(c => c.id === selectedCardId) : undefined) || matCards[0]

  const handleOpenMaterial = (_mid: string, seek?: number) => {
    onSeekInTranscript?.(seek)
  }

  return (
    <div className="space-y-3">
      {activeCard ? (
        <>
          {matCards.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {matCards.map(c => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCardId(c.id)}
                  className={`px-2 py-1 rounded-md border text-[11px] cursor-pointer truncate max-w-[180px] ${activeCard.id === c.id
                    ? (isAcademic ? 'bg-[#e07c58]/15 border-[#e07c58]/35 text-[#f2a487]' : 'bg-[#c96445]/10 border-[#c96445]/30 text-[#a84627]')
                    : (isAcademic ? 'bg-transparent border-white/10 text-parchment/65' : 'bg-transparent border-black/10 text-[#857768]')}`}
                >{c.title}</button>
              ))}
            </div>
          )}
          {onOpenCard && (
            <div>
              <button
                type="button"
                data-testid="echo-material-open-full-card"
                onClick={() => onOpenCard(activeCard.id)}
                className={`bg-transparent border-none p-0 cursor-pointer text-[12px] font-medium hover:underline ${isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}`}
              >查看完整事件卡与研判 ›</button>
            </div>
          )}
          <CardTopicsContent
            card={activeCard}
            isAcademic={isAcademic}
            showBrief={false}
            onOpenMaterial={onSeekInTranscript ? handleOpenMaterial : undefined}
            materialTitle={m?.title || m?.fileName}
            sourceMaterialId={materialId}
          />
        </>
      ) : (
        <div className="space-y-3">
          <div className={`text-[12px] leading-relaxed ${colors.subText}`}>
            {m && MATERIAL_ACTIVE_STATUSES.includes(m.status)
              ? '正在解析中…话题与待办整理完成后会显示在这里'
              : m?.status === 'ready'
                ? '转写已完成，主助理尚未生成整理卡'
                : '当前录音还没有生成整理事件卡'}
          </div>
          {(() => {
            const related = todos.filter(t => t && t.source_recording_id === materialId)
            return related.length > 0 ? (
              <section>
                <div className={`px-1 pb-1 text-[11.5px] font-medium ${colors.subText}`}>相关待办（{related.length}）</div>
                <ul className="m-0 p-0 list-none">
                  {related.map(t => (
                    <EchoTodoRow
                      key={t.id}
                      todo={t}
                      isAcademic={isAcademic}
                      toggleTestId={`echo-material-todo-${t.id}`}
                    />
                  ))}
                </ul>
              </section>
            ) : null
          })()}
        </div>
      )}
    </div>
  )
}

export function MaterialManageSection({ materialId, isAcademic, openSpecial, onDeleted }: {
  materialId: string
  isAcademic: boolean
  openSpecial?: (kind: EchoSideTabKind, title?: string, refId?: string, meta?: Record<string, unknown>) => void
  onDeleted?: () => void
}) {
  const materials = asArray(useEchoStore(s => s.materials))
  const m = materials.find(x => x.id === materialId)
  const activeTarget = useEchoTeamStore(s => s.activeTarget)
  const agents = useEchoTeamStore(s => s.agents)
  const targetLabel = !activeTarget || activeTarget === 'room' ? '主群聊' : (agents.find(a => a.id === activeTarget)?.name ?? activeTarget)
  const mountable = Boolean(m && m.status === 'ready' && materialId)
  const [manageOpen, setManageOpen] = useState(m?.status === 'failed')
  const [retryAsr, setRetryAsr] = useState<'' | 'dashscope' | 'local'>('')
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [actionMsg, setActionMsg] = useState<{ text: string; error?: boolean } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (m?.status === 'failed') setManageOpen(true)
  }, [m?.status])

  useEffect(() => {
    setRetryAsr(''); setBusyKey(null); setActionMsg(null); setConfirmDelete(false)
  }, [materialId])

  const isActive = Boolean(m && MATERIAL_ACTIVE_STATUSES.includes(m.status))
  const channelLabel = !m ? '' : (m.sourceType === 'text' || m.provider === 'text' ? '文字导入' : m.asrProvider === 'local' ? '本地离线' : '阿里云百炼')
  const insightsLabel = !m ? '' : m.audioInsightsStatus === 'pending'
    ? '听感报告：后台生成中'
    : m.audioInsightsStatus === 'ready'
      ? '听感报告：已就绪'
      : m.audioInsightsStatus === 'failed'
        ? `听感报告：生成失败${m.audioInsightsError ? `（${m.audioInsightsError.slice(0, 60)}）` : ''}`
        : '听感报告：未生成'
  const agentLabel = !m ? '' : m.agentEventStatus
    ? AGENT_EVENT_STATUS_LABEL[m.agentEventStatus]
    : m.status === 'ready' ? '尚未推送主助理' : '主助理事件：转写就绪后触发'

  const runAction = async (key: string, fn: () => Promise<void>) => {
    if (busyKey) return
    setBusyKey(key)
    try { await fn() }
    catch (e) { setActionMsg({ text: (e as Error)?.message || '操作失败，请稍后重试', error: true }) }
    finally { setBusyKey(null) }
  }

  const secondaryBtn = `px-2.5 py-1.5 rounded-lg text-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${isAcademic ? 'bg-white/[0.08] text-parchment/90 hover:bg-white/[0.14]' : 'bg-[#efeae2] text-[#3f3932] hover:bg-[#e7e0d5]'}`
  const selectCls = `text-xs rounded-lg px-1.5 py-1.5 ${isAcademic ? 'bg-[#2b2018] text-parchment border border-parchment/20' : 'bg-white text-[#3f3932] border border-black/15'}`

  return (
    <div className={`mt-4 pt-2.5 border-t ${isAcademic ? 'border-white/[0.07]' : 'border-black/[0.07]'}`}>
      <button
        type="button"
        data-testid="echo-material-manage-toggle"
        aria-expanded={manageOpen}
        onClick={() => setManageOpen(v => !v)}
        className={`w-full flex items-center justify-between bg-transparent border-none p-0 cursor-pointer text-left text-[12px] font-medium ${isAcademic ? 'text-parchment/75' : 'text-[#5f5348]'}`}
      >
        <span>解析详情与管理</span>
        <span className={`text-[11px] transition-transform ${manageOpen ? 'rotate-90' : ''}`} aria-hidden="true">›</span>
      </button>

      {manageOpen && (
        <div className="mt-2.5 space-y-2.5">
          {m && (
          <div
            data-testid="echo-material-status-card"
            className={`rounded-xl px-3 py-2.5 space-y-1 text-[11px] leading-relaxed ${isAcademic ? 'bg-white/[0.05] text-parchment/85' : 'bg-white text-[#4a4238] border border-black/10'}`}
          >
            <div>
              <span>解析状态：{MATERIAL_STATUS_LABEL[m.status] || m.status}</span>
              <span> · 通道：{channelLabel}</span>
              {m.model && channelLabel !== '文字导入' ? <span>（{m.model}）</span> : null}
              <span> · 时长：{formatAudioClock(m.durationSec)}</span>
            </div>
            <div>{insightsLabel}</div>
            <div>{agentLabel}</div>
            {m.status === 'failed' && (
              <div className={`mt-2 rounded-lg px-2.5 py-2 text-xs ${isAcademic ? 'bg-[#e07c58]/15 text-[#ffb4a2] border border-[#e07c58]/35' : 'bg-[#fdf0ec] text-[#a53d24] border border-[#e5b4a4]'}`}>
                <div className="break-words">{m.errorMessage || m.progressText || '解析失败'}</div>
                {m.errorDetail && (
                  <details className="mt-1">
                    <summary className="cursor-pointer select-none text-[11px] opacity-90">查看错误详情</summary>
                    <div className="mt-1 whitespace-pre-wrap break-words text-[11px] opacity-85">{m.errorDetail}</div>
                  </details>
                )}
              </div>
            )}
          </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {m && (
            <>
            <button
              type="button" data-testid="echo-material-retry-btn"
              disabled={isActive || busyKey !== null}
              onClick={() => { void runAction('retry', async () => {
                await useEchoStore.getState().retryMaterial(m.id, retryAsr || undefined)
                setActionMsg({ text: '已重新加入转写队列' })
              }) }}
              className={m.status === 'ready' ? secondaryBtn : 'px-3 py-1.5 rounded-lg border-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed bg-[#a84627] text-white text-xs'}
            >重试解析</button>
            <select aria-label="重试通道" data-testid="echo-material-retry-asr" value={retryAsr} onChange={e => setRetryAsr(e.target.value as '' | 'dashscope' | 'local')} className={selectCls}>
              <option value="">默认通道</option>
              <option value="dashscope">阿里云百炼</option>
              <option value="local">本地离线</option>
            </select>
            </>
            )}
            {isActive && m && (
              <button
                type="button" data-testid="echo-material-cancel-btn"
                disabled={busyKey !== null}
                onClick={() => { void runAction('cancel', async () => {
                  await useEchoStore.getState().cancelMaterial(m.id)
                  setActionMsg({ text: '已取消该任务' })
                }) }}
                className={secondaryBtn}
              >取消任务</button>
            )}
            {m?.status === 'ready' && (
              <button
                type="button" data-testid="echo-material-notify-agent-btn" title="主动触发主助理重新分析这段录音"
                disabled={busyKey !== null}
                onClick={() => { void runAction('notify', async () => {
                  const r = await ipc.echoTeamRetryMaterialEvent(materialId)
                  if (r?.ok) {
                    setActionMsg({ text: '已交给主助理，请到主群聊查看研判进展' })
                    try { await useEchoStore.getState().refreshMaterials() } catch { /* ignore */ }
                  } else {
                    setActionMsg({ text: r?.error || '让主助理分析失败，请稍后重试', error: true })
                  }
                }) }}
                className={secondaryBtn}
              >{busyKey === 'notify' ? '正在交给主助理…' : '让主助理分析这段录音'}</button>
            )}
          </div>

          <div className="space-y-1.5">
            <button
              type="button" disabled={!mountable}
              title={mountable ? `挂载到：${targetLabel}` : '素材不存在或尚未转写完成'}
              onClick={() => {
                if (mountable) {
                  useEchoStore.getState().mountMaterial?.(materialId)
                  setActionMsg({ text: '已挂载到主对话输入框上方，发送消息时主助理即可读取' })
                }
              }}
              className={mountable ? 'px-3 py-1.5 rounded-lg border-none cursor-pointer bg-[#a84627] text-white text-xs hover:brightness-105' : secondaryBtn + ' opacity-50 cursor-not-allowed'}
            >挂载到当前对话</button>
            <div className={`text-[11px] ${isAcademic ? 'text-parchment/55' : 'text-[#857768]'}`}>把这段录音挂到输入框随下条消息发送；上方「让主助理分析」是立即触发新一轮整理。</div>
          </div>

          {m && (
          <div>
            {confirmDelete ? (
              <span className={`inline-flex items-center gap-1.5 text-xs ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>
                <span>确认删除？</span>
                <button
                  type="button" data-testid="echo-material-delete-confirm"
                  disabled={busyKey !== null}
                  onClick={() => { void runAction('delete', async () => {
                    const st = useEchoStore.getState()
                    const r = st.deleteMaterial
                      ? await st.deleteMaterial(m.id)
                      : await ipc.echoDeleteMaterial(m.id)
                    if (!r || r.ok === false) {
                      setConfirmDelete(false)
                      setActionMsg({ text: r?.error || '删除失败，请稍后重试', error: true })
                      return
                    }
                    try { await useEchoStore.getState().refreshMaterials() } catch { /* ignore */ }
                    setConfirmDelete(false)
                    if (onDeleted) onDeleted()
                    else if (openSpecial) openSpecial('events', '录音与事件')
                  }) }}
                  className="px-2.5 py-1.5 rounded-lg border-none cursor-pointer bg-[#b04a3a] text-white text-xs disabled:opacity-50"
                >确认删除</button>
                <button type="button" data-testid="echo-material-delete-cancel" onClick={() => setConfirmDelete(false)} className={secondaryBtn}>取消</button>
              </span>
            ) : (
              <button type="button" data-testid="echo-material-delete-btn" onClick={() => { setConfirmDelete(true); setActionMsg(null) }} className={secondaryBtn}>删除记录</button>
            )}
          </div>
          )}

          {actionMsg && (
            <div
              data-testid="echo-material-action-msg" role="status"
              className={`text-[11px] leading-relaxed ${actionMsg.error ? (isAcademic ? 'text-[#ff9d8a]' : 'text-[#b04a3a]') : (isAcademic ? 'text-[#9ed1b1]' : 'text-[#4d7f62]')}`}
            >{actionMsg.text}</div>
          )}
        </div>
      )}
    </div>
  )
}

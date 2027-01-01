import { useEffect, useRef, useState } from 'react'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'
import { getEchoSurface } from '@/lib/echo-surface'
import type { AudioInsightReport, EchoLocalAsrStatus, RecordingMaterial, RecordingParseRun, TranscriptData, EchoIpcMethods } from '@shared/echo'
import { EchoOrganizedSection } from './EchoOrganizedSection'
import { describeRecordingTech, inferAsrProvider, recordingAgentStatusLabel } from '@/lib/echo-recording'

const fmtDur = (sec: number) => sec ? `${Math.floor(sec / 60)}分${String(Math.round(sec % 60)).padStart(2, '0')}秒` : ''
const actionBtnCls = 'inline-flex items-center justify-center min-h-[30px] px-2 leading-none rounded-md bg-transparent border-none cursor-pointer'
const materialOpenCache = new Set<string>()
const materialScrollCache = new Map<string, number>()

function MaterialRow({ m }: { m: RecordingMaterial }) {
  const openMaterialChat = useEchoStore(s => s.openMaterialChat)
  const organizeMaterial = useEchoStore(s => s.organizeMaterial)
  const cancelMaterial = useEchoStore(s => s.cancelMaterial)
  const retryMaterial = useEchoStore(s => s.retryMaterial)
  const [open, setOpen] = useState(() => materialOpenCache.has(m.id))
  const [tr, setTr] = useState<TranscriptData | null>(null)
  const detailRef = useRef<HTMLDivElement | null>(null)
  const [lastQuoted, setLastQuoted] = useState(false)
  const mountedMaterialId = useEchoStore(s => s.mountedMaterialId)
  const isMounted = mountedMaterialId === m.id
  const activeTarget = useEchoTeamStore(s => s.activeTarget)
  const teamAgents = useEchoTeamStore(s => s.agents)
  const targetLabel = !activeTarget || activeTarget === 'room'
    ? '主群聊'
    : (teamAgents.find(a => a.id === activeTarget)?.name || '当前成员')
  const [confirmDel, setConfirmDel] = useState(false)
  const [delBusy, setDelBusy] = useState(false)
  const [delErr, setDelErr] = useState('')
  const [insights, setInsights] = useState<AudioInsightReport | null>(null)
  const [localStatus, setLocalStatus] = useState<EchoLocalAsrStatus | null>(null)
  const [insightBusy, setInsightBusy] = useState(false)
  const [actionMsg, setActionMsg] = useState('')
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const audioUrlRef = useRef<string | null>(null)
  const isDark = useStore(s => s.briefingTheme !== 'newspaper')
  const s = getEchoSurface(isDark)
  const tech = describeRecordingTech(m)
  const asrKind = inferAsrProvider(m)
  const teamEventStatus = useEchoTeamStore(st => {
    const found = [...(st.roomItems || [])].reverse().find(i => i.kind === 'event' && i.event?.materialId === m.id)
    return found?.eventStatus
  })
  const effectiveAgentStatus = teamEventStatus || m.agentEventStatus
  const isWorking = m.status === 'queued' || m.status === 'transcoding' || m.status === 'transcribing' || m.status === 'summarizing'
  const rawProgress = (m as RecordingMaterial & { progress?: number }).progress
  const progressPct = typeof rawProgress === 'number' && Number.isFinite(rawProgress)
    ? Math.round(Math.min(1, Math.max(0, rawProgress > 1 ? rawProgress / 100 : rawProgress)) * 100)
    : null
  const rawErr = m.errorMessage?.trim() ?? ''
  const cleanMessageFromProps = rawErr.length > 0 && rawErr.length < 200 && !rawErr.includes('\n') && !/Error opening|\[in#|0x/i.test(rawErr)
  const failurePrimary = cleanMessageFromProps ? rawErr : '音频转码失败：文件可能损坏或格式不支持'
  const failureDetail = m.errorDetail || (!cleanMessageFromProps ? rawErr : '')

  const toggleOpen = async () => {
    const next = !open
    setOpen(next)
    if (next) materialOpenCache.add(m.id)
    else materialOpenCache.delete(m.id)
    if (next) {
      const t = await ipc.echoGetTranscript(m.id)
      setTr(t)
    }
  }

  useEffect(() => {
    if (open && !tr) void ipc.echoGetTranscript(m.id).then(t => setTr(t))
  }, [open, m.id, tr])
  useEffect(() => {
    if (!open) return
    if (typeof ipc.echoGetAudioInsights === 'function') void ipc.echoGetAudioInsights(m.id).then(r => setInsights(r)).catch(() => {})
    if (typeof ipc.echoLocalAsrStatus === 'function') void ipc.echoLocalAsrStatus().then(st => setLocalStatus(st)).catch(() => {})
  }, [open, m.id, m.audioInsightsStatus])
  useEffect(() => {
    const onOpen = (ev: Event) => {
      const id = (ev as CustomEvent<{ id?: string }>).detail?.id
      if (id !== m.id) return
      materialOpenCache.add(m.id)
      setOpen(true)
      void ipc.echoGetTranscript(m.id).then(t => setTr(t))
    }
    window.addEventListener('echo:open-material', onOpen)
    return () => window.removeEventListener('echo:open-material', onOpen)
  }, [m.id])
  const speakerCount = tr ? new Set(tr.segments.map(x => x.speaker).filter(Boolean)).size : 0
  useEffect(() => {
    if (!open || !asrKind || audioUrlRef.current || typeof ipc.echoGetMaterialAudioData !== 'function') return
    let alive = true
    void ipc.echoGetMaterialAudioData(m.id).then(res => {
      if (!alive || !res) return
      const bytes = new Uint8Array(res.data)
      const url = URL.createObjectURL(new Blob([bytes], { type: res.mimeType }))
      audioUrlRef.current = url
      setAudioUrl(url)
    }).catch(() => {})
    return () => { alive = false }
  }, [open, m.id, asrKind])
  useEffect(() => () => {
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current)
  }, [])
  useEffect(() => {
    if (open && tr && detailRef.current) detailRef.current.scrollTop = materialScrollCache.get(m.id) ?? 0
  }, [open, tr, m.id])
  const removeMaterial = async () => {
    if (delBusy) return
    setDelBusy(true)
    setDelErr('')
    try {
      const res = await (ipc as unknown as EchoIpcMethods).echoDeleteMaterial(m.id)
      if (res?.ok) {
        setOpen(false)
        materialOpenCache.delete(m.id)
        materialScrollCache.delete(m.id)
        setConfirmDel(false)
        await useEchoStore.getState().refreshMaterials()
      } else {
        setDelErr(res?.error || '删除失败，请重试')
      }
    } catch (e) {
      setDelErr((e as Error)?.message || '删除失败，请重试')
    } finally {
      setDelBusy(false)
    }
  }

  return (
    <div className={`border-b ${s.divider} last:border-b-0`} data-testid={`echo-material-row-${m.id}`}>
      <div className="flex items-start gap-3 py-4">
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${isDark ? 'bg-white/10 text-[#d8c9b2]' : 'bg-[#efece6] text-[#5f5952]'}`}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
            <line x1="2.5" y1="5.5" x2="2.5" y2="10.5" />
            <line x1="6" y1="3" x2="6" y2="13" />
            <line x1="9.5" y1="4.5" x2="9.5" y2="11.5" />
            <line x1="13" y1="6.5" x2="13" y2="9.5" />
          </svg>
        </div>
        <div className="flex-1 min-w-0">
          <button type="button" disabled={isWorking || m.status !== 'ready'} data-testid={`echo-material-body-${m.id}`} onClick={() => void toggleOpen()} className="block w-full text-left bg-transparent border-none p-0 cursor-pointer disabled:cursor-default focus:ring-0 focus:ring-offset-0">
            <div className="flex items-baseline justify-between gap-2">
              <div className={`font-semibold truncate ${s.text}`} style={{ fontSize: 'calc(14px * var(--echo-font-scale, 1))' }}>{m.title}</div>
              <div className={`text-xs shrink-0 ${s.muted}`}>{m.sourceType === 'text' || m.provider === 'text' ? '文字转写' : fmtDur(m.durationSec)}</div>
            </div>
            {isWorking ? (
              <div className="mt-1">
                <div className={`text-xs ${s.accent}`}>{m.progressText || (m.status === 'queued' ? '排队等待中' : '处理中')}</div>
                <div role="progressbar" aria-valuemin={0} aria-valuemax={100} {...(progressPct !== null ? { 'aria-valuenow': progressPct } : {})} className={`h-[3px] rounded mt-1.5 relative overflow-hidden ${isDark ? 'bg-white/10' : 'bg-black/5'}`}>
                  {progressPct !== null
                    ? <div className="h-full bg-[#c96445]" style={{ width: `${progressPct}%` }} />
                    : <div className={`w-full h-full rounded animate-pulse ${isDark ? 'bg-[#f2a487]/45' : 'bg-[#c96445]/40'}`} />}
                </div>
              </div>
            ) : m.status === 'failed' ? null : m.status === 'canceled' ? (
              <div className={`text-xs mt-1 ${s.sub}`}>{m.errorMessage || '已取消，可点击重试或删除'}</div>
            ) : (
              <div className={`text-xs mt-1 leading-relaxed line-clamp-2 ${s.sub}`}>{m.summary || '转写已就绪，点开可查看逐句原文。'}</div>
            )}
          </button>
          {m.status === 'failed' && (
            <div className="mt-1.5" data-testid={`echo-material-error-${m.id}`}>
              <p data-testid={`echo-material-error-primary-${m.id}`} className={`text-xs m-0 leading-relaxed ${isDark ? 'text-[#ffb4a2]' : 'text-[#b04a3a]'}`}>{failurePrimary}</p>
              <div className={`text-xs mt-1 ${s.sub}`}>{failurePrimary.includes('建议') ? '若文件已损坏，可删除后重新导入正确文件。' : '建议重新导出为 MP3/M4A/WAV 后重试；若文件已损坏，可删除后重新导入正确文件。'}</div>
              {failureDetail && (
                <details className="mt-1.5">
                  <summary className={`cursor-pointer text-xs select-none ${s.muted}`}>技术详情</summary>
                  <pre className={`mt-1 mb-0 p-2 rounded-md text-[11px] overflow-auto whitespace-pre-wrap break-all ${s.innerClass}`}>{failureDetail}</pre>
                </details>
              )}
            </div>
          )}
          <div className="flex items-center justify-between gap-3 mt-2 flex-wrap">
            <div className={`text-[11px] ${s.muted}`} data-testid={`echo-material-tech-${m.id}`}>
              {tech.label}{tech.model ? `（${tech.model}）` : ''}{speakerCount ? ` · ${speakerCount} 位说话人` : ''} {m.tags?.length ? `· ${m.tags.join(' · ')}` : ''}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1 text-xs">
              {isWorking ? (
                <button type="button" data-testid={`echo-material-cancel-${m.id}`} onClick={() => void cancelMaterial(m.id)} className={`${actionBtnCls} ${s.muted}`}>取消</button>
              ) : (
                <>
                  {m.status === 'failed' || m.status === 'canceled' ? (
                    <button type="button" data-testid={`echo-material-retry-${m.id}`} onClick={() => void retryMaterial(m.id)} className={`font-medium ${actionBtnCls} ${s.accent}`}>重试</button>
                  ) : (
                    <>
                      <button type="button" data-testid={`echo-material-open-${m.id}`} onClick={() => void toggleOpen()} className={`${actionBtnCls} ${s.sub}`}>{open ? '收起原文' : '看逐句转写'}</button>
                      <button type="button" data-testid={`echo-material-organize-${m.id}`} onClick={() => void organizeMaterial(m.id)} className={`${actionBtnCls} ${s.sub}`}>整理成卡</button>
                      <button
                        type="button"
                        data-testid={`echo-material-mount-${m.id}`}
                        title={isMounted ? `已挂载到：${targetLabel}，点击取消挂载` : `挂载到：${targetLabel}`}
                        onClick={() => {
                          if (isMounted) {
                            useEchoStore.getState().unmountMaterial()
                            return
                          }
                          useEchoStore.getState().mountMaterial(m.id)
                          useStore.getState().showToast?.(`已挂载到「${targetLabel}」输入框，可去对话发送`)
                        }}
                        className={`${actionBtnCls} ${isMounted ? s.accent : s.sub}`}
                      >{isMounted ? '已挂载 · 取消' : '挂载'}</button>
                      <button type="button" data-testid={`echo-material-chat-${m.id}`} onClick={() => void openMaterialChat(m.id)} className={`font-medium ${actionBtnCls} ${s.accent}`}>聊聊这段 →</button>
                    </>
                  )}
                  <button type="button" data-testid={`echo-material-delete-${m.id}`} aria-label="删除素材" onClick={() => { setConfirmDel(v => !v); setDelErr('') }} className={`${actionBtnCls} underline-offset-2 hover:underline ${s.muted}`}>删除</button>
                </>
              )}
            </div>
          </div>
          {(m.primaryArea || m.areaReason || (asrKind && (effectiveAgentStatus || m.status === 'ready'))) && (
            <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-[11px] ${s.sub}`}>
              {m.primaryArea && (
                <span data-testid={`echo-material-area-${m.id}`} className={`px-2 py-0.5 rounded-md ${isDark ? 'bg-[#d97757]/20 text-[#f2b69d]' : 'bg-[#f3e4dc] text-[#9e4226]'}`}>
                  分区：{m.areas?.length ? m.areas.join(' / ') : m.primaryArea}
                </span>
              )}
              {asrKind && effectiveAgentStatus && (
                <span data-testid={`echo-material-agent-status-${m.id}`}>{recordingAgentStatusLabel(effectiveAgentStatus)}</span>
              )}
              {m.status === 'ready' && asrKind && !effectiveAgentStatus && (
                <>
                  <span data-testid={`echo-material-agent-status-${m.id}`} className={s.muted}>未自动触发主助理</span>
                  <button
                    type="button"
                    data-testid={`echo-material-trigger-agent-${m.id}`}
                    onClick={() => {
                      if (typeof ipc.echoTeamRetryMaterialEvent !== 'function') return
                      void ipc.echoTeamRetryMaterialEvent(m.id).then(r => { if (!r.ok) setActionMsg(r.error || '触发失败') }).catch(e => setActionMsg((e as Error)?.message || '触发失败'))
                    }}
                    className={`bg-transparent border-none cursor-pointer p-0 underline-offset-2 hover:underline ${s.accent}`}
                  >让主助理研判</button>
                </>
              )}
              {effectiveAgentStatus === 'error' && (
                <button
                  type="button"
                  data-testid={`echo-material-retry-agent-${m.id}`}
                  onClick={() => {
                    setActionMsg('')
                    if (typeof ipc.echoTeamRetryMaterialEvent !== 'function') { setActionMsg('当前环境不支持重试助理事件'); return }
                    void ipc.echoTeamRetryMaterialEvent(m.id).then(r => {
                      if (!r.ok) setActionMsg(r.error || '重试失败')
                    }).catch(e => setActionMsg((e as Error)?.message || '重试失败'))
                  }}
                  className={`bg-transparent border-none cursor-pointer p-0 underline-offset-2 hover:underline ${s.accent}`}
                >重试助理研判</button>
              )}
              {actionMsg && <span className="text-[#b04a3a]">{actionMsg}</span>}
            </div>
          )}
          {asrKind && !isWorking && m.status !== 'canceled' && audioUrl && (
            <div className="mt-2 max-w-xl">
              <audio controls preload="metadata" data-testid={`echo-material-audio-${m.id}`} src={audioUrl} className="w-full h-8" />
            </div>
          )}
          {confirmDel && (
            <div className={`mt-2.5 rounded-lg px-3 py-2.5 text-xs space-y-2 border border-solid ${isDark ? 'bg-white/[0.06] border-white/10 text-[#f3e7d3]' : 'bg-[#fdf5f1] border-[#e9d2c8] text-[#4b4741]'}`}>
              <div>将同时删除该录音原文件与逐字稿，已生成的事件卡会保留。确定删除「{m.title}」吗？</div>
              {delErr && <div data-testid={`echo-material-delete-error-${m.id}`} className={isDark ? 'text-[#ff9d8a]' : 'text-[#b04a3a]'}>{delErr}</div>}
              <div className="flex items-center gap-3">
                <button type="button" data-testid={`echo-material-delete-confirm-${m.id}`} disabled={delBusy} onClick={() => void removeMaterial()} className="px-3 py-1 rounded-full bg-[#b04a3a] text-white border-none text-xs cursor-pointer disabled:opacity-50">{delBusy ? '删除中…' : '确认删除'}</button>
                <button type="button" data-testid={`echo-material-delete-cancel-${m.id}`} disabled={delBusy} onClick={() => { setConfirmDel(false); setDelErr('') }} className={`px-2 py-1 bg-transparent border-none text-xs cursor-pointer ${s.sub}`}>取消</button>
              </div>
            </div>
          )}
        </div>
      </div>
      {open && lastQuoted && (
        <div className={`ml-11 mb-2 rounded-lg px-3 py-2 flex items-center justify-between text-xs border ${isDark ? 'bg-white/[0.07] border-white/10 text-[#f3e7d3]' : 'bg-[#fdf5f1] border-[#e9d2c8] text-[#5f5348]'}`}>
          <span>已加入引用，可继续在本页挑选原话</span>
          <button
            type="button"
            data-testid={`echo-material-goto-chat-${m.id}`}
            onClick={() => {
              useEchoStore.getState().setTab('chat')
              window.setTimeout(() => document.querySelector<HTMLTextAreaElement>('[data-testid="echo-team-composer-input"]')?.focus(), 80)
            }}
            className={`inline-flex items-center min-h-[30px] px-2 bg-transparent border-none cursor-pointer font-medium ${isDark ? 'text-[#f2a487]' : 'text-[#9c3f1e]'}`}
          >去对话 →</button>
        </div>
      )}
      {open && (
        <div ref={detailRef} onScroll={e => materialScrollCache.set(m.id, e.currentTarget.scrollTop)} className={`ml-11 mb-4 rounded-xl p-4 max-h-80 overflow-auto space-y-2 text-xs leading-relaxed ${isDark ? 'bg-black/25 text-[#f3e7d3]' : 'bg-[#f1eee8] text-[#5f5952]'}`} data-testid={`echo-material-detail-${m.id}`}>
          {tr ? tr.segments.map(s => (
            <div key={s.index} className="flex items-start gap-2 group/seg">
              <span className={`font-mono w-11 shrink-0 ${isDark ? 'text-[#d8c9b2]' : 'text-[#5f5952]'}`}>[{Math.floor(s.startSec / 60)}:{String(Math.floor(s.startSec % 60)).padStart(2, '0')}]</span>
              <span className="flex-1 min-w-0">{s.speaker && <b className={`mr-1.5 font-medium ${isDark ? 'text-[#f2a487]' : 'text-[#9e4226]'}`} data-testid={`echo-material-speaker-${m.id}-${s.index}`}>{s.speaker}：</b>}{s.text}</span>
              <button
                type="button"
                title="把这句原话加入当前对话的引用（不离开本页）"
                data-testid={`echo-segment-quote-${m.id}-${s.index}`}
                onClick={() => {
                  const clock = `${Math.floor(s.startSec / 60)}:${String(Math.floor(s.startSec % 60)).padStart(2, '0')}`
                  useEchoTeamStore.getState().insertQuotedReference(`“${s.text}” ——《${m.title}》${clock}`)
                  setLastQuoted(true)
                }}
                className={`shrink-0 text-[11px] border rounded px-1.5 py-0.5 cursor-pointer ${isDark ? 'text-[#f3e7d3] bg-white/10 hover:bg-white/15 border-white/15' : 'text-[#5f5952] hover:text-[#b44e2d] bg-white/70 hover:bg-[#fbece5] border-black/10'}`}
              >引用</button>
            </div>
          )) : <div>加载原文中…</div>}
          {tr && (
            <div className={`pt-3 mt-3 border-t space-y-2.5 ${isDark ? 'border-white/10' : 'border-black/10'}`} data-testid={`echo-material-parse-info-${m.id}`}>
              <div className={`text-xs ${s.sub}`}>本次解析：{describeRecordingTech({ ...m, model: tr.model || m.model }).label}{tr.model ? ` · ${tr.model}` : ''} · 生成于 {new Date(tr.createdAt).toLocaleString('zh-CN', { hour12: false })}</div>
              {m.areaReason && <div className={`text-xs ${s.sub}`}>分区理由：{m.areaReason}</div>}
              {(insights || asrKind === 'dashscope' || asrKind === 'local') && (
                <div data-testid={`echo-material-insights-${m.id}`} className="text-xs space-y-1">
                  {insights ? (
                    <>
                      <div className="font-medium">声学洞察（{insights.model}）</div>
                      <div className="whitespace-pre-wrap leading-relaxed">{insights.overview}</div>
                      {insights.speakers?.length > 0 && <div className={s.sub}>声线特征：{insights.speakers.map(sp => `${sp.label}（${sp.traits}）`).join('；')}</div>}
                      {insights.events?.length > 0 && <div className={s.sub}>关键听感片段：{insights.events.slice(0, 4).map(ev => `${Math.floor(ev.startSec)}s–${Math.floor(ev.endSec)}s ${ev.detail}`).join('；')}{insights.events.length > 4 ? ' 等' : ''}</div>}
                    </>
                  ) : asrKind === 'dashscope' ? (
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={s.muted}>{m.audioInsightsStatus === 'pending' ? '听感报告生成中…' : m.audioInsightsStatus === 'failed' ? `听感报告失败：${m.audioInsightsError || ''}` : '尚未生成声学洞察报告（不影响逐字稿）。'}</span>
                      <button
                        type="button"
                        disabled={insightBusy}
                        data-testid={`echo-material-gen-insights-${m.id}`}
                        onClick={async () => {
                          if (typeof ipc.echoGenerateAudioInsights !== 'function') return
                          setInsightBusy(true)
                          try {
                            const r = await ipc.echoGenerateAudioInsights(m.id)
                            setInsights(r)
                            await useEchoStore.getState().refreshMaterials()
                          } catch (e) { setActionMsg((e as Error)?.message || '生成听感报告失败') } finally { setInsightBusy(false) }
                        }}
                        className={`rounded px-2.5 py-1 border-none cursor-pointer disabled:opacity-50 ${surfBtn(isDark)}`}
                      >{insightBusy ? '生成中…' : insights ? '刷新听感报告' : '生成听感报告'}</button>
                    </div>
                  ) : <div className={s.muted}>本地离线模式专注逐字转写，不含说话人分离与声学听感报告；可切到百炼重新解析获得。</div>}
                </div>
              )}
              {m.parseRuns && m.parseRuns.length > 0 && (
                <div className={`text-xs ${s.muted}`}>累计解析 {m.parseRuns.length} 次（最近一次：{m.parseRuns[m.parseRuns.length - 1].status === 'ready' ? '成功' : m.parseRuns[m.parseRuns.length - 1].status === 'running' ? '进行中' : '未成功'}）</div>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={asrKind === 'dashscope' && !m.status ? true : false}
                  data-testid={`echo-material-reparse-dashscope-${m.id}`}
                  onClick={() => void retryMaterial(m.id, 'dashscope')}
                  className={`text-xs rounded-full px-3 py-1.5 border-none cursor-pointer ${surfBtn(isDark, true)}`}
                >用百炼重新解析</button>
                <button
                  type="button"
                  disabled={Boolean(localStatus && !localStatus.ready)}
                  title={localStatus && !localStatus.ready ? localStatus.detail : '切换为本地离线引擎重跑'}
                  data-testid={`echo-material-reparse-local-${m.id}`}
                  onClick={() => void retryMaterial(m.id, 'local')}
                  className={`text-xs rounded-full px-3 py-1.5 border-none cursor-pointer disabled:opacity-50 ${surfBtn(isDark)}`}
                >用本地离线重跑</button>
                {localStatus && !localStatus.ready && <span className={`text-[11px] ${s.muted}`}>本地模型未就绪（可在设置页安装）</span>}
                <button
                  type="button"
                  data-testid={`echo-material-open-folder-${m.id}`}
                  onClick={() => { if (typeof ipc.echoOpenMaterialFolder === 'function') void ipc.echoOpenMaterialFolder(m.id) }}
                  className={`text-xs rounded-full px-3 py-1.5 border-none cursor-pointer ${surfBtn(isDark)}`}
                >打开原文件位置</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function surfBtn(isDark: boolean, primary = false): string {
  if (primary) return isDark ? 'bg-[#c96445] text-white' : 'bg-[#c96445] text-white'
  return isDark ? 'bg-white/10 text-[#f3e7d3]' : 'bg-white text-[#3f3a34] border border-solid border-black/10'
}

function RecordingRunsView({ materials, isDark, onShowMaterial }: {
  materials: RecordingMaterial[]
  isDark: boolean
  onShowMaterial: (materialId: string) => void
}) {
  const surf = getEchoSurface(isDark)
  const rows: Array<{ m: RecordingMaterial; run: RecordingParseRun }> = []
  for (const m of materials) {
    if (m.sourceType === 'text' || m.provider === 'fixture') continue
    if (m.parseRuns?.length) {
      for (const run of m.parseRuns) rows.push({ m, run })
    } else {
      const asrProvider = inferAsrProvider(m)
      if (!asrProvider) continue
      const status: RecordingParseRun['status'] = m.status === 'ready' ? 'ready' : m.status === 'failed' ? 'failed' : m.status === 'canceled' ? 'canceled' : 'running'
      rows.push({
        m,
        run: {
          id: `legacy-${m.id}`, startedAt: m.createdAt, asrProvider, provider: m.provider, model: m.model,
          status, ...(m.errorMessage ? { errorMessage: m.errorMessage } : {}),
        },
      })
    }
  }
  rows.sort((a, b) => b.run.startedAt.localeCompare(a.run.startedAt))
  const statusText = (s: RecordingParseRun['status']) => s === 'ready' ? '解析成功' : s === 'failed' ? '解析失败' : s === 'canceled' ? '已取消' : '进行中'

  return (
    <div data-testid="echo-recording-runs-panel" className="space-y-3">
      <div className={`text-xs ${surf.muted}`}>每次导入、重试或切换技术重新解析都会追加一条记录，不会覆盖历史流水（共 {rows.length} 次）。</div>
      {rows.length === 0 && <div style={surf.cardStyle} className={`rounded-xl p-6 text-xs text-center ${surf.muted}`}>还没有录音解析记录。去「录音库」上传一段录音试试。</div>}
      {rows.map(({ m, run }) => {
        const tech = describeRecordingTech({ ...m, asrProvider: run.asrProvider, provider: run.provider, model: run.model })
        const costMs = run.finishedAt ? new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime() : 0
        return (
          <div key={run.id} data-testid={`echo-recording-run-${run.id}`} style={surf.cardStyle} className={`rounded-xl px-4 py-3 border ${isDark ? 'border-white/10' : 'border-black/5'} space-y-1.5`}>
            <div className="flex items-center justify-between gap-3">
              <div className={`text-sm font-semibold ${surf.text}`}>{m.title}</div>
              <span data-testid={`echo-recording-run-status-${run.id}`} className={`text-xs ${run.status === 'failed' ? 'text-[#d97757]' : run.status === 'ready' ? (isDark ? 'text-[#9ed1b1]' : 'text-[#4d7f62]') : surf.muted}`}>{statusText(run.status)}</span>
            </div>
            <div className={`text-xs ${surf.text}`}>{tech.label}{run.model ? ` · ${run.model}` : ''}</div>
            <div className={`text-[11px] ${surf.muted}`}>
              {new Date(run.startedAt).toLocaleString('zh-CN', { hour12: false })}
              {costMs > 0 ? ` · 耗时 ${(costMs / 1000).toFixed(1)} 秒` : ''}
              {run.segmentCount != null ? ` · ${run.segmentCount} 句` : ''}
              {run.speakerCount != null ? ` · ${run.speakerCount} 位说话人` : ''}
            </div>
            {run.errorMessage && <div className="text-xs text-[#d97757]">{run.errorMessage}</div>}
            <button
              type="button"
              data-testid={`echo-recording-run-open-${run.id}`}
              onClick={() => onShowMaterial(m.id)}
              className={`text-xs bg-transparent border-none cursor-pointer p-0 ${surf.accent}`}
            >查看录音与逐字稿 ›</button>
          </div>
        )
      })}
    </div>
  )
}

export function EchoMaterialsPanel() {
  const materials = useEchoStore(s => s.materials)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const surf = getEchoSurface(isAcademic)
  const pickAudio = useEchoStore(s => s.pickAudio)
  const useFixture = useEchoStore(s => s.useFixture)
  const importText = useEchoStore(s => s.importText)
  const ingestBytes = useEchoStore(s => s.ingestBytes)
  const onboardingDone = useEchoStore(s => s.onboardingStatus === 'completed')
  const [textOpen, setTextOpen] = useState(false)
  const [txt, setTxt] = useState('')
  const [title, setTitle] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [subTab, setSubTab] = useState<'library' | 'runs'>('library')
  const [areaFilter, setAreaFilter] = useState<string>('全部')
  const hasMaterials = materials.length > 0
  const [recording, setRecording] = useState(false)
  const [micError, setMicError] = useState('')
  const recRef = useRef<MediaRecorder | null>(null)

  const startMic = async () => {
    if (!onboardingDone) return
    setMicError('')
    if (recording) { recRef.current?.stop(); setRecording(false); return }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const rec = new MediaRecorder(stream)
      const chunks: BlobPart[] = []
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop())
        const buf = new Uint8Array(await new Blob(chunks, { type: 'audio/webm' }).arrayBuffer())
        await ingestBytes(Array.from(buf), '.webm', '现场录音')
      }
      recRef.current = rec
      rec.start()
      setRecording(true)
      } catch { setRecording(false); setMicError('无法访问麦克风（权限被拒绝或设备占用），可改用「选择音频文件」或「导入转写文字」') }
  }

  useEffect(() => () => {
    const rec = recRef.current
    if (rec) {
      rec.ondataavailable = null
      rec.onstop = null
      if (rec.state !== 'inactive') rec.stop()
      rec.stream.getTracks().forEach(t => t.stop())
    }
  }, [])

  useEffect(() => {
    if (!textOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setTextOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [textOpen])

  useEffect(() => {
    const consumeFlag = () => {
      try { sessionStorage.removeItem('sp.echo.openTextImport') } catch { /* ignore */ }
      setTextOpen(true)
      window.setTimeout(() => document.querySelector<HTMLInputElement>('[data-testid="echo-materials-import-title"]')?.focus(), 60)
    }
    try { if (sessionStorage.getItem('sp.echo.openTextImport') === '1') consumeFlag() } catch { /* ignore */ }
    window.addEventListener('echo:open-material-text-import', consumeFlag)
    return () => window.removeEventListener('echo:open-material-text-import', consumeFlag)
  }, [])

  const busy = materials.filter(m => ['queued', 'transcoding', 'transcribing', 'summarizing'].includes(m.status))
  const attention = materials.filter(m => m.status === 'failed' || m.status === 'canceled')
  const ready = materials.filter(m => m.status === 'ready')
  const filteredReady = areaFilter === '全部' ? ready : ready.filter(m => m.primaryArea === areaFilter || m.areas?.includes(areaFilter))
  const shownReady = showAll ? filteredReady : filteredReady.slice(0, 8)

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-10 pt-4 pb-10" data-testid="echo-materials-panel">
      <div className="max-w-[820px] mx-auto">
        <div className="flex items-start justify-between">
          <div>
            <h2 className={`text-xl font-semibold m-0 ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`}>录音</h2>
            <p className={`text-xs mt-1 mb-4 ${isAcademic ? 'text-parchment/80' : 'text-[#6f6a62]'}`}>原声、逐字稿、听感洞察与每次解析记录都保存在学习库的独立录音目录；转好后可自动交给主助理研判。</p>
          </div>
          <button type="button" data-testid="echo-materials-import-text-btn" disabled={!onboardingDone} onClick={() => { if (!onboardingDone) return; setSubTab('library'); setTextOpen(v => !v) }} className={`text-xs rounded-full px-3 py-1.5 border ${!onboardingDone ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'} ${isAcademic ? `${surf.secondaryBtn} border-white/15` : 'text-[#5f5952] bg-[#faf8f4] border-black/10'}`}>导入转写文字</button>
        </div>

        <div className="flex items-center gap-2 mb-4" role="tablist" aria-label="录音页子标签">
          <button type="button" role="tab" aria-selected={subTab === 'library'} data-testid="echo-recording-subtab-library" onClick={() => setSubTab('library')} className={`text-xs px-3 py-1.5 rounded-full border-none cursor-pointer ${subTab === 'library' ? surf.primaryBtn : `${surf.secondaryBtn} ${isAcademic ? 'text-parchment/80' : ''}`}`}>录音库</button>
          <button type="button" role="tab" aria-selected={subTab === 'runs'} data-testid="echo-recording-subtab-runs" onClick={() => setSubTab('runs')} className={`text-xs px-3 py-1.5 rounded-full border-none cursor-pointer ${subTab === 'runs' ? surf.primaryBtn : `${surf.secondaryBtn} ${isAcademic ? 'text-parchment/80' : ''}`}`}>解析记录</button>
        </div>

        {subTab === 'runs' ? (
          <RecordingRunsView
            materials={materials}
            isDark={isAcademic}
            onShowMaterial={id => {
              materialOpenCache.add(id)
              setAreaFilter('全部')
              setSubTab('library')
              window.setTimeout(() => window.dispatchEvent(new CustomEvent('echo:open-material', { detail: { id } })), 30)
            }}
          />
        ) : (
        <>
        <details data-testid="echo-materials-action-guide" className={`mb-4 text-xs ${isAcademic ? 'text-[#d8c9b2]' : 'text-[#6f6a62]'}`}>
          <summary className={`cursor-pointer text-xs select-none ${isAcademic ? 'text-[#d8c9b2]' : 'text-[#6f6a62]'}`}>「引用 / 挂载 / 整理成卡 / 聊聊这段」有什么区别？</summary>
          <div style={surf.cardStyle} className={`mt-2 rounded-xl px-4 py-3 space-y-1.5 leading-relaxed ${isAcademic ? 'border border-solid border-white/10' : 'bg-[#faf8f4] border border-solid border-black/5 text-[#4b4741]'}`}>
            <div><b>引用</b>：展开「看逐句转写」后点每句右侧的「引用」，只带这句原话和出处进引用 chip，可连续挑多句。</div>
            <div><b>挂载</b>：点素材行的「挂载」（或对话 + 菜单），把整段转写挂到当前输入框随下一条消息发出，不生成卡片。</div>
            <div><b>整理成卡</b>：点「整理成卡」让 Agent 提炼事件卡与待办，保存在下方「整理产出」。</div>
            <div><b>聊聊这段</b>：点「聊聊这段 →」挂载这段录音并直接进入对话开聊。</div>
          </div>
        </details>

        {!onboardingDone && (
          <div data-testid="echo-materials-onboarding-hint" className={`mb-2 text-xs ${surf.muted}`}>请完成 onboarding 后导入</div>
        )}
        <div
          data-testid="echo-materials-dropzone"
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); e.stopPropagation(); if (!onboardingDone) return; const paths = Array.from(e.dataTransfer.files).map(f => ipc.getPathForFile(f)).filter(Boolean); if (paths.length) void useEchoStore.getState().ingestPaths(paths) }}
          style={surf.cardStyle}
          className={`rounded-2xl border-[1.5px] border-dashed ${isAcademic ? '' : 'border-black/15 bg-[#faf8f4]'} ${hasMaterials ? "py-3.5 px-5 mb-5" : "py-7 text-center mb-7"}`}
        >
          <div className={hasMaterials ? 'flex flex-wrap items-center gap-x-3 gap-y-1' : ''}>
            <div className={`${hasMaterials ? 'text-sm' : 'text-[15px]'} font-semibold ${surf.text}`}>把录音文件丢到这里</div>
            <div className={`text-xs ${surf.muted}`}>支持 mp3 / m4a / wav / webm · {hasMaterials ? '直接拖进窗口即可批量导入' : '可多选批量排队 · 直接拖到窗口任意位置也可以'}</div>
          </div>
          <div className={`flex flex-wrap items-center justify-start gap-2 ${hasMaterials ? '' : 'mt-4'}`}>
            <button type="button" data-testid="echo-materials-pick-audio" disabled={!onboardingDone} onClick={() => { if (onboardingDone) void pickAudio() }} className={`${hasMaterials ? "text-xs px-3 py-1.5" : "text-xs px-4 py-2"} rounded-full ${surf.primaryBtn} border-none ${!onboardingDone ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'}`}>选择音频文件</button>
            <button type="button" data-testid="echo-materials-mic-btn" disabled={!onboardingDone} onClick={() => { if (onboardingDone) void startMic() }} className={`${hasMaterials ? 'text-xs px-3 py-1.5' : 'text-xs px-4 py-2'} rounded-full border-none ${!onboardingDone ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'} ${recording ? 'bg-[#a84627] text-white' : surf.secondaryBtn}`}>{recording ? '■ 结束并转写' : '录一段录音'}</button>
            <button type="button" data-testid="echo-materials-fixture" disabled={!onboardingDone} onClick={() => { if (onboardingDone) void useFixture('meeting') }} className={`${hasMaterials ? "text-xs px-3 py-1.5" : "text-xs px-4 py-2"} rounded-full ${surf.secondaryBtn} border-none ${!onboardingDone ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'}`}>载入示例会议</button>
            <button type="button" data-testid="echo-materials-fixture-cafe" disabled={!onboardingDone} onClick={() => { if (onboardingDone) void useFixture('cafe') }} className={`${hasMaterials ? "text-xs px-3 py-1.5" : "text-xs px-4 py-2"} rounded-full ${surf.secondaryBtn} border-none ${!onboardingDone ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'}`}>载入示例咖啡馆</button>
          </div>
        </div>
        {micError && <div data-testid="echo-materials-mic-hint" className={`text-xs mb-4 -mt-3 ${isAcademic ? 'text-[#ff9d8a]' : 'text-[#b04a3a]'}`}>{micError}</div>}

        {textOpen && (
          <div style={surf.cardStyle} className={`mb-6 rounded-xl p-4 ${surf.cardClass}`}>
            <input data-testid="echo-materials-import-title" value={title} onChange={e => setTitle(e.target.value)} placeholder="给这段转写起个标题（可选）" className={`w-full text-sm rounded-md px-2.5 py-2 mb-2 outline-none focus:border-[#c96445]/50 focus:ring-0 ${surf.inputClass}`} />
            <textarea data-testid="echo-materials-import-textarea" value={txt} onChange={e => setTxt(e.target.value)} rows={4} placeholder="粘贴转写文字…" className={`w-full text-sm rounded-lg p-2.5 outline-none focus:border-[#c96445]/50 focus:ring-0 ${surf.inputClass}`} />
            <div className="flex items-center gap-3 mt-2">
              <button type="button" data-testid="echo-materials-import-save" disabled={!onboardingDone || !txt.trim()} onClick={async () => { if (!onboardingDone) return; await importText(txt, title || undefined); setTxt(''); setTextOpen(false) }} className={`text-xs px-3 py-1.5 rounded-full disabled:opacity-40 border-none cursor-pointer ${surf.primaryBtn}`}>保存为素材</button>
              <button type="button" onClick={() => setTextOpen(false)} className={`text-xs px-2 py-1 bg-transparent border-none cursor-pointer ${surf.sub}`}>取消</button>
            </div>
          </div>
        )}

        {materials.length === 0 && (
          <div className="py-10 text-center">
            <div className={`text-xs mb-6 ${isAcademic ? 'text-parchment/75' : 'text-[#6f6a62]'}`}>还没有录音素材。可以点上方「载入示例会议」先体验，或拖一段你自己的录音进来。</div>
          </div>
        )}

        {busy.length > 0 && (
          <div className="mb-6" data-testid="echo-materials-busy">
            <div className={`flex items-center gap-2 text-xs font-medium mb-2 px-1 ${surf.accent}`}><span className="w-1.5 h-1.5 rounded-full bg-[#c96445]" />正在处理</div>
            <div style={surf.cardStyle} className={`rounded-xl px-4 shadow-sm ${surf.cardClass}`}>{busy.map(m => <MaterialRow key={m.id} m={m} />)}</div>
          </div>
        )}

        {attention.length > 0 && (
          <div className="mb-6" data-testid="echo-materials-needs-attention">
            <div className={`flex items-center gap-2 text-xs font-medium mb-2 px-1 ${surf.text}`}><span className="w-1.5 h-1.5 rounded-full bg-[#d97757]" />需要处理（{attention.length}）</div>
            <div style={surf.cardStyle} className={`rounded-xl px-4 shadow-sm ${surf.cardClass}`}>{attention.map(m => <MaterialRow key={m.id} m={m} />)}</div>
          </div>
        )}

        {ready.length > 0 && (
          <div>
            <div className={`flex items-center gap-2 text-xs font-medium mb-2 px-1 ${isAcademic ? 'text-parchment/75' : 'text-[#6f6a62]'}`}><span className="w-1.5 h-1.5 rounded-full bg-[#8ab598]" />已就绪（{ready.length}）</div>
            <div className="flex flex-wrap items-center gap-1.5 mb-2 px-1" data-testid="echo-recording-area-filters">
              {(['全部', '工作', '学习', '写作', '生活'] as const).map(a => (
                <button key={a} type="button" data-testid={`echo-recording-area-filter-${a}`} onClick={() => setAreaFilter(a)} className={`text-[11px] px-2.5 py-1 rounded-full border-none cursor-pointer ${areaFilter === a ? surf.primaryBtn : `${surf.secondaryBtn} ${isAcademic ? 'text-parchment/80' : ''}`}`}>{a}</button>
              ))}
            </div>
            <div style={surf.cardStyle} className={`rounded-xl px-4 shadow-sm ${surf.cardClass}`}>
              {shownReady.map(m => <MaterialRow key={m.id} m={m} />)}
              {shownReady.length === 0 && <div className={`py-4 text-xs ${surf.muted}`}>该分区下还没有已就绪的录音。</div>}
              {filteredReady.length > 8 && (
                <button type="button" data-testid="echo-materials-show-more" onClick={() => setShowAll(v => !v)} className={`w-full text-left py-3 text-xs bg-transparent border-none cursor-pointer ${surf.muted}`}>{showAll ? '收起' : `显示更多 (${filteredReady.length - 8})`}</button>
              )}
            </div>
          </div>
        )}

        <EchoOrganizedSection />
        </>
        )}
      </div>
    </div>
  )
}

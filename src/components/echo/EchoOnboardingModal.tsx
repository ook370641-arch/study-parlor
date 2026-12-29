import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ipc } from '@/lib/ipc'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { getEchoSurface } from '@/lib/echo-surface'
import { ECHO_ONBOARDING_STORAGE_KEY } from '@/lib/echo-reset-client'

const ACTIVE_AUDIO_STATUSES = new Set(['queued', 'transcoding', 'transcribing', 'summarizing'])

function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])')).filter(
    el => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true',
  )
}

function readOnboardingDone(): boolean {
  try { return globalThis.localStorage?.getItem(ECHO_ONBOARDING_STORAGE_KEY) === '1' } catch { return false }
}

export function EchoOnboardingModal() {
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const surface = getEchoSurface(isAcademic)
  const onboardingOpen = useEchoStore(s => s.onboardingOpen)
  const materials = useEchoStore(s => s.materials)
  const editorOpen = useEchoTeamStore(s => s.editorOpen)
  const teamReady = useEchoTeamStore(s => s.initialized || s.agents.length > 0)

  const [dismissed, setDismissed] = useState(false)
  const [doneStored, setDoneStored] = useState(readOnboardingDone)
  const visible = (onboardingOpen || (!dismissed && !doneStored && teamReady)) && !editorOpen

  const cardRef = useRef<HTMLDivElement | null>(null)
  const nameInputRef = useRef<HTMLInputElement | null>(null)

  const [name, setName] = useState('')
  const [specialty, setSpecialty] = useState('')
  const [agentBusy, setAgentBusy] = useState(false)
  const [agentError, setAgentError] = useState('')
  const [created, setCreated] = useState<{ id: string; name: string } | null>(null)

  const [batchIds, setBatchIds] = useState<string[]>([])
  const [audioBusy, setAudioBusy] = useState(false)
  const [audioError, setAudioError] = useState('')

  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'done' | 'error'>('idle')

  const closeOnboarding = useCallback(() => {
    try { globalThis.localStorage?.setItem(ECHO_ONBOARDING_STORAGE_KEY, '1') } catch { /* ignore */ }
    setDismissed(true)
    setDoneStored(true)
    useEchoStore.getState().setOnboardingOpen(false)
  }, [])

  useEffect(() => {
    if (!visible) return
    const prevActive = document.activeElement as HTMLElement | null
    const t = window.setTimeout(() => {
      const root = cardRef.current
      if (!root) return
      const target = nameInputRef.current || getFocusable(root)[0]
      target?.focus()
    }, 0)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      closeOnboarding()
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.clearTimeout(t)
      window.removeEventListener('keydown', onKey, true)
      if (prevActive && prevActive.isConnected && typeof prevActive.focus === 'function') prevActive.focus()
    }
  }, [visible, closeOnboarding])

  if (!visible) return null

  const cardClass = `rounded-xl border border-solid mt-2.5 px-3.5 py-2.5 ${
    isAcademic ? 'bg-[rgba(255,255,255,0.035)] border-[rgba(232,213,183,0.11)]' : surface.innerClass
  }`
  const badgeBase = 'w-[18px] h-[18px] rounded-full text-[11px] inline-flex items-center justify-center shrink-0'
  const badgeIdle = `${badgeBase} bg-[rgba(200,100,69,0.22)] text-[#f3a78a]`
  const badgeOk = `${badgeBase} bg-emerald-500/20 text-emerald-300`
  const primaryBtn = 'rounded-[7px] px-3 py-1.5 text-xs bg-[#a84627] hover:bg-[#b64d2b] text-white border-none cursor-pointer whitespace-nowrap disabled:opacity-60'
  const secondaryBtn = `rounded-[7px] px-3 py-1.5 text-xs border border-solid cursor-pointer whitespace-nowrap ${
    isAcademic ? 'bg-transparent text-[#cbbba4] border-[rgba(232,213,183,0.2)]' : 'bg-transparent text-[#5f5348] border-black/15'
  }`
  const linkCls = `text-xs bg-transparent border-none cursor-pointer p-0 whitespace-nowrap ${surface.accent}`
  const mutedCls = `text-[11px] ${isAcademic ? 'text-[#9c8c78]' : surface.muted}`

  const createHelper = async () => {
    if (agentBusy) return
    const trimmedName = name.trim()
    const trimmedSpec = specialty.trim()
    if (!trimmedName) { setAgentError('请先填名字'); return }
    setAgentBusy(true)
    setAgentError('')
    try {
      const ok = await useEchoTeamStore.getState().upsertAgent({
        name: trimmedName,
        specialty: trimmedSpec,
        soul: trimmedSpec ? `擅长${trimmedSpec}，帮我处理相关事务。` : '',
        skillNames: ['parlor-notes', 'parlor-books'],
        harness: 'codex',
      })
      if (!ok) {
        setAgentError(useEchoTeamStore.getState().lastAgentError || '创建失败，换个名字试试')
        return
      }
      const agents = useEchoTeamStore.getState().agents
      const found = agents.find(a => !a.isMain && a.name === trimmedName)
        || agents.find(a => !a.isMain && a.name.toLowerCase() === trimmedName.toLowerCase())
      setCreated({ id: found?.id || '', name: trimmedName })
    } catch (e) {
      setAgentError((e as Error)?.message || '创建失败，换个名字试试')
    } finally {
      setAgentBusy(false)
    }
  }

  const pickAudio = async () => {
    if (audioBusy) return
    setAudioBusy(true)
    setAudioError('')
    try {
      const res = await useEchoStore.getState().pickAudio()
      if (res.materialIds?.length) setBatchIds(res.materialIds)
      else if (res.failed?.length) setAudioError(res.failed[0].reason || '导入失败，换一段音频试试')
    } catch (e) {
      setAudioError((e as Error)?.message || '导入失败，换一段音频试试')
    } finally {
      setAudioBusy(false)
    }
  }

  const tryFixture = async () => {
    if (audioBusy) return
    setAudioBusy(true)
    setAudioError('')
    try {
      const m = await useEchoStore.getState().useFixture('meeting')
      if (m?.id) setBatchIds([m.id])
    } catch (e) {
      setAudioError((e as Error)?.message || '示例录音载入失败，请稍后再试')
    } finally {
      setAudioBusy(false)
    }
  }

  const batchMaterials = batchIds.length ? materials.filter(m => batchIds.includes(m.id)) : []
  const audioProcessing = batchIds.length > 0
    && (batchMaterials.length === 0 || batchMaterials.some(m => ACTIVE_AUDIO_STATUSES.has(m.status)))
  const audioReady = batchIds.length > 0 && batchMaterials.length >= batchIds.length
    && batchMaterials.every(m => m.status === 'ready')
  const audioFailedCount = batchMaterials.filter(m => m.status === 'failed').length

  const syncNow = async () => {
    if (syncState === 'syncing') return
    setSyncState('syncing')
    try {
      const r = await ipc.echoBriefingSyncNow()
      setSyncState(r?.error ? 'error' : 'done')
    } catch {
      setSyncState('error')
    }
  }
  const syncLabel = syncState === 'syncing' ? '同步中…'
    : syncState === 'done' ? '✓ 已同步'
    : syncState === 'error' ? '同步失败，可稍后再试'
    : '立即同步'

  return createPortal(
    <div
      className="fixed inset-0 z-[70] bg-black/55 flex items-center justify-center p-4"
      data-testid="echo-onboarding-overlay"
      onMouseDown={e => { if (e.target === e.currentTarget) closeOnboarding() }}
    >
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="echo-onboarding-title"
        data-testid="echo-onboarding-modal"
        style={isAcademic ? { ...surface.cardStyle, backgroundColor: 'rgba(27,20,14,0.96)' } : surface.cardStyle}
        className={`${surface.cardClass} rounded-2xl w-[520px] max-w-[92vw] px-5 pt-4 pb-4 shadow-2xl ${surface.text}`}
        onClick={e => e.stopPropagation()}
        onKeyDown={e => {
          if (e.key !== 'Tab' || !cardRef.current) return
          const items = getFocusable(cardRef.current)
          if (!items.length) return
          const first = items[0], last = items[items.length - 1]
          const active = document.activeElement
          if (e.shiftKey) {
            if (active === first || !cardRef.current.contains(active)) { e.preventDefault(); last.focus() }
          } else if (active === last || !cardRef.current.contains(active)) {
            e.preventDefault()
            first.focus()
          }
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 id="echo-onboarding-title" className={`m-0 text-[16.5px] font-semibold ${isAcademic ? 'text-[#f7ecda]' : surface.text}`}>
              欢迎来到点亮灯火
            </h3>
            <p className={`m-0 mt-1 text-xs ${isAcademic ? 'text-[#bfae97]' : surface.muted}`}>
              主助理已就位，花 1 分钟添个帮手、传段录音试试。
            </p>
          </div>
          <button
            type="button"
            aria-label="关闭"
            data-testid="echo-onboarding-close"
            onClick={closeOnboarding}
            className={`bg-transparent border-none cursor-pointer text-base leading-none p-0.5 ${isAcademic ? 'text-[#9c8c78] hover:text-[#d8c9b2]' : 'text-[#8b857c]'}`}
          >✕</button>
        </div>

        {/* 卡 1：添一个小帮手 */}
        <div className={cardClass} data-testid="echo-onboarding-agent-card">
          {created ? (
            <div className="flex items-center justify-between gap-2 text-[12.5px]">
              <span className="flex items-center gap-2 font-semibold" data-testid="echo-onboarding-agent-created">
                <span className={badgeOk}>✓</span>
                <span>已创建「{created.name}」</span>
              </span>
              <span className="flex items-center gap-3">
                <button
                  type="button"
                  data-testid="echo-onboarding-goto-chat"
                  onClick={() => {
                    if (created.id) useEchoTeamStore.getState().selectTarget(created.id)
                    useEchoStore.getState().setTab('chat')
                    closeOnboarding()
                  }}
                  className={linkCls}
                >去私聊 ›</button>
                <button
                  type="button"
                  data-testid="echo-onboarding-adjust-agent"
                  onClick={() => {
                    const agent = useEchoTeamStore.getState().agents.find(a => a.id === created.id)
                    if (agent) useEchoTeamStore.getState().openEditor(agent)
                    closeOnboarding()
                  }}
                  className={`${linkCls} ${isAcademic ? 'text-[#cbbba4]' : surface.muted}`}
                >调整</button>
              </span>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 text-[12.5px]">
                <span className="flex items-center gap-2 font-semibold">
                  <span className={badgeIdle}>1</span>
                  <span>添一个小帮手</span>
                </span>
                <span className={mutedCls}>也可直接在主群说「帮我建个…的 Agent」</span>
              </div>
              <div className="flex items-center gap-2 mt-2.5">
                <input
                  ref={nameInputRef}
                  type="text"
                  value={name}
                  maxLength={20}
                  data-testid="echo-onboarding-agent-name"
                  placeholder="名字（必填）"
                  onChange={e => { setName(e.target.value); if (agentError) setAgentError('') }}
                  className={`w-[140px] shrink-0 rounded-[7px] px-2.5 py-1.5 text-xs outline-none ${surface.inputClass}`}
                />
                <input
                  type="text"
                  value={specialty}
                  maxLength={40}
                  data-testid="echo-onboarding-agent-specialty"
                  placeholder="擅长什么（选填）"
                  onChange={e => setSpecialty(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') void createHelper() }}
                  className={`flex-1 min-w-0 rounded-[7px] px-2.5 py-1.5 text-xs outline-none ${surface.inputClass}`}
                />
                <button
                  type="button"
                  data-testid="echo-onboarding-create-agent"
                  disabled={agentBusy}
                  onClick={() => void createHelper()}
                  className={primaryBtn}
                >{agentBusy ? '创建中…' : '创建'}</button>
              </div>
              {agentError && (
                <div className="mt-1.5 text-[11px] text-[#e08a86]" data-testid="echo-onboarding-agent-error">{agentError}</div>
              )}
            </>
          )}
        </div>

        {/* 卡 2：传一段录音 */}
        <div className={cardClass} data-testid="echo-onboarding-audio-card">
          <div className="flex items-center justify-between gap-2 text-[12.5px]">
            <span className="flex items-center gap-2 font-semibold">
              <span className={audioReady ? badgeOk : badgeIdle}>{audioReady ? '✓' : '2'}</span>
              <span>传一段录音</span>
            </span>
            <span className={audioProcessing ? 'text-xs text-[#f2a487]' : mutedCls}>
              {audioProcessing ? '转写中…' : '默认本地离线转写 · 无需 Key'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 mt-2.5">
            <button
              type="button"
              data-testid="echo-onboarding-pick-audio"
              disabled={audioBusy}
              onClick={() => void pickAudio()}
              className={primaryBtn}
            >选择音频文件</button>
            <button
              type="button"
              data-testid="echo-onboarding-use-fixture"
              disabled={audioBusy}
              onClick={() => void tryFixture()}
              className={secondaryBtn}
            >试试示例录音</button>
            <span className={`${mutedCls} ml-auto`}>支持 mp3 / m4a / wav，也可拖进窗口</span>
          </div>
          {audioProcessing && (
            <div className={`mt-2 text-[11px] ${isAcademic ? 'text-[#f2a487]' : surface.accent}`} data-testid="echo-onboarding-audio-status">
              转写中…（可先去忙别的）
            </div>
          )}
          {!audioProcessing && audioReady && (
            <div className={`mt-2 text-[11px] ${isAcademic ? 'text-emerald-300' : 'text-emerald-700'}`} data-testid="echo-onboarding-audio-status">
              已就绪，主助理会在主群汇报重点
            </div>
          )}
          {!audioProcessing && !audioReady && audioFailedCount > 0 && (
            <div className="mt-2 text-[11px] text-[#e08a86]" data-testid="echo-onboarding-audio-status">
              {audioFailedCount} 段录音转写失败，可到录音页重试
            </div>
          )}
          {audioError && (
            <div className="mt-2 text-[11px] text-[#e08a86]" data-testid="echo-onboarding-audio-error">{audioError}</div>
          )}
        </div>

        {/* 卡 3：夜航简报联通 */}
        <div className={cardClass} data-testid="echo-onboarding-sync-card">
          <div className="flex items-center justify-between gap-2 text-[12.5px]">
            <span className="flex items-center gap-2 font-semibold">
              <span className={badgeOk}>✓</span>
              <span>夜航简报数据已自动联通</span>
            </span>
            <button
              type="button"
              data-testid="echo-onboarding-sync"
              disabled={syncState === 'syncing'}
              onClick={() => void syncNow()}
              className={`${linkCls} disabled:opacity-60 ${syncState === 'error' ? 'text-[#e08a86]' : ''}`}
            >{syncLabel}</button>
          </div>
          <p className={`m-0 mt-1.5 text-xs ${isAcademic ? 'text-[#bfae97]' : surface.muted}`}>
            Agent 可直接查学习笔记、书籍、写作与 A 社博客（只读），自动跟进简报变化。
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 mt-3.5">
          <button type="button" data-testid="echo-onboarding-skip" onClick={closeOnboarding} className={secondaryBtn}>跳过</button>
          <button type="button" data-testid="echo-onboarding-enter" onClick={closeOnboarding} className={primaryBtn}>进入灯火</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

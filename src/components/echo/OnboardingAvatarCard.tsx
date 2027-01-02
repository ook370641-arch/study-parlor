import { useEffect, useRef, useState } from 'react'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { ipc } from '@/lib/ipc'
import { resolveBuiltinAvatarId } from '@/lib/echo-onboarding-avatar-card'
import { EchoAvatar, ECHO_AVATARS, getEchoAvatar } from './EchoAvatar'

const SANS_FONT = '"Source Han Sans SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif'

export function OnboardingAvatarCard({ isAcademic: isAcademicProp }: { isAcademic?: boolean }) {
  const themeAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const isAcademic = isAcademicProp ?? themeAcademic
  const snapshot = useEchoStore(s => s.onboardingSnapshot)
  const assistantName = snapshot?.assistantName?.trim() || '主助理'
  const currentBuiltinId = resolveBuiltinAvatarId(snapshot?.avatarId)

  const [previewId, setPreviewId] = useState(currentBuiltinId)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [compact, setCompact] = useState(false)
  const submittingRef = useRef(false)
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => { setPreviewId(currentBuiltinId) }, [currentBuiltinId])
  useEffect(() => {
    const el = rootRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect?.width ?? el.getBoundingClientRect().width
      if (w > 0) setCompact(w < 500)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  if (!snapshot || snapshot.state.status === 'completed') return null

  if (snapshot.state.avatarConfirmed) {
    const confirmedAvatar = getEchoAvatar(snapshot.avatarId)
    const label = snapshot.avatarPath ? '自定义头像' : confirmedAvatar.label
    return (
      <div
        data-testid="echo-onboarding-avatar-confirmed"
        style={{ fontFamily: SANS_FONT }}
        className={`mt-1 inline-flex items-center gap-2.5 rounded-xl border px-3 py-1.5 text-[12px] leading-5 ${
          isAcademic
            ? 'bg-[#d97757]/[0.10] border-[rgba(224,124,88,0.22)] text-[#e8d5b7]'
            : 'bg-[#fbece5]/80 border-[rgba(180,78,45,0.16)] text-[#4b3a2f]'
        }`}
      >
        <EchoAvatar id={snapshot.avatarId} avatarPath={snapshot.avatarPath} size={26} animated={false} state="idle" />
        <span className={`font-semibold ${isAcademic ? 'text-[#91c49f]' : 'text-[#356346]'}`}>✓</span>
        <span>形象已选：{label}</span>
      </div>
    )
  }

  if (!snapshot.state.userConfirmed || !snapshot.state.assistantConfirmed) return null

  const selected = getEchoAvatar(previewId)

  const handleConfirm = async () => {
    if (submittingRef.current) return
    submittingRef.current = true
    setSubmitting(true)
    setErrorMsg(null)
    try {
      const res = await ipc.echoConfirmOnboardingAvatar(previewId)
      if (!res?.ok || !res.snapshot) {
        setErrorMsg(res?.error || '头像保存失败，请重试或直接在下方告诉我')
        submittingRef.current = false
        setSubmitting(false)
        return
      }
      useEchoStore.getState().applyOnboardingSnapshot(res.snapshot)
      const opt = getEchoAvatar(previewId)
      try {
        const p = useEchoTeamStore.getState().send({ textOverride: `就用${opt.label}吧` })
        void Promise.resolve(p).then(ok => {
          if (ok === false) {
            useStore.getState().showToast?.('头像已换好，等助理说完这句会继续')
          }
        }).catch(() => {})
      } catch { /* 头像已落盘收口，通知 Codex 失败不阻塞卡片 */ }
      submittingRef.current = false
      setSubmitting(false)
    } catch (e) {
      setErrorMsg((e as Error)?.message || '头像保存失败，请重试')
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const tileClass = (active: boolean) => active
    ? isAcademic
      ? 'border-[#e07c58]/80 bg-[#d97757]/[0.14] shadow-[0_0_0_2px_rgba(224,124,88,0.14)]'
      : 'border-[#b44e2d]/65 bg-[#fbece5] shadow-[0_0_0_2px_rgba(180,78,45,0.08)]'
    : isAcademic
      ? 'border-parchment/[0.09] bg-white/[0.03] hover:border-parchment/25 hover:bg-white/[0.06]'
      : 'border-[rgba(74,52,32,0.09)] bg-[#faf6ee] hover:border-[rgba(74,52,32,0.24)] hover:bg-[#f5efe5]'

  const renderTiles = (size: number) => (
    <div className={`grid grid-cols-4 ${compact ? 'gap-2' : 'flex-1 min-w-0 gap-2.5'}`}>
      {ECHO_AVATARS.map(a => {
        const active = a.id === previewId
        return (
          <button
            key={a.id}
            type="button"
            data-testid={`onboarding-avatar-tile-${a.defaultName}`}
            data-avatar-id={a.id}
            aria-pressed={active}
            title={a.label}
            disabled={submitting}
            onClick={() => { setErrorMsg(null); setPreviewId(a.id) }}
            className={`font-sans flex flex-col items-center justify-center gap-1 rounded-xl border cursor-pointer transition-all ${compact ? 'px-1 py-1.5' : 'px-1 py-2.5'} ${tileClass(active)} ${submitting ? 'opacity-70 cursor-wait' : ''}`}
          >
            <EchoAvatar id={a.id} size={size} animated={false} state="idle" />
            <span className={`text-[11.5px] leading-4 ${isAcademic ? 'text-parchment/85' : 'text-[#4b3f34]'}`}>{a.defaultName}</span>
          </button>
        )
      })}
    </div>
  )

  const renderConfirmBtn = (fullWidth: boolean) => (
    <button
      type="button"
      data-testid="onboarding-avatar-confirm-btn"
      disabled={submitting}
      onClick={() => { void handleConfirm() }}
      className={`font-sans rounded-lg text-[13px] font-semibold border-none cursor-pointer transition-all bg-ember text-ink hover:brightness-105 active:translate-y-px disabled:opacity-75 disabled:cursor-wait ${fullWidth ? 'w-full h-9 mt-3' : 'h-9 px-5 shrink-0'}`}
    >
      {submitting ? '已选，写入中…' : '就用这张'}
    </button>
  )

  return (
    <div
      ref={rootRef}
      data-testid="echo-onboarding-avatar-card"
      style={{
        fontFamily: SANS_FONT,
        ...(isAcademic
          ? {
              backgroundColor: 'rgba(32,24,18,0.90)', border: '1px solid rgba(245,226,199,0.12)',
              boxShadow: '0 8px 24px rgba(0,0,0,0.24)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)',
            }
          : {
              backgroundColor: '#fffdf9', border: '1px solid rgba(74,52,32,0.10)',
              boxShadow: '0 6px 20px rgba(64,45,25,0.05)',
            }),
      }}
      className={`mt-1 w-full max-w-[86%] rounded-[14px] font-sans ${compact ? 'p-3.5' : 'px-[18px] py-4'}`}
    >
      <div className={`text-[11.5px] font-medium tracking-[1px] ${isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}`}>开灯设置 · 头像</div>
      <div className={`font-semibold mt-0.5 ${compact ? 'text-[15px] mb-3' : 'text-[16px] mb-3.5'} ${isAcademic ? 'text-[#f3e7d3]' : 'text-[#29231d]'}`}>
        给 {assistantName} 挑一张头像
      </div>

      {compact ? (
        <div className="flex flex-col gap-3">
          <div
            className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${isAcademic ? 'bg-black/20 border-parchment/[0.08]' : 'bg-[#faf6ee] border-[rgba(74,52,32,0.08)]'}`}
          >
            <div data-testid="onboarding-avatar-preview-image" className="w-16 h-16 shrink-0 rounded-full flex items-center justify-center" style={{ background: 'radial-gradient(circle, rgba(217,119,87,0.22) 0%, rgba(217,119,87,0) 72%)' }}>
              <EchoAvatar id={selected.id} size={64} animated={false} state="idle" />
            </div>
            <div className="flex-1 min-w-0 text-left">
              <div data-testid="onboarding-avatar-preview-name" className={`text-[14px] font-semibold truncate ${isAcademic ? 'text-[#f3e7d3]' : 'text-[#29231d]'}`}>{assistantName}</div>
              <div data-testid="onboarding-avatar-preview-label" className={`mt-0.5 text-[11.5px] leading-4 ${isAcademic ? 'text-parchment/60' : 'text-[#7c7064]'}`}>{selected.label}</div>
            </div>
            {renderConfirmBtn(false)}
          </div>
          {renderTiles(38)}
        </div>
      ) : (
        <div className="flex items-stretch gap-4">
          {renderTiles(46)}
          <div className={`w-[184px] shrink-0 rounded-xl border px-3 py-3 flex flex-col items-center justify-between text-center ${isAcademic ? 'bg-black/20 border-parchment/[0.08]' : 'bg-[#faf6ee] border-[rgba(74,52,32,0.08)]'}`}>
            <div className="flex flex-col items-center">
              <div
                data-testid="onboarding-avatar-preview-image"
                className="w-[104px] h-[104px] rounded-full flex items-center justify-center"
                style={{ background: 'radial-gradient(circle, rgba(217,119,87,0.22) 0%, rgba(217,119,87,0) 72%)' }}
              >
                <EchoAvatar id={selected.id} size={96} animated={false} state="idle" />
              </div>
              <div data-testid="onboarding-avatar-preview-name" className={`mt-1 text-[15px] font-semibold ${isAcademic ? 'text-[#f3e7d3]' : 'text-[#29231d]'}`}>{assistantName}</div>
              <div data-testid="onboarding-avatar-preview-label" className={`mt-1 text-[11.5px] leading-4 ${isAcademic ? 'text-parchment/60' : 'text-[#7c7064]'}`}>{selected.label}</div>
            </div>
            {renderConfirmBtn(true)}
          </div>
        </div>
      )}

      {errorMsg && (
        <div data-testid="onboarding-avatar-error" role="alert" className={`mt-2.5 text-[11.5px] ${isAcademic ? 'text-[#f2a487]' : 'text-[#b04a3a]'}`}>{errorMsg}</div>
      )}
      <div className={`mt-3 text-[11px] leading-4 ${isAcademic ? 'text-parchment/50' : 'text-[#8a7f73]'}`}>
        点玩偶先看效果，选定后点「就用这张」；也可以直接在下方输入框告诉我
      </div>
    </div>
  )
}

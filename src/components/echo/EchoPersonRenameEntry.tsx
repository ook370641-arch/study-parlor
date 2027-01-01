import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { EchoRenamePersonResult, PeopleEntry } from '@shared/echo'
import { useStore } from '@/store'
import { isSpeakerLabel } from '@/lib/echo-person-rename-text'

export type EchoPersonRenameEntryProps = {
  from?: string
  label?: string
  materialId?: string
  cardId?: string
  variant?: 'chip' | 'icon'
  people?: PeopleEntry[]
  onRenamed?: (result: EchoRenamePersonResult) => void
  className?: string
}

const POPOVER_ESTIMATED_HEIGHT = 370
const POPOVER_WIDTH = 304

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

export function EchoPersonRenameEntry({
  from, label, materialId, cardId, variant = 'chip', people, onRenamed, className = '',
}: EchoPersonRenameEntryProps) {
  const briefingTheme = useStore(s => s.briefingTheme)
  const isAcademic = briefingTheme !== 'newspaper'
  const fixedFrom = (from || '').trim()
  const datalistId = useId()
  const btnRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const fromInputRef = useRef<HTMLInputElement>(null)
  const toInputRef = useRef<HTMLInputElement>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [open, setOpen] = useState(false)
  const [fromVal, setFromVal] = useState(from || '')
  const [toVal, setToVal] = useState('')
  const [note, setNote] = useState('')
  const [remember, setRemember] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [savedFeedback, setSavedFeedback] = useState(false)
  const [localRenamedName, setLocalRenamedName] = useState<string | null>(null)
  const [fetchedPeople, setFetchedPeople] = useState<PeopleEntry[]>([])
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null)

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current) }, [])
  useEffect(() => { setLocalRenamedName(null) }, [from, label])

  const computePosition = useCallback(() => {
    const btn = btnRef.current
    if (!btn) return
    const rect = btn.getBoundingClientRect()
    const vw = window.innerWidth || 1024
    const vh = window.innerHeight || 768
    const measuredW = popRef.current?.offsetWidth || 0
    const width = Math.min(measuredW || POPOVER_WIDTH, POPOVER_WIDTH, Math.max(160, vw - 16))
    const height = popRef.current?.offsetHeight || POPOVER_ESTIMATED_HEIGHT
    const belowTop = rect.bottom + 6
    let top: number
    if (belowTop + height <= vh - 8 || rect.top - 6 - height < 8) {
      top = clamp(belowTop, 8, Math.max(8, vh - height - 8))
    } else {
      top = rect.top - 6 - height
    }
    const left = clamp(rect.left, 8, Math.max(8, vw - width - 8))
    setPos({ top, left, width })
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    computePosition()
    const raf = requestAnimationFrame(() => computePosition())
    return () => cancelAnimationFrame(raf)
  }, [open, computePosition])

  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => { (fixedFrom ? toInputRef.current : fromInputRef.current)?.focus() }, 0)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node | null
      if (!target) return
      if (popRef.current?.contains(target) || btnRef.current?.contains(target)) return
      setOpen(false)
    }
    const onResize = () => setOpen(false)
    const onScroll = (e: Event) => {
      if (e.target && popRef.current && popRef.current.contains(e.target as Node)) return
      setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    window.addEventListener('resize', onResize)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      clearTimeout(t)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('scroll', onScroll, true)
    }
  }, [open, fixedFrom])

  const loadPeopleIfNeeded = async () => {
    if (people) return
    const api = typeof window !== 'undefined' ? window.api : undefined
    if (typeof api?.echoListPeople !== 'function') return
    try {
      const list = await api.echoListPeople()
      if (Array.isArray(list)) setFetchedPeople(list)
    } catch { /* 词表拉取失败不阻塞手填 */ }
  }

  const openPopover = () => {
    setFromVal(from || '')
    setToVal('')
    setNote('')
    setRemember(true)
    setError('')
    setOpen(true)
    void loadPeopleIfNeeded()
  }

  const optionNames = Array.from(new Set((people ?? fetchedPeople).map(p => p?.name?.trim()).filter((n): n is string => Boolean(n))))

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    const f = effectiveFrom
    const t = toVal.trim()
    if (!f) { setError('请填写原写法或说话人标签'); return }
    if (!t) { setError('请填写正确名字'); return }
    const api = typeof window !== 'undefined' ? window.api : undefined
    if (typeof api?.echoRenamePerson !== 'function') { setError('当前环境未提供改名接口'); return }
    setSaving(true)
    setError('')
    try {
      const result = await api.echoRenamePerson({
        from: f,
        to: t,
        ...(note.trim() ? { note: note.trim() } : {}),
        rememberAlias: remember,
        ...(materialId ? { materialId } : {}),
        ...(cardId ? { cardId } : {}),
      })
      if (!result.ok) { setError(result.error || '修改失败，请重试'); return }
      setOpen(false)
      setLocalRenamedName(t)
      onRenamed?.(result)
      setSavedFeedback(true)
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => setSavedFeedback(false), 1500)
    } catch (err) {
      setError((err as Error)?.message || '修改失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  const chipCls = isAcademic
    ? 'bg-white/[0.06] border-parchment/20 text-parchment/85 hover:bg-white/[0.11] hover:text-parchment'
    : 'bg-[#f5efe5] border-black/10 text-[#4b433a] hover:bg-[#ebe2d3] hover:text-[#2d261f]'
  const iconCls = isAcademic
    ? 'bg-transparent border-transparent text-parchment/55 hover:bg-white/[0.08] hover:text-parchment/90'
    : 'bg-transparent border-transparent text-[#7a6f63] hover:bg-black/[0.06] hover:text-[#2d261f]'

  const inputCls = isAcademic
    ? 'bg-white/[0.06] border-parchment/20 text-parchment placeholder:text-parchment/40 focus:border-[#e07c58]/70'
    : 'bg-white border-black/15 text-[#2d261f] placeholder:text-[#9a8f82] focus:border-[#c96445]/60'
  const labelCls = isAcademic ? 'text-parchment/80' : 'text-[#4b433a]'
  const mutedCls = isAcademic ? 'text-parchment/60' : 'text-[#7a6f63]'
  const effectiveFrom = fixedFrom || fromVal.trim()
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        data-testid="echo-person-rename-entry"
        data-variant={variant}
        aria-label={variant === 'icon' ? (label || `修正人名${from ? '：' + from : ''}`) : undefined}
        title={variant === 'icon' ? (label || `修正人名${from ? '：' + from : ''}`) : '点击修正人名'}
        onClick={() => { if (open) setOpen(false); else openPopover() }}
        className={variant === 'chip'
          ? `inline-flex shrink-0 items-center justify-center rounded-full border px-2 py-0.5 text-[11.5px] leading-4 cursor-pointer font-sans transition-colors ${savedFeedback ? (isAcademic ? 'text-[#9fc49a] border-[#9fc49a]/30 bg-white/[0.04]' : 'text-[#3f7a44] border-[#3f7a44]/30 bg-[#f2f7f1]') : chipCls} ${className}`
          : `inline-flex shrink-0 items-center justify-center rounded-md border w-6 h-6 cursor-pointer transition-colors ${iconCls} ${className}`}
      >
        {variant === 'icon' ? (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
          </svg>
        ) : savedFeedback ? '已修正' : (localRenamedName ?? label ?? from ?? '修正人名')}
      </button>

      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={popRef}
          data-testid="echo-person-rename-entry-popover"
          role="dialog"
          aria-label="修正人名"
          className={`rounded-[12px] border p-3 shadow-2xl font-sans text-left ${isAcademic ? 'border-parchment/20' : 'border-black/12'}`}
          style={{
            position: 'fixed',
            top: pos?.top ?? -9999,
            left: pos?.left ?? -9999,
            width: pos?.width ?? POPOVER_WIDTH,
            zIndex: 9999,
            backgroundColor: isAcademic ? '#231a14' : '#ffffff',
          }}
        >
          <form onSubmit={onSubmit}>
            <div className={`mb-2.5 text-[12.5px] font-semibold ${labelCls}`}>修正人名</div>

            {fixedFrom ? (
              <div data-testid="echo-person-rename-entry-from-readonly" className={`mb-2.5 text-[12px] leading-5 ${mutedCls}`}>
                {isSpeakerLabel(fixedFrom) ? `将「` : `把「`}<span className={`font-semibold ${labelCls}`}>{fixedFrom}</span>{'」'}{isSpeakerLabel(fixedFrom) ? '映射为' : '改为'}
              </div>
            ) : (
              <label className={`block mb-2 text-[11.5px] ${labelCls}`}>
                <span className="block mb-1">原写法 / 说话人标签</span>
                <input
                  ref={fromInputRef}
                  type="text"
                  data-testid="echo-person-rename-entry-from"
                  value={fromVal}
                  onChange={e => { setFromVal(e.target.value); if (error) setError('') }}
                  placeholder="如：Harver 或 说话人4"
                  className={`w-full rounded-md border px-2 py-1.5 text-[12px] outline-none font-sans ${inputCls}`}
                />
              </label>
            )}
            {isSpeakerLabel(effectiveFrom) && (
              <div data-testid="echo-person-rename-entry-speaker-hint" className={`mb-2 -mt-1 text-[11px] leading-4 ${mutedCls}`}>说话人标签仅对当前录音生效；若这是你本人，正确名字可填「我」</div>
            )}

            <label className={`block mb-2 text-[11.5px] ${labelCls}`}>
              <span className="block mb-1">正确名字</span>
              <input
                ref={toInputRef}
                type="text"
                list={datalistId}
                data-testid="echo-person-rename-entry-to"
                value={toVal}
                onChange={e => { setToVal(e.target.value); if (error) setError('') }}
                placeholder="输入正确名字"
                className={`w-full rounded-md border px-2 py-1.5 text-[12px] outline-none font-sans ${inputCls}`}
              />
              <datalist id={datalistId} data-testid="echo-person-rename-entry-datalist">
                {optionNames.map(n => <option key={n} value={n} />)}
              </datalist>
            </label>

            <label className={`block mb-2 text-[11.5px] ${labelCls}`}>
              <span className="block mb-1">与老板的关系/备注（选填）</span>
              <input
                type="text"
                data-testid="echo-person-rename-entry-note"
                value={note}
                onChange={e => setNote(e.target.value)}
                placeholder="老板的技术合伙人"
                className={`w-full rounded-md border px-2 py-1.5 text-[12px] outline-none font-sans ${inputCls}`}
              />
            </label>

            <label className={`flex items-start gap-1.5 mb-2.5 text-[11.5px] leading-4 cursor-pointer select-none ${labelCls}`}>
              <input
                type="checkbox"
                data-testid="echo-person-rename-entry-remember"
                checked={remember}
                onChange={e => setRemember(e.target.checked)}
                className="mt-0.5 shrink-0 accent-[#d97757]"
              />
              <span>记住这个名字与对应关系，后续录音自动使用</span>
            </label>

            {error && (
              <div role="alert" data-testid="echo-person-rename-entry-error" className={`mb-2 rounded-md px-2 py-1 text-[11.5px] leading-4 break-words ${isAcademic ? 'bg-[#8a3a3a]/25 text-[#f2b8a2]' : 'bg-[#fdf0e8] text-[#a43f22]'}`}>{error}</div>
            )}

            <div className={`mb-2.5 text-[11px] leading-4 ${mutedCls}`}>同步更新事件卡、待办和对应摘要，不改动原话引用。</div>

            <div className="flex items-center justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className={`px-2.5 py-1 rounded-md border text-[12px] cursor-pointer ${chipCls}`}>取消</button>
              <button
                type="submit"
                data-testid="echo-person-rename-entry-submit"
                disabled={saving}
                className={`px-3 py-1 rounded-md text-[12px] font-medium border-none ${saving ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'} ${isAcademic ? 'bg-[#d97757] text-[#1a1410]' : 'bg-[#c96445] text-white'}`}
              >{saving ? '保存中…' : '保存'}</button>
            </div>
          </form>
        </div>,
        document.body,
      )}
    </>
  )
}

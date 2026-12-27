import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ipc } from '@/lib/ipc'
import { useEchoStore } from '@/store/echo'
import { useStore } from '@/store'
import { getEchoSurface } from '@/lib/echo-surface'
import { ECHO_DOMAIN_OPTIONS } from '@shared/echo'
import type { EchoSkillMeta, EchoToolDescriptor, EchoBriefingSyncStatus, EchoSettings } from '@shared/echo'
import type { BriefingChangeEvent } from '@shared/briefing'
import { TeamConfigTab } from './team/TeamConfigTab'

function Switch({ checked, onClick, testId, label }: { checked: boolean; onClick: () => void; testId: string; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      onClick={onClick}
      className={`w-8 h-5 rounded-full relative transition-colors border-none cursor-pointer ${checked ? 'bg-[#86b397]' : 'bg-[#d8d4cc]'}`}
    >
      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${checked ? 'left-3.5' : 'left-0.5'}`} />
    </button>
  )
}

function ToolRow({ t, disabled }: { t: EchoToolDescriptor; disabled: boolean }) {
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const surf = getEchoSurface(isAcademic)
  return (
    <div className={`flex items-center justify-between py-2.5 border-b ${surf.divider} last:border-b-0`}>
      <div>
        <div className={`text-[13px] ${surf.text}`}>{t.label}</div>
        <div className={`text-xs font-mono ${surf.muted}`}>{t.name}</div>
      </div>
      <Switch checked={!disabled} onClick={() => void useEchoStore.getState().toggleTool(t.name)} testId={`echo-tool-switch-${t.name}`} label={`工具开关：${t.label}`} />
    </div>
  )
}

type ToolGroupKey = 'read' | 'write' | 'collab'
const TOOL_GROUP_META: { key: ToolGroupKey; label: string }[] = [
  { key: 'read', label: '读取与检索' },
  { key: 'write', label: '素材理解与写入' },
  { key: 'collab', label: '协作与成员' },
]

function toolGroupKey(name: string): ToolGroupKey {
  if (name === 'listen_audio_segment' || name === 'get_audio_insights' || name.startsWith('save_')) return 'write'
  if (/^(get|search|read|list)_/.test(name)) return 'read'
  return 'collab'
}

const MODAL_FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
const skillDraftCache = new Map<string, { content: string; base: string }>()
const skillViewCache: { selected: string | null; editing: boolean } = { selected: null, editing: false }

function cacheSkillDraft(name: string, content: string, base: string) {
  if (content === base) skillDraftCache.delete(name)
  else skillDraftCache.set(name, { content, base })
}

function SkillsTab() {
  const skills = useEchoStore(s => s.skills)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const surf = getEchoSurface(isAcademic)
  const saveSkill = useEchoStore(s => s.saveSkill)
  const resetSkill = useEchoStore(s => s.resetSkill)
  const createSkillItem = useEchoStore(s => s.createSkillItem)
  const useSkillInChat = useEchoStore(s => s.useSkillInChat)
  const [selected, setSelected] = useState<string | null>(() => skillViewCache.selected)
  const [editing, setEditing] = useState(() => skillViewCache.editing)
  const [draft, setDraft] = useState(() => {
    const initial = skills.find(s => s.name === skillViewCache.selected) ?? skills.find(s => s.name === 'ingest-recording') ?? skills[0]
    return initial ? (skillDraftCache.get(initial.name)?.content ?? initial.content) : ''
  })
  const [err, setErr] = useState('')
  const [creating, setCreating] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [confirmSkillReset, setConfirmSkillReset] = useState(false)
  const [resetBusy, setResetBusy] = useState(false)
  const [skillResetErr, setSkillResetErr] = useState('')
  const didInitViewRef = useRef(false)

  const cur: EchoSkillMeta | undefined = skills.find(s => s.name === selected) ?? skills.find(s => s.name === 'ingest-recording') ?? skills[0]
  const skillBase = cur ? (skillDraftCache.get(cur.name)?.base ?? cur.content) : ''
  const skillDirty = Boolean(editing && cur && draft !== skillBase)

  const setEditingMode = (next: boolean) => {
    setEditing(next)
    skillViewCache.editing = next
  }

  useEffect(() => {
    if (didInitViewRef.current || skills.length === 0) return
    didInitViewRef.current = true
    const target = skills.find(s => s.name === skillViewCache.selected) ?? skills.find(s => s.name === 'ingest-recording') ?? skills[0]
    setSelected(target.name)
    setEditing(skillViewCache.editing)
    setDraft(skillDraftCache.get(target.name)?.content ?? target.content)
    skillViewCache.selected = target.name
  }, [skills])

  const onSave = async () => {
    if (!cur) return
    setErr('')
    try {
      await saveSkill(cur.name, draft)
      skillDraftCache.delete(cur.name)
      setEditingMode(false)
    } catch (e) {
      setErr((e as Error)?.message || '保存失败')
    }
  }

  return (
    <div className="grid grid-cols-[1.1fr_1fr] gap-8">
      <div>
        <div className="flex justify-between items-center mb-3">
          <span className={`text-xs ${isAcademic ? 'text-parchment/80' : 'text-[#6f6a62]'}`}>共 {skills.length} 个技能 · 自定义保存在专属目录</span>
          <button type="button" data-testid="echo-skill-create-toggle" onClick={() => setCreating(v => !v)} className={`text-xs bg-transparent cursor-pointer border-none ${isAcademic ? 'text-parchment/85 hover:text-ember' : 'text-[#5f5952]'}`}>+ 新建技能</button>
        </div>
        {creating && (
          <div style={surf.cardStyle} className={`mb-3 flex gap-2 p-3 rounded-xl ${surf.cardClass}`}>
            <input data-testid="echo-skill-create-input" value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="新技能名称" className={`flex-1 text-xs rounded px-2 py-1 focus-visible:ring-2 focus-visible:ring-[#c96445]/70 ${surf.inputClass}`} />
            <button type="button" data-testid="echo-skill-create-submit" disabled={!newTitle.trim()} onClick={async () => { const name = await createSkillItem(newTitle); if (name) { setSelected(name); skillViewCache.selected = name } setNewTitle(''); setCreating(false) }} className={`text-xs px-3 py-1 rounded border-none cursor-pointer ${surf.primaryBtn}`}>创建</button>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          {skills.map((sk, idx) => {
            const selectedCard = cur?.name === sk.name
            const selectCard = (target: EchoSkillMeta) => {
              if (editing && cur) cacheSkillDraft(cur.name, draft, skillDraftCache.get(cur.name)?.base ?? cur.content)
              setSelected(target.name)
              skillViewCache.selected = target.name
              setEditingMode(false)
              setDraft(skillDraftCache.get(target.name)?.content ?? target.content)
              setErr('')
              setConfirmSkillReset(false)
              setSkillResetErr('')
            }
            return (
              <div
                key={sk.name}
                role="button"
                tabIndex={selectedCard ? 0 : -1}
                aria-pressed={selectedCard}
                data-testid={`echo-skill-card-${sk.name}`}
                onClick={() => selectCard(sk)}
                onKeyDown={e => {
                  if (e.target !== e.currentTarget) return
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectCard(sk); return }
                  if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                    e.preventDefault()
                    if (!skills.length) return
                    const delta = e.key === 'ArrowDown' ? 2 : e.key === 'ArrowUp' ? -2 : e.key === 'ArrowRight' ? 1 : -1
                    const nextIdx = ((idx + delta) % skills.length + skills.length) % skills.length
                    const nextSkill = skills[nextIdx]
                    if (!nextSkill) return
                    selectCard(nextSkill)
                    const cards = Array.from(e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="button"][data-testid^="echo-skill-card-"]') ?? [])
                    cards[nextIdx]?.focus()
                  }
                }}
                style={isAcademic ? { ...surf.cardStyle, borderColor: selectedCard ? 'rgba(242,164,135,0.6)' : 'rgba(245,226,199,0.10)' } : undefined}
                className={`rounded-xl p-3.5 cursor-pointer border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c96445]/60 ${isAcademic ? 'shadow-sm' : selectedCard ? 'bg-white border-[#c96445]/60 shadow-sm' : 'bg-[#faf8f4] border-black/5 hover:bg-white'}`}
              >
                <div className={`flex justify-between text-[11px] ${surf.muted}`}>
                  <span className="inline-flex items-center gap-2">
                    <span>{sk.type === 'task' ? '整理模板' : '上下文技能'}</span>
                    {skillDraftCache.has(sk.name) && <span className={`text-[11px] ${isAcademic ? 'text-[#f0a082]' : 'text-[#8a5b12]'}`} data-testid={`echo-skill-card-dirty-${sk.name}`}>● 未保存</span>}
                  </span>
                  <span className="inline-flex items-center">
                    <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${sk.enabled ? 'bg-[#86b397]' : 'bg-[#d0ccc4]'}`} />
                    <span className="sr-only">{sk.enabled ? '已启用' : '已停用'}</span>
                  </span>
                </div>
                <div className={`text-[13.5px] font-semibold mt-1.5 ${surf.text}`}>{sk.title}</div>
                <div className={`text-xs mt-1 leading-relaxed line-clamp-2 ${surf.sub}`}>{sk.description}</div>
              </div>
            )
          })}
        </div>
      </div>

      {cur && (
        <div style={surf.cardStyle} className={`rounded-xl p-5 self-start shadow-sm ${surf.cardClass}`}>
          <div className={`text-[11px] ${surf.muted}`}>{cur.type === 'task' ? '整理模板' : '上下文技能'} · {cur.name}{cur.overridden ? ' · 已自定义' : ''}</div>
          <div className={`text-lg font-semibold mt-1 mb-3 ${surf.text}`}>{cur.title}</div>
          <div className={`flex items-center gap-2 mb-4 text-xs ${surf.sub}`}>
            <span>状态：{cur.enabled ? '已启用' : '已停用'}</span>
            <Switch checked={cur.enabled} onClick={async () => { await ipc.echoSkillsToggle(cur.name, !cur.enabled); useEchoStore.setState({ skills: await ipc.echoSkillsList(), promptBundle: await ipc.echoPromptGet() }) }} testId={`echo-skill-toggle-${cur.name}`} label={`启用技能：${cur.title}`} />
          </div>
          {!editing ? (
            <>
              <div className={`text-xs mb-2 ${surf.muted}`}>绑定工具：{cur.tools.join('、') || '无指定'}</div>
              <div className={`flex items-center justify-between gap-2 rounded-lg p-2.5 mb-3 text-xs ${surf.innerClass}`}>
                <div className="flex-1 text-center py-1"><b className={`block text-[11px] ${surf.text}`}>触发方式</b><span className={`text-[11px] ${surf.muted}`}>{cur.type === 'task' ? '说指令 / 点整理 / 手动' : '模型按需自动加载'}</span></div>
                <span className={surf.accent}>→</span>
                <div className={`flex-1 text-center py-1 rounded-md ${isAcademic ? 'bg-white/10' : 'bg-white/80'}`}><b className={`block text-[11px] ${surf.text}`}>SKILL.md</b><span className={`text-[11px] ${surf.muted}`}>{cur.overridden ? '自定义覆盖' : '内置规则'}</span></div>
                <span className={surf.accent}>→</span>
                <div className="flex-1 text-center py-1"><b className={`block text-[11px] ${surf.text}`}>用到工具</b><span className={`text-[11px] ${surf.muted}`}>{cur.tools.length} 个工具</span></div>
              </div>
              <div className={`rounded-lg p-3 text-xs leading-relaxed max-h-64 overflow-auto [&_h1]:font-semibold [&_h1]:text-sm [&_h1]:mb-2 [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-decimal [&_ol]:pl-4 [&_li]:mb-1 [&_p]:mb-2 ${surf.innerClass}`}>{(() => { const body = cur.content.replace(/^---\n[\s\S]*?\n---\n/, ''); return <Markdown remarkPlugins={[remarkGfm]}>{body}</Markdown> })()}</div>
              <div className="flex items-center gap-3 mt-4">
                <button type="button" data-testid="echo-skill-edit-btn" onClick={() => { setDraft(skillDraftCache.get(cur.name)?.content ?? cur.content); setEditingMode(true); setConfirmSkillReset(false); setErr(''); setSkillResetErr('') }} className={`text-xs px-3.5 py-1.5 rounded-full border-none cursor-pointer ${surf.primaryBtn}`}>编辑</button>
                {cur.overridden && <button type="button" data-testid="echo-skill-reset-btn" onClick={() => { setSkillResetErr(''); setConfirmSkillReset(true) }} className={`text-xs min-h-[28px] bg-transparent border-none cursor-pointer ${surf.sub}`}>恢复默认</button>}
                <button type="button" data-testid="echo-skill-try-btn" onClick={() => void useSkillInChat(cur)} className={`text-xs bg-transparent border-none cursor-pointer ${surf.accent}`}>去对话里试用 →</button>
              </div>
              {confirmSkillReset && (
                <div data-testid="echo-skill-reset-confirm-row" className={`mt-3 rounded-lg p-3 text-xs space-y-2 ${surf.innerClass}`}>
                  <div className={surf.text}>将用内置默认版本覆盖当前自定义技能，确定恢复默认？</div>
                  {skillResetErr && <div data-testid="echo-skill-reset-error" className={`text-xs ${isAcademic ? 'text-[#ff9d8a]' : 'text-[#9c3f1e]'}`}>{skillResetErr}</div>}
                  <div className="flex items-center gap-2">
                    <button
                      type="button" data-testid="echo-skill-reset-confirm" disabled={resetBusy}
                      onClick={async () => {
                        if (resetBusy) return
                        setResetBusy(true)
                        setSkillResetErr('')
                        try {
                          await resetSkill(cur.name)
                          skillDraftCache.delete(cur.name)
                          const freshContent = useEchoStore.getState().skills.find(s => s.name === cur.name)?.content ?? cur.content
                          setDraft(freshContent)
                          setEditingMode(false)
                          setConfirmSkillReset(false)
                        } catch (e) {
                          setSkillResetErr((e as Error)?.message || '恢复默认失败')
                        } finally {
                          setResetBusy(false)
                        }
                      }}
                      className={`min-h-[28px] px-3 py-1 rounded-full text-xs border-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${surf.primaryBtn}`}
                    >确认恢复</button>
                    <button type="button" data-testid="echo-skill-reset-cancel" onClick={() => setConfirmSkillReset(false)} className={`min-h-[28px] px-3 py-1 rounded-full text-xs bg-transparent border-none cursor-pointer ${surf.sub}`}>取消</button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div>
              <textarea data-testid="echo-skill-textarea" value={draft} onChange={e => { const next = e.target.value; setDraft(next); cacheSkillDraft(cur.name, next, skillDraftCache.get(cur.name)?.base ?? cur.content) }} rows={14} className={`w-full text-xs font-mono rounded-lg p-3 outline-none focus-visible:ring-2 focus-visible:ring-[#c96445]/70 leading-relaxed ${surf.inputClass}`} />
              {err && <div data-testid="echo-skill-error" className={`text-xs mt-2 ${isAcademic ? 'text-[#ff9d8a]' : 'text-[#b04a3a]'}`}>{err}</div>}
              <div className="flex items-center gap-3 mt-3">
                <button type="button" data-testid="echo-skill-save-btn" onClick={() => void onSave()} className={`text-xs px-3.5 py-1.5 rounded-full border-none cursor-pointer ${surf.primaryBtn}`}>保存</button>
                <button type="button" data-testid="echo-skill-cancel-btn" onClick={() => { skillDraftCache.delete(cur.name); setDraft(cur.content); setEditingMode(false) }} className={`text-xs bg-transparent border-none cursor-pointer ${surf.sub}`}>取消</button>
                {skillDirty && <span data-testid="echo-skill-draft-dirty" className={`text-xs ${isAcademic ? 'text-[#f2b8a2]' : 'text-[#8a5b12]'}`}>● 未保存更改</span>}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function ContextTab({ openRow, setOpenRow, baseDraftOverride, setBaseDraftOverride }: {
  openRow: string | null
  setOpenRow: React.Dispatch<React.SetStateAction<string | null>>
  baseDraftOverride: string | null
  setBaseDraftOverride: (v: string | null) => void
}) {
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const surf = getEchoSurface(isAcademic)
  const promptBundle = useEchoStore(s => s.promptBundle)
  const tools = useEchoStore(s => s.tools)
  const settings = useEchoStore(s => s.settings)
  const saveBasePrompt = useEchoStore(s => s.saveBasePrompt)
  const resetBasePrompt = useEchoStore(s => s.resetBasePrompt)
  const toggleDomain = useEchoStore(s => s.toggleDomain)
  const savedBaseContent = promptBundle?.layers.find(l => l.key === 'base')?.content ?? ''
  const baseDraft = baseDraftOverride ?? savedBaseContent
  const baseDirty = baseDraftOverride !== null && baseDraftOverride !== savedBaseContent
  const [baseSaving, setBaseSaving] = useState(false)
  const [baseSavedTick, setBaseSavedTick] = useState(false)
  const [baseErr, setBaseErr] = useState('')
  const [confirmBaseReset, setConfirmBaseReset] = useState(false)
  const [baseResetBusy, setBaseResetBusy] = useState(false)
  const savedTimer = useRef<number | null>(null)
  const [preview, setPreview] = useState<{ systemPrompt: string; estimatedTokens: number } | null>(null)
  const [syncStatus, setSyncStatus] = useState<EchoBriefingSyncStatus | null>(null)
  const [recentChanges, setRecentChanges] = useState<BriefingChangeEvent[]>([])
  const [diffMap, setDiffMap] = useState<Record<string, string>>({})
  const [syncBusy, setSyncBusy] = useState(false)
  const modalRef = useRef<HTMLDivElement | null>(null)
  const previewTriggerRef = useRef<HTMLElement | null>(null)

  const refreshSyncData = async () => {
    if (typeof ipc.echoBriefingSyncStatus !== 'function' || typeof ipc.echoBriefingChanges !== 'function') return
    try {
      const [st, ch] = await Promise.all([ipc.echoBriefingSyncStatus(), ipc.echoBriefingChanges({ limit: 5, order: 'desc' })])
      setSyncStatus(st)
      setRecentChanges(ch.events)
    } catch { /* 配置页状态刷新失败不阻塞设置开关 */ }
  }

  useEffect(() => { void refreshSyncData() }, [])

  useEffect(() => () => { if (savedTimer.current !== null) window.clearTimeout(savedTimer.current) }, [])

  const onSaveBase = async () => {
    if (baseSaving) return
    setBaseSaving(true)
    setBaseErr('')
    setBaseSavedTick(false)
    try {
      await saveBasePrompt(baseDraft)
      setBaseDraftOverride(null)
      setBaseSavedTick(true)
      if (savedTimer.current !== null) window.clearTimeout(savedTimer.current)
      savedTimer.current = window.setTimeout(() => setBaseSavedTick(false), 2500)
    } catch (e) {
      setBaseErr((e as Error)?.message || '保存失败')
    } finally {
      setBaseSaving(false)
    }
  }

  const saveSetting = async (patch: Partial<EchoSettings>) => {
    const next = await ipc.echoSettingsSave(patch)
    useEchoStore.setState({ settings: next })
    await refreshSyncData()
  }

  const openPreview = async () => {
    previewTriggerRef.current = document.activeElement as HTMLElement | null
    const r = await ipc.echoPromptPreview(useEchoStore.getState().session?.id)
    setPreview({ systemPrompt: r.systemPrompt, estimatedTokens: r.estimatedTokens })
  }
  const closePreview = () => setPreview(null)

  useEffect(() => {
    if (!preview) return
    modalRef.current?.querySelector<HTMLButtonElement>('[data-testid="echo-prompt-preview-close"]')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setPreview(null)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      previewTriggerRef.current?.focus()
    }
  }, [preview])

  const onModalKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      closePreview()
      return
    }
    if (e.key !== 'Tab') return
    const focusables = Array.from(modalRef.current?.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE) ?? [])
    if (!focusables.length) { e.preventDefault(); return }
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    const active = document.activeElement
    if (e.shiftKey && (active === first || !modalRef.current?.contains(active))) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && (active === last || !modalRef.current?.contains(active))) {
      e.preventDefault()
      first.focus()
    }
  }

  const disabledTools = settings?.disabledTools ?? []
  const disabledDomains = settings?.disabledDomains ?? []
  const enabledToolCount = tools.filter(t => !disabledTools.includes(t.name)).length
  const toolGroups = TOOL_GROUP_META.map(g => ({ ...g, items: tools.filter(t => toolGroupKey(t.name) === g.key) })).filter(g => g.items.length > 0)

  return (
    <div className="grid grid-cols-2 gap-8 items-start">
      <div>
        <div className="flex items-center justify-between mb-3 px-1">
          <span className={`text-xs font-medium ${isAcademic ? 'text-parchment/85' : 'text-[#6f6a62]'}`}>系统提示词分层</span>
          <button
            type="button"
            data-testid="echo-prompt-preview-btn"
            onClick={() => void openPreview()}
            className={`text-xs font-medium rounded-full px-3 py-1 border cursor-pointer ${isAcademic ? `${surf.secondaryBtn} border-white/15` : 'text-[#262421] bg-white border-black/10 hover:bg-[#f5f1ea]'}`}
          >预览组装全文</button>
        </div>
        <div style={surf.cardStyle} className={`rounded-xl px-4 shadow-sm ${surf.cardClass}`}>
          {(promptBundle?.layers ?? []).map(l => (
            <div key={l.key} className={`border-b ${surf.divider} last:border-b-0`}>
              <button
                type="button"
                data-testid={`echo-prompt-row-${l.key}`}
                onClick={() => { setOpenRow(o => o === l.key ? null : l.key) }}
                className="w-full flex items-center justify-between py-3 text-left bg-transparent border-none cursor-pointer"
              >
                <span className={`text-[13px] font-medium ${surf.text}`}>{l.title}</span>
                <span className={`text-xs ${surf.muted}`}>{l.sourceLabel} {openRow === l.key ? '▾' : '›'}</span>
              </button>
              {openRow === l.key && (
                <div className={`pb-3 text-xs leading-relaxed ${surf.sub}`}>
                  {l.key === 'base' ? (
                    <div>
                      <textarea data-testid="echo-base-prompt-textarea" value={baseDraft} onChange={e => { setBaseDraftOverride(e.target.value); setBaseSavedTick(false) }} rows={8} className={`w-full text-xs rounded-lg p-2.5 outline-none focus-visible:ring-2 focus-visible:ring-[#c96445]/70 leading-relaxed ${surf.inputClass}`} />
                      <div className="flex flex-wrap items-center gap-3 mt-2">
                        <button type="button" data-testid="echo-base-prompt-save" disabled={baseSaving} onClick={() => void onSaveBase()} className={`px-3 py-1 rounded-full border-none text-xs cursor-pointer disabled:opacity-50 ${surf.primaryBtn}`}>{baseSaving ? '保存中…' : '保存'}</button>
                        <button type="button" data-testid="echo-base-prompt-reset" onClick={() => setConfirmBaseReset(true)} className={`bg-transparent border-none min-h-[28px] text-xs cursor-pointer ${surf.muted}`}>恢复默认</button>
                        {baseDirty && <span data-testid="echo-base-prompt-dirty" className={`text-[11px] ${surf.accent}`}>● 未保存更改</span>}
                        {baseSavedTick && <span data-testid="echo-base-prompt-saved" className={`text-xs ${isAcademic ? 'text-[#9ed1b1]' : 'text-[#2f6b49]'}`}>✓ 已保存</span>}
                        {baseErr && <span data-testid="echo-base-prompt-error" className={`text-xs ${isAcademic ? 'text-[#ff9d8a]' : 'text-[#b04a3a]'}`}>{baseErr}</span>}
                      </div>
                      {confirmBaseReset && (
                        <div data-testid="echo-base-prompt-reset-confirm-row" className={`mt-2 rounded-lg p-3 text-xs space-y-2 ${surf.innerClass}`}>
                          <div className={surf.text}>将用内置默认版本覆盖当前自定义基础提示词，确定恢复默认？</div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button" data-testid="echo-base-prompt-reset-confirm" disabled={baseResetBusy}
                              onClick={async () => {
                                if (baseResetBusy) return
                                setBaseResetBusy(true)
                                try {
                                  await resetBasePrompt()
                                  setBaseDraftOverride(null)
                                  setBaseErr('')
                                  setConfirmBaseReset(false)
                                } catch (e) {
                                  setBaseErr((e as Error)?.message || '恢复默认失败')
                                } finally {
                                  setBaseResetBusy(false)
                                }
                              }}
                              className={`min-h-[28px] px-3 py-1 rounded-full text-xs border-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${surf.primaryBtn}`}
                            >确认恢复</button>
                            <button type="button" data-testid="echo-base-prompt-reset-cancel" onClick={() => setConfirmBaseReset(false)} className={`min-h-[28px] px-3 py-1 rounded-full text-xs bg-transparent border-none cursor-pointer ${surf.sub}`}>取消</button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : l.key === 'profile' ? (
                    <div>
                      <div className="whitespace-pre-wrap">{l.content}</div>
                      <button type="button" data-testid="echo-profile-goto-btn" onClick={() => void useEchoStore.getState().gotoSettingsSection('profile')} className={`mt-2 text-xs hover:underline bg-transparent border-none cursor-pointer p-0 ${surf.accent}`}>去 设置 → 卷宗 修改</button>
                    </div>
                  ) : (
                    <div className="whitespace-pre-wrap">{l.content}</div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
        <div data-testid="echo-context-summary-card" style={surf.cardStyle} className={`mt-4 rounded-xl p-4 shadow-sm ${surf.cardClass}`}>
          <div className={`text-xs font-semibold mb-2 ${surf.text}`}>当前组装概况</div>
          <div className={`text-xs leading-relaxed space-y-1 ${surf.sub}`}>
            <div>启用检索来源 {ECHO_DOMAIN_OPTIONS.length - disabledDomains.length} / {ECHO_DOMAIN_OPTIONS.length}</div>
            <div>启用工具 {enabledToolCount} / {tools.length}</div>
            <div>基础规则 {baseDraft.length} 字</div>
          </div>
          <button type="button" data-testid="echo-context-summary-preview-btn" onClick={() => void openPreview()} className={`mt-3 text-xs rounded-full px-3 py-1.5 border cursor-pointer ${isAcademic ? `${surf.secondaryBtn} border-white/15` : 'text-[#262421] bg-white border-black/10 hover:bg-[#f5f1ea]'}`}>查看实际发送的系统提示词</button>
        </div>
      </div>

      <div>
        <div className={`mb-3 px-1 flex justify-between text-xs ${isAcademic ? 'text-parchment/80' : ''}`}><span className={`font-medium ${isAcademic ? 'text-parchment/85' : 'text-[#6f6a62]'}`}>允许检索的夜航简报</span><span className={isAcademic ? 'text-parchment/75' : 'text-[#6f6a62]'}>只读，不回写</span></div>
        <div style={surf.cardStyle} className={`rounded-xl px-4 mb-6 shadow-sm ${surf.cardClass}`}>
          {ECHO_DOMAIN_OPTIONS.map(d => (
            <div key={d.key} className={`flex items-center justify-between py-2.5 border-b ${surf.divider} last:border-b-0`}>
              <div><div className={`text-[13px] ${surf.text}`}>{d.label}</div><div className={`text-xs ${surf.muted}`}>{d.sublabel}</div></div>
              <Switch checked={!disabledDomains.includes(d.key)} onClick={() => void toggleDomain(d.key)} testId={`echo-domain-switch-${d.key}`} label={`检索范围：${d.label}`} />
            </div>
          ))}
        </div>

        <div className={`mb-3 px-1 text-xs font-medium ${isAcademic ? 'text-parchment/85' : 'text-[#6f6a62]'}`}>夜航简报摘要与主动事件</div>
        <div data-testid="echo-briefing-sync-card" style={surf.cardStyle} className={`rounded-xl p-4 mb-6 shadow-sm space-y-3 ${surf.cardClass} ${surf.text}`}>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[13px] font-medium">每日同步变更摘要</div>
              <div className={`text-xs ${surf.muted}`}>将沿用夜航简报共享摘要库中的现成摘要；自动补跑错过的到点任务</div>
              <details className={`mt-1 text-xs ${surf.muted}`}>
                <summary className="cursor-pointer select-none">技术细节</summary>
                <div>共享摘要库文件：<code className="font-mono">.catalog.json</code></div>
              </details>
            </div>
            <Switch
              checked={syncStatus?.enabled ?? (settings?.briefingDailySyncEnabled !== false)}
              onClick={() => void saveSetting({ briefingDailySyncEnabled: !(syncStatus?.enabled ?? (settings?.briefingDailySyncEnabled !== false)) })}
              testId="echo-briefing-sync-switch"
              label="每日同步变更摘要"
            />
          </div>
          <div className="flex items-center justify-between text-xs">
            <span>每天执行时间（本地时区）</span>
            <input
              type="time"
              data-testid="echo-briefing-sync-time"
              aria-label="每天执行时间（本地时区）"
              defaultValue={settings?.briefingDailySyncTime || '08:00'}
              onBlur={e => { if (e.target.value && e.target.value !== (settings?.briefingDailySyncTime || '08:00')) void saveSetting({ briefingDailySyncTime: e.target.value }) }}
              className={`rounded px-2 py-1 text-xs ${surf.inputClass}`}
            />
          </div>
          <div className="flex items-center justify-between text-xs">
            <span>轮询有变更时发主群聊 Agent 事件</span>
            <Switch checked={settings?.briefingDailyTriggerEnabled !== false} onClick={() => void saveSetting({ briefingDailyTriggerEnabled: settings?.briefingDailyTriggerEnabled === false })} testId="echo-briefing-event-trigger-switch" label="轮询有变更时发主群聊 Agent 事件" />
          </div>
          <div className="flex items-center justify-between text-xs">
            <span>录音就绪时发主群聊 Agent 事件</span>
            <Switch checked={settings?.recordingEventTriggerEnabled !== false} onClick={() => void saveSetting({ recordingEventTriggerEnabled: settings?.recordingEventTriggerEnabled === false })} testId="echo-recording-event-trigger-switch" label="录音就绪时发主群聊 Agent 事件" />
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className={`text-xs ${surf.muted}`}>
              {syncStatus?.lastResult?.error ? `上次同步失败：${syncStatus.lastResult.error}` : syncStatus?.lastSuccessAt ? `上次成功 ${new Date(syncStatus.lastSuccessAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} · ${syncStatus.lastResult?.baseline ? '已建基线' : `${syncStatus.lastResult?.changeCount ?? 0} 项变更`}` : '尚未完成首次同步'}
            </span>
            <button
              type="button"
              data-testid="echo-briefing-sync-now"
              disabled={syncBusy || syncStatus?.running}
              onClick={async () => {
                setSyncBusy(true)
                try { await ipc.echoBriefingSyncNow(); await refreshSyncData() } finally { setSyncBusy(false) }
              }}
              className={`text-xs px-3 py-1.5 rounded-full border-none cursor-pointer disabled:opacity-50 ${surf.primaryBtn}`}
            >{syncBusy || syncStatus?.running ? '同步中…' : '立即同步'}</button>
          </div>
          {recentChanges.length > 0 && (
            <div className={`pt-2 border-t space-y-1.5 ${surf.divider}`} data-testid="echo-briefing-recent-changes">
              <div className={`text-xs ${surf.muted}`}>最近变更（摘要库与 Agent 共享，diff 可查）</div>
              {recentChanges.map(e => (
                <div key={e.eventId} className="text-xs">
                  <button
                    type="button"
                    data-testid={`echo-briefing-diff-toggle-${e.eventId}`}
                    onClick={async () => {
                      if (diffMap[e.eventId] !== undefined) {
                        setDiffMap(m => { const next = { ...m }; delete next[e.eventId]; return next })
                        return
                      }
                      const r = await ipc.echoBriefingDiff({ eventIds: [e.eventId] })
                      setDiffMap(m => ({ ...m, [e.eventId]: r.items.map(i => i.diff).join('\n\n') || '暂无前后快照差异' }))
                    }}
                    className={`w-full text-left bg-transparent border-none cursor-pointer px-0 py-1 flex justify-between gap-2 ${surf.text}`}
                  >
                    <span className="truncate">[{e.changeType}] {e.title}</span><span className={`shrink-0 ${surf.accent}`}>diff ›</span>
                  </button>
                  {diffMap[e.eventId] !== undefined && (
                    <pre data-testid={`echo-briefing-diff-view-${e.eventId}`} className={`mt-1 max-h-44 overflow-auto rounded p-2 text-[11px] whitespace-pre-wrap border ${surf.inputClass}`}>{diffMap[e.eventId]}</pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={`mb-3 px-1 text-xs font-medium ${isAcademic ? 'text-parchment/85' : 'text-[#6f6a62]'}`}>工具开关</div>
        <div className="space-y-3">
          {toolGroups.map(g => (
            <details key={g.key} open data-testid={`echo-tool-group-${g.key}`} style={surf.cardStyle} className={`rounded-xl px-4 py-2 shadow-sm ${surf.cardClass}`}>
              <summary className={`cursor-pointer select-none py-2 text-xs font-semibold flex items-center justify-between ${surf.text}`}>
                <span>{g.label}</span>
                <span className={`font-normal ${surf.muted}`}>{g.items.length} 项</span>
              </summary>
              <div>{g.items.map(t => <ToolRow key={t.name} t={t} disabled={disabledTools.includes(t.name)} />)}</div>
            </details>
          ))}
        </div>
      </div>

      {preview && createPortal(
        <div data-testid="echo-prompt-preview-modal" className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-8" onClick={closePreview}>
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="echo-prompt-preview-title"
            style={surf.cardStyle}
            className={`${isAcademic ? surf.cardClass : 'bg-[#faf8f4] border border-solid border-black/10'} text-[#262421] rounded-2xl max-w-3xl w-full max-h-[80vh] overflow-auto p-6 shadow-2xl`}
            onClick={e => e.stopPropagation()}
            onKeyDown={onModalKeyDown}
          >
            <div className="flex justify-between items-center mb-3">
              <b id="echo-prompt-preview-title" className={`text-sm font-semibold ${isAcademic ? 'text-[#f3e7d3]' : 'text-[#262421]'}`}>实际发送的系统提示词预览（估算 {preview.estimatedTokens} tokens，未发请求）</b>
              <button type="button" data-testid="echo-prompt-preview-close" aria-label="关闭" onClick={closePreview} className={`text-xs font-medium bg-transparent border-none cursor-pointer px-2 py-1 rounded ${isAcademic ? 'text-[#f3e7d3] hover:bg-white/10' : 'text-[#4b4741] hover:bg-black/5'}`}>关闭 ✕</button>
            </div>
            <pre className={`whitespace-pre-wrap text-xs rounded-xl p-4 font-sans leading-relaxed ${isAcademic ? 'bg-black/25 text-[#f3e7d3]' : 'bg-[#f1eee8] text-[#262421]'}`}>{preview.systemPrompt}</pre>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

export function EchoConfigPanel() {
  const sub = useEchoStore(s => s.configSubTab)
  const setSub = useEchoStore(s => s.setConfigSubTab)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const [openRow, setOpenRow] = useState<string | null>(null)
  const [baseDraftOverride, setBaseDraftOverride] = useState<string | null>(null)
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-10 pt-5 pb-10" data-testid="echo-config-panel">
      <div className="max-w-[980px] mx-auto">
        <div role="tablist" aria-label="配置分类" className={`flex gap-6 text-[13px] border-b mb-5 ${isAcademic ? 'border-parchment/15' : 'border-black/5'}`}>
          <button type="button" role="tab" aria-selected={sub === 'skills'} data-testid="echo-config-tab-skills" onClick={() => setSub('skills')} className={`pb-2 bg-transparent cursor-pointer border-0 border-b-2 border-solid ${sub === 'skills' ? (isAcademic ? 'font-semibold text-parchment border-b-ember' : 'font-semibold text-[#262421] border-[#262421]') : (isAcademic ? 'text-parchment/75 border-b-transparent' : 'text-[#6f6a62] border-b-transparent')}`}>技能</button>
          <button type="button" role="tab" aria-selected={sub === 'team'} data-testid="echo-config-tab-team" onClick={() => setSub('team')} className={`pb-2 bg-transparent cursor-pointer border-0 border-b-2 border-solid ${sub === 'team' ? (isAcademic ? 'font-semibold text-parchment border-b-ember' : 'font-semibold text-[#262421] border-[#262421]') : (isAcademic ? 'text-parchment/75 border-b-transparent' : 'text-[#6f6a62] border-b-transparent')}`}>Agent 团队</button>
          <button type="button" role="tab" aria-selected={sub === 'context'} data-testid="echo-config-tab-context" onClick={() => setSub('context')} className={`pb-2 bg-transparent cursor-pointer border-0 border-b-2 border-solid ${sub === 'context' ? (isAcademic ? 'font-semibold text-parchment border-b-ember' : 'font-semibold text-[#262421] border-[#262421]') : (isAcademic ? 'text-parchment/75 border-b-transparent' : 'text-[#6f6a62] border-b-transparent')}`}>上下文与提示词</button>
        </div>
        {sub === 'skills' ? <SkillsTab /> : sub === 'context' ? <ContextTab openRow={openRow} setOpenRow={setOpenRow} baseDraftOverride={baseDraftOverride} setBaseDraftOverride={setBaseDraftOverride} /> : <TeamConfigTab />}
      </div>
    </div>
  )
}

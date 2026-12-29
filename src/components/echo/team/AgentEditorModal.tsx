import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useEchoTeamStore } from '@/store/echo-team'
import { useStore } from '@/store'
import { EchoAvatar } from '../EchoAvatar'
import {
  AGENT_FORM_SECTIONS, AGENT_FORM_SANS_FONT, draftToProfileOverride, draftToUpsertInput,
  effortLabel, permissionTitle, validateAgentDraft,
  type AgentFormSectionKey,
} from './agent-form/agentDraft'
import { useAgentDraft, useEchoTeamModels } from './agent-form/useAgentDraft'
import { agentFormTheme, formFontStyle } from './agent-form/formUi'
import { AgentBasicSection, AgentSoulSection } from './agent-form/BasicSoulSections'
import { AgentModelSection, AgentSkillsSection, AgentToolsSection } from './agent-form/ModelSkillsToolsSections'

function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')).filter(
    el => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true' && (el as HTMLInputElement).type !== 'hidden',
  )
}

export function AgentEditorModal() {
  const editorOpen = useEchoTeamStore(s => s.editorOpen)
  const lastAgentError = useEchoTeamStore(s => s.lastAgentError)
  const agents = useEchoTeamStore(s => s.agents)
  const close = useEchoTeamStore(s => s.closeEditor)
  const upsert = useEchoTeamStore(s => s.upsertAgent)
  const del = useEchoTeamStore(s => s.deleteAgent)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const theme = agentFormTheme(isAcademic)

  const cur = editorOpen?.agent ?? null
  const isMain = Boolean(cur?.isMain)
  const { draft, isDirty, updateDraft, replaceFromAgent, dirtySections } = useAgentDraft(cur, editorOpen?.draft)
  const models = useEchoTeamModels(Boolean(editorOpen))
  const [activeSection, setActiveSection] = useState<AgentFormSectionKey>('basic')
  const [err, setErr] = useState('')
  const [confirmDel, setConfirmDel] = useState(false)
  const [saving, setSaving] = useState(false)
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false)
  const [modelOpen, setModelOpen] = useState(false)

  const modalCardRef = useRef<HTMLDivElement | null>(null)
  const continueBtnRef = useRef<HTMLButtonElement | null>(null)
  const prevDiscardConfirmRef = useRef(false)
  const errorRef = useRef<HTMLDivElement | null>(null)

  const shownErr = err || lastAgentError
  const isOpen = Boolean(editorOpen)

  useEffect(() => {
    if (!editorOpen) return
    replaceFromAgent(editorOpen.agent, editorOpen.draft)
    setActiveSection('basic')
    setErr('')
    setConfirmDel(false)
    setSaving(false)
    setShowDiscardConfirm(false)
    setModelOpen(false)
  }, [editorOpen, replaceFromAgent])

  useEffect(() => {
    if (!isOpen) return
    const prevActive = document.activeElement as HTMLElement | null
    const t = window.setTimeout(() => {
      const root = modalCardRef.current
      if (!root) return
      const firstField = (root.querySelector('[data-testid="echo-agent-name-input"]:not([disabled])') as HTMLElement | null) || getFocusable(root)[0]
      firstField?.focus()
    }, 0)
    return () => {
      window.clearTimeout(t)
      if (prevActive && prevActive.isConnected && typeof prevActive.focus === 'function') prevActive.focus()
    }
  }, [isOpen])

  useEffect(() => {
    if (showDiscardConfirm) continueBtnRef.current?.focus()
    else if (prevDiscardConfirmRef.current) {
      const root = modalCardRef.current
      const target = root?.querySelector<HTMLElement>('[data-testid="echo-agent-name-input"]:not([disabled])') || (root ? getFocusable(root)[0] : null)
      target?.focus()
    }
    prevDiscardConfirmRef.current = showDiscardConfirm
  }, [showDiscardConfirm])

  useEffect(() => {
    if (!editorOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      if (modelOpen) { setModelOpen(false); return }
      if (showDiscardConfirm) { setShowDiscardConfirm(false); return }
      if (confirmDel) { setConfirmDel(false); return }
      if (isDirty) { setShowDiscardConfirm(true); return }
      close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [editorOpen, modelOpen, showDiscardConfirm, confirmDel, isDirty, close])

  useEffect(() => {
    if (!shownErr) return
    try { errorRef.current?.scrollIntoView?.({ block: 'nearest' }) } catch { /* ignore */ }
  }, [shownErr])

  if (!editorOpen) return null

  const requestClose = () => {
    if (modelOpen) setModelOpen(false)
    if (isDirty) setShowDiscardConfirm(true)
    else close()
  }

  const save = async () => {
    const validationErr = validateAgentDraft(draft, agents, cur?.id)
    if (validationErr) { setErr(validationErr); return }
    setSaving(true)
    setErr('')
    try {
      const ok = await upsert(draftToUpsertInput(draft, cur))
      setSaving(false)
      if (!ok) {
        setErr(useEchoTeamStore.getState().lastAgentError || '保存失败（名字不能与其他成员重复）')
        return
      }
      useEchoTeamStore.getState().clearError()
      useEchoTeamStore.getState().closeEditor()
      useStore.getState().showToast?.('✓ 已保存成员设置')
    } catch (e) {
      setSaving(false)
      setErr((e as Error)?.message || '保存失败（名字不能与其他成员重复）')
    }
  }

  const selectedModel = models.find(m => m.id === draft.model.trim())
  const modelSummary = draft.model.trim() ? (selectedModel?.label || draft.model.trim()) : 'Codex 默认模型'
  const subtitle = `${modelSummary} · 默认强度 ${draft.effort ? effortLabel(draft.effort) : '跟随默认'} · ${permissionTitle(draft.permissionPreset)} · ${draft.skillNames.length} 项技能`
  const cardBg = isAcademic ? '#221B15' : '#FBF8F2'

  return createPortal(
    <div
      className="fixed inset-0 z-[60] bg-black/45 flex items-center justify-center p-5"
      onClick={e => { if (e.target === e.currentTarget) requestClose() }}
    >
      <div
        ref={modalCardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="echo-agent-editor-title"
        data-testid="echo-agent-editor-modal"
        style={{ fontFamily: AGENT_FORM_SANS_FONT, backgroundColor: cardBg }}
        className={`font-sans rounded-2xl w-[740px] max-w-[calc(100vw-32px)] h-[min(644px,calc(100vh-40px))] flex flex-col overflow-hidden shadow-2xl border ${
          isAcademic ? 'border-parchment/15 text-[#f3e7d3]' : 'border-black/10 text-[#2d261f]'
        }`}
        onKeyDown={e => {
          if (e.key !== 'Tab' || !modalCardRef.current) return
          const items = getFocusable(modalCardRef.current)
          if (!items.length) return
          const first = items[0], last = items[items.length - 1]
          const active = document.activeElement
          if (e.shiftKey) {
            if (active === first || !modalCardRef.current.contains(active)) { e.preventDefault(); last.focus() }
          } else if (active === last || !modalCardRef.current.contains(active)) {
            e.preventDefault()
            first.focus()
          }
        }}
      >
        <div className={`flex h-[68px] shrink-0 items-center justify-between px-5 border-b ${isAcademic ? 'border-parchment/10' : 'border-black/[0.08]'}`}>
          <div className="flex items-center gap-3 min-w-0">
            <EchoAvatar id={draft.avatarId} size={40} />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 id="echo-agent-editor-title" className={`m-0 text-[15px] font-semibold font-sans leading-5 truncate ${theme.text}`}>
                  {cur ? `设置「${draft.name || cur.name}」` : '新增团队成员'}
                </h3>
                {isMain && <span className="px-1.5 py-0.5 rounded text-[10px] font-sans bg-[#d97757]/20 text-[#f2a487] shrink-0">掌管</span>}
              </div>
              <p className={`m-0 mt-1 text-[11.5px] leading-4 font-sans truncate ${theme.muted}`}>{subtitle}</p>
            </div>
          </div>
          <button
            type="button" aria-label="关闭" onClick={requestClose}
            className={`w-[30px] h-[30px] rounded-lg flex items-center justify-center border-none bg-transparent cursor-pointer shrink-0 font-sans ${isAcademic ? 'text-parchment/70 hover:bg-white/10' : 'text-[#6f6256] hover:bg-black/5'}`}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
          </button>
        </div>

        <div className="flex-1 min-h-0 flex">
          <nav aria-label="成员设置分组" className={`w-[158px] shrink-0 p-3 flex flex-col gap-1 border-r ${isAcademic ? 'border-parchment/10' : 'border-black/[0.08]'}`}>
            {AGENT_FORM_SECTIONS.map(s => {
              const active = activeSection === s.key
              return (
                <button
                  key={s.key} type="button"
                  data-testid={`echo-agent-modal-nav-${s.key}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveSection(s.key)}
                  style={formFontStyle}
                  className={`font-sans h-9 px-3 rounded-lg text-[12.5px] text-left border-none cursor-pointer flex items-center justify-between gap-2 transition-colors ${
                    active
                      ? (isAcademic ? 'bg-white/[0.12] text-[#f3e7d3] font-medium' : 'bg-black/[0.08] text-[#262421] font-medium')
                      : `bg-transparent ${isAcademic ? 'text-parchment/75 hover:bg-white/[0.05]' : 'text-[#5f5348] hover:bg-black/[0.04]'}`
                  }`}
                >
                  <span>{s.label}</span>
                  {dirtySections[s.key] && <span data-testid={`echo-agent-modal-dirty-${s.key}`} className="w-[5px] h-[5px] rounded-full bg-[#e07c58] shrink-0" aria-label="有未保存改动" />}
                </button>
              )
            })}
          </nav>

          <div className="flex-1 min-w-0 overflow-y-auto px-6 py-5 font-sans" data-testid={`echo-agent-modal-panel-${activeSection}`}>
            {activeSection === 'basic' && <AgentBasicSection draft={draft} onChange={updateDraft} isMain={isMain} isAcademic={isAcademic} />}
            {activeSection === 'model' && <AgentModelSection draft={draft} onChange={updateDraft} isAcademic={isAcademic} models={models} modelOpen={modelOpen} setModelOpen={setModelOpen} />}
            {activeSection === 'skills' && <AgentSkillsSection draft={draft} onChange={updateDraft} isAcademic={isAcademic} />}
            {activeSection === 'tools' && <AgentToolsSection draft={draft} onChange={updateDraft} isAcademic={isAcademic} isMainAgent={isMain} />}
            {activeSection === 'soul' && <AgentSoulSection draft={draft} onChange={updateDraft} isAcademic={isAcademic} agentId={cur?.id} isNew={!cur} isMain={isMain} />}
          </div>
        </div>

        {shownErr && (
          <div className="shrink-0 px-5 pt-2">
            <div
              ref={errorRef}
              role="alert"
              data-testid="echo-agent-editor-error"
              className={`text-[12px] font-sans rounded-lg px-3 py-2 border ${
                isAcademic ? 'bg-[#b04a3a]/15 text-[#ff9d8a] border-[#b04a3a]/30' : 'bg-[#faf0ed] text-[#9c3f1e] border-[#c96445]/20'
              }`}
            >{shownErr}</div>
          </div>
        )}

        <div className={`flex h-[58px] shrink-0 items-center justify-between gap-3 px-5 border-t font-sans ${isAcademic ? 'border-parchment/10' : 'border-black/[0.08]'}`}>
          {showDiscardConfirm ? (
            <div className="w-full flex items-center justify-between gap-3" data-testid="echo-agent-discard-bar">
              <span className={`text-[12.5px] font-sans ${theme.text}`}>有未保存的更改，确定放弃吗？</span>
              <div className="flex items-center gap-2">
                <button
                  ref={continueBtnRef} type="button" data-testid="echo-agent-discard-continue"
                  onClick={() => setShowDiscardConfirm(false)}
                  style={formFontStyle}
                  className={`font-sans px-3 h-8 rounded-lg text-[12px] border cursor-pointer ${theme.card} ${theme.text}`}
                >继续编辑</button>
                <button
                  type="button" data-testid="echo-agent-discard-confirm"
                  onClick={() => close()}
                  style={formFontStyle}
                  className="font-sans px-3 h-8 rounded-lg text-[12px] border-none cursor-pointer bg-[#b04a3a] text-white"
                >放弃更改并关闭</button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3">
                {cur && !isMain && (
                  confirmDel ? (
                    <div className="flex items-center gap-1.5 rounded-lg px-2 py-1 border border-[#b04a3a]/40 bg-[#b04a3a]/10">
                      <button type="button" onClick={() => setConfirmDel(false)} className={`px-2 h-6 rounded text-[11.5px] font-sans bg-transparent border-none cursor-pointer ${theme.muted}`}>取消</button>
                      <button type="button" data-testid="echo-agent-confirm-delete" onClick={() => void del(cur.id)} className="px-2.5 h-6 rounded-md text-[12px] font-sans bg-[#b04a3a] text-white border-none cursor-pointer">确认删除</button>
                    </div>
                  ) : (
                    <button
                      type="button" data-testid="echo-agent-delete" onClick={() => setConfirmDel(true)}
                      style={formFontStyle}
                      className={`font-sans px-3 h-8 rounded-lg text-[12px] bg-transparent border cursor-pointer ${isAcademic ? 'text-[#ff9d8a] border-[#ff9d8a]/35' : 'text-[#b04a3a] border-[#b04a3a]/30'}`}
                    >删除成员</button>
                  )
                )}
                {cur && (
                  <button
                    type="button" data-testid="echo-agent-open-full-config"
                    onClick={() => {
                      const st = useEchoTeamStore.getState()
                      const override = isDirty ? draftToProfileOverride(draft) : undefined
                      close()
                      st.openAgentConfigPage(cur.id, st.activeTarget, override)
                    }}
                    style={formFontStyle}
                    className={`font-sans rounded-lg px-2 h-8 text-[12px] bg-transparent border-none cursor-pointer hover:underline ${theme.sub}`}
                  >打开完整配置页 →</button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button" data-testid="echo-agent-modal-cancel" onClick={requestClose}
                  style={formFontStyle}
                  className={`font-sans px-3.5 h-8 rounded-lg text-[12px] cursor-pointer ${theme.card} ${theme.text}`}
                >取消</button>
                <button
                  type="button" data-testid="echo-agent-save" disabled={saving} onClick={() => void save()}
                  style={formFontStyle}
                  className={`font-sans px-4 h-8 rounded-lg text-[12.5px] font-medium border-none cursor-pointer disabled:opacity-60 ${
                    isAcademic ? 'bg-[#F3E7D3] text-[#211A14]' : 'bg-[#2D261F] text-[#FFFDF9]'
                  }`}
                >{saving ? '保存中…' : '保存设置'}</button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

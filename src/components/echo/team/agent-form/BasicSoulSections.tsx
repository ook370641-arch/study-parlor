import { useState } from 'react'
import { EchoAvatar, ECHO_AVATARS } from '../../EchoAvatar'
import type { EchoDollState } from '@/lib/echo-doll-state'
import { buildDefaultSoul } from '@/lib/echo-soul-template'
import { AGENT_FORM_SANS_FONT, type AgentFormDraft } from './agentDraft'
import { agentFormTheme, formFontStyle, FormSwitch, SectionHeader, SoulPreview } from './formUi'

const SOUL_MONO_FONT = '"Cascadia Mono", Consolas, "Courier New", monospace'

const PREVIEW_STATES: Array<{ state: EchoDollState; label: string }> = [
  { state: 'idle', label: '陪伴' },
  { state: 'working', label: '干活' },
  { state: 'thinking', label: '思考' },
  { state: 'celebrating', label: '庆祝' },
]

export function AgentBasicSection({
  draft, onChange, isMain, isAcademic,
}: {
  draft: AgentFormDraft; onChange: (p: Partial<AgentFormDraft>) => void; isMain: boolean; isAcademic: boolean
}) {
  const theme = agentFormTheme(isAcademic)
  const [previewState, setPreviewState] = useState<EchoDollState>('idle')
  const inputCls = `w-full rounded-lg px-3 py-2 text-[12.5px] leading-5 outline-none font-sans transition-colors ${theme.input}`

  return (
    <div style={{ fontFamily: AGENT_FORM_SANS_FONT }} className={`font-sans ${theme.text} space-y-4`}>
      <div>
        <SectionHeader title="身份与头像" sub="名字用于群聊里的 @ 点名；头像沿用 Echo 玩偶形象" theme={theme} />
        <div data-testid="echo-avatar-preview-stage" className={`mb-3 flex items-center gap-4 rounded-xl px-4 py-2.5 ${theme.card}`}>
          <EchoAvatar id={draft.avatarId} size={52} state={previewState} />
          <div className="min-w-0">
            <div className={`text-[11.5px] mb-2 font-sans ${theme.muted}`}>动作状态预览（仅预览，不影响配置）</div>
            <div className="flex flex-wrap gap-1.5">
              {PREVIEW_STATES.map(opt => (
                <button
                  key={opt.state} type="button"
                  data-testid={`echo-avatar-preview-state-${opt.state}`}
                  aria-pressed={previewState === opt.state}
                  onClick={() => setPreviewState(opt.state)}
                  style={formFontStyle}
                  className={`font-sans px-2.5 h-7 rounded-full text-[12px] border cursor-pointer transition-colors ${
                    previewState === opt.state
                      ? (isAcademic ? 'border-[#d97757]/70 bg-[#d97757]/15 text-[#f3e7d3]' : 'border-[#b44e2d]/50 bg-[#fbece5] text-[#8a3b22]')
                      : `border-transparent bg-transparent ${theme.muted} hover:bg-black/5`
                  }`}
                >{opt.label}</button>
              ))}
            </div>
          </div>
        </div>
        <div data-testid="echo-avatar-wardrobe" className="grid grid-cols-8 gap-2">
          {ECHO_AVATARS.map(a => {
            const selected = draft.avatarId === a.id
            return (
              <button
                key={a.id} type="button" onClick={() => onChange({ avatarId: a.id })} title={a.label}
                aria-label={a.label} aria-pressed={selected}
                style={formFontStyle}
                className={`font-sans flex flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 border cursor-pointer transition-colors ${
                  selected
                    ? (isAcademic ? 'border-[#e07c58]/75 bg-[#d97757]/[0.12]' : 'border-[#b44e2d]/60 bg-[#fbece5]')
                    : `${theme.card} hover:bg-black/[0.03]`
                }`}
              >
                <EchoAvatar id={a.id} size={34} animated={false} />
                <span className={`text-[10.5px] leading-4 truncate max-w-full ${theme.sub}`}>{a.defaultName}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-5">
        <div>
          <label htmlFor="echo-agent-name-field" className="flex items-center justify-between mb-2 font-sans">
            <span className={`text-[12px] font-medium ${theme.label}`}>名字</span>
            <span className={`text-[11px] ${theme.muted}`}>{isMain ? '主助理名称固定' : '1–20 字，群内唯一'}</span>
          </label>
          <input
            id="echo-agent-name-field"
            data-testid="echo-agent-name-input"
            value={draft.name}
            onChange={e => onChange({ name: e.target.value })}
            disabled={isMain}
            placeholder="如：代码专家"
            style={formFontStyle}
            className={`${inputCls} disabled:opacity-60`}
          />
        </div>
        <div>
          <div className="flex items-center justify-between mb-2 font-sans">
            <span className={`text-[12px] font-medium ${theme.label}`}>运行引擎</span>
          </div>
          <div className={`flex items-center justify-between rounded-lg px-3 py-2 text-[12.5px] leading-5 font-sans ${theme.card} ${theme.sub}`}>
            <span>Codex（本机 app-server）</span>
            <span className={`text-[10.5px] px-1.5 py-0.5 rounded font-sans ${isAcademic ? 'bg-white/10 text-parchment/70' : 'bg-black/[0.06] text-[#6f6256]'}`}>唯一可用</span>
          </div>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-2 font-sans">
          <label htmlFor="echo-agent-specialty-field" className={`text-[12px] font-medium ${theme.label}`}>简介（专长描述）</label>
          <span className={`text-[11px] font-sans tabular-nums ${theme.muted}`}>{draft.specialty.length} / 60</span>
        </div>
        <textarea
          id="echo-agent-specialty-field"
          data-testid="echo-agent-specialty-input"
          value={draft.specialty}
          maxLength={60}
          rows={2}
          onChange={e => onChange({ specialty: e.target.value })}
          placeholder="一句话写清擅长什么，如：产品方案、信息架构与卡片结构梳理"
          style={formFontStyle}
          className={`${inputCls} resize-y`}
        />
        <p className={`m-0 mt-1.5 text-[11.5px] leading-4 font-sans ${theme.muted}`}>显示在成员列表卡片，同时注入人设，帮助主助理判断什么时候委派给它</p>
      </div>

      <div className={`flex items-center justify-between gap-4 rounded-xl px-3.5 py-3 ${theme.card}`}>
        <div className="min-w-0">
          <div className={`text-[12.5px] font-medium font-sans ${theme.text}`}>注入你的全局卷宗画像</div>
          <div className={`mt-1 text-[11.5px] font-sans leading-4 ${theme.muted}`}>把个人背景与阅读偏好带给该成员；专业性执行成员可不注入</div>
        </div>
        <FormSwitch
          checked={draft.includeGlobalProfile}
          onChange={next => onChange({ includeGlobalProfile: next })}
          label="注入你的全局卷宗画像"
          testId="echo-agent-include-profile-switch"
          isAcademic={isAcademic}
        />
      </div>
    </div>
  )
}

export function AgentSoulSection({
  draft, onChange, isAcademic, agentId, isNew, isMain, layout = 'single',
}: {
  draft: AgentFormDraft
  onChange: (p: Partial<AgentFormDraft>) => void
  isAcademic: boolean
  agentId?: string
  isNew?: boolean
  isMain?: boolean
  layout?: 'single' | 'split'
}) {
  const theme = agentFormTheme(isAcademic)
  const [mode, setMode] = useState<'edit' | 'preview'>('edit')
  const pathText = agentId && !isNew ? `点亮灯火/agents/${agentId}/SOUL.md` : '保存后生成专属目录（点亮灯火/agents/<id>/SOUL.md）'
  const resetBtn = (
    <button
      type="button"
      data-testid="echo-agent-soul-reset"
      onClick={() => onChange({ soul: buildDefaultSoul(draft.name.trim() || (isMain ? '主助理' : '成员'), draft.specialty.trim(), Boolean(isMain)) })}
      style={formFontStyle}
      className={`font-sans px-3 h-7 rounded-lg text-[12px] border cursor-pointer ${theme.card} ${theme.sub} hover:underline`}
    >恢复默认模板</button>
  )

  return (
    <div style={{ fontFamily: AGENT_FORM_SANS_FONT }} className={`font-sans ${theme.text}`}>
      {layout === 'split' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className={`rounded-xl overflow-hidden ${theme.card}`}>
            <div className={`flex items-center justify-between px-3.5 py-2.5 border-b text-[12px] font-sans ${isAcademic ? 'border-parchment/10' : 'border-black/[0.08]'}`}>
              <span className="font-medium">SOUL.md 编辑器</span>
              <span className={theme.muted}>{draft.soul.length} 字</span>
            </div>
            <textarea
              data-testid="echo-agent-soul-input"
              aria-label="人设与工作准则"
              value={draft.soul}
              onChange={e => onChange({ soul: e.target.value })}
              rows={15}
              placeholder="留空则使用默认人设模板"
              style={{ fontFamily: SOUL_MONO_FONT }}
              className={`w-full p-3.5 bg-transparent border-none outline-none resize-y text-[12px] leading-5 ${theme.text}`}
            />
          </div>
          <div className={`rounded-xl overflow-hidden ${theme.card}`}>
            <div className={`flex items-center justify-between px-3.5 py-2.5 border-b text-[12px] font-sans ${isAcademic ? 'border-parchment/10' : 'border-black/[0.08]'}`}>
              <span className="font-medium">实时预览</span>
              <span className={`text-[11px] ${theme.muted}`}>Markdown</span>
            </div>
            <div className="p-3.5 min-h-[320px] max-h-[480px] overflow-y-auto">
              <SoulPreview text={draft.soul} theme={theme} />
            </div>
          </div>
        </div>
      ) : (
        <div>
          <div className="flex items-center justify-between mb-3 font-sans">
            <span className={`text-[12.5px] font-semibold ${theme.text}`}>人设与工作准则（SOUL.md）</span>
            <div className={`flex items-center gap-0.5 rounded-lg p-0.5 ${theme.segWrap}`}>
              {(['edit', 'preview'] as const).map(m => (
                <button
                  key={m} type="button"
                  data-testid={`echo-agent-soul-mode-${m}`}
                  aria-pressed={mode === m}
                  onClick={() => setMode(m)}
                  style={formFontStyle}
                  className={`font-sans px-2.5 h-6 rounded-md text-[12px] border-none cursor-pointer ${mode === m ? theme.segActive : `bg-transparent ${theme.muted}`}`}
                >{m === 'edit' ? '编辑' : '预览'}</button>
              ))}
            </div>
          </div>
          {mode === 'edit' ? (
            <textarea
              data-testid="echo-agent-soul-input"
              aria-label="人设与工作准则"
              value={draft.soul}
              onChange={e => onChange({ soul: e.target.value })}
              rows={14}
              placeholder="留空则使用默认人设模板"
              style={{ fontFamily: SOUL_MONO_FONT }}
              className={`w-full rounded-xl px-3 py-2.5 text-[12.5px] leading-5 outline-none resize-y font-mono ${theme.input}`}
            />
          ) : (
            <div className={`rounded-xl px-3.5 py-2 min-h-[300px] max-h-[360px] overflow-y-auto ${theme.card}`}>
              <SoulPreview text={draft.soul || '（尚未填写人设正文，保存后使用默认模板）'} theme={theme} />
            </div>
          )}
        </div>
      )}
      <div className="flex items-center justify-between gap-3 mt-3 flex-wrap font-sans">
        <span className={`text-[11.5px] ${theme.muted}`}>文件位置：{pathText}</span>
        {resetBtn}
      </div>
    </div>
  )
}

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ipc } from '@/lib/ipc'
import { useEchoStore } from '@/store/echo'
import { useStore } from '@/store'
import { ECHO_DOMAIN_OPTIONS } from '@shared/echo'
import type { EchoSkillMeta, EchoToolDescriptor, EchoBriefingSyncStatus, EchoSettings } from '@shared/echo'
import type { BriefingChangeEvent } from '@shared/briefing'
import { TeamConfigTab } from './team/TeamConfigTab'

function Switch({ checked, onClick, testId }: { checked: boolean; onClick: () => void; testId: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-testid={testId}
      onClick={onClick}
      className={`w-8 h-5 rounded-full relative transition-colors border-none cursor-pointer ${checked ? 'bg-[#86b397]' : 'bg-[#d8d4cc]'}`}
    >
      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${checked ? 'left-3.5' : 'left-0.5'}`} />
    </button>
  )
}

function ToolRow({ t, disabled }: { t: EchoToolDescriptor; disabled: boolean }) {
  return (
    <div className="flex items-center justify-between py-2.5 border-b border-black/5 last:border-b-0">
      <div>
        <div className="text-[13px] text-[#262421]">{t.label}</div>
        <div className="text-[11px] font-mono text-[#a49e94]">{t.name}</div>
      </div>
      <Switch checked={!disabled} onClick={() => void useEchoStore.getState().toggleTool(t.name)} testId={`echo-tool-switch-${t.name}`} />
    </div>
  )
}

function SkillsTab() {
  const skills = useEchoStore(s => s.skills)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const saveSkill = useEchoStore(s => s.saveSkill)
  const resetSkill = useEchoStore(s => s.resetSkill)
  const createSkillItem = useEchoStore(s => s.createSkillItem)
  const useSkillInChat = useEchoStore(s => s.useSkillInChat)
  const [selected, setSelected] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [err, setErr] = useState('')
  const [creating, setCreating] = useState(false)
  const [newTitle, setNewTitle] = useState('')

  const cur: EchoSkillMeta | undefined = skills.find(s => s.name === selected) ?? skills.find(s => s.name === 'ingest-recording') ?? skills[0]

  const onSave = async () => {
    if (!cur) return
    setErr('')
    try {
      await saveSkill(cur.name, draft)
      setEditing(false)
    } catch (e) {
      setErr((e as Error)?.message || '保存失败')
    }
  }

  return (
    <div className="grid grid-cols-[1.1fr_1fr] gap-8">
      <div>
        <div className="flex justify-between items-center mb-3">
          <span className={`text-xs ${isAcademic ? 'text-parchment/65' : 'text-[#8b857c]'}`}>共 {skills.length} 个技能 · 自定义保存在专属目录</span>
          <button type="button" data-testid="echo-skill-create-toggle" onClick={() => setCreating(v => !v)} className={`text-xs bg-transparent cursor-pointer border-none ${isAcademic ? 'text-parchment/85 hover:text-ember' : 'text-[#5f5952]'}`}>+ 新建技能</button>
        </div>
        {creating && (
          <div className="mb-3 flex gap-2 bg-[#faf8f4] p-3 rounded-xl border border-black/5">
            <input data-testid="echo-skill-create-input" value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="新技能名称" className="flex-1 text-xs text-[#262421] border border-black/15 rounded px-2 py-1 bg-white focus:ring-0 focus:ring-offset-0" />
            <button type="button" data-testid="echo-skill-create-submit" disabled={!newTitle.trim()} onClick={async () => { const name = await createSkillItem(newTitle); if (name) setSelected(name); setNewTitle(''); setCreating(false) }} className="text-xs px-3 py-1 rounded bg-[#262421] text-white border-none">创建</button>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          {skills.map(s => (
            <div
              key={s.name}
              data-testid={`echo-skill-card-${s.name}`}
              onClick={() => { setSelected(s.name); setEditing(false); setErr('') }}
              className={`rounded-xl p-3.5 cursor-pointer border transition-colors ${cur?.name === s.name ? 'bg-white border-[#c96445]/60 shadow-sm' : 'bg-[#faf8f4] border-black/5 hover:bg-white'}`}
            >
              <div className="flex justify-between text-[11px] text-[#9a948b]">
                <span>{s.type === 'task' ? '整理模板' : '上下文技能'}</span>
                <span className={`w-1.5 h-1.5 rounded-full ${s.enabled ? 'bg-[#86b397]' : 'bg-[#d0ccc4]'}`} />
              </div>
              <div className="text-[13.5px] font-semibold text-[#262421] mt-1.5">{s.title}</div>
              <div className="text-xs text-[#7c766d] mt-1 leading-relaxed line-clamp-2">{s.description}</div>
            </div>
          ))}
        </div>
      </div>

      {cur && (
        <div className="rounded-xl bg-[#faf8f4] border border-black/5 p-5 self-start shadow-sm">
          <div className="text-[11px] text-[#9a948b]">{cur.type === 'task' ? '整理模板' : '上下文技能'} · {cur.name}{cur.overridden ? ' · 已自定义' : ''}</div>
          <div className="text-lg font-semibold text-[#262421] mt-1 mb-3">{cur.title}</div>
          <div className="flex items-center gap-2 mb-4 text-xs text-[#6f6a62]">
            <span>状态：{cur.enabled ? '已启用' : '已停用'}</span>
            <Switch checked={cur.enabled} onClick={async () => { await ipc.echoSkillsToggle(cur.name, !cur.enabled); useEchoStore.setState({ skills: await ipc.echoSkillsList(), promptBundle: await ipc.echoPromptGet() }) }} testId={`echo-skill-toggle-${cur.name}`} />
          </div>
          {!editing ? (
            <>
              <div className="text-xs text-[#8b857c] mb-2">绑定工具：{cur.tools.join('、') || '无指定'}</div>
              <div className="flex items-center justify-between gap-2 rounded-lg bg-[#f0ece4] p-2.5 mb-3 text-xs">
                <div className="flex-1 text-center py-1"><b className="block text-[11px] text-[#262421]">触发方式</b><span className="text-[11px] text-[#8b857c]">{cur.type === 'task' ? '说指令 / 点整理 / 手动' : '模型按需自动加载'}</span></div>
                <span className="text-[#c96445]">→</span>
                <div className="flex-1 text-center py-1 rounded-md bg-white/80"><b className="block text-[11px] text-[#262421]">SKILL.md</b><span className="text-[11px] text-[#8b857c]">{cur.overridden ? '自定义覆盖' : '内置规则'}</span></div>
                <span className="text-[#c96445]">→</span>
                <div className="flex-1 text-center py-1"><b className="block text-[11px] text-[#262421]">用到工具</b><span className="text-[11px] text-[#8b857c]">{cur.tools.length} 个工具</span></div>
              </div>
              <div className="rounded-lg bg-[#f0ece4] p-3 text-xs leading-relaxed text-[#5f5952] max-h-64 overflow-auto [&_h1]:font-semibold [&_h1]:text-sm [&_h1]:mb-2 [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-decimal [&_ol]:pl-4 [&_li]:mb-1 [&_p]:mb-2">{(() => { const body = cur.content.replace(/^---\n[\s\S]*?\n---\n/, ''); return <Markdown remarkPlugins={[remarkGfm]}>{body}</Markdown> })()}</div>
              <div className="flex items-center gap-3 mt-4">
                <button type="button" data-testid="echo-skill-edit-btn" onClick={() => { setDraft(cur.content); setEditing(true); setErr('') }} className="text-xs px-3.5 py-1.5 rounded-full bg-[#262421] text-white border-none cursor-pointer">编辑</button>
                {cur.overridden && <button type="button" data-testid="echo-skill-reset-btn" onClick={async () => { await resetSkill(cur.name); setEditing(false) }} className="text-xs text-[#5f5952] bg-transparent border-none cursor-pointer">恢复默认</button>}
                <button type="button" data-testid="echo-skill-try-btn" onClick={() => void useSkillInChat(cur)} className="text-xs text-[#c96445] bg-transparent border-none cursor-pointer">去对话里试用 →</button>
              </div>
            </>
          ) : (
            <div>
              <textarea data-testid="echo-skill-textarea" value={draft} onChange={e => setDraft(e.target.value)} rows={14} className="w-full text-xs font-mono text-[#262421] bg-white border border-black/10 rounded-lg p-3 outline-none focus:ring-0 focus:ring-offset-0 leading-relaxed" />
              {err && <div data-testid="echo-skill-error" className="text-xs text-[#b04a3a] mt-2">{err}</div>}
              <div className="flex items-center gap-3 mt-3">
                <button type="button" data-testid="echo-skill-save-btn" onClick={() => void onSave()} className="text-xs px-3.5 py-1.5 rounded-full bg-[#262421] text-white border-none cursor-pointer">保存</button>
                <button type="button" data-testid="echo-skill-cancel-btn" onClick={() => setEditing(false)} className="text-xs text-[#5f5952] bg-transparent border-none cursor-pointer">取消</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function ContextTab() {
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const promptBundle = useEchoStore(s => s.promptBundle)
  const tools = useEchoStore(s => s.tools)
  const settings = useEchoStore(s => s.settings)
  const saveBasePrompt = useEchoStore(s => s.saveBasePrompt)
  const resetBasePrompt = useEchoStore(s => s.resetBasePrompt)
  const toggleDomain = useEchoStore(s => s.toggleDomain)
  const [openRow, setOpenRow] = useState<string | null>(null)
  const [baseDraft, setBaseDraft] = useState('')
  const [preview, setPreview] = useState<{ systemPrompt: string; estimatedTokens: number } | null>(null)
  const [syncStatus, setSyncStatus] = useState<EchoBriefingSyncStatus | null>(null)
  const [recentChanges, setRecentChanges] = useState<BriefingChangeEvent[]>([])
  const [diffMap, setDiffMap] = useState<Record<string, string>>({})
  const [syncBusy, setSyncBusy] = useState(false)

  const refreshSyncData = async () => {
    if (typeof ipc.echoBriefingSyncStatus !== 'function' || typeof ipc.echoBriefingChanges !== 'function') return
    try {
      const [st, ch] = await Promise.all([ipc.echoBriefingSyncStatus(), ipc.echoBriefingChanges({ limit: 5, order: 'desc' })])
      setSyncStatus(st)
      setRecentChanges(ch.events)
    } catch { /* 配置页状态刷新失败不阻塞设置开关 */ }
  }

  useEffect(() => { void refreshSyncData() }, [])

  const saveSetting = async (patch: Partial<EchoSettings>) => {
    const next = await ipc.echoSettingsSave(patch)
    useEchoStore.setState({ settings: next })
    await refreshSyncData()
  }

  useEffect(() => {
    if (!preview) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPreview(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [preview])

  const disabledTools = settings?.disabledTools ?? []
  const disabledDomains = settings?.disabledDomains ?? []

  return (
    <div className="grid grid-cols-2 gap-8 items-start">
      <div>
        <div className="flex items-center justify-between mb-3 px-1">
          <span className={`text-xs font-medium ${isAcademic ? 'text-parchment/85' : 'text-[#6f6a62]'}`}>系统提示词分层</span>
          <button
            type="button"
            data-testid="echo-prompt-preview-btn"
            onClick={async () => { const r = await ipc.echoPromptPreview(useEchoStore.getState().session?.id); setPreview({ systemPrompt: r.systemPrompt, estimatedTokens: r.estimatedTokens }) }}
            className="text-xs font-medium text-[#262421] bg-white rounded-full px-3 py-1 border border-black/10 cursor-pointer hover:bg-[#f5f1ea]"
          >预览组装全文</button>
        </div>
        <div className="rounded-xl bg-[#faf8f4] border border-black/5 px-4 shadow-sm">
          {(promptBundle?.layers ?? []).map(l => (
            <div key={l.key} className="border-b border-black/5 last:border-b-0">
              <button
                type="button"
                data-testid={`echo-prompt-row-${l.key}`}
                onClick={() => { setOpenRow(o => o === l.key ? null : l.key); if (l.key === 'base') setBaseDraft(l.content) }}
                className="w-full flex items-center justify-between py-3 text-left bg-transparent border-none cursor-pointer"
              >
                <span className="text-[13px] text-[#262421] font-medium">{l.title}</span>
                <span className="text-xs text-[#9a948b]">{l.sourceLabel} {openRow === l.key ? '▾' : '›'}</span>
              </button>
              {openRow === l.key && (
                <div className="pb-3 text-xs text-[#6f6a62] leading-relaxed">
                  {l.key === 'base' ? (
                    <div>
                      <textarea data-testid="echo-base-prompt-textarea" value={baseDraft} onChange={e => setBaseDraft(e.target.value)} rows={8} className="w-full text-xs text-[#262421] bg-white rounded-lg p-2.5 border border-black/10 outline-none focus:ring-0 focus:ring-offset-0 leading-relaxed" />
                      <div className="flex gap-3 mt-2">
                        <button type="button" data-testid="echo-base-prompt-save" onClick={async () => { await saveBasePrompt(baseDraft) }} className="px-3 py-1 rounded-full bg-[#262421] text-white border-none text-xs cursor-pointer">保存</button>
                        <button type="button" data-testid="echo-base-prompt-reset" onClick={async () => { await resetBasePrompt(); setBaseDraft(useEchoStore.getState().promptBundle?.layers.find(l => l.key === 'base')?.content ?? '') }} className="text-[#8b857c] bg-transparent border-none text-xs cursor-pointer">恢复默认</button>
                      </div>
                    </div>
                  ) : l.key === 'profile' ? (
                    <div>
                      <div className="whitespace-pre-wrap">{l.content}</div>
                      <button type="button" data-testid="echo-profile-goto-btn" onClick={() => void useEchoStore.getState().gotoSettingsSection('profile')} className="mt-2 text-xs text-[#c96445] hover:underline bg-transparent border-none cursor-pointer p-0">去 设置 → 卷宗 修改</button>
                    </div>
                  ) : (
                    <div className="whitespace-pre-wrap">{l.content}</div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className={`mb-3 px-1 flex justify-between text-xs ${isAcademic ? 'text-parchment/80' : ''}`}><span className={`font-medium ${isAcademic ? 'text-parchment/85' : 'text-[#6f6a62]'}`}>允许检索的夜航简报</span><span className={isAcademic ? 'text-parchment/45' : 'text-[#a49e94]'}>只读，不回写</span></div>
        <div className="rounded-xl bg-[#faf8f4] border border-black/5 px-4 mb-6 shadow-sm">
          {ECHO_DOMAIN_OPTIONS.map(d => (
            <div key={d.key} className="flex items-center justify-between py-2.5 border-b border-black/5 last:border-b-0">
              <div><div className="text-[13px] text-[#262421]">{d.label}</div><div className="text-[11px] text-[#a49e94]">{d.sublabel}</div></div>
              <Switch checked={!disabledDomains.includes(d.key)} onClick={() => void toggleDomain(d.key)} testId={`echo-domain-switch-${d.key}`} />
            </div>
          ))}
        </div>

        <div className={`mb-3 px-1 text-xs font-medium ${isAcademic ? 'text-parchment/85' : 'text-[#6f6a62]'}`}>夜航简报摘要与主动事件</div>
        <div data-testid="echo-briefing-sync-card" className="rounded-xl bg-[#faf8f4] border border-black/5 p-4 mb-6 shadow-sm space-y-3 text-[#262421]">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[13px] font-medium">每日同步变更摘要</div>
              <div className="text-[11px] text-[#8b857c]">与夜航简报共用学习库 .catalog.json；自动补跑错过的到点任务</div>
            </div>
            <Switch
              checked={syncStatus?.enabled ?? (settings?.briefingDailySyncEnabled !== false)}
              onClick={() => void saveSetting({ briefingDailySyncEnabled: !(syncStatus?.enabled ?? (settings?.briefingDailySyncEnabled !== false)) })}
              testId="echo-briefing-sync-switch"
            />
          </div>
          <div className="flex items-center justify-between text-xs">
            <span>每天执行时间（本地时区）</span>
            <input
              type="time"
              data-testid="echo-briefing-sync-time"
              defaultValue={settings?.briefingDailySyncTime || '08:00'}
              onBlur={e => { if (e.target.value && e.target.value !== (settings?.briefingDailySyncTime || '08:00')) void saveSetting({ briefingDailySyncTime: e.target.value }) }}
              className="rounded border border-black/15 bg-white px-2 py-1 text-xs text-[#262421]"
            />
          </div>
          <div className="flex items-center justify-between text-xs">
            <span>轮询有变更时发主群聊 Agent 事件</span>
            <Switch checked={settings?.briefingDailyTriggerEnabled !== false} onClick={() => void saveSetting({ briefingDailyTriggerEnabled: settings?.briefingDailyTriggerEnabled === false })} testId="echo-briefing-event-trigger-switch" />
          </div>
          <div className="flex items-center justify-between text-xs">
            <span>录音就绪时发主群聊 Agent 事件</span>
            <Switch checked={settings?.recordingEventTriggerEnabled !== false} onClick={() => void saveSetting({ recordingEventTriggerEnabled: settings?.recordingEventTriggerEnabled === false })} testId="echo-recording-event-trigger-switch" />
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-[#8b857c]">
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
              className="text-xs px-3 py-1.5 rounded-full bg-[#262421] text-white border-none cursor-pointer disabled:opacity-50"
            >{syncBusy || syncStatus?.running ? '同步中…' : '立即同步'}</button>
          </div>
          {recentChanges.length > 0 && (
            <div className="pt-2 border-t border-black/5 space-y-1.5" data-testid="echo-briefing-recent-changes">
              <div className="text-[11px] text-[#8b857c]">最近变更（摘要库与 Agent 共享，diff 可查）</div>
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
                    className="w-full text-left bg-transparent border-none cursor-pointer px-0 py-1 text-[#4b4741] flex justify-between gap-2"
                  >
                    <span className="truncate">[{e.changeType}] {e.title}</span><span className="text-[#c96445] shrink-0">diff ›</span>
                  </button>
                  {diffMap[e.eventId] !== undefined && (
                    <pre data-testid={`echo-briefing-diff-view-${e.eventId}`} className="mt-1 max-h-44 overflow-auto rounded bg-white p-2 text-[11px] whitespace-pre-wrap border border-black/5">{diffMap[e.eventId]}</pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={`mb-3 px-1 text-xs font-medium ${isAcademic ? 'text-parchment/85' : 'text-[#6f6a62]'}`}>工具开关</div>
        <div className="rounded-xl bg-[#faf8f4] border border-black/5 px-4 grid grid-cols-2 gap-x-6 shadow-sm">
          {tools.map(t => <ToolRow key={t.name} t={t} disabled={disabledTools.includes(t.name)} />)}
        </div>
      </div>

      {preview && createPortal(
        <div data-testid="echo-prompt-preview-modal" className="fixed inset-0 z-[60] bg-black/40 text-[#262421] flex items-center justify-center p-8" onClick={() => setPreview(null)}>
          <div className="bg-white text-[#262421] rounded-2xl max-w-3xl w-full max-h-[80vh] overflow-auto p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-3"><b className="text-sm text-[#262421]">实际发送的系统提示词预览（估算 {preview.estimatedTokens} tokens，未发请求）</b><button type="button" data-testid="echo-prompt-preview-close" onClick={() => setPreview(null)} className="text-xs text-[#4b4741] font-medium bg-transparent border-none cursor-pointer">关闭 ✕</button></div>
            <pre className="whitespace-pre-wrap text-xs text-[#4b4741] bg-[#faf9f6] rounded-xl p-4 font-sans leading-relaxed">{preview.systemPrompt}</pre>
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
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-10 pt-5 pb-10" data-testid="echo-config-panel">
      <div className="max-w-[980px] mx-auto">
        <div className={`flex gap-6 text-[13px] border-b mb-5 ${isAcademic ? 'border-parchment/15' : 'border-black/5'}`}>
          <button type="button" data-testid="echo-config-tab-skills" onClick={() => setSub('skills')} className={`pb-2 bg-transparent cursor-pointer border-0 border-b-2 border-solid ${sub === 'skills' ? (isAcademic ? 'font-semibold text-parchment border-b-ember' : 'font-semibold text-[#262421] border-[#262421]') : (isAcademic ? 'text-parchment/50 border-b-transparent' : 'text-[#9a948b] border-b-transparent')}`}>技能</button>
          <button type="button" data-testid="echo-config-tab-team" onClick={() => setSub('team')} className={`pb-2 bg-transparent cursor-pointer border-0 border-b-2 border-solid ${sub === 'team' ? (isAcademic ? 'font-semibold text-parchment border-b-ember' : 'font-semibold text-[#262421] border-[#262421]') : (isAcademic ? 'text-parchment/50 border-b-transparent' : 'text-[#9a948b] border-b-transparent')}`}>Agent 团队</button>
          <button type="button" data-testid="echo-config-tab-context" onClick={() => setSub('context')} className={`pb-2 bg-transparent cursor-pointer border-0 border-b-2 border-solid ${sub === 'context' ? (isAcademic ? 'font-semibold text-parchment border-b-ember' : 'font-semibold text-[#262421] border-[#262421]') : (isAcademic ? 'text-parchment/50 border-b-transparent' : 'text-[#9a948b] border-b-transparent')}`}>上下文与提示词</button>
        </div>
        {sub === 'skills' ? <SkillsTab /> : sub === 'context' ? <ContextTab /> : <TeamConfigTab />}
      </div>
    </div>
  )
}

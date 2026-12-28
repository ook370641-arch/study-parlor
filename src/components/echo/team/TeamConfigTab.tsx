import { useEffect, useState } from 'react'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'
import { getEchoSurface } from '@/lib/echo-surface'
import type { EchoPermissionPreset } from '@shared/echo'

type TeamFormValues = { cmd: string; maxDel: string; preset: EchoPermissionPreset }

const teamFormCache: { values: TeamFormValues | null; base: TeamFormValues | null } = { values: null, base: null }

const teamFormFromSettings = (settings: { teamCodexCommand?: string; teamMaxDelegationsPerTurn?: number; teamDefaultPermissionPreset?: EchoPermissionPreset } | null | undefined): TeamFormValues => ({
  cmd: (settings?.teamCodexCommand ?? '').trim(),
  maxDel: String(settings?.teamMaxDelegationsPerTurn ?? 6),
  preset: settings?.teamDefaultPermissionPreset ?? 'workspace',
})

const teamFormEqual = (a: TeamFormValues, b: TeamFormValues) => a.cmd === b.cmd && a.maxDel === b.maxDel && a.preset === b.preset
const teamFormDirty = (v: TeamFormValues, s: TeamFormValues) => v.cmd.trim() !== s.cmd || v.maxDel.trim() !== s.maxDel || v.preset !== s.preset

const statusToneCls = (kind: 'ok' | 'warn' | 'err' | 'info', isAcademic: boolean) => {
  if (isAcademic) {
    if (kind === 'ok') return 'bg-[#91c49f]/[0.12] border-[#91c49f]/25 text-[#a7d6b5]'
    if (kind === 'warn') return 'bg-[#d97757]/15 border-[#d97757]/30 text-[#f2b8a2]'
    if (kind === 'err') return 'bg-[#b04a3a]/15 border-[#b04a3a]/35 text-[#ff9d8a]'
    return 'bg-white/[0.06] border-white/10 text-[#d8c9b2]'
  }
  if (kind === 'ok') return 'bg-[#f2f8f4] border-[#b7dbc5] text-[#2f6b49]'
  if (kind === 'warn') return 'bg-[#fff8e8] border-[#ebd296] text-[#6b4e16]'
  if (kind === 'err') return 'bg-[#fdf1ef] border-[#f0c4bd] text-[#a43124]'
  return 'bg-white border-black/10 text-[#4b4741]'
}

export function TeamConfigTab() {
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const surf = getEchoSurface(isAcademic)
  const settings = useEchoStore(s => s.settings)
  const agents = useEchoTeamStore(s => s.agents)
  const setConfigSubTab = useEchoStore(s => s.setConfigSubTab)
  const setTab = useEchoStore(s => s.setTab)
  const initialForm = teamFormFromSettings(settings)
  const [savedForm, setSavedForm] = useState<TeamFormValues>(() => teamFormCache.base ?? teamFormFromSettings(settings))
  const [cmd, setCmd] = useState(() => teamFormCache.values?.cmd ?? initialForm.cmd)
  const [maxDel, setMaxDel] = useState(() => teamFormCache.values?.maxDel ?? initialForm.maxDel)
  const [preset, setPreset] = useState<EchoPermissionPreset>(() => teamFormCache.values?.preset ?? initialForm.preset)
  const [msg, setMsg] = useState('')
  const [status, setStatus] = useState<{ text: string; kind: 'ok' | 'warn' | 'err' | 'info' } | null>(null)
  const [runtimeInfo, setRuntimeInfo] = useState<{ resolvedCommand?: string; version?: string; codexHome?: string } | null>(null)

  const loadRuntimeInfo = () => {
    if (runtimeInfo || typeof ipc.echoTeamCodexStatus !== 'function') return
    void Promise.resolve(ipc.echoTeamCodexStatus()).then(r => { if (r) setRuntimeInfo(r) }).catch(() => {})
  }
  const isDirty = teamFormDirty({ cmd, maxDel, preset }, savedForm)

  useEffect(() => {
    if (!settings || teamFormCache.values) return
    const nextSaved = teamFormFromSettings(settings)
    setSavedForm(prev => teamFormEqual(prev, nextSaved) ? prev : nextSaved)
    setCmd(prev => prev === nextSaved.cmd ? prev : nextSaved.cmd)
    setMaxDel(prev => prev === nextSaved.maxDel ? prev : nextSaved.maxDel)
    setPreset(prev => prev === nextSaved.preset ? prev : nextSaved.preset)
  }, [settings])

  const updateDraft = (next: TeamFormValues) => {
    setCmd(next.cmd)
    setMaxDel(next.maxDel)
    setPreset(next.preset)
    setMsg('')
    teamFormCache.values = teamFormDirty(next, savedForm) ? next : null
    teamFormCache.base = teamFormCache.values ? savedForm : null
  }

  const resetDraft = () => {
    teamFormCache.values = null
    teamFormCache.base = null
    setCmd(savedForm.cmd)
    setMaxDel(savedForm.maxDel)
    setPreset(savedForm.preset)
    setMsg('')
  }

  const save = async () => {
    const normalizedMax = String(Math.min(12, Math.max(2, Number(maxDel) || 6)))
    const next = await ipc.echoSettingsSave({
      teamCodexCommand: cmd.trim(),
      teamMaxDelegationsPerTurn: Number(normalizedMax),
      teamDefaultPermissionPreset: preset,
    })
    useEchoStore.setState({ settings: next })
    setMaxDel(normalizedMax)
    setSavedForm({ cmd: cmd.trim(), maxDel: normalizedMax, preset })
    teamFormCache.values = null
    teamFormCache.base = null
    setMsg('已保存 Agent Team 运行配置')
  }

  const testCodex = async () => {
    setMsg('')
    setStatus({ kind: 'info', text: '正在检测已保存配置的 Codex 连接…' })
    try {
      const st = await ipc.echoTeamCodexStatus()
      setRuntimeInfo(st)
      if (!st.installed) {
        setStatus({ kind: 'err', text: `测试失败：未检测到可用的 Codex CLI${st.error ? `（${st.error}）` : ''}，请确认已安装或保存正确的命令路径。` })
      } else if (!st.authPresent) {
        setStatus({ kind: 'warn', text: `测试未通过：Codex 可连接，但缺少登录凭证（Echo 专属会话目录下未找到登录文件）。请先在本机终端完成 codex login 后再开始对话。` })
      } else {
        setStatus({ kind: 'ok', text: '测试通过：本机 Codex 连接与登录凭证均已就绪。' })
      }
    } catch (e) {
      setStatus({ kind: 'err', text: `测试失败：${(e as Error)?.message || '无法连接本机 Codex，请稍后重试'}` })
    }
  }

  const codeCls = `px-1 py-0.5 rounded font-mono text-[11px] ${isAcademic ? 'bg-white/10' : 'bg-black/5'}`

  return (
    <div className="space-y-6" data-testid="echo-team-config-tab">
      <div style={surf.cardStyle} className={`rounded-xl p-5 space-y-4 ${surf.cardClass}`}>
        <div className="flex items-center justify-between">
          <div>
            <div className={`text-sm font-semibold ${surf.text}`}>本机 Codex 运行环境</div>
            <div className={`text-xs mt-1 ${surf.sub}`}>所有 Agent 通过本机 Codex 运行，会话写入 Echo 专属会话目录，不进入你的个人 Codex 会话列表。</div>
          </div>
          <button type="button" data-testid="echo-team-test-codex" onClick={() => void testCodex()} className={`px-3.5 py-1.5 rounded-full text-xs border-none cursor-pointer shrink-0 ${surf.primaryBtn}`}>测试 Codex 连接</button>
        </div>
        <details className={`text-xs ${surf.sub}`} onToggle={e => { if (e.currentTarget.open) loadRuntimeInfo() }}>
          <summary className="cursor-pointer select-none">技术细节</summary>
          <div className={`mt-2 leading-relaxed ${surf.muted}`}>
            <div>运行方式：本机 <code className={codeCls}>codex app-server</code>；会话目录：<code className={codeCls}>Echo 专属会话配置目录（CODEX_HOME）</code>，与个人 Codex 配置隔离。</div>
            <div data-testid="echo-team-codex-resolved">解析命令：{runtimeInfo?.resolvedCommand || '（未检测到）'}</div>
            <div data-testid="echo-team-codex-version">版本：{runtimeInfo?.version || '未知'}</div>
            {runtimeInfo?.codexHome && <div>CODEX_HOME：{runtimeInfo.codexHome}</div>}
          </div>
        </details>
        <label className="block">
          <div className={`text-xs mb-1 ${surf.muted}`}>Codex 命令或路径覆盖（留空自动探测 PATH 中的 <code className={codeCls}>codex</code>）</div>
          <input data-testid="echo-team-codex-cmd-input" value={cmd} onChange={e => updateDraft({ cmd: e.target.value, maxDel, preset })} placeholder="codex 命令或完整路径（如 codex.cmd）" className={`w-full rounded-lg px-3 py-2 text-xs font-mono ${surf.inputClass}`} />
        </label>
        <div className="grid grid-cols-2 gap-4">
          <label className="block">
            <div className={`text-xs mb-1 ${surf.muted}`}>主助理单轮最大委派次数（防不停派单）</div>
            <input type="number" min={2} max={12} value={maxDel} onChange={e => updateDraft({ cmd, maxDel: e.target.value, preset })} className={`w-full rounded-lg px-3 py-2 text-xs ${surf.inputClass}`} />
          </label>
          <label className="block">
            <div className={`text-xs mb-1 ${surf.muted}`}>新成员默认权限档位</div>
            <select value={preset} onChange={e => updateDraft({ cmd, maxDel, preset: e.target.value as EchoPermissionPreset })} className={`w-full rounded-lg px-3 py-2 text-xs ${surf.inputClass}`}>
              <option value="workspace">工作区可写 + 越界审批（推荐）</option>
              <option value="readonly">只读检索</option>
              <option value="trusted-workspace">工作区可写 + 不弹审批</option>
            </select>
          </label>
        </div>
        <div className={`text-xs leading-relaxed space-y-1 rounded-lg p-3 ${surf.innerClass}`}>
          <div><b>只读检索</b>：不可写文件或执行命令，仅做检索与资料阅读</div>
          <div><b>工作区可写 + 越界审批</b>：工作区可写仅写各自工作区，越界写文件或执行命令需逐次审批</div>
          <div><b>工作区可写 + 不弹审批</b>：不弹审批自动放行写文件与命令，仅限完全可信的目录使用</div>
        </div>
        <details className={`text-xs pt-2 border-t ${surf.divider} ${surf.sub}`}>
          <summary className="cursor-pointer select-none font-medium">查看沙箱与审批边界说明</summary>
          <div className={`mt-2 leading-relaxed ${surf.muted}`}>
            沙箱边界以各成员工作区为根：只读档拦截一切写盘与 shell 执行；工作区可写档在目录外写入或触发越权命令时暂停并向主群聊发起审批；「不弹审批」档位绕过逐次确认弹窗，适合隔离测试目录，不建议在日常笔记库使用。所选档位会作为新成员的真实默认权限强制执行。
          </div>
        </details>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" data-testid="echo-team-config-save" onClick={() => void save()} className={`px-4 py-1.5 rounded-full text-xs border-none cursor-pointer ${surf.primaryBtn}`}>保存配置</button>
          {isDirty && (
            <>
              <span data-testid="echo-team-form-dirty" className={`text-xs ${isAcademic ? 'text-[#f2b8a2]' : 'text-[#8a5b12]'}`}>● 未保存更改</span>
              <button type="button" data-testid="echo-team-form-reset" onClick={resetDraft} className={`text-xs bg-transparent border-none cursor-pointer px-1 underline-offset-2 hover:underline ${surf.sub}`}>放弃草稿</button>
            </>
          )}
          {msg && <span className={`text-xs ${isAcademic ? 'text-[#9ed1b1]' : 'text-[#4d7f62]'}`}>{msg}</span>}
        </div>
        {isDirty && <div data-testid="echo-team-test-dirty-note" className={`text-xs ${surf.muted}`}>表单有未保存修改，本次测试针对已保存的配置</div>}
        {status && (
          <div data-testid="echo-team-test-status" className={`text-xs rounded-lg p-3 border border-solid break-words leading-relaxed ${statusToneCls(status.kind, isAcademic)}`}>{status.text}</div>
        )}
      </div>

      <div style={surf.cardStyle} className={`rounded-xl p-5 ${surf.cardClass}`}>
        <div className={`text-sm font-semibold mb-3 ${surf.text}`}>团队成员（{agents.length}）</div>
        <div className="space-y-2">
          {agents.map(a => (
            <div key={a.id} className={`flex items-center justify-between rounded-lg px-3.5 py-2.5 border text-xs ${isAcademic ? 'bg-white/[0.06] border-white/10' : 'bg-white border-black/5'}`}>
              <div><strong className={surf.text}>{a.name}</strong>{a.isMain && a.name !== '主助理' && <span className={`ml-2 ${surf.accent}`}>主助理</span>}<span className={`ml-2 ${surf.muted}`}>{a.specialty}</span></div>
              <div className={surf.muted}>专有技能 {a.skillNames.length} 个</div>
            </div>
          ))}
        </div>
        <div className={`mt-3 text-xs ${surf.muted}`}>
          成员的新增与编辑在对话页左侧成员栏或右上角成员头像簇；产物与记忆文件在右侧「文件」工具查看。
          <button type="button" onClick={() => { setConfigSubTab('team'); setTab('chat') }} className={`ml-1 bg-transparent border-none cursor-pointer ${surf.accent}`}>前往对话页 ›</button>
        </div>
      </div>
    </div>
  )
}

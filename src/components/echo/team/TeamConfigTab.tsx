import { useState } from 'react'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'
import { getEchoSurface } from '@/lib/echo-surface'
import type { EchoPermissionPreset } from '@shared/echo'

export function TeamConfigTab() {
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const surf = getEchoSurface(isAcademic)
  const settings = useEchoStore(s => s.settings)
  const agents = useEchoTeamStore(s => s.agents)
  const setConfigSubTab = useEchoStore(s => s.setConfigSubTab)
  const setTab = useEchoStore(s => s.setTab)
  const [cmd, setCmd] = useState(settings?.teamCodexCommand ?? '')
  const [maxDel, setMaxDel] = useState(String(settings?.teamMaxDelegationsPerTurn ?? 6))
  const [preset, setPreset] = useState<EchoPermissionPreset>(settings?.teamDefaultPermissionPreset ?? 'workspace')
  const [msg, setMsg] = useState('')
  const [status, setStatus] = useState<{ text: string; kind: 'ok' | 'warn' | 'err' | 'info' } | null>(null)

  const save = async () => {
    const next = await ipc.echoSettingsSave({
      teamCodexCommand: cmd.trim(),
      teamMaxDelegationsPerTurn: Math.min(12, Math.max(2, Number(maxDel) || 6)),
      teamDefaultPermissionPreset: preset,
    })
    useEchoStore.setState({ settings: next })
    setMsg('已保存 Agent Team 运行配置')
  }

  const testCodex = async () => {
    setStatus({ kind: 'info', text: '正在检测 Codex app-server 连接…' })
    await save()
    const st = await ipc.echoTeamCodexStatus()
    if (!st.installed) {
      setStatus({ kind: 'err', text: `✗ 未检测到可用的 Codex CLI（期望命令：${cmd || '自动探测 codex'}）${st.error ? `：${st.error}` : ''}` })
    } else if (!st.authPresent) {
      setStatus({ kind: 'warn', text: `⚠ Codex CLI 可连接，但缺少登录凭证（Echo 专属会话配置目录下未找到 auth.json）。请先在终端运行 codex login 完成登录后再开始对话。命令：${st.resolvedCommand || ''}；目录：${st.codexHome}` })
    } else {
      setStatus({ kind: 'ok', text: `✓ Codex 连接与登录凭证均已就绪（命令：${st.resolvedCommand}；Echo 专属会话配置目录：${st.codexHome}）` })
    }
  }

  const codeCls = `px-1 py-0.5 rounded font-mono text-[11px] ${isAcademic ? 'bg-white/10' : 'bg-black/5'}`

  return (
    <div className="space-y-6" data-testid="echo-team-config-tab">
      <div style={surf.cardStyle} className={`rounded-xl p-5 space-y-4 ${surf.cardClass}`}>
        <div className="flex items-center justify-between">
          <div>
            <div className={`text-sm font-semibold ${surf.text}`}>Codex Harness（第一期唯一运行后端）</div>
            <div className={`text-xs mt-1 ${surf.sub}`}>所有 Agent 通过本机 <code className={codeCls}>codex app-server</code> 运行，会话写入 Echo 专属会话配置目录（CODEX_HOME），不进入你的个人 Codex 会话列表。</div>
          </div>
          <button type="button" data-testid="echo-team-test-codex" onClick={() => void testCodex()} className={`px-3.5 py-1.5 rounded-full text-xs border-none cursor-pointer shrink-0 ${surf.primaryBtn}`}>测试 Codex 连接</button>
        </div>
        <label className="block">
          <div className={`text-xs mb-1 ${surf.muted}`}>Codex 命令或路径覆盖（留空自动探测 PATH 中的 <code className={codeCls}>codex</code>）</div>
          <input data-testid="echo-team-codex-cmd-input" value={cmd} onChange={e => setCmd(e.target.value)} placeholder="codex 命令或完整路径（如 codex.cmd）" className={`w-full rounded-lg px-3 py-2 text-xs font-mono ${surf.inputClass}`} />
        </label>
        <div className="grid grid-cols-2 gap-4">
          <label className="block">
            <div className={`text-xs mb-1 ${surf.muted}`}>主助理单轮最大委派次数（防不停派单）</div>
            <input type="number" min={2} max={12} value={maxDel} onChange={e => setMaxDel(e.target.value)} className={`w-full rounded-lg px-3 py-2 text-xs ${surf.inputClass}`} />
          </label>
          <label className="block">
            <div className={`text-xs mb-1 ${surf.muted}`}>新成员默认权限档位</div>
            <select value={preset} onChange={e => setPreset(e.target.value as EchoPermissionPreset)} className={`w-full rounded-lg px-3 py-2 text-xs ${surf.inputClass}`}>
              <option value="workspace">工作区可写 + 越界审批（推荐）</option>
              <option value="readonly">只读检索</option>
              <option value="trusted-workspace">工作区可写 + 不弹审批</option>
            </select>
          </label>
        </div>
        <div className={`text-xs leading-relaxed space-y-1 rounded-lg p-3 ${surf.innerClass}`}>
          <div><b>只读检索</b>：只读：不可写文件或执行命令，仅做检索与资料阅读</div>
          <div><b>工作区可写 + 越界审批</b>：工作区可写仅写各自工作区，越界写文件或执行命令需逐次审批</div>
          <div><b>工作区可写 + 不弹审批</b>：不弹审批自动放行写文件与命令，仅限完全可信的目录使用</div>
        </div>
        <details className={`text-xs pt-2 border-t ${surf.divider} ${surf.sub}`}>
          <summary className="cursor-pointer select-none font-medium">查看沙箱与审批边界说明</summary>
          <div className={`mt-2 leading-relaxed ${surf.muted}`}>
            沙箱边界以各成员工作区为根：只读档拦截一切写盘与 shell 执行；工作区可写档在目录外写入或触发越权命令时暂停并向主群聊发起审批；「不弹审批」档位绕过逐次确认弹窗，适合隔离测试目录，不建议在日常笔记库使用。所选档位会作为新成员的真实默认权限强制执行。
          </div>
        </details>
        <div className="flex items-center gap-3">
          <button type="button" data-testid="echo-team-config-save" onClick={() => void save()} className={`px-4 py-1.5 rounded-full text-xs border-none cursor-pointer ${surf.primaryBtn}`}>保存配置</button>
          {msg && <span className={`text-xs ${isAcademic ? 'text-[#9ed1b1]' : 'text-[#4d7f62]'}`}>{msg}</span>}
        </div>
        {status && (
          <div data-testid="echo-team-test-status" className={`text-xs rounded-lg p-3 border break-words leading-relaxed ${status.kind === 'ok' ? 'bg-[#f2f8f4] border-[#b7dbc5] text-[#2f6b49]' : status.kind === 'warn' ? 'bg-[#fff8e8] border-[#ebd296] text-[#8a5b12]' : status.kind === 'err' ? 'bg-[#fdf1ef] border-[#f0c4bd] text-[#a43124]' : 'bg-white border-black/10 text-[#4b4741]'}`}>{status.text}</div>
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
          成员的新增、编辑、工作区/产物/记忆查看都在对话页左侧固定窗口管理。
          <button type="button" onClick={() => { setConfigSubTab('team'); setTab('chat') }} className={`ml-1 bg-transparent border-none cursor-pointer ${surf.accent}`}>前往对话页 ›</button>
        </div>
      </div>
    </div>
  )
}

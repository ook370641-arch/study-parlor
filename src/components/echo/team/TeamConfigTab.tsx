import { useState } from 'react'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore } from '@/store/echo-team'
import { ipc } from '@/lib/ipc'
import type { EchoPermissionPreset } from '@shared/echo'

export function TeamConfigTab() {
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
      setStatus({ kind: 'warn', text: `⚠ Codex CLI 可连接，但缺少登录凭证（Echo 独立 CODEX_HOME 下未找到 auth.json）。请先在终端运行 codex login 完成登录后再开始对话。命令：${st.resolvedCommand || ''}；目录：${st.codexHome}` })
    } else {
      setStatus({ kind: 'ok', text: `✓ Codex 连接与登录凭证均已就绪（命令：${st.resolvedCommand}；Echo 独立 CODEX_HOME：${st.codexHome}）` })
    }
  }

  return (
    <div className="space-y-6" data-testid="echo-team-config-tab">
      <div className="rounded-xl bg-[#faf8f4] border border-black/8 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-semibold text-[#262421]">Codex Harness（第一期唯一运行后端）</div>
            <div className="text-xs text-[#8b857c] mt-1">所有 Agent 通过本机 `codex app-server` 运行，会话写入 Echo 专属 `CODEX_HOME`，不进入你的个人 Codex 会话列表。</div>
          </div>
          <button type="button" data-testid="echo-team-test-codex" onClick={() => void testCodex()} className="px-3.5 py-1.5 rounded-full text-xs bg-[#262421] text-white border-none cursor-pointer">测试 Codex 连接</button>
        </div>
        <label className="block">
          <div className="text-xs text-[#6f6a62] mb-1">Codex 命令或路径覆盖（留空自动探测 PATH 中的 `codex`）</div>
          <input data-testid="echo-team-codex-cmd-input" value={cmd} onChange={e => setCmd(e.target.value)} placeholder="/usr/local/bin/codex 或留空自动探测" className="w-full rounded-lg border border-black/15 bg-white px-3 py-2 text-xs font-mono text-[#262421]" />
        </label>
        <div className="grid grid-cols-2 gap-4">
          <label className="block">
            <div className="text-xs text-[#6f6a62] mb-1">主助理单轮最大委派次数（防不停派单）</div>
            <input type="number" min={2} max={12} value={maxDel} onChange={e => setMaxDel(e.target.value)} className="w-full rounded-lg border border-black/15 bg-white px-3 py-2 text-xs text-[#262421]" />
          </label>
          <label className="block">
            <div className="text-xs text-[#6f6a62] mb-1">新 Agent 默认权限档位参考</div>
            <select value={preset} onChange={e => setPreset(e.target.value as EchoPermissionPreset)} className="w-full rounded-lg border border-black/15 bg-white px-3 py-2 text-xs text-[#262421]">
              <option value="workspace">工作区可写 + 越界审批（推荐）</option>
              <option value="readonly">只读检索</option>
              <option value="trusted-workspace">工作区可写 + 不弹审批</option>
            </select>
          </label>
        </div>
        <div className="flex items-center gap-3">
          <button type="button" data-testid="echo-team-config-save" onClick={() => void save()} className="px-4 py-1.5 rounded-full text-xs bg-[#262421] text-white border-none cursor-pointer">保存配置</button>
          {msg && <span className="text-xs text-[#4d7f62]">{msg}</span>}
        </div>
        {status && (
          <div data-testid="echo-team-test-status" className={`text-xs rounded-lg p-3 border break-words leading-relaxed ${status.kind === 'ok' ? 'bg-[#f2f8f4] border-[#b7dbc5] text-[#2f6b49]' : status.kind === 'warn' ? 'bg-[#fff8e8] border-[#ebd296] text-[#8a5b12]' : status.kind === 'err' ? 'bg-[#fdf1ef] border-[#f0c4bd] text-[#a43124]' : 'bg-white border-black/10 text-[#4b4741]'}`}>{status.text}</div>
        )}
      </div>

      <div className="rounded-xl bg-[#faf8f4] border border-black/8 p-5">
        <div className="text-sm font-semibold text-[#262421] mb-3">团队成员（{agents.length}）</div>
        <div className="space-y-2">
          {agents.map(a => (
            <div key={a.id} className="flex items-center justify-between rounded-lg bg-white px-3.5 py-2.5 border border-black/5 text-xs">
              <div><strong className="text-[#262421]">{a.name}</strong>{a.isMain && a.name !== '主助理' && <span className="ml-2 text-[#c96445]">主助理</span>}<span className="ml-2 text-[#6f6a62]">{a.specialty}</span></div>
              <div className="text-[#8b857c]">专有技能 {a.skillNames.length} 个</div>
            </div>
          ))}
        </div>
        <div className="mt-3 text-xs text-[#8b857c]">
          成员的新增、编辑、工作区/产物/记忆查看都在对话页左侧固定窗口管理。
          <button type="button" onClick={() => { setConfigSubTab('team'); setTab('chat') }} className="ml-1 text-[#c96445] bg-transparent border-none cursor-pointer">前往对话页 ›</button>
        </div>
      </div>
    </div>
  )
}

import { useEffect, useState } from 'react'
import type { TeamRoomItem } from '@shared/echo'
import { ipc } from '@/lib/ipc'
import { useEchoTeamStore } from '@/store/echo-team'
import { EchoAvatar } from '../EchoAvatar'

type LocalDecision = { status: 'approved' | 'rejected'; createdAgentId?: string } | null

export function AgentProposalCard({ item, isAcademic }: { item: TeamRoomItem; isAcademic: boolean }) {
  const p = item.agentProposal
  const agents = useEchoTeamStore(s => s.agents)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [local, setLocal] = useState<LocalDecision>(null)

  const propStatus = p?.status
  const propCreatedId = p?.createdAgentId
  useEffect(() => {
    setLocal(null)
  }, [propStatus, propCreatedId])

  if (!p) return null

  const status = local?.status ?? p.status
  const createdAgentId = p.createdAgentId || local?.createdAgentId || agents.find(a => a.name === p.name)?.id

  const onApprove = async () => {
    if (busy) return
    setError(null)
    if (typeof ipc.echoTeamApproveAgentProposal !== 'function') {
      setError('审批接口未就绪，请重启应用后再试')
      return
    }
    setBusy(true)
    try {
      const r = await ipc.echoTeamApproveAgentProposal(p.proposalId)
      if (r?.ok && r.agentId) {
        setLocal({ status: 'approved', createdAgentId: r.agentId })
      } else {
        setError(r?.error || '批准创建失败，请稍后重试')
      }
    } catch (e) {
      setError((e as Error)?.message || '批准创建失败，请稍后重试')
    } finally {
      setBusy(false)
    }
  }

  const onReject = async () => {
    if (busy) return
    setError(null)
    if (typeof ipc.echoTeamRejectAgentProposal !== 'function') {
      setError('审批接口未就绪，请重启应用后再试')
      return
    }
    setBusy(true)
    try {
      const r = await ipc.echoTeamRejectAgentProposal(p.proposalId)
      if (r?.ok) setLocal({ status: 'rejected' })
      else setError(r?.error || '操作失败，请稍后重试')
    } catch (e) {
      setError((e as Error)?.message || '操作失败，请稍后重试')
    } finally {
      setBusy(false)
    }
  }

  const onOpenChat = () => {
    const latestAgents = useEchoTeamStore.getState().agents
    const id = createdAgentId || latestAgents.find(a => a.name === p.name)?.id
    if (id) useEchoTeamStore.getState().selectTarget(id)
  }

  return (
    <div className="w-full pl-[44px]" data-testid={`echo-proposal-card-${p.proposalId}`} data-status={status}>
      <div
        className={`max-w-[540px] rounded-2xl px-4 py-3.5 border font-sans transition-colors ${
          status === 'rejected'
            ? isAcademic ? 'bg-white/[0.03] border-white/[0.08]' : 'bg-[#faf7f1] border-black/[0.08]'
            : isAcademic
              ? 'bg-[rgba(27,20,14,0.78)] border-[rgba(232,145,112,0.28)] shadow-[0_6px_20px_rgba(0,0,0,0.18)]'
              : 'bg-[#fffaf4] border-[rgba(180,78,45,0.2)] shadow-[0_4px_16px_rgba(90,55,30,0.05)]'
        }`}
      >
        <div className="flex items-center gap-2 mb-2.5">
          <span className={`inline-flex items-center gap-1 text-[11px] font-semibold tracking-wide ${isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}`}>
            <span aria-hidden="true">✦</span> 新成员提案
          </span>
          {p.sourceMaterialId && (
            <span className={`text-[10.5px] px-1.5 py-0.5 rounded ${isAcademic ? 'bg-white/[0.06] text-parchment/55' : 'bg-[#efe7db] text-[#7c7064]'}`}>来自录音整理</span>
          )}
        </div>

        <div className="flex items-start gap-3">
          <div className="shrink-0 pt-0.5">
            <EchoAvatar id={p.avatarId || 'bubu'} size={40} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className={`text-[14px] font-semibold leading-5 ${isAcademic ? 'text-parchment' : 'text-[#2d261f]'}`}>@{p.name}</span>
              <span className={`text-[12px] leading-4 ${isAcademic ? 'text-parchment/80' : 'text-[#4b433a]'}`}>{p.specialty}</span>
            </div>
            <p className={`mt-1.5 text-[12.5px] leading-relaxed m-0 ${isAcademic ? 'text-parchment/85' : 'text-[#4f473d]'}`}>{p.reason}</p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {status === 'pending' && (
            <>
              <button
                type="button"
                disabled={busy}
                data-testid={`echo-proposal-approve-${p.proposalId}`}
                onClick={() => { void onApprove() }}
                className={`px-3.5 py-1.5 rounded-lg text-[12.5px] font-semibold leading-5 border-none cursor-pointer whitespace-nowrap transition-colors disabled:opacity-60 disabled:cursor-wait ${
                  isAcademic ? 'bg-[#d97757] text-[#1e1610] hover:bg-[#e68a6b]' : 'bg-[#b44e2d] text-[#fffdf9] hover:bg-[#a14325]'
                }`}
              >
                {busy ? '处理中…' : '批准创建并接手'}
              </button>
              <button
                type="button"
                disabled={busy}
                data-testid={`echo-proposal-dismiss-${p.proposalId}`}
                onClick={() => { void onReject() }}
                className={`px-3.5 py-1.5 rounded-lg text-[12.5px] leading-5 cursor-pointer whitespace-nowrap bg-transparent disabled:opacity-50 ${
                  isAcademic
                    ? 'border border-white/15 text-parchment/80 hover:bg-white/[0.07] hover:text-parchment'
                    : 'border border-black/10 text-[#5f5348] hover:bg-black/[0.04] hover:text-[#2d261f]'
                }`}
              >忽略</button>
            </>
          )}

          {status === 'approved' && (
            <>
              <span className={`text-[12.5px] font-medium ${isAcademic ? 'text-[#91c49f]' : 'text-[#2f6a44]'}`}>已加入团队 @{p.name}</span>
              <button
                type="button"
                data-testid={`echo-proposal-open-agent-${p.proposalId}`}
                onClick={onOpenChat}
                className={`ml-1 px-3 py-1 rounded-lg text-[12px] leading-5 cursor-pointer whitespace-nowrap ${
                  isAcademic
                    ? 'border border-white/15 bg-transparent text-parchment hover:bg-white/[0.08]'
                    : 'border border-black/10 bg-transparent text-[#5f5348] hover:bg-black/[0.04]'
                }`}
              >去私聊</button>
            </>
          )}

          {status === 'rejected' && (
            <span className={`text-[12px] ${isAcademic ? 'text-parchment/50' : 'text-[#8a8178]'}`}>已忽略，后续不再重复提议该成员方向</span>
          )}
        </div>

        {error && (
          <div role="alert" className={`mt-2 text-[11.5px] leading-4 ${isAcademic ? 'text-[#f2a487]' : 'text-[#b04a3a]'}`}>{error}</div>
        )}
      </div>
    </div>
  )
}

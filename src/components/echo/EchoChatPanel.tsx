import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useEchoStore } from '@/store/echo'
import type { EchoSession, TraceBlock } from '@shared/echo'
import { TraceGroupView } from './TraceGroupView'
import { EchoComposer } from './EchoComposer'
import { EchoOrganizePicker, prefillEchoIdea } from './EchoOrganizePicker'
import { Quote } from '@/components/Quote'
import { PaintingPlate } from '@/components/briefing/PaintingPlate'
import { EchoAvatar, ECHO_AVATARS, getEchoAvatar } from './EchoAvatar'
import { useStore } from '@/store'
import { ipc } from '@/lib/ipc'
import { WRITING_UI_STYLES } from '@/lib/briefing-font-size'

type EchoPrefsPatch = { echoAvatarId?: string; echoAssistantName?: string | null }

function patchEchoPrefs(p: EchoPrefsPatch) {
  try {
    if (typeof ipc.patchState === 'function') void ipc.patchState(p as Parameters<typeof ipc.patchState>[0]).catch(() => {})
  } catch { /* 测试或未就绪环境下静默降级 */ }
}

function RunningIndicator({ startedAt }: { startedAt: number }) {
  const [sec, setSec] = useState(() => Math.max(0, Math.floor((Date.now() - startedAt) / 1000)))
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  useEffect(() => {
    const id = window.setInterval(() => setSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000))), 1000)
    return () => window.clearInterval(id)
  }, [startedAt])
  return <div data-testid="echo-running-indicator" className={`text-xs flex items-center gap-2 my-2 ${isAcademic ? 'text-parchment/70' : 'text-[#8b857c]'}`}><span className="w-1.5 h-1.5 rounded-full bg-[#c96445] animate-pulse" />正在工作中 · {sec}s</div>
}

function ClarifyCard({ b }: { b: Extract<TraceBlock, { kind: 'clarify' }> }) {
  const answerClarify = useEchoStore(s => s.answerClarify)
  const [free, setFree] = useState('')
  return (
    <div data-testid="echo-clarify-card" className="my-3 rounded-xl bg-white/90 border border-black/10 p-4 shadow-sm max-w-[560px]">
      <div className="text-sm font-semibold text-[#262421] mb-3">{b.question}</div>
      {b.answered === undefined ? (
        <>
          {b.options.length > 0 && (
            <div className="space-y-2 mb-3">
              {b.options.map((o, i) => (
                <button
                  key={i}
                  type="button"
                  data-testid={`echo-clarify-option-${i}`}
                  onClick={() => void answerClarify(b.callId, o.label)}
                  className="w-full text-left rounded-lg bg-[#f6f4ef] hover:bg-[#ece8e0] px-3 py-2 border-none cursor-pointer transition-colors"
                >
                  <div className="text-[13px] text-[#262421] font-medium">{o.label}</div>
                  {o.description && <div className="text-xs text-[#8b857c] mt-0.5">{o.description}</div>}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2">
            <input
              data-testid="echo-clarify-input"
              value={free}
              onChange={e => setFree(e.target.value)}
              placeholder="或直接输入你的回答…"
              className="flex-1 text-xs border border-black/10 rounded-lg px-3 py-2 bg-white outline-none"
            />
            <button
              type="button"
              data-testid="echo-clarify-submit"
              disabled={!free.trim()}
              onClick={() => void answerClarify(b.callId, free)}
              className="text-xs px-3 py-2 rounded-lg bg-[#262421] text-white border-none cursor-pointer disabled:opacity-40"
            >回复</button>
          </div>
        </>
      ) : (
        <div data-testid="echo-clarify-answered" className="text-xs text-[#6d9c7e]">已收到你的回答：{b.answered}</div>
      )}
    </div>
  )
}

function TurnView({ turn, materialId }: { turn: EchoSession['turns'][number]; materialId?: string }) {
  const openTranscriptSource = useEchoStore(s => s.openTranscriptSource)
  const writingUIFontSize = useStore(s => s.writingUIFontSize)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const bodyFontSize = WRITING_UI_STYLES[writingUIFontSize]
  return (
    <div className="mb-8" data-testid={`echo-turn-${turn.id}`}>
      {turn.userMessage && (
        <div className={`ml-auto w-fit max-w-[78%] rounded-[20px] px-4 py-2.5 text-[14px] leading-relaxed mb-4 whitespace-pre-wrap ${isAcademic ? 'bg-white/15 text-parchment' : 'bg-[#edeae3] text-[#262421]'}`}>{turn.userMessage}</div>
      )}
      <div data-testid="echo-assistant-body" className={`leading-[1.8] space-y-1 ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`} style={{ fontSize: bodyFontSize }}>
        {(() => {
          // 把相邻连续的工具组合并为一个显示组（Codex 式默认单行汇总）
          const merged: TraceBlock[] = []
          for (const b of turn.blocks) {
            const prev = merged[merged.length - 1]
            if (b.kind === 'tool_group' && prev && prev.kind === 'tool_group') {
              merged[merged.length - 1] = { kind: 'tool_group', id: prev.id, items: [...prev.items, ...b.items] }
            } else merged.push(b)
          }
          return merged
        })().map((b, i) => {
          if (b.kind === 'tool_group') return <TraceGroupView key={b.id} group={b} />
          if (b.kind === 'clarify') return <ClarifyCard key={b.id} b={b} />
          if (b.kind === 'reasoning') {
            return (
              <details key={`r-${i}`} className="my-2 text-xs text-[#8b857c] border-l-2 border-black/10 pl-3">
                <summary className="cursor-pointer">思考过程</summary>
                <div className="whitespace-pre-wrap mt-1 leading-relaxed">{b.text}</div>
              </details>
            )
          }
          if (!b.text.trim()) return null
          return <div key={`t-${i}`} className="my-2 [&_p]:mb-2.5 [&_ul]:list-disc [&_ul]:pl-5 [&_strong]:font-semibold"><Markdown remarkPlugins={[remarkGfm]}>{b.text}</Markdown></div>
        })}
        {turn.status === 'running' && <RunningIndicator startedAt={turn.startedAt} />}
        {turn.status === 'error' && turn.errorMessage && <div className="text-xs text-[#b04a3a]">{turn.errorMessage}</div>}
        {turn.status === 'stopped' && <div className="text-xs text-[#a49e94]">已停止本轮回答</div>}
        {materialId && turn.status !== 'running' && (
          <div className={`pt-1 text-xs ${isAcademic ? 'text-parchment/55' : 'text-[#9a948b]'}`}>
            <span className="underline decoration-black/15 underline-offset-4 cursor-pointer hover:text-[#5f5952]" onClick={() => void openTranscriptSource(materialId)}>录音原文出处</span>
          </div>
        )}
      </div>
    </div>
  )
}

export function EchoChatPanel() {
  const session = useEchoStore(s => s.session)
  const error = useEchoStore(s => s.error)
  const streaming = useEchoStore(s => s.streaming)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const bottomRef = useRef<HTMLDivElement>(null)
  const [organizeOpen, setOrganizeOpen] = useState(false)

  const [avatarId, setAvatarId] = useState('yier')
  const [customName, setCustomName] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  const nameEditingRef = useRef(false)

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        if (typeof ipc.getState !== 'function') return
        const st = (await ipc.getState()) as unknown as Record<string, unknown>
        if (!alive) return
        if (typeof st.echoAvatarId === 'string') setAvatarId(getEchoAvatar(st.echoAvatarId).id)
        if (typeof st.echoAssistantName === 'string' && st.echoAssistantName.trim()) setCustomName(st.echoAssistantName.trim())
      } catch { /* 读取偏好失败时使用默认形象 */ }
    })()
    return () => { alive = false }
  }, [])

  useEffect(() => {
    if (!pickerOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPickerOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pickerOpen])

  useEffect(() => {
    if (!session?.turns.length) return
    if (typeof bottomRef.current?.scrollIntoView === 'function') bottomRef.current.scrollIntoView({ block: 'end' })
  }, [session?.turns.length, session?.turns[session.turns.length - 1]?.blocks.length])

  const isEmpty = !session || session.turns.length === 0
  const matId = session?.materialIds?.[0] ?? session?.recordingId
  const isRunning = Boolean(streaming || session?.turns.some(t => t.status === 'running'))
  const avatar = getEchoAvatar(avatarId)
  const displayName = customName ?? avatar.defaultName

  const startEditName = () => {
    nameEditingRef.current = true
    setNameDraft(displayName)
    setEditingName(true)
  }
  const commitName = (save: boolean) => {
    if (!nameEditingRef.current) return
    nameEditingRef.current = false
    setEditingName(false)
    if (!save) return
    const next = nameDraft.trim().slice(0, 16) || null
    setCustomName(next)
    patchEchoPrefs({ echoAssistantName: next })
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col" data-testid="echo-chat-panel">
      <div className="text-center pt-2 pb-2 shrink-0 relative z-30">
        <div className={isEmpty ? '' : 'flex items-center justify-center gap-2'}>
          <div className="relative inline-block">
            <button
              type="button"
              data-testid="echo-avatar-btn"
              title="点击更换小玩偶头像"
              onClick={() => setPickerOpen(v => !v)}
              className={`mx-auto block rounded-full border-none bg-transparent p-0 cursor-pointer shadow-[0_4px_14px_rgba(0,0,0,0.14)] hover:scale-[1.04] transition-transform ${isEmpty ? '' : 'w-7 h-7 overflow-hidden'}`}
            >
              <EchoAvatar id={avatar.id} size={isEmpty ? 56 : 28} />
            </button>
          </div>
          <div className={`${isEmpty ? 'mt-1 min-h-[20px]' : ''} flex items-center justify-center`}>
            {editingName ? (
              <input
                data-testid="echo-name-input"
                autoFocus
                value={nameDraft}
                maxLength={16}
                onChange={e => setNameDraft(e.target.value)}
                onBlur={() => commitName(true)}
                onKeyDown={e => {
                  if (e.key === 'Enter') commitName(true)
                  else if (e.key === 'Escape') commitName(false)
                }}
                className="text-[13px] font-semibold text-center w-28 px-2 py-0.5 rounded-md border border-[#c96445]/50 bg-white text-[#262421] outline-none"
              />
            ) : (
              <button
                type="button"
                data-testid="echo-name-btn"
                title="点击修改名字（默认名字与头像绑定）"
                onClick={startEditName}
                className={`text-[13px] font-semibold bg-transparent border-none cursor-pointer px-2 py-0.5 rounded-md ${isAcademic ? 'text-parchment hover:bg-white/10' : 'text-[#262421] hover:bg-black/5'}`}
              >{displayName}</button>
            )}
          </div>
          {isRunning && (
            <div data-testid="echo-assistant-status" className={`${isEmpty ? 'mt-0.5 justify-center' : ''} text-[11px] flex items-center gap-1.5 ${isAcademic ? 'text-parchment/65' : 'text-[#a49e94]'}`}>
              <span className="w-1.5 h-1.5 rounded-full bg-[#c96445] animate-pulse" />运行中
            </div>
          )}
        </div>

        {pickerOpen && (
          <>
            <div className="fixed inset-0 z-20 cursor-default" onClick={() => setPickerOpen(false)} />
            <div data-testid="echo-avatar-picker" className="absolute left-1/2 -translate-x-1/2 top-full mt-1 w-[264px] rounded-2xl bg-white shadow-xl border border-black/10 p-3 z-30 text-left">
              <div className="text-[11px] text-[#8b857c] px-1 pb-2">选一个小玩偶（默认名字随头像切换）</div>
              <div className="grid grid-cols-3 gap-2">
                {ECHO_AVATARS.map(a => (
                  <button
                    key={a.id}
                    type="button"
                    data-testid={`echo-avatar-option-${a.id}`}
                    onClick={() => {
                      setAvatarId(a.id)
                      setPickerOpen(false)
                      patchEchoPrefs({ echoAvatarId: a.id })
                    }}
                    className={`flex flex-col items-center gap-1 py-2 rounded-xl border cursor-pointer transition-colors ${a.id === avatar.id ? 'border-[#c96445] bg-[#c96445]/10' : 'border-transparent bg-[#f7f5f0] hover:bg-[#efeae2]'}`}
                  >
                    <EchoAvatar id={a.id} size={42} />
                    <span className="text-xs text-[#3a342e] font-medium">{a.defaultName}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4">
        <div className="max-w-[640px] mx-auto pt-4">
          {error && <div className="text-xs text-[#b04a3a] bg-white/80 rounded-lg px-3 py-2 mb-3">{error}</div>}
          {isEmpty ? (
            <div data-testid="echo-empty-state">
              <div data-testid="echo-quote-slot" className="mb-6" style={{ '--briefing-quote-size': '15px' } as React.CSSProperties}>
                <Quote surface="briefing" />
              </div>
              <div className={`text-center text-[16px] mb-6 ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`}>把一段录音丢进来，或者直接问我点什么。</div>
              <div className={`divide-y border-t border-b mb-8 ${isAcademic ? 'divide-parchment/10 border-parchment/15' : 'divide-black/5 border-black/5'}`}>
                {[
                  { icon: '▤', title: '整理一段今天的录音', desc: '帮你分清结论、负责人待办、待确认和灵感，附原话引用' },
                  { icon: '⌕', title: '找找我提过的某本书或观点', desc: '跨录音原话和你的夜航简报学习笔记一起找' },
                  { icon: '✎', title: '把这周聊过的事串成一页回顾', desc: '汇总本周的片段，写成一份克制的周报草稿' },
                ].map((it, i) => (
                  <button
                    key={it.title}
                    type="button"
                    data-testid={`echo-idea-${i}`}
                    onClick={() => { if (i === 0) setOrganizeOpen(true); else prefillEchoIdea(i) }}
                    className={`w-full flex items-start gap-3 text-left py-3.5 bg-transparent border-none cursor-pointer px-2 rounded-lg ${isAcademic ? 'hover:bg-white/5' : 'hover:bg-white/40'}`}
                  >
                    <span className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs shrink-0 mt-0.5 ${isAcademic ? 'bg-white/10 text-parchment/75' : 'bg-[#f0ede7] text-[#8b857c]'}`}>{it.icon}</span>
                    <div>
                      <div className={`text-[14px] font-semibold ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`}>{it.title}</div>
                      <div className={`text-xs mt-0.5 ${isAcademic ? 'text-parchment/70' : 'text-[#8b857c]'}`}>{it.desc}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            session.turns.map(t => <TurnView key={t.id} turn={t} materialId={matId} />)
          )}
          {isAcademic && <PaintingPlate className="max-w-[560px] mb-6" />}
          <div ref={bottomRef} />
        </div>
      </div>
      <div className="px-6">
        <EchoComposer />
      </div>
      <EchoOrganizePicker open={organizeOpen} onClose={() => setOrganizeOpen(false)} />
    </div>
  )
}

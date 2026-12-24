import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { EchoTurn, TeamRoomItem } from '@shared/echo'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore, type TeamPrivateTab } from '@/store/echo-team'
import { ipc } from '@/lib/ipc'
import { EchoAvatar } from '../EchoAvatar'
import { BigMentionBadge, MentionText, MentionMarkdown } from './MentionText'
import { EchoMarkdown } from '../EchoMarkdown'
import { ToolTraceSummary } from './TraceBlocksView'
import { PaintingPlate } from '@/components/briefing/PaintingPlate'
import { WRITING_UI_STYLES } from '@/lib/briefing-font-size'

function textOfBlocks(turn: EchoTurn): string {
  return turn.blocks.filter(b => b.kind === 'assistant_text').map(b => (b as Extract<typeof b, { kind: 'assistant_text' }>).text).join('')
}

export function EchoTeamRoomMain() {
  const activeTarget = useEchoTeamStore(s => s.activeTarget)
  const agents = useEchoTeamStore(s => s.agents)
  const roomItems = useEchoTeamStore(s => s.roomItems)
  const privateThreads = useEchoTeamStore(s => s.privateThreads)
  const runningByKey = useEchoTeamStore(s => s.runningByKey)
  const privateTab = useEchoTeamStore(s => s.privateTab)
  const draftsByTarget = useEchoTeamStore(s => s.draftsByTarget)
  const quotedRefsByTarget = useEchoTeamStore(s => s.quotedRefsByTarget)
  const mentionsByTarget = useEchoTeamStore(s => s.mentionsByTarget)
  const error = useEchoTeamStore(s => s.error)
  const preview = useEchoTeamStore(s => s.preview)
  const artifacts = useEchoTeamStore(s => s.artifacts)
  const memoryFiles = useEchoTeamStore(s => s.memoryFiles)
  const materials = useEchoStore(s => s.materials)
  const setTab = useEchoStore(s => s.setTab)
  const setConfigSubTab = useEchoStore(s => s.setConfigSubTab)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')
  const currentTab = useEchoStore(s => s.tab)
  const writingUIFontSize = useStore(s => s.writingUIFontSize)

  const [roomTab, setRoomTab] = useState<'chat' | 'artifacts' | 'memory'>('chat')
  const [mentionMenuOpen, setMentionMenuOpen] = useState(false)
  const [materialMenuOpen, setMaterialMenuOpen] = useState(false)
  const paintingPlateEnabled = useStore(s => s.paintingPlateEnabled)
  useEffect(() => { setRoomTab('chat') }, [activeTarget])

  // 点击下拉菜单外部或按 Escape 时收起 composer 菜单，切换窗口时同步收起
  useEffect(() => {
    setMentionMenuOpen(false)
    setMaterialMenuOpen(false)
  }, [activeTarget])
  useEffect(() => {
    if (!mentionMenuOpen && !materialMenuOpen) return
    const onPointer = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null
      if (t?.closest('[data-echo-composer-popover], [data-testid="echo-team-mention-btn"], [data-testid="echo-team-mount-material-btn"]')) return
      setMentionMenuOpen(false)
      setMaterialMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setMentionMenuOpen(false); setMaterialMenuOpen(false) }
    }
    document.addEventListener('pointerdown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onPointer); window.removeEventListener('keydown', onKey) }
  }, [mentionMenuOpen, materialMenuOpen])
  const mountedMaterialId = useEchoStore(s => s.mountedMaterialId)
  const mountedMaterialTitle = useEchoStore(s => s.mountedMaterialTitle)
  const [codexInfo, setCodexInfo] = useState<{ installed: boolean; authPresent?: boolean; error?: string } | null>(null)
  const codexMissing = codexInfo ? !codexInfo.installed : false
  const streamRef = useRef<HTMLDivElement | null>(null)

  const isRoom = activeTarget === 'room'
  const currentAgent = isRoom ? (agents.find(a => a.isMain) || agents[0]) : agents.find(a => a.id === activeTarget)
  const running = isRoom ? Boolean(runningByKey.room) : Boolean(runningByKey[`private:${activeTarget}`])
  const draft = draftsByTarget[activeTarget] ?? ''
  const mentionIds = mentionsByTarget[activeTarget] ?? []
  const quotedRefs = quotedRefsByTarget[activeTarget] ?? []
  const allNames = useMemo(() => [...agents.map(a => a.name), '所有人'], [agents])

  const refreshCodexStatus = () => {
    if (typeof ipc.echoTeamCodexStatus !== 'function') return
    void ipc.echoTeamCodexStatus().then(r => setCodexInfo({ installed: r.installed, authPresent: r.authPresent, ...(r.error ? { error: r.error } : {}) })).catch((e) => setCodexInfo({ installed: false, error: (e as Error)?.message || String(e) }))
  }

  useEffect(() => {
    if (currentTab === 'chat') refreshCodexStatus()
  }, [currentTab])

  useEffect(() => {
    const el = streamRef.current
    if (!el) return
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 260
    if (nearBottom) el.scrollTop = el.scrollHeight
  }, [roomItems, privateTab, activeTarget, privateThreads])

  const doSend = async () => {
    if (running || !draft.trim()) return
    const st = useEchoTeamStore.getState()
    await st.send({ ...(mountedMaterialId ? { materialId: mountedMaterialId } : {}) })
    if (!useEchoTeamStore.getState().error) useEchoStore.getState().unmountMaterial?.()
  }

  const openDir = (subdir: 'workspace' | 'artifacts' | 'memory') => {
    if (!currentAgent) return
    void ipc.echoTeamOpenDir({ agentId: currentAgent.id, subdir })
  }

  const renderTurnContent = (turn: EchoTurn | undefined, fallbackText: string, keyPrefix: string) => {
    const bubbleCls = 'rounded-2xl bg-white/95 border border-black/8 px-4 py-3 text-[13.5px] text-[#262421] leading-relaxed shadow-sm'
    if (!turn) {
      return fallbackText ? <div className={bubbleCls}><MentionMarkdown text={fallbackText} names={allNames} /></div> : null
    }
    const blocks = turn.blocks || []
    const nodes: ReactNode[] = []
    let pending: EchoTurn['blocks'] = []
    const flush = (pos: number) => {
      if (!pending.length) return
      const group = pending
      pending = []
      nodes.push(<ToolTraceSummary key={`${keyPrefix}-trace-${pos}`} turn={{ ...turn, blocks: group }} />)
    }
    blocks.forEach((b, i) => {
      if (b.kind === 'assistant_text') {
        flush(i)
        if (b.text.trim()) nodes.push(<div key={`${keyPrefix}-txt-${i}`} className={bubbleCls}><MentionMarkdown text={b.text} names={allNames} /></div>)
      } else {
        pending.push(b)
      }
    })
    flush(blocks.length)
    if (!nodes.length && fallbackText) nodes.push(<div key={`${keyPrefix}-fb`} className={bubbleCls}><MentionMarkdown text={fallbackText} names={allNames} /></div>)
    return <>{nodes}</>
  }

  const renderUserItem = (item: TeamRoomItem) => (
    <div key={item.id} className="flex justify-end" data-testid={`echo-room-item-${item.id}`}>
      <div className="max-w-[82%] rounded-2xl rounded-br-md bg-white/95 border border-black/8 px-4 py-2.5 text-[13.5px] text-[#262421] shadow-sm">
        <MentionText text={item.text || ''} names={allNames} />
      </div>
    </div>
  )

  const renderDelegationItem = (item: TeamRoomItem) => (
    <div key={item.id} data-testid="echo-team-delegation-card" data-item-id={item.id} className="rounded-2xl border-2 border-[#c96445]/40 bg-[#fff7f0] p-4 shadow-sm space-y-2.5">
      <div className="flex items-center gap-2.5 flex-wrap">
        <span className="text-xs text-[#8b6d5c] font-medium">主助理 艾特了</span>
        <BigMentionBadge name={item.targetAgentName || item.authorName} testId={`echo-delegation-mention-${item.id}`} />
        <span className={`ml-auto text-[11px] px-2 py-0.5 rounded-full font-medium ${item.status === 'running' ? 'bg-[#fbe5d7] text-[#b44e2d]' : item.status === 'done' ? 'bg-[#e4f0e8] text-[#457657]' : 'bg-[#f8e5e3] text-[#b04a3a]'}`}>
          {item.status === 'running' ? '● 正在处理中' : item.status === 'done' ? '✓ 已完成' : '出错'}
        </span>
      </div>
      {item.task && (
        <div className="rounded-xl bg-white/80 border border-black/5 px-3 py-2 text-xs text-[#4b4741]">
          <span className="text-[#a49e94] mr-2">委派的任务</span>{item.task}
        </div>
      )}
      {item.text && (
        <div className="text-[13.5px] text-[#262421] leading-relaxed bg-white rounded-xl px-3.5 py-3 border border-black/5" data-testid="echo-delegation-answer">
          <MentionText text={item.text} names={allNames} />
        </div>
      )}
      {item.errorMessage && <div className="text-xs text-[#b04a3a]">{item.errorMessage}</div>}
      {item.artifactNames && item.artifactNames.length > 0 && item.targetAgentId && (
        <div className="flex flex-wrap gap-2">
          {item.artifactNames.map(n => (
            <button key={n} type="button" onClick={() => void useEchoTeamStore.getState().openArtifact(item.targetAgentId!, n)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#c96445]/30 text-xs text-[#b44e2d] cursor-pointer">📄 {n}</button>
          ))}
        </div>
      )}
      {item.childTurn && <ToolTraceSummary turn={item.childTurn} />}
    </div>
  )

  const renderAgentItem = (item: TeamRoomItem) => (
    <div key={item.id} className="flex gap-3 items-start" data-testid={`echo-room-item-${item.id}`}>
      <div className="pt-0.5"><EchoAvatar id={item.authorAvatarId || currentAgent?.avatarId} size={32} /></div>
      <div className="flex-1 min-w-0 space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[12.5px] font-semibold text-[#262421] px-2 py-0.5 rounded-full" style={isAcademic ? { backgroundColor: 'rgba(255,252,247,0.88)' } : undefined}>{item.authorName}</span>
          {item.authorId === 'main-assistant' && <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-[#fbece5] text-[#b44e2d] font-medium">主助理 · 掌管群聊</span>}
          {item.status === 'running' && <span className="text-[11px] text-[#c96445] animate-pulse">正在回复…</span>}
        </div>
        {renderTurnContent(item.childTurn, item.text || '', item.id)}
        {item.errorMessage && <div className="text-xs text-[#b04a3a]">{item.errorMessage}</div>}
        {item.artifactNames && item.artifactNames.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {item.artifactNames.map(n => (
              <button key={n} type="button" onClick={() => void useEchoTeamStore.getState().openArtifact(item.authorId || activeTarget, n)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-black/15 text-xs text-[#4b4741] cursor-pointer">📄 {n}</button>
            ))}
          </div>
        )}
      </div>
    </div>
  )

  const renderPrivateChat = () => {
    const thread = currentAgent ? privateThreads[currentAgent.id] : undefined
    const turns = thread?.turns || []
    return (
      <div className="space-y-5" data-testid="echo-private-chat-stream">
        <div className={`text-center text-xs py-1 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>这是你和「{currentAgent?.name}」的一对一私聊窗口（独立上下文，不会刷屏到主群聊）</div>
        {turns.length === 0 && <div className={`text-center text-xs py-10 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>还没有私聊记录。直接给它下达任务，或去「配置 → 技能」看看它挂载的专有技能。</div>}
        {turns.map(turn => (
          <div key={turn.id} className="space-y-2.5" data-testid={`echo-private-turn-${turn.id}`}>
            <div className="flex justify-end">
              <div className="max-w-[82%] rounded-2xl bg-white px-4 py-2 text-[13.5px] text-[#262421] border border-black/8 whitespace-pre-wrap shadow-sm">{turn.userMessage}</div>
            </div>
            <div className="flex gap-3 items-start">
              <EchoAvatar id={currentAgent?.avatarId} size={30} />
              <div className="flex-1 min-w-0 space-y-2">
                <div><span className="inline-block px-2 py-0.5 rounded-full bg-white/90 text-xs font-semibold text-[#4b4741]">{currentAgent?.name}</span>{turn.status === 'running' && <span className="ml-2 text-xs font-medium text-[#c96445]">正在工作…</span>}</div>
                {renderTurnContent(turn, textOfBlocks(turn), turn.id)}
                {turn.errorMessage && <div className="text-xs text-[#b04a3a]">{turn.errorMessage}</div>}
              </div>
            </div>
          </div>
        ))}
      </div>
    )
  }

  const renderPrivateSideTab = (kind: TeamPrivateTab) => {
    if (!currentAgent) return null
    if (kind === 'work') {
      const agentItems = currentAgent ? roomItems.filter(i => i.authorId === currentAgent.id || i.targetAgentId === currentAgent.id) : []
      return (
        <div className="space-y-3" data-testid="echo-private-work-tab">
          <div className={`text-xs ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>「{currentAgent?.name}」在主群聊中参与的发言与任务记录（它的群聊线程与私聊线程互相隔离）：</div>
          {agentItems.length === 0 && <div className={`text-center text-xs py-10 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>它还没有在主群聊里发言过。</div>}
          {agentItems.map(it => (
            <div key={it.id} className="rounded-xl bg-white p-3.5 border border-black/8 text-xs space-y-1.5">
              <div className="flex justify-between text-[#8b857c]"><span>{it.kind === 'delegation' ? `主助理委派：${it.task || ''}` : '主群聊发言'}</span><span>{new Date(it.createdAt).toLocaleTimeString()}</span></div>
              {it.text && <div className="text-[#262421] text-[13px] leading-relaxed line-clamp-4">{it.text}</div>}
              <button type="button" onClick={() => useEchoTeamStore.getState().selectTarget('room')} className="text-[#c96445] bg-transparent border-none cursor-pointer p-0 text-xs">去主群聊查看上下文 ›</button>
            </div>
          ))}
        </div>
      )
    }
    if (kind === 'artifacts') return renderArtifactsList(currentAgent.id)
    return renderMemoryList(currentAgent.id)
  }

  function renderArtifactsOrMemory(t: 'artifacts' | 'memory', id: string) { return t === 'artifacts' ? renderArtifactsList(id) : renderMemoryList(id) }

  function renderArtifactsList(targetAgentId: string) {
    const list = artifacts[targetAgentId] || []
    const openItem = (name: string) => void useEchoTeamStore.getState().openArtifact(targetAgentId, name)
    return (
      <div className="space-y-3" data-testid="echo-private-artifacts-tab">
        <div className={`flex items-center justify-between text-xs ${isAcademic ? 'text-parchment/75' : 'text-[#6f6a62]'}`}>
          <span>产物空间 · <span className="font-mono text-[11px]">agents/{targetAgentId}/artifacts/</span></span>
          <button type="button" onClick={() => void ipc.echoTeamOpenDir({ agentId: targetAgentId, subdir: 'artifacts' })} className={`bg-transparent border-none cursor-pointer ${isAcademic ? 'text-[#e8906d] hover:text-[#f3a485]' : 'text-[#c96445]'}`}>在文件夹中打开 ↗</button>
        </div>
        {list.length === 0 && <div className={`text-center text-xs py-10 ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>产物空间还没有文件。通过 `save_artifact` 工具保存的报告与大纲会出现在这里。</div>}
        <div className="grid grid-cols-2 gap-3">
          {list.map(a => (
            <div key={a.path} className="rounded-xl bg-white border border-black/10 p-3.5 hover:border-[#c96445]/40 cursor-pointer" onClick={() => openItem(a.name)}>
              <div className="text-[13px] font-semibold text-[#262421] truncate">📄 {a.name}</div>
              <div className="text-[11px] text-[#a49e94] mt-1">{(a.size / 1024).toFixed(1)} KB · {new Date(a.mtimeMs).toLocaleString()}</div>
            </div>
          ))}
        </div>
      </div>
    )
  }

  function renderMemoryList(targetAgentId: string) {
    const files = memoryFiles[targetAgentId] || []
    return (
      <div className="space-y-3" data-testid="echo-private-memory-tab">
        <div className={`text-xs ${isAcademic ? 'text-parchment/75' : 'text-[#6f6a62]'}`}>记忆空间（`MEMORY.md` 索引 + `memory/` 主题文件）：</div>
        <div onClick={() => void useEchoTeamStore.getState().openMemoryFile(targetAgentId, 'MEMORY.md', true)} className="rounded-xl bg-[#fff7f0] border border-[#c96445]/30 p-3.5 cursor-pointer">
          <div className="text-[13px] font-semibold text-[#262421]">🧠 MEMORY.md（长期记忆索引）</div>
          <div className="text-xs text-[#8b857c] mt-1">每次会话自动注入该 Agent 的长期记忆要点，点击查看全文</div>
        </div>
        {files.length === 0 ? <div className="text-xs text-[#a49e94] px-1 py-3">还没有主题记忆文件；成员可用 `save_memory_note` 工具自动沉淀记忆。</div> : (
          <div className="grid grid-cols-2 gap-2.5">
            {files.map(f => (
              <div key={f} onClick={() => void useEchoTeamStore.getState().openMemoryFile(targetAgentId, f)} className="rounded-xl bg-white border border-black/10 p-3 text-xs cursor-pointer hover:border-[#c96445]/40">📖 memory/{f}</div>
            ))}
          </div>
        )}
      </div>
    )
  }

  const threadPlan = !isRoom && currentAgent ? privateThreads[currentAgent.id]?.plan : undefined

  return (
    <div className={`flex-1 min-h-0 flex flex-col overflow-hidden ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`} data-testid={isRoom ? 'echo-team-room-main' : 'echo-team-agent-main'}>
      {/* Header */}
      <div
        className={`px-6 py-3.5 border-b flex items-center justify-between gap-3 bg-transparent ${isAcademic ? 'border-parchment/12 text-parchment' : 'border-black/8 text-[#262421]'}`}
      >
        {isRoom ? (
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[16px] font-semibold flex items-center gap-1.5"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#d97757" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3c.6 3-2.5 4.5-2.5 7.5a2.5 2.5 0 0 0 5 0c0-1.3.9-2.8 1.5-3.5 1 1.5 2 3 2 5a6 6 0 0 1-12 .8C5.6 9.8 9.5 7.6 12 3Z"/></svg>主群聊</span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#fbece5] text-[#b44e2d] font-medium">{currentAgent?.name || '主助理'}掌管</span>
              <span className={`text-xs ${isAcademic ? 'text-parchment/70' : 'text-[#6f6a62]'}`}>不 @ 默认主助理答 · @名字 直接叫成员</span>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3 min-w-0">
            <EchoAvatar id={currentAgent?.avatarId} size={36} />
            <div className="min-w-0">
              <div className={`text-[15px] font-semibold truncate ${isAcademic ? 'text-parchment' : 'text-[#262421]'}`}>{currentAgent?.name || '成员'} <span className={`text-xs font-normal ml-1 ${isAcademic ? 'text-parchment/60' : 'text-[#8b857c]'}`}>专属窗口 · Codex</span></div>
              <div className={`text-xs truncate max-w-xl ${isAcademic ? 'text-parchment/65' : 'text-[#6f6a62]'}`}>{currentAgent?.specialty || '专长未填写'} · workspace: agents/{currentAgent?.id}/workspace/</div>
            </div>
          </div>
        )}
        <div className="flex items-center gap-2 shrink-0">
          {isRoom && currentAgent && (
            <button type="button" data-testid="echo-team-edit-main" onClick={() => useEchoTeamStore.getState().openEditor(currentAgent)} className="px-3 py-1.5 rounded-full text-xs bg-white/95 border border-black/10 cursor-pointer text-[#262421]">设置主助理</button>
          )}
          {!isRoom && currentAgent && (
            <>
              <button type="button" data-testid="echo-team-open-ws" onClick={() => openDir('workspace')} className="px-3 py-1.5 rounded-full text-xs bg-white/95 border border-black/10 cursor-pointer text-[#262421]">工作区目录 ↗</button>
              <button type="button" data-testid="echo-team-edit-current" onClick={() => useEchoTeamStore.getState().openEditor(currentAgent)} className="px-3 py-1.5 rounded-full text-xs bg-[#262421] text-white border-none cursor-pointer">编辑 Agent</button>
            </>
          )}
        </div>
      </div>

      {/* Private window tabs */}
      {!isRoom && (
        <div className={`px-6 border-b flex gap-6 text-xs bg-transparent ${isAcademic ? 'border-parchment/12 text-parchment' : 'border-black/8 text-[#262421]'}`}>
          {([['chat', '私聊'], ['work', '工作记录'], ['artifacts', `产物 (${(artifacts[activeTarget]?.length || 0)})`], ['memory', '记忆']] as [TeamPrivateTab, string][]).map(([id, label]) => (
            <button key={id} type="button" data-testid={`echo-team-subtab-${id}`} onClick={() => useEchoTeamStore.getState().setPrivateTab(id)} className={`py-2.5 bg-transparent border-none cursor-pointer border-b-2 text-xs ${privateTab === id ? (isAcademic ? 'font-semibold text-parchment border-b-[#d97757]' : 'font-semibold text-[#262421] border-b-[#262421]') : (isAcademic ? 'text-parchment/65 border-b-transparent' : 'text-[#6f6a62] border-b-transparent')}`}>{label}</button>
          ))}
        </div>
      )}

      {isRoom && (
        <div className={`px-6 border-b flex gap-6 text-xs bg-transparent ${isAcademic ? 'border-parchment/12 text-parchment' : 'border-black/8 text-[#262421]'}`}>
          {([['chat', '群聊消息'], ['artifacts', `主助理产物 (${(currentAgent ? artifacts[currentAgent.id]?.length || 0 : 0)})`], ['memory', '主助理记忆']] as const).map(([id, label]) => (
            <button key={id} type="button" data-testid={`echo-room-tab-${id}`} onClick={() => setRoomTab(id)} className={`py-2.5 bg-transparent border-none cursor-pointer border-b-2 text-xs ${roomTab === id ? (isAcademic ? 'font-semibold text-parchment border-b-[#d97757]' : 'font-semibold text-[#262421] border-b-[#262421]') : (isAcademic ? 'text-parchment/65 border-b-transparent' : 'text-[#6f6a62] border-b-transparent')}`}>{label}</button>
          ))}
        </div>
      )}

      {codexMissing && (
        <div data-testid="echo-team-codex-warning" style={isAcademic ? { backgroundColor: 'rgba(255,246,232,0.92)', backdropFilter: 'blur(8px)' } : undefined} className="mx-6 mt-3 rounded-xl bg-[#fff6e8] border border-[#e5b96e]/50 px-4 py-2.5 text-xs text-[#8a6224]">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span>尚未检测到可用的 Codex CLI（或握手失败）。Echo Agent Team 由本机 Codex app-server 驱动，请先安装并登录 Codex，或检查命令路径。</span>
            <div className="flex items-center gap-2 shrink-0">
              <button type="button" data-testid="echo-team-recheck-codex" onClick={refreshCodexStatus} className="px-2.5 py-1 rounded-lg bg-white/80 border border-[#e5b96e]/60 text-[#8a6224] cursor-pointer">重新检测</button>
              <button type="button" onClick={() => { setConfigSubTab('team'); setTab('config') }} className="text-[#b44e2d] font-medium bg-transparent border-none cursor-pointer">去配置 Codex 命令 ›</button>
            </div>
          </div>
          {(codexInfo?.error || codexInfo?.authPresent === false) && (
            <details className="mt-1.5 text-[11px] text-[#8b6d4a]">
              <summary className="cursor-pointer">查看具体原因</summary>
              <div className="mt-1 whitespace-pre-wrap break-all font-mono">{codexInfo?.error || '未找到 Echo 专属 CODEX_HOME 下的 auth.json 登录凭证（可在配置页或终端同步 Codex 登录）'}</div>
            </details>
          )}
        </div>
      )}

      {/* Fixed painting strip (visible immediately when toggled, not buried in scroll history) */}
      {isAcademic && paintingPlateEnabled && ((isRoom && roomTab === 'chat') || (!isRoom && privateTab === 'chat')) && (
        <div className="shrink-0 flex justify-center pt-3 px-6">
          <div className="w-[340px] [&_figure]:w-full"><PaintingPlate className="!mb-2 w-full" caption="今日展品" /></div>
        </div>
      )}

      {/* Stream */}
      <div ref={streamRef} className="flex-1 min-h-0 overflow-y-auto px-6 py-5 bg-transparent" data-testid="echo-team-stream">
        {isRoom ? (
          <div className="max-w-[880px] mx-auto space-y-5">
            {roomItems.length === 0 && (
              <div className="flex justify-center py-4">
                <div style={isAcademic ? { backgroundColor: 'rgba(255,252,247,0.88)', backdropFilter: 'blur(8px)' } : undefined} className="rounded-2xl px-6 py-4 text-xs text-[#5f5a52] space-y-1.5 shadow-sm border border-black/5 bg-white/85">
                  <div className="flex justify-center py-0.5"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#d97757" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3c.6 3-2.5 4.5-2.5 7.5a2.5 2.5 0 0 0 5 0c0-1.3.9-2.8 1.5-3.5 1 1.5 2 3 2 5a6 6 0 0 1-12 .8C5.6 9.8 9.5 7.6 12 3Z"/></svg></div>
                  <div className="text-sm font-semibold text-[#262421]">欢迎来到主群聊</div>
                  <div>直接和主助理说话（它会按需艾特其他成员），或用输入框上方 <code className="text-[#b44e2d] font-semibold">@名字</code> 直接点名一位专家。</div>
                </div>
              </div>
            )}
            {roomTab !== 'chat' && currentAgent ? renderArtifactsOrMemory(roomTab, currentAgent.id) : (<>
            {roomItems.map(item => item.kind === 'user' ? renderUserItem(item) : item.kind === 'delegation' ? renderDelegationItem(item) : item.kind === 'agent' ? renderAgentItem(item) : (
              <div key={item.id} className="text-center text-xs text-[#8b857c]">{item.text}</div>
            ))}
            </>)}
          </div>
        ) : (
          <div className="max-w-[880px] mx-auto">
            {privateTab === 'chat' && renderPrivateChat()}
            {privateTab !== 'chat' && renderPrivateSideTab(privateTab)}
          </div>
        )}
      </div>

      {/* Todo plan */}
      {threadPlan && threadPlan.items.length > 0 && (
        <div className="mx-6 mt-2 rounded-xl bg-white border border-black/10 p-3 max-h-32 overflow-y-auto">
          <div className="text-[11px] font-semibold text-[#8b857c] mb-1">当前任务清单</div>
          {threadPlan.items.map(p => (
            <div key={p.id} className="text-xs text-[#4b4741] flex items-center gap-2 py-0.5"><span>{p.status === 'completed' ? '✅' : p.status === 'in_progress' ? '🔄' : '⬜'}</span><span>{p.text}</span></div>
          ))}
        </div>
      )}

      {/* Composer */}
      <div className={`px-6 pt-2 pb-4 relative border-t bg-transparent ${isAcademic ? 'border-parchment/12' : 'border-black/8'}`}>
        {error && (
          <div data-testid="echo-team-error" className="max-w-[880px] mx-auto mb-2 rounded-lg bg-[#faf0ed] text-[#b04a3a] text-xs px-3 py-2 flex justify-between">
            <span>{error}</span>
            <button type="button" onClick={() => useEchoTeamStore.getState().clearError()} className="bg-transparent border-none cursor-pointer text-[#b04a3a]">✕</button>
          </div>
        )}

        {(mentionIds.length > 0 || mountedMaterialId || (quotedRefs.length > 0)) && (
          <div className="max-w-[880px] mx-auto mb-2 flex flex-wrap gap-2">
            {quotedRefs.map((q, qi) => (
              <span key={`qr-${qi}`} data-testid={`echo-quoted-ref-chip-${qi}`} className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#f5efe4] border border-[#c96445]/25 text-xs text-[#5f4a3c] max-w-[420px]" title={q}>
                <span className="truncate">引用：{q.replace(/\s+/g, ' ').slice(0, 48)}{q.length > 48 ? '…' : ''}</span>
                <button type="button" data-testid={`echo-quoted-ref-remove-${qi}`} aria-label="移除引用" onClick={() => useEchoTeamStore.getState().removeQuotedReference(activeTarget, qi)} className="bg-transparent border-none text-[#8b5a3c] cursor-pointer leading-none">×</button>
              </span>
            ))}
            {mentionIds.map(id => {
              const a = agents.find(x => x.id === id)
              if (!a) return null
              return (
                <span key={id} data-testid={`echo-composer-mention-chip-${id}`} className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#c96445] text-white text-xs font-semibold">
                  @{a.name}
                  <button type="button" onClick={() => useEchoTeamStore.getState().toggleMention(activeTarget, id)} className="bg-transparent border-none text-white cursor-pointer leading-none">×</button>
                </span>
              )
            })}
            {mountedMaterialId && (
              <span data-testid="echo-mounted-line" className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#fbece5] border border-[#c96445]/30 text-xs text-[#b44e2d] font-medium">
                🎙 正在聊《{mountedMaterialTitle || materials.find(m => m.id === mountedMaterialId)?.title || '这段录音'}》
                <button type="button" aria-label="取消挂载" onClick={() => useEchoStore.getState().unmountMaterial?.()} className="bg-transparent border-none text-[#b44e2d] cursor-pointer leading-none">×</button>
              </span>
            )}
          </div>
        )}

        <div className="max-w-[880px] mx-auto rounded-2xl bg-white border border-black/15 shadow-sm p-3 focus-within:border-[#c96445]/50 transition-colors relative">
          <textarea
            data-testid="echo-team-composer-input"
            value={draft}
            onChange={e => useEchoTeamStore.getState().setDraft(activeTarget, e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void doSend() }
            }}
            rows={3}
            placeholder={isRoom ? '在群里说话（默认主助理答）；输入 @名字 可直接点名成员，如 @资料专家 …' : `给 ${currentAgent?.name || '成员'} 发私聊…（Enter 发送，Shift+Enter 换行）`}
            style={{ fontSize: WRITING_UI_STYLES[writingUIFontSize || 'base'] }}
            className="w-full text-[#262421] bg-transparent border-none outline-none resize-none leading-relaxed"
          />
          <div className="flex items-center justify-between mt-1.5 relative">
            <div className="flex items-center gap-2 relative">
              {isRoom && (
                <button type="button" data-testid="echo-team-mention-btn" onClick={() => { setMentionMenuOpen(v => !v); setMaterialMenuOpen(false) }} className="px-2.5 py-1 rounded-lg text-xs bg-[#f5f1ea] text-[#b44e2d] font-semibold border-none cursor-pointer hover:bg-[#fbece5]">@ 成员</button>
              )}
              <button type="button" data-testid="echo-team-mount-material-btn" onClick={() => { setMaterialMenuOpen(v => !v); setMentionMenuOpen(false) }} className="px-2.5 py-1 rounded-lg text-xs bg-[#f5f1ea] text-[#5f5a52] border-none cursor-pointer">＋ 录音素材</button>
              <span className="text-[11px] text-[#a49e94]">Codex harness</span>

              {mentionMenuOpen && (
                <div data-echo-composer-popover="1" data-testid="echo-team-mention-menu" className="absolute bottom-10 left-0 w-72 rounded-xl bg-white text-[#262421] shadow-xl border border-black/10 p-2 z-30 space-y-0.5">
                  {agents.filter(a => isRoom || a.id !== activeTarget).map(a => (
                    <button key={a.id} type="button" data-testid={`echo-team-mention-pick-${a.id}`} onClick={() => { useEchoTeamStore.getState().toggleMention(activeTarget, a.id); setMentionMenuOpen(false) }} className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-[#262421] bg-transparent border-none cursor-pointer hover:bg-[#f7f4ee] text-left">
                      <span className="shrink-0 whitespace-nowrap font-medium text-[#262421]">@{a.name}</span><span className="text-[11px] text-[#6f6a62] truncate ml-auto min-w-0">{a.specialty}</span>
                    </button>
                  ))}
                </div>
              )}
              {materialMenuOpen && (
                <div data-echo-composer-popover="1" className="absolute bottom-10 left-0 w-72 rounded-xl bg-white text-[#262421] shadow-xl border border-black/10 p-2 z-30 max-h-56 overflow-y-auto">
                  {materials.filter(m => m.status === 'ready').length === 0 && <div className="text-xs text-[#a49e94] p-2">还没有已转写完成的录音素材</div>}
                  {materials.filter(m => m.status === 'ready').map(m => (
                    <button key={m.id} type="button" onClick={() => { useEchoStore.getState().mountMaterial?.(m.id); setMaterialMenuOpen(false) }} className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-[#262421] bg-transparent border-none cursor-pointer hover:bg-[#f7f4ee] truncate">🎙 {m.title}</button>
                  ))}
                </div>
              )}
            </div>
            {running ? (
              <button type="button" data-testid="echo-team-stop" onClick={() => void useEchoTeamStore.getState().stop()} className="px-4 py-1.5 rounded-full text-xs bg-[#b04a3a] text-white border-none cursor-pointer">■ 停止本轮</button>
            ) : (
              <button type="button" data-testid="echo-team-send" disabled={!draft.trim()} onClick={() => void doSend()} className="px-5 py-1.5 rounded-full text-xs bg-[#262421] text-white border-none cursor-pointer disabled:opacity-40">发送 ↑</button>
            )}
          </div>
        </div>
      </div>

      {preview && createPortal(
        <div className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-6" onClick={() => useEchoTeamStore.getState().closePreview()}>
          <div data-testid="echo-team-preview-modal" className="bg-white rounded-2xl max-w-3xl w-full max-h-[80vh] overflow-y-auto p-6 shadow-2xl text-[#262421]" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-black/10">
              <h4 className="text-sm font-semibold m-0 text-[#262421]">{preview.title}</h4>
              <button type="button" data-testid="echo-team-preview-close" onClick={() => useEchoTeamStore.getState().closePreview()} className="text-xs bg-transparent border-none cursor-pointer text-[#4b4741] font-medium">关闭 ✕</button>
            </div>
            <div className="text-[13px] leading-relaxed text-[#262421]"><EchoMarkdown content={preview.content} /></div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '@/store'
import { useEchoStore } from '@/store/echo'
import { useEchoTeamStore, type EchoAssetModalItem } from '@/store/echo-team'
import { getCardTimeIso, formatCardTimestamp, getTodoCardId, getTodoDueLabel, partitionQuoteRefs, todoMatchesCard } from '@/lib/echo-digest-helpers'
import {
  buildCardQuoteText, buildMaterialQuoteText, buildTodoQuoteText, findTopicIndexForTodo,
} from '@/lib/echo-asset-helpers'
import { formatTopicSec } from '@/lib/echo-topic-labels'
import {getEchoAssetColors, asArray } from './echo-asset-theme'
import { EchoQuoteFeedbackContext, useHasQuoteRef } from './EchoQuoteRefButton'
import { CardTopicsContent } from './CardTopicsContent'
import {
  EchoTranscriptList, MATERIAL_STATUS_LABEL, MaterialManageSection,
  MaterialTopicsPane, formatAudioClock,
} from './EchoMaterialSections'

function ModalSwitch({ checked, onChange, isAcademic, testId, label }: {
  checked: boolean; onChange: () => void; isAcademic: boolean; testId: string; label: string
}) {
  return (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label} data-testid={testId} onClick={onChange}
      className={`w-9 h-[21px] rounded-full relative transition-colors border-none cursor-pointer shrink-0 p-0 ${checked ? (isAcademic ? 'bg-[#7fb38e]' : 'bg-[#5c9a70]') : (isAcademic ? 'bg-[#e8d5b7]/[0.18]' : 'bg-black/15')}`}
    >
      <span className={`absolute top-[2.5px] left-[2.5px] w-4 h-4 rounded-full bg-[#f7f1e6] shadow-[0_1px_3px_rgba(0,0,0,0.3)] transition-transform ${checked ? 'translate-x-[15px]' : 'translate-x-0'}`} />
    </button>
  )
}

function useJustQuoted(ms = 1800): [boolean, () => void] {
  const [v, setV] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current) }, [])
  const trigger = () => {
    setV(true)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setV(false), ms)
  }
  return [v, trigger]
}

function goChatWithQuote(text: string) {
  useEchoTeamStore.getState().insertQuotedReference(text)
  useEchoStore.getState().setTab('chat')
  useEchoTeamStore.getState().closeAssetModal()
  window.setTimeout(() => document.querySelector<HTMLTextAreaElement>('[data-testid="echo-team-composer-input"]')?.focus(), 80)
}

function Pill({ label, isAcademic }: { label: string; isAcademic: boolean }) {
  return (
    <span className={`inline-flex items-center h-[22px] px-2 rounded-[6px] text-[11px] font-semibold tracking-wide shrink-0 ${
      isAcademic ? 'bg-[#5a3522] text-[#f7c3a6]' : 'bg-[#3d2c21] text-[#f4c7ab]'
    }`}>{label}</span>
  )
}

export function EchoAssetModalHost() {
  const assetModal = useEchoTeamStore(s => s.assetModal)
  const isAcademic = useStore(s => s.briefingTheme !== 'newspaper')

  useEffect(() => {
    if (assetModal) void useEchoStore.getState().refreshOrganized?.()
  }, [assetModal !== null]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!assetModal || typeof document === 'undefined') return null
  return createPortal(<ModalCard key={`${assetModal.kind}:${assetModal.id}`} isAcademic={isAcademic} />, document.body)
}

function ModalCard({ isAcademic }: { isAcademic: boolean }) {
  const assetModal = useEchoTeamStore(s => s.assetModal)!
  const history = useEchoTeamStore(s => s.assetModalHistory)
  const sidePanelOpen = useEchoTeamStore(s => s.sidePanelOpen)
  const closeAssetModal = useEchoTeamStore(s => s.closeAssetModal)

  const [winSize, setWinSize] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1440,
    h: typeof window !== 'undefined' ? window.innerHeight : 960,
  }))
  const [rightInset, setRightInset] = useState(0)

  useEffect(() => {
    const update = () => {
      setWinSize({ w: window.innerWidth, h: window.innerHeight })
      const el = document.querySelector('[data-testid="echo-side-panel"]')
      if (el) {
        const r = el.getBoundingClientRect()
        setRightInset(Math.max(0, Math.round(window.innerWidth - r.left + 20)))
      } else {
        setRightInset(0)
      }
    }
    update()
    const t = window.setTimeout(update, 50)
    window.addEventListener('resize', update)
    return () => { window.clearTimeout(t); window.removeEventListener('resize', update) }
  }, [sidePanelOpen])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        useEchoTeamStore.getState().closeAssetModal()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const isTodo = assetModal.kind === 'todo'
  const isTranscriptSubview = assetModal.kind === 'card' && assetModal.view === 'transcript'
  const modalWidth = Math.max(280, Math.min(isTodo ? 460 : 560, winSize.w - rightInset - 32))
  const maxHeight = Math.round(Math.min(winSize.h * 0.8, 900))

  const last = history[history.length - 1]
  let backLabel = ''
  if (isTranscriptSubview) backLabel = '‹ 返回事件卡'
  else if (last?.kind === 'todo') backLabel = '‹ 返回待办'
  else if (last?.kind === 'card') backLabel = '‹ 返回事件卡'
  else if (last?.kind === 'material') backLabel = '‹ 返回录音'

  const pillLabel = assetModal.kind === 'todo' ? '待办' : assetModal.kind === 'material' ? '录音' : undefined

  return (
    <ModalCardShell
      isAcademic={isAcademic}
      modalWidth={modalWidth}
      maxHeight={maxHeight}
      rightInset={rightInset}
      kind={assetModal.kind}
      view={assetModal.view || 'detail'}
      pillLabel={assetModal.kind === 'card' ? undefined : pillLabel}
      backLabel={backLabel}
      onClose={closeAssetModal}
      onBack={() => {
        const st = useEchoTeamStore.getState()
        if (st.assetModal && !st.assetModalHistory.length && st.assetModal.view === 'transcript') {
          useEchoTeamStore.setState({ assetModal: { ...st.assetModal, view: 'detail' } })
        } else {
          st.backAssetModal()
        }
      }}
    />
  )
}

function ModalCardShell({ isAcademic, modalWidth, maxHeight, rightInset, kind, view, pillLabel, backLabel, onClose, onBack }: {
  isAcademic: boolean
  modalWidth: number
  maxHeight: number
  rightInset: number
  kind: EchoAssetModalItem['kind']
  view: string
  pillLabel?: string
  backLabel: string
  onClose: () => void
  onBack: () => void
}) {
  const assetModal = useEchoTeamStore(s => s.assetModal)!
  const cards = asArray(useEchoStore(s => s.cards))
  const todos = asArray(useEchoStore(s => s.todos))
  const materials = asArray(useEchoStore(s => s.materials))
  const colors = getEchoAssetColors(isAcademic)

  let title: string | undefined
  let titleSize = '16px'
  let subline: React.ReactNode

  if (kind === 'card') {
    const card = cards.find(c => c.id === assetModal.id)
    if (card) {
      title = card.title || '未命名整理卡'
      titleSize = '17px'
      const sourceMat = card.recordingId ? materials.find(m => m.id === card.recordingId) : undefined
      pillLabel = card.category === 'inspiration' ? '灵感卡' : '事件卡'
      const topicsCount = card.topics?.length || 0
      const relatedCount = todos.filter(t => todoMatchesCard(t, card)).length || card.todos?.length || 0
      const needUserTotal = (card.topics || []).filter(t => t.status === 'needs_user').length
      subline = (
        <>
          <div>{`整理于 ${formatCardTimestamp(getCardTimeIso(card))} · ${topicsCount} 个话题 · ${relatedCount} 项待办`}{needUserTotal > 0 && <span className={`ml-1.5 ${colors.accentText}`}>· {needUserTotal} 项待你拍板</span>}</div>
          {sourceMat && view !== 'transcript' && (
            <CardTranscriptLink cardId={card.id} materialId={sourceMat.id} isAcademic={isAcademic} />
          )}
        </>
      )
    }
  } else if (kind === 'todo') {
    const todo = todos.find(t => t.id === assetModal.id)
    if (todo) {
      title = todo.text
      const due = getTodoDueLabel(todo)
      const cardId = getTodoCardId(todo)
      const card = (cardId ? cards.find(c => c.id === cardId) : undefined) || cards.find(c => todoMatchesCard(todo, c))
      if (due || card) subline = [due ? `截止：${due}` : '', card ? `来源：${card.title}` : ''].filter(Boolean).join(' · ')
    }
  } else if (kind === 'material') {
    const m = materials.find(x => x.id === assetModal.id)
    title = m ? (m.title || m.fileName || '录音素材') : '录音素材'
    titleSize = '15.5px'
    if (m) {
      subline = (
        <span className={m.status === 'failed' ? (isAcademic ? 'text-[#ff9d8a]' : 'text-[#b04a3a]') : ''}>
          {`${MATERIAL_STATUS_LABEL[m.status] || m.status} · 时长 ${formatAudioClock(m.durationSec)}${(m.createdAt || '').slice(0, 10) ? ` · ${(m.createdAt || '').slice(0, 10)}` : ''}`}
        </span>
      )
    }
  }

  return (
    <div
      data-testid="echo-asset-modal-overlay"
      className="fixed inset-0 z-[90]"
      style={{ background: 'rgba(20,14,10,0.12)' }}
      onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        className="h-full w-full flex items-center justify-center pointer-events-none"
        style={{ paddingRight: rightInset }}
      >
        <div
          role="dialog"
          aria-modal="true"
          data-testid="echo-asset-modal"
          data-kind={kind}
          data-view={view}
          onMouseDown={e => e.stopPropagation()}
          className={`pointer-events-auto flex flex-col overflow-hidden rounded-[18px] border font-sans ${isAcademic ? 'bg-[#241b14] border-parchment/10 text-[#f1e7d7]' : 'bg-[#fdfbf7] border-black/10 text-[#2d261f]'}`}
          style={{
            width: modalWidth,
            maxHeight,
            boxShadow: isAcademic
              ? '0 26px 72px rgba(0,0,0,0.48), 0 4px 16px rgba(0,0,0,0.32)'
              : '0 26px 64px rgba(60,40,20,0.20), 0 4px 14px rgba(60,40,20,0.08)',
            fontFamily: '"Source Han Sans SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif',
            '--echo-font-scale': '1',
          } as React.CSSProperties}
        >
          <ModalHeader
            isAcademic={isAcademic}
            pillLabel={pillLabel || (kind === 'todo' ? '待办' : kind === 'material' ? '录音' : '事件卡')}
            backLabel={backLabel}
            onBack={onBack}
            onClose={onClose}
            title={title}
            titleSize={titleSize}
            subline={subline}
          />
          {kind === 'todo' && <TodoModalBody item={assetModal} isAcademic={isAcademic} />}
          {kind === 'card' && <CardModalBody item={assetModal} isAcademic={isAcademic} />}
          {kind === 'material' && <MaterialModalBody key={assetModal.id} item={assetModal} isAcademic={isAcademic} />}
        </div>
      </div>
    </div>
  )
}

function CardTranscriptLink({ cardId, materialId, isAcademic }: { cardId: string; materialId: string; isAcademic: boolean }) {
  const pushAssetModal = useEchoTeamStore(s => s.pushAssetModal)
  return (
    <button
      type="button"
      data-testid="echo-card-modal-open-transcript"
      onClick={() => pushAssetModal({ kind: 'card', id: cardId, view: 'transcript', materialId })}
      className={`mt-1.5 bg-transparent border-none p-0 cursor-pointer text-[12px] font-medium hover:underline ${isAcademic ? 'text-[#f2a487]' : 'text-[#b04a27]'}`}
    >查看来源录音逐字稿 ›</button>
  )
}

function ModalHeader({ isAcademic, pillLabel, backLabel, onBack, onClose, title, titleSize = '16px', subline }: {
  isAcademic: boolean
  pillLabel: string
  backLabel?: string
  onBack: () => void
  onClose: () => void
  title?: string
  titleSize?: string
  subline?: React.ReactNode
}) {
  const colors = getEchoAssetColors(isAcademic)
  return (
    <div className="shrink-0 px-5 pt-4 pb-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Pill label={pillLabel} isAcademic={isAcademic} />
          {backLabel && (
            <button
              type="button"
              data-testid="echo-asset-modal-back"
              onClick={onBack}
              className={`bg-transparent border-none p-0 cursor-pointer text-[12px] font-medium hover:underline ${colors.accentText}`}
            >{backLabel}</button>
          )}
        </div>
        <button
          type="button"
          data-testid="echo-asset-modal-close"
          aria-label="关闭详情"
          title="关闭（Esc）"
          onClick={onClose}
          className={`w-7 h-7 -mr-1.5 rounded-lg flex items-center justify-center border-none bg-transparent cursor-pointer text-[18px] leading-none ${isAcademic ? 'text-parchment/60 hover:text-parchment hover:bg-white/[0.07]' : 'text-[#857768] hover:text-[#2d261f] hover:bg-black/[0.05]'}`}
        >×</button>
      </div>
      {title !== undefined && <h3 className={`m-0 mt-2 font-semibold leading-[1.45] break-words ${colors.titleCls}`} style={{ fontSize: titleSize }}>{title}</h3>}
      {subline && <div className={`mt-1 text-[11.5px] leading-[1.55] break-words ${colors.subText}`}>{subline}</div>}
    </div>
  )
}

function PrimaryBtn({ isAcademic, onClick, testId, children }: { isAcademic: boolean; onClick: () => void; testId?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={`w-full h-10 rounded-[10px] border-none cursor-pointer text-[13px] font-semibold ${isAcademic ? 'bg-[#d97757] text-[#1e140e] hover:brightness-105' : 'bg-[#c96445] text-white hover:brightness-105'}`}
    >{children}</button>
  )
}

function SecondaryBtn({ isAcademic, onClick, testId, children }: { isAcademic: boolean; onClick: () => void; testId?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={`w-full h-[38px] rounded-[10px] border-none cursor-pointer text-[12px] font-medium transition-colors ${isAcademic ? 'bg-white/[0.07] text-parchment/90 hover:bg-white/[0.11]' : 'bg-[#efeae2] text-[#3f3932] hover:bg-[#e7e0d5]'}`}
    >{children}</button>
  )
}

function TodoModalBody({ item, isAcademic }: { item: EchoAssetModalItem; isAcademic: boolean }) {
  const todos = asArray(useEchoStore(s => s.todos))
  const cards = asArray(useEchoStore(s => s.cards))
  const materials = asArray(useEchoStore(s => s.materials))
  const toggleTodo = useEchoStore(s => s.toggleTodo)
  const pushAssetModal = useEchoTeamStore(s => s.pushAssetModal)
  const colors = getEchoAssetColors(isAcademic)
  const [sourceOpen, setSourceOpen] = useState(true)

  const todo = todos.find(t => t.id === item.id)
  const cardId = todo ? getTodoCardId(todo) : undefined
  const card = todo ? ((cardId ? cards.find(c => c.id === cardId) : undefined) || cards.find(c => todoMatchesCard(todo, c))) : undefined
  const topicIdx = card && todo ? findTopicIndexForTodo(todo, card) : undefined
  const topic = card && topicIdx !== undefined ? card.topics?.[topicIdx] : undefined
  const material = todo
    ? ((todo.source_recording_id ? materials.find(m => m.id === todo.source_recording_id) : undefined)
      || (card?.recordingId ? materials.find(m => m.id === card.recordingId) : undefined))
    : undefined
  const materialTitle = material?.title || material?.fileName || ''
  const quoteText = buildTodoQuoteText(todo || { id: '', text: '', done: false, created_at: '' }, { card, topic, materialTitle: materialTitle || undefined })
  const alreadyQuoted = useHasQuoteRef(quoteText)

  if (!todo) {
    return (
      <div className={`px-5 pb-6 text-[12.5px] ${colors.subText}`}>这条待办已不存在或已被更新。</div>
    )
  }

  const due = getTodoDueLabel(todo)
  const relatedQuotes = card && topic ? (partitionQuoteRefs(card).byTopicTitle.get(topic.title) || []).slice(0, 2) : []

  const openCardFromTodo = () => {
    if (!card) return
    pushAssetModal({ kind: 'card', id: card.id, ...(topicIdx !== undefined ? { focusTopicIndex: topicIdx } : {}) })
  }

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-1 pb-8">
        <div className={`border-t ${colors.dividerCls}`}>
          <div className={`flex items-center justify-between py-2.5 border-b ${colors.dividerCls}`}>
            <span className={`text-[12.5px] font-medium ${colors.titleCls}`}>标记完成</span>
            <ModalSwitch
              checked={todo.done}
              isAcademic={isAcademic}
              testId="echo-todo-modal-done-switch"
              label="标记完成"
              onChange={() => { void toggleTodo(todo.id, !todo.done) }}
            />
          </div>
          {due && (
            <div className={`flex items-center justify-between gap-4 py-2.5 border-b ${colors.dividerCls}`}>
              <span className={`text-[12.5px] ${colors.bodyCls}`}>截止时间</span>
              <span className={`text-[12px] ${colors.subText}`}>{due}</span>
            </div>
          )}
          {todo.owner && (
            <div className={`flex items-center justify-between gap-4 py-2.5 border-b ${colors.dividerCls}`}>
              <span className={`text-[12.5px] ${colors.bodyCls}`}>负责人</span>
              <span className={`text-[12px] ${colors.subText}`}>{todo.owner}</span>
            </div>
          )}
        </div>

        {(card || topic || material) && (
          <div className="mt-3">
            <button
              type="button"
              data-testid="echo-todo-modal-source-toggle"
              aria-expanded={sourceOpen}
              onClick={() => setSourceOpen(v => !v)}
              className={`w-full flex items-center justify-between bg-transparent border-none p-0 cursor-pointer text-left text-[12px] font-semibold ${colors.titleCls}`}
            >
              <span>来源与上下文</span>
              <span className={`text-[11px] font-normal transition-transform ${colors.subText} ${sourceOpen ? 'rotate-90' : ''}`} aria-hidden="true">›</span>
            </button>
            {sourceOpen && (
              <div className={`mt-2 space-y-2.5 text-[12px] ${colors.bodyCls}`}>
                {card && (
                  <div>
                    <div className={`text-[11px] ${colors.mutedCls}`}>所属事件卡</div>
                    <button
                      type="button"
                      data-testid="echo-todo-modal-open-card"
                      onClick={openCardFromTodo}
                      className={`mt-0.5 w-full flex items-center justify-between gap-2 bg-transparent border-none p-0 cursor-pointer text-left text-[12.5px] font-medium hover:underline ${colors.titleCls}`}
                    >
                      <span className="min-w-0 break-words">{card.title}</span>
                      <span className={`shrink-0 ${colors.mutedCls}`}>›</span>
                    </button>
                  </div>
                )}
                {topic && (
                  <div>
                    <div className={`text-[11px] ${colors.mutedCls}`}>所属话题</div>
                    <button
                      type="button"
                      data-testid="echo-todo-modal-open-topic"
                      onClick={openCardFromTodo}
                      className={`mt-0.5 w-full flex items-center justify-between gap-2 bg-transparent border-none p-0 cursor-pointer text-left text-[12.5px] hover:underline ${isAcademic ? 'text-[#f2a487]' : 'text-[#a84627]'}`}
                    >
                      <span className="min-w-0 break-words">{topic.title}{formatTopicRangeForSub(topic.startSec, topic.endSec) ? `（${formatTopicRangeForSub(topic.startSec, topic.endSec)}）` : ''}</span>
                      <span className="shrink-0">›</span>
                    </button>
                  </div>
                )}
                {material && (
                  <div>
                    <div className={`text-[11px] ${colors.mutedCls}`}>来源录音</div>
                    <button
                      type="button"
                      data-testid="echo-todo-modal-open-material"
                      onClick={() => pushAssetModal({ kind: 'material', id: material.id })}
                      className={`mt-0.5 w-full flex items-center justify-between gap-2 bg-transparent border-none p-0 cursor-pointer text-left text-[12px] hover:underline ${colors.bodyCls}`}
                    >
                      <span className="min-w-0 break-words">{materialTitle}</span>
                      <span className={`shrink-0 ${colors.mutedCls}`}>›</span>
                    </button>
                  </div>
                )}
                {relatedQuotes.length > 0 && (
                  <div>
                    <div className={`text-[11px] ${colors.mutedCls}`}>相关原话</div>
                    <ul className="mt-1 mb-0 pl-0 list-none space-y-1">
                      {relatedQuotes.map((q, i) => (
                        <li key={i} className={`text-[11.5px] leading-[1.6] break-words ${colors.subText}`}>
                          {formatTopicSec(q.startSec) && <span className="font-mono text-[10.5px] mr-1">[{formatTopicSec(q.startSec)}]</span>}
                          「{q.quote}」
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <div className={`shrink-0 relative z-10 border-t px-5 py-3.5 flex flex-col gap-2 ${colors.dividerCls} ${isAcademic ? 'bg-[#241b14]' : 'bg-[#fdfbf7]'}`}>
        <PrimaryBtn
          isAcademic={isAcademic}
          testId="echo-todo-modal-quote-chat"
          onClick={() => goChatWithQuote(quoteText)}
        >{alreadyQuoted ? '去对话聊聊（已引用）›' : '引用到对话并去聊聊 ›'}</PrimaryBtn>
      </div>
    </>
  )
}

function formatTopicRangeForSub(start?: number, end?: number): string {
  if (start === undefined) return ''
  const s = formatTopicSec(start)
  const e = end !== undefined ? formatTopicSec(end) : ''
  return e ? `${s}–${e}` : s
}

function CardModalBody({ item, isAcademic }: { item: EchoAssetModalItem; isAcademic: boolean }) {
  const cards = asArray(useEchoStore(s => s.cards))
  const materials = asArray(useEchoStore(s => s.materials))
  const pushAssetModal = useEchoTeamStore(s => s.pushAssetModal)
  const notifyBar = useContext(EchoQuoteFeedbackContext)
  const colors = getEchoAssetColors(isAcademic)
  const [justQuoted, triggerJustQuoted] = useJustQuoted(1800)

  const card = cards.find(c => c.id === item.id)
  const sourceMaterial = card?.recordingId ? materials.find(m => m.id === card.recordingId) : undefined
  const cardQuote = card ? buildCardQuoteText(card, { materialTitle: sourceMaterial?.title || sourceMaterial?.fileName }) : ''
  const alreadyQuoted = useHasQuoteRef(cardQuote)

  if (!card) {
    return <div className={`px-5 pb-6 text-[12.5px] ${colors.subText}`}>这张整理卡不存在或已被更新。</div>
  }

  const isTranscriptView = item.view === 'transcript'
  const transcriptMaterialId = item.materialId || sourceMaterial?.id || ''
  const transcriptMat = materials.find(m => m.id === transcriptMaterialId)

  const onQuoteStay = () => {
    useEchoTeamStore.getState().insertQuotedReference(cardQuote)
    notifyBar?.(true)
    triggerJustQuoted()
  }

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-1 pb-8" data-testid="echo-card-modal-scroll">
        {isTranscriptView && transcriptMaterialId ? (
          <div>
            <div className={`mb-2 text-[12px] font-medium ${colors.bodyCls}`}>逐字稿 · {transcriptMat?.title || '来源录音'}</div>
            <EchoTranscriptList
              materialId={transcriptMaterialId}
              materialTitle={transcriptMat?.title || sourceMaterial?.title || '来源录音'}
              isAcademic={isAcademic}
              seekSec={item.seekSec}
            />
          </div>
        ) : (
          <CardTopicsContent
            card={card}
            isAcademic={isAcademic}
            focusTopicIndex={item.focusTopicIndex}
            onOpenMaterial={(mid, seek) => pushAssetModal({ kind: 'card', id: card.id, view: 'transcript', materialId: mid, ...(seek !== undefined ? { seekSec: seek } : {}) })}
            materialTitle={sourceMaterial?.title || sourceMaterial?.fileName}
            sourceMaterialId={sourceMaterial?.id}
            showBrief
          />
        )}
      </div>

      <div className={`shrink-0 relative z-10 border-t px-5 py-3.5 flex flex-col gap-2 ${colors.dividerCls} ${isAcademic ? 'bg-[#241b14]' : 'bg-[#fdfbf7]'}`}>
        {isTranscriptView ? (
          <SecondaryBtn isAcademic={isAcademic} testId="echo-card-modal-back-from-transcript" onClick={() => useEchoTeamStore.getState().backAssetModal()}>
            ‹ 返回事件卡
          </SecondaryBtn>
        ) : (
          <>
            <PrimaryBtn isAcademic={isAcademic} testId="echo-card-modal-quote-chat" onClick={() => goChatWithQuote(cardQuote)}>
              {alreadyQuoted ? '去对话聊聊（已引用）›' : '引用整张卡并去对话聊聊 ›'}
            </PrimaryBtn>
            <SecondaryBtn isAcademic={isAcademic} testId="echo-card-modal-quote-stay" onClick={onQuoteStay}>
              {alreadyQuoted || justQuoted ? '✓ 已引用' : '仅引用整张卡'}
            </SecondaryBtn>
          </>
        )}
      </div>
    </>
  )
}

function MaterialModalBody({ item, isAcademic }: { item: EchoAssetModalItem; isAcademic: boolean }) {
  const materials = asArray(useEchoStore(s => s.materials))
  const cards = asArray(useEchoStore(s => s.cards))
  const pushAssetModal = useEchoTeamStore(s => s.pushAssetModal)
  const closeAssetModal = useEchoTeamStore(s => s.closeAssetModal)
  const notifyBar = useContext(EchoQuoteFeedbackContext)
  const colors = getEchoAssetColors(isAcademic)
  const [seg, setSeg] = useState<'topics' | 'transcript'>('topics')
  const [seekSec, setSeekSec] = useState<number | undefined>(item.seekSec)
  const [justQuoted, triggerJustQuoted] = useJustQuoted(1800)

  const m = materials.find(x => x.id === item.id)
  const title = m?.title || m?.fileName || '录音素材'
  const matCards = useMemo(() => cards.filter(c => c.recordingId === item.id).sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)), [cards, item.id])
  const latestCard = matCards[0]

  const materialQuote = buildMaterialQuoteText({ title: title, durationSec: m?.durationSec }, latestCard)

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-1 pb-8">
        {!m ? (
          <div className={`mb-3 text-[12px] leading-relaxed ${colors.subText}`}>这段录音素材信息暂未找到或已被删除，可在下方管理区展开查看操作。</div>
        ) : (
          <>
            {m.status === 'failed' && (
              <div className={`mb-3 rounded-[10px] px-3 py-2 text-[12px] leading-relaxed break-words ${isAcademic ? 'bg-[#e07c58]/12 text-[#ffb4a2]' : 'bg-[#fdf0ec] text-[#a53d24]'}`}>
                {m.errorMessage || m.progressText || '解析失败'}
              </div>
            )}

            <div
              role="tablist"
              aria-label="录音详情视图"
              className={`w-full flex items-center gap-1 p-0.5 rounded-[10px] mb-3.5 ${isAcademic ? 'bg-white/[0.06]' : 'bg-black/[0.05]'}`}
            >
              <button
                type="button" role="tab" aria-selected={seg === 'topics'} data-testid="echo-material-seg-topics"
                onClick={() => setSeg('topics')}
                className={`flex-1 h-7 rounded-[8px] border-none cursor-pointer text-[12px] font-medium transition-colors ${seg === 'topics'
                  ? (isAcademic ? 'bg-[#3a2b20] text-[#f1e7d7] shadow-sm' : 'bg-white text-[#2d261f] shadow-sm')
                  : (isAcademic ? 'bg-transparent text-[#e8d5b7]/85 hover:text-[#f6ead8]' : 'bg-transparent text-[#5f5348] hover:text-[#2d261f]')}`}
              >话题与待办</button>
              <button
                type="button" role="tab" aria-selected={seg === 'transcript'} data-testid="echo-material-seg-transcript"
                onClick={() => setSeg('transcript')}
                className={`flex-1 h-7 rounded-[8px] border-none cursor-pointer text-[12px] font-medium transition-colors ${seg === 'transcript'
                  ? (isAcademic ? 'bg-[#3a2b20] text-[#f1e7d7] shadow-sm' : 'bg-white text-[#2d261f] shadow-sm')
                  : (isAcademic ? 'bg-transparent text-[#e8d5b7]/85 hover:text-[#f6ead8]' : 'bg-transparent text-[#5f5348] hover:text-[#2d261f]')}`}
              >逐字稿</button>
            </div>

            {seg === 'topics' ? (
              <MaterialTopicsPane
                materialId={item.id}
                isAcademic={isAcademic}
                onOpenCard={cardId => pushAssetModal({ kind: 'card', id: cardId })}
                onSeekInTranscript={sec => { setSeekSec(sec); setSeg('transcript') }}
              />
            ) : (
              <EchoTranscriptList
                materialId={item.id}
                materialTitle={title}
                isAcademic={isAcademic}
                seekSec={seekSec}
              />
            )}
          </>
        )}

        <MaterialManageSection materialId={item.id} isAcademic={isAcademic} onDeleted={() => closeAssetModal()} />
      </div>

      <div className={`shrink-0 relative z-10 border-t px-5 py-3.5 flex flex-col gap-2 ${colors.dividerCls} ${isAcademic ? 'bg-[#241b14]' : 'bg-[#fdfbf7]'}`}>
        {m ? (
          <>
            <PrimaryBtn
              isAcademic={isAcademic}
              testId="echo-material-modal-quote-chat"
              onClick={() => goChatWithQuote(materialQuote)}
            >引用这段录音摘要到对话</PrimaryBtn>
            {latestCard ? (
              <SecondaryBtn
                isAcademic={isAcademic}
                testId="echo-material-modal-open-card"
                onClick={() => pushAssetModal({ kind: 'card', id: latestCard.id })}
              >查看完整事件卡 ›</SecondaryBtn>
            ) : (
              <SecondaryBtn
                isAcademic={isAcademic}
                onClick={() => {
                  useEchoTeamStore.getState().insertQuotedReference(materialQuote)
                  notifyBar?.(true)
                  triggerJustQuoted()
                }}
              >{justQuoted ? '✓ 已引用' : '仅引用摘要，留在本页'}</SecondaryBtn>
            )}
          </>
        ) : (
          <SecondaryBtn isAcademic={isAcademic} onClick={() => closeAssetModal()}>关闭</SecondaryBtn>
        )}
      </div>
    </>
  )
}

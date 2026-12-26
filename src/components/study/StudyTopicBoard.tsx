import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { SessionMeta, StudyTopicTab } from '@shared/index'
import { ArchiveReportModal } from '@/components/ArchiveReportModal'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { FableStyleDialog } from '@/components/FableStyleDialog'
import { ReviewFlash } from '@/components/ReviewFlash'
import { latestSession, mergePendingArchives, pendingSessionNumbers } from '@/lib/study-wall'
import { studyArtifactKey } from '@/lib/study-artifacts'
import { STUDY_FONT_STYLES, normalizeStudyFontSize } from '@/lib/study-font-size'
import { useStore } from '@/store'
import { SessionFileContent } from './SessionFileContent'
import { useStudyTopicActions } from './useStudyTopicActions'

const TABS: { id: StudyTopicTab; label: string }[] = [
  { id: 'report', label: '报告' },
  { id: 'transcript', label: '对话' },
  { id: 'diagram', label: '图表' },
  { id: 'fable', label: '寓言' },
  { id: 'review', label: '复习' },
]

function fileForTab(tab: StudyTopicTab, session: SessionMeta): string | undefined {
  if (tab === 'report') return session.reportFile
  if (tab === 'transcript') return session.transcriptFile
  if (tab === 'diagram') return session.diagramFile
  if (tab === 'fable') return session.fableFile
  return session.reviewFile
}

export function StudyTopicBoard() {
  const dirName = useStore(state => state.studySelectedDirName)
  const selectedSessionNumber = useStore(state => state.studySelectedSessionNumber)
  const tab = useStore(state => state.studyTopicTab)
  const library = useStore(state => state.library)
  const pendingArchives = useStore(state => state.pendingArchives)
  const theme = useStore(state => state.briefingTheme)
  const topic = mergePendingArchives(library, pendingArchives).find(item => item.dirName === dirName)
  const selectedSession = topic?.sessions.find(session => session.sessionNumber === selectedSessionNumber) ?? (topic ? latestSession(topic) : undefined)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [reviewFlash, setReviewFlash] = useState(false)
  const [styleDialogOpen, setStyleDialogOpen] = useState(false)
  const isAcademic = theme !== 'newspaper'

  useEffect(() => {
    if (dirName && !topic) useStore.getState().openStudyWall()
  }, [dirName, topic])

  if (!topic || !selectedSession) {
    return <div data-testid="study-topic-board" className={`flex h-full flex-col items-center justify-center gap-4 ${isAcademic ? 'text-parchment' : 'bg-[#faf8f4] text-[#2a2420]'}`}><p className={isAcademic ? 'text-parchment/80' : 'text-[#5c5046]'}>这个主题暂时没有可显示的学习记录。</p><button onClick={() => useStore.getState().openStudyWall()} className="min-h-7 text-ember underline">返回学习墙</button></div>
  }

  return <LoadedStudyTopicBoard key={topic.dirName} topic={topic} selectedSession={selectedSession} tab={tab} deleteOpen={deleteOpen} setDeleteOpen={setDeleteOpen} reviewFlash={reviewFlash} setReviewFlash={setReviewFlash} styleDialogOpen={styleDialogOpen} setStyleDialogOpen={setStyleDialogOpen} isAcademic={isAcademic} pendingArchives={pendingArchives} />
}

function LoadedStudyTopicBoard({ topic, selectedSession, tab, deleteOpen, setDeleteOpen, reviewFlash, setReviewFlash, styleDialogOpen, setStyleDialogOpen, isAcademic, pendingArchives }: {
  topic: NonNullable<ReturnType<typeof mergePendingArchives>[number]>
  selectedSession: SessionMeta
  tab: StudyTopicTab
  deleteOpen: boolean
  setDeleteOpen: (open: boolean) => void
  reviewFlash: boolean
  setReviewFlash: (open: boolean) => void
  styleDialogOpen: boolean
  setStyleDialogOpen: (open: boolean) => void
  isAcademic: boolean
  pendingArchives: ReturnType<typeof useStore.getState>['pendingArchives']
}) {
  const actions = useStudyTopicActions(topic)
  const [scrolling, setScrolling] = useState(false)
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const selectedSessionNumber = useStore(state => state.studySelectedSessionNumber)
  const diagramTasks = useStore(state => state.studyDiagramTasks)
  const fableTasks = useStore(state => state.studyFableTasks)
  const versions = useStore(state => state.studyArtifactVersions)
  const fableStyleTags = useStore(state => state.fableStyleTags)
  const lastFableTags = useStore(state => state.lastFableTags)
  const studyFontSize = useStore(state => state.studyFontSize)
  const fileName = fileForTab(tab, selectedSession)
  const key = studyArtifactKey(topic.dirName, selectedSession.sessionNumber)
  const isPending = pendingSessionNumbers(pendingArchives, topic.dirName).has(selectedSession.sessionNumber)
  const generating = tab === 'diagram' ? diagramTasks[key] : tab === 'fable' ? fableTasks[key] : false
  const attachments = [selectedSession.hasReport && '学习报告.md', selectedSession.hasTranscript && '对话记录.md', selectedSession.hasReview && '复习记录.md', selectedSession.hasFable && (selectedSession.fableCount > 1 ? `寓言(×${selectedSession.fableCount}).md` : '寓言.md'), selectedSession.hasDiagram && '学习图表.svg'].filter(Boolean)
  const bodySize = STUDY_FONT_STYLES[normalizeStudyFontSize(studyFontSize)]
  const mutedText = isAcademic ? 'text-parchment/75 hover:text-parchment' : 'text-[#5c5046] hover:text-[#2a2420]'
  const accentText = isAcademic ? 'text-ember' : 'text-[#8a3a3a]'
  useEffect(() => () => {
    if (scrollTimer.current) clearTimeout(scrollTimer.current)
  }, [])

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'Home' && event.key !== 'End') return
    event.preventDefault()
    const nextIndex = event.key === 'Home' ? 0
      : event.key === 'End' ? TABS.length - 1
        : (index + (event.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length
    const next = TABS[nextIndex]
    useStore.getState().setStudyTopicTab(next.id)
    event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-testid="study-topic-tab-${next.id}"]`)?.focus()
  }

  return (
    <div data-testid="study-topic-board" style={{ fontSize: bodySize }} className={`flex h-full min-h-0 flex-col ${isAcademic ? 'text-parchment' : 'briefing-body-newspaper bg-[#faf8f4] text-[#1a1a1a]'}`}>
      <style>{`
        [data-testid="study-report-body"] .md-body { font-size: var(--briefing-body-size, 19px) !important; line-height: 1.75; color: ${isAcademic ? '#e8d5b7' : '#1a1a1a'} !important; }
        [data-testid="study-report-body"] .md-body p,
        [data-testid="study-report-body"] .md-body li { color: ${isAcademic ? '#e8d5b7' : '#1a1a1a'} !important; }
        [data-testid="study-report-body"] .md-body h1 { font-size: calc(var(--briefing-body-size, 19px) * 1.25) !important; font-weight: 700 !important; line-height: 1.35 !important; color: ${isAcademic ? '#f3e5cf' : '#1a1a1a'} !important; }
        [data-testid="study-report-body"] .md-body h2 { font-size: calc(var(--briefing-body-size, 19px) * 1.12) !important; font-weight: 700 !important; line-height: 1.4 !important; color: ${isAcademic ? '#f3e5cf' : '#1a1a1a'} !important; }
        [data-testid="study-report-body"] .md-body h3 { font-size: calc(var(--briefing-body-size, 19px) * 1.02) !important; font-weight: 600 !important; line-height: 1.45 !important; color: ${isAcademic ? '#e8d5b7' : '#1a1a1a'} !important; }
        [data-testid="study-report-body"] .md-body h4 { font-size: var(--briefing-body-size, 19px) !important; font-weight: 600; }
        [data-testid="study-report-body"] .md-body .md-section-label { font-size: 12px !important; line-height: 1.4 !important; color: ${isAcademic ? '#f2b39a' : '#7a2e22'} !important; }
        [data-testid="study-report-body"] .md-body > h1:first-child { display: none; }
      `}</style>
      <header className={`shrink-0 border-b px-6 py-3 ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`}>
        <div className="flex flex-wrap items-center gap-2">
          <button data-testid="session-viewer-close" onClick={() => useStore.getState().openStudyWall()} className={`min-h-7 rounded px-2 text-xs ${mutedText}`}>← 学习墙</button>
          {actions.renaming ? <input data-testid="topic-rename-input" value={actions.renameValue} onChange={event => actions.setRenameValue(event.target.value)} onBlur={actions.cancelRename} onKeyDown={event => { if (event.key === 'Enter') void actions.submitRename(); if (event.key === 'Escape') actions.cancelRename() }} className="rounded border border-ember/50 bg-transparent px-2 py-1 font-serif text-xl outline-none" autoFocus /> : <h1 data-testid="session-viewer-title" style={{ fontSize: 'max(var(--briefing-heading-size, 28px), calc(var(--briefing-body-size, 19px) * 1.4))', fontWeight: 'var(--briefing-heading-weight, 700)' }} className={`min-w-0 flex-1 truncate font-serif ${isAcademic ? 'text-parchment' : 'text-[#1a1a1a]'}`}>{topic.title}</h1>}
          <button data-testid="topic-continue-button" onClick={actions.continueStudy} className="rounded bg-ember px-3 py-1.5 text-xs text-ink">继续</button>
          <button data-testid="topic-review-button" onClick={() => setReviewFlash(true)} className={`min-h-7 rounded border px-3 py-1 text-xs ${isAcademic ? 'border-parchment/20' : 'border-[#1a1a1a]/20 bg-white'}`}>复习</button>
          <button data-testid="topic-rename-action" onClick={actions.startRename} className={`min-h-7 rounded px-2 text-xs ${mutedText}`}>重命名</button>
          <button data-testid="topic-archive-action" onClick={() => void actions.archive()} className={`min-h-7 rounded px-2 text-xs ${mutedText}`}>归档</button>
        </div>
        <div className="mt-2 flex gap-2 overflow-x-auto">
          {[...topic.sessions].sort((a, b) => b.sessionNumber - a.sessionNumber).map(session => <button key={session.sessionNumber} data-testid={`study-session-row-${session.sessionNumber}`} aria-current={selectedSession.sessionNumber === session.sessionNumber} onClick={() => useStore.getState().openStudyTopic(topic.dirName, session.sessionNumber)} className={`min-h-7 shrink-0 rounded-full border px-3 py-1 text-xs ${selectedSession.sessionNumber === session.sessionNumber ? (isAcademic ? 'border-ember text-ember' : 'border-[#8a3a3a] text-[#8a3a3a]') : isAcademic ? 'border-parchment/20 text-parchment/80' : 'border-[#1a1a1a]/15 text-[#5c5046]'}`}>第 {session.sessionNumber} 次 · {session.date.slice(0, 10)}</button>)}
        </div>
      </header>
      <div role="tablist" aria-label="学习产物" className={`flex shrink-0 items-center gap-1 border-b px-6 py-1.5 ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`}>
        {TABS.map((item, index) => <button key={item.id} id={`study-topic-tab-id-${item.id}`} role="tab" data-testid={`study-topic-tab-${item.id}`} aria-selected={tab === item.id} aria-controls="study-topic-panel" tabIndex={tab === item.id ? 0 : -1} onKeyDown={event => handleTabKeyDown(event, index)} onClick={() => useStore.getState().setStudyTopicTab(item.id)} className={`min-h-7 rounded px-3 py-1 text-xs ${tab === item.id ? (isAcademic ? 'bg-ember/15 text-ember' : 'bg-[#8a3a3a]/10 text-[#8a3a3a]') : mutedText}`}>{item.label}</button>)}
        <div className="flex-1" />
        {actions.pendingReport && <button data-testid="topic-pending-report-badge" onClick={actions.openPendingReport} className={`min-h-7 px-2 text-xs ${accentText}`}>查看新报告</button>}
        <button data-testid="delete-session-button" onClick={() => setDeleteOpen(true)} className={`min-h-7 rounded px-2 text-xs ${isAcademic ? 'text-red-300 hover:bg-red-500/10' : 'text-[#9b2c2c] hover:bg-[#9b2c2c]/10'}`}>注销本次</button>
      </div>
      <main
        data-testid="study-topic-content"
        id="study-topic-panel"
        role="tabpanel"
        aria-labelledby={`study-topic-tab-id-${tab}`}
        onScroll={() => {
          setScrolling(true)
          if (scrollTimer.current) clearTimeout(scrollTimer.current)
          scrollTimer.current = setTimeout(() => setScrolling(false), 700)
        }}
        className={`study-topic-scroll min-h-0 flex-1 overflow-y-auto ${scrolling ? 'is-scrolling' : ''}`}
      >
        {isPending && tab === 'report' ? <div className={`flex h-full items-center justify-center ${mutedText}`}>正在整理这次学习…</div> : fileName ? (
          tab === 'report' ? (
            <div
              data-testid="study-report-body"
              style={{ fontSize: 'var(--briefing-body-size, 19px)' }}
              className={isAcademic
                ? 'text-parchment/90 [&_.md-body]:!text-parchment/90 [&_.md-body]:!text-[length:var(--briefing-body-size,19px)] [&_.md-body_blockquote_p]:!text-parchment/85'
                : 'text-[#2a2420] [&_.md-body]:!text-[#2a2420] [&_.md-body]:!text-[length:var(--briefing-body-size,19px)] [&_.md-body_blockquote_p]:!text-[#333]'}
            >
              <SessionFileContent dirName={topic.dirName} sessionNumber={selectedSession.sessionNumber} fileName={fileName} title={`${topic.title} · 第 ${selectedSession.sessionNumber} 次`} version={versions[key] ?? 0} hideHeader />
            </div>
          ) : (
            <SessionFileContent dirName={topic.dirName} sessionNumber={selectedSession.sessionNumber} fileName={fileName} title={`${topic.title} · 第 ${selectedSession.sessionNumber} 次`} version={versions[key] ?? 0} />
          )
        ) : <div className="flex h-full flex-col items-center justify-center gap-3"><p className={isAcademic ? 'text-parchment/80' : 'text-[#5c5046]'}>{generating ? '生成中…' : tab === 'review' ? '还没有复习记录。' : `还没有${TABS.find(item => item.id === tab)?.label}。`}</p>{tab === 'diagram' && selectedSession.reportFile && <button data-testid="generate-diagram-button" disabled={generating} onClick={() => void useStore.getState().generateStudyDiagram(topic.dirName, selectedSession.sessionNumber)} className={`min-h-7 underline ${accentText}`}>生成学习图表</button>}{tab === 'fable' && selectedSession.reportFile && <button data-testid="generate-fable-button" disabled={generating} onClick={() => setStyleDialogOpen(true)} className={`min-h-7 underline ${accentText}`}>唤醒寓言</button>}{tab === 'review' && <button onClick={() => setReviewFlash(true)} className={`min-h-7 underline ${accentText}`}>开始复习</button>}</div>}
        {fileName && (tab === 'diagram' || tab === 'fable') && <div className={`border-t p-3 text-center ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`}><button disabled={generating} onClick={() => tab === 'diagram' ? void useStore.getState().generateStudyDiagram(topic.dirName, selectedSession.sessionNumber) : setStyleDialogOpen(true)} className={`min-h-7 text-xs disabled:opacity-40 ${accentText}`}>{generating ? '生成中…' : `重新生成${tab === 'diagram' ? '图表' : '寓言'}`}</button></div>}
      </main>
      {reviewFlash && <ReviewFlash title={topic.title} date={selectedSession.date} onComplete={() => { setReviewFlash(false); actions.reviewTopic() }} />}
      <FableStyleDialog open={styleDialogOpen} tags={fableStyleTags} defaultSelected={lastFableTags} onClose={() => setStyleDialogOpen(false)} onConfirm={(selectedTags, description) => { setStyleDialogOpen(false); void useStore.getState().generateStudyFable({ dirName: topic.dirName, sessionNumber: selectedSession.sessionNumber, selectedTags, description }) }} />
      {deleteOpen && <ConfirmDialog open title="注销谈话记录" icon="trash" confirmLabel="确认注销" confirmVariant="danger" onCancel={() => setDeleteOpen(false)} onConfirm={() => { void useStore.getState().deleteArchivedSession(topic.dirName, selectedSession.sessionNumber).then(() => { if (selectedSessionNumber === selectedSession.sessionNumber) useStore.setState({ studySelectedSessionNumber: null }) }); setDeleteOpen(false) }}>即将注销此份记录 <strong>{topic.title} / 第{selectedSession.sessionNumber}</strong>。<br /><br />{attachments.length > 0 && <>以下附件将一并销毁：<br /><span className="opacity-60">{attachments.join(' · ')}</span><br /><br /></>}<span className="text-red-400">不可撤销。没有副本。没有备份。</span></ConfirmDialog>}
      {actions.pendingReport && actions.reportOpen && <ArchiveReportModal result={actions.pendingReport} onClose={actions.closePendingReport} />}
    </div>
  )
}

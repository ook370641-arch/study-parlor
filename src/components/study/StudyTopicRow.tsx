import { useState, type ReactNode } from 'react'
import type { Group, SessionMeta, StudyTopicTab, TopicMeta } from '@shared/index'
import { ArchiveReportModal } from '@/components/ArchiveReportModal'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { FableStyleDialog } from '@/components/FableStyleDialog'
import { ReviewFlash } from '@/components/ReviewFlash'
import { studyArtifactKey } from '@/lib/study-artifacts'
import { openStudyTopicFromTree } from '@/lib/study-navigation'
import { useStore } from '@/store'
import { useStudyTopicActions } from './useStudyTopicActions'
import { PinToggleButton } from '@/components/PinToggleButton'

function SessionAction({ testId, children, disabled = false, active = false, ungenerated = false, title, onClick }: {
  testId?: string
  children: ReactNode
  disabled?: boolean
  active?: boolean
  ungenerated?: boolean
  title?: string
  onClick?: () => void
}) {
  const isAcademic = useStore(state => state.briefingTheme) !== 'newspaper'
  const variantClass = ungenerated
    ? isAcademic
      ? 'border-dashed border-parchment/30 bg-transparent text-parchment/85 hover:border-ember/60 hover:text-parchment'
      : 'border-dashed border-[#1a1a1a]/35 bg-transparent text-[#2a2420] hover:border-[#8a3a3a]'
    : active
      ? isAcademic
        ? 'border-solid border-ember/40 bg-parchment/[0.06] text-parchment hover:bg-parchment/10'
        : 'border-solid border-[#8a3a3a]/35 bg-white text-[#555]'
      : isAcademic
        ? 'border-solid border-parchment/20 bg-parchment/[0.06] text-parchment/90 hover:border-ember/50 hover:text-parchment'
        : 'border-solid border-[#1a1a1a]/20 bg-white text-[#555] hover:border-[#8a3a3a]/50'
  return (
    <button
      type="button"
      data-testid={testId}
      disabled={disabled}
      title={title}
      onClick={event => { event.stopPropagation(); onClick?.() }}
      className={`flex h-8 min-w-0 w-full items-center justify-center whitespace-nowrap rounded border px-0.5 text-xs leading-none transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${variantClass}`}
    >
      {children}
    </button>
  )
}

function attachmentsFor(session: SessionMeta): string[] {
  return [
    session.hasReport && '学习报告.md',
    session.hasTranscript && '对话记录.md',
    session.hasReview && '复习记录.md',
    session.hasFable && (session.fableCount > 1 ? `寓言(×${session.fableCount}).md` : '寓言.md'),
    session.hasDiagram && '学习图表.svg',
  ].filter((file): file is string => Boolean(file))
}

export function StudyTopicRow({ topic, group, onBeginDrag, showGroupBadge = false }: {
  topic: TopicMeta
  group: Group
  onBeginDrag?: (topic: TopicMeta, x: number, y: number) => void
  showGroupBadge?: boolean
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [groupPickerOpen, setGroupPickerOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<SessionMeta | null>(null)
  const [reviewTarget, setReviewTarget] = useState<SessionMeta | null>(null)
  const [fableTarget, setFableTarget] = useState<SessionMeta | null>(null)
  const theme = useStore(state => state.briefingTheme)
  const groups = useStore(state => state.groups)
  const moveTopicToGroup = useStore(state => state.moveTopicToGroup)
  const expanded = useStore(state => state.studyExpandedTopics[topic.dirName] ?? false)
  const unsavedSessions = useStore(state => state.unsavedSessions)
  const pendingArchives = useStore(state => state.pendingArchives)
  const pinned = useStore(state => state.contentPins.studyTopics.includes(topic.dirName))
  const diagramTasks = useStore(state => state.studyDiagramTasks)
  const fableTasks = useStore(state => state.studyFableTasks)
  const fableStyleTags = useStore(state => state.fableStyleTags)
  const lastFableTags = useStore(state => state.lastFableTags)
  const actions = useStudyTopicActions(topic)
  const isLive = unsavedSessions.some(session => session.dirName === topic.dirName)
  const isAcademic = theme !== 'newspaper'
  const otherGroups = (groups.length > 0 ? groups : [{ id: 'default', name: '默认', color: '#d97757' }]).filter(item => item.id !== topic.groupId)
  const pendingNumbers = new Set(pendingArchives.filter(item => item.dirName === topic.dirName).map(item => item.sessionNumber))

  const openArtifact = (sessionNumber: number, tab: StudyTopicTab) => {
    void openStudyTopicFromTree(topic.dirName, sessionNumber, tab)
  }

  return (
    <div data-testid="topic-card" data-topic-dir={topic.dirName} className="group/card relative min-w-0 break-inside-avoid">
      <div
        className={`flex min-h-[3.5em] items-center gap-2 border-b px-2 py-2 ${isAcademic ? 'border-parchment/10 hover:bg-parchment/[0.025]' : 'border-[#1a1a1a]/10 hover:bg-[#1a1a1a]/[0.025]'}`}
        onMouseDown={event => {
          if (event.button !== 0 || !onBeginDrag || (event.target as HTMLElement).closest('button:not([data-gravity-drag-handle]),input')) return
          event.preventDefault()
          onBeginDrag(topic, event.clientX, event.clientY)
        }}
      >
        <span aria-hidden="true" className="h-[1.7em] w-[3px] shrink-0 rounded-full" style={{ backgroundColor: group.color }} />
        <button
          type="button"
          data-testid={`study-wall-topic-toggle-${topic.dirName}`}
          aria-label={`${expanded ? '收起' : '展开'}${topic.title}`}
          aria-expanded={expanded}
          onClick={() => useStore.getState().toggleStudyTopic(topic.dirName)}
          className={`inline-flex h-7 w-7 min-h-7 min-w-7 shrink-0 items-center justify-center text-sm hover:text-ember ${isAcademic ? 'text-parchment/80' : 'text-[#5c5046]'}`}
        >
          {expanded ? '▾' : '▸'}
        </button>
        <div className="min-w-0 flex-1">
          {actions.renaming ? (
            <input
              data-testid="topic-rename-input"
              value={actions.renameValue}
              onChange={event => actions.setRenameValue(event.target.value)}
              onBlur={actions.cancelRename}
              onKeyDown={event => {
                if (event.key === 'Enter') void actions.submitRename()
                if (event.key === 'Escape') actions.cancelRename()
              }}
              onMouseDown={event => event.stopPropagation()}
              className={`w-full rounded border border-ember/50 bg-transparent px-2 py-1 font-serif text-[0.9em] outline-none ${isAcademic ? 'text-parchment' : 'text-[#1a1a1a]'}`}
              autoFocus
            />
          ) : (
            <button type="button" data-testid="topic-toggle-button" data-gravity-drag-handle aria-expanded={expanded} onClick={() => useStore.getState().toggleStudyTopic(topic.dirName)} className="block w-full truncate text-left">
              <span title={topic.title} className={`block truncate font-serif text-[0.9em] ${isAcademic ? 'text-parchment/90' : 'text-[#1a1a1a]'}`}>{topic.title}</span>
              <span className={`mt-1 block text-[13px] leading-snug ${isAcademic ? 'text-parchment/75' : 'text-[#5c5046]'}`}>{showGroupBadge && <span className="mr-1.5 rounded border border-current/20 px-1 py-0.5 text-[11px]">{group.name}</span>}{topic.sessionCount} 次学习 · {topic.last_studied_days === 0 ? '今天' : `${topic.last_studied_days} 天前`}</span>
            </button>
          )}
        </div>
        {isLive && <span className={`shrink-0 text-[0.65em] ${isAcademic ? 'text-green-300/70' : 'text-green-700'}`}><span className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${isAcademic ? 'bg-green-300/70' : 'bg-green-700'}`} />进行中</span>}
        {actions.pendingReport && <button type="button" data-testid="topic-pending-report-badge" onClick={actions.openPendingReport} className={`min-h-7 shrink-0 text-xs ${isAcademic ? 'text-ember' : 'text-[#8a3a3a]'}`}><span className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${isAcademic ? 'bg-ember' : 'bg-[#8a3a3a]'}`} />新报告</button>}
        <PinToggleButton
          testId={`pin-study-topic-${topic.dirName}`}
          title={topic.title}
          pinned={pinned}
          onToggle={() => { void useStore.getState().toggleContentPin('studyTopics', topic.dirName) }}
          className="opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100 aria-pressed:opacity-100"
        />
        <button type="button" data-testid="topic-continue-button" onClick={actions.continueStudy} className={`min-h-7 shrink-0 rounded border px-2 py-1 text-xs ${isAcademic ? 'border-parchment/15 text-ember hover:border-ember/50' : 'border-[#1a1a1a]/20 text-[#8a3a3a] hover:border-[#8a3a3a]/50'}`}>
          续谈（第{topic.sessionCount + 1}次）
        </button>
        <button type="button" aria-label="主题更多操作" aria-expanded={menuOpen} onClick={() => { setMenuOpen(value => !value); setGroupPickerOpen(false) }} className={`h-7 w-7 shrink-0 rounded text-sm hover:text-ember ${isAcademic ? 'text-parchment/75 hover:bg-parchment/10' : 'text-[#5c5046] hover:bg-black/5'}`}>⋯</button>
      </div>

      {menuOpen && (
        <div className={`absolute right-1 top-11 z-20 max-h-72 min-w-32 overflow-y-auto rounded border py-1 text-xs shadow-xl ${isAcademic ? 'border-slate/30 bg-ink text-parchment' : 'border-[#1a1a1a]/15 bg-white text-[#1a1a1a]'}`}>
          <button data-testid="topic-rename-action" onClick={() => { setMenuOpen(false); actions.startRename() }} className="block w-full px-3 py-2 text-left hover:bg-ember/10">重命名</button>
          <button data-testid="topic-archive-action" onClick={() => { setMenuOpen(false); void actions.archive() }} className="block w-full px-3 py-2 text-left hover:bg-ember/10">归档</button>
          {otherGroups.length > 0 && (
            <>
              <button
                type="button"
                data-testid="topic-move-to-group-action"
                aria-expanded={groupPickerOpen}
                onClick={() => setGroupPickerOpen(value => !value)}
                className="block min-h-7 w-full px-3 py-1.5 text-left hover:bg-ember/10"
              >
                移动到分组…
              </button>
              {groupPickerOpen && (
                <div data-testid="topic-move-group-options" className={`border-t ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`}>
                  {otherGroups.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`topic-move-group-${item.id}`}
                      onClick={() => {
                        setMenuOpen(false)
                        setGroupPickerOpen(false)
                        void moveTopicToGroup(topic.dirName, item.id)
                      }}
                      className="block min-h-7 w-full px-4 py-1.5 text-left hover:bg-ember/10"
                    >
                      移动到：{item.name}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {expanded && (
        <div className={`border-b ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`}>
          <div data-testid="session-history-grid" className="grid grid-cols-1 gap-2 px-2 py-2 pl-9 2xl:grid-cols-2">
            {[...topic.sessions].sort((a, b) => b.sessionNumber - a.sessionNumber).map(session => {
              const pending = pendingNumbers.has(session.sessionNumber)
              const key = studyArtifactKey(topic.dirName, session.sessionNumber)
              const diagramGenerating = Boolean(diagramTasks[key])
              const fableGenerating = Boolean(fableTasks[key])
              return (
                <div key={session.sessionNumber} data-testid={`study-wall-session-${topic.dirName}-${session.sessionNumber}`} className={`min-w-0 border-l px-2 py-2 ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`}>
                  <div className="mb-2 flex items-center justify-between gap-2 text-[0.68em]">
                    <span className={isAcademic ? 'text-parchment/80' : 'text-[#5c5046]'}>第 {session.sessionNumber} 次学习</span>
                    <span className={isAcademic ? 'text-parchment/70' : 'text-[#5c5046]'}>{session.date.slice(0, 10)}{pending ? ' · 归档中' : ''}</span>
                  </div>
                  <div data-testid="session-action-grid" className="grid grid-cols-5 items-center gap-1">
                    <SessionAction testId={`session-report-button-${session.sessionNumber}`} title={pending ? '报告整理中' : '查看报告'} disabled={pending || !session.reportFile} onClick={() => openArtifact(session.sessionNumber, 'report')}>
                      报告
                    </SessionAction>
                    <SessionAction
                      testId={`session-diagram-button-${session.sessionNumber}`}
                      disabled={pending || diagramGenerating || (!session.diagramFile && !session.reportFile)}
                      active={!!session.diagramFile}
                      ungenerated={!session.diagramFile}
                      title={session.diagramFile ? '查看图表' : diagramGenerating ? '正在生成图表' : '生成图表（调用模型）'}
                      onClick={() => session.diagramFile ? openArtifact(session.sessionNumber, 'diagram') : void useStore.getState().generateStudyDiagram(topic.dirName, session.sessionNumber)}
                    >
                      图表
                    </SessionAction>
                    <SessionAction
                      testId={`session-fable-button-${session.sessionNumber}`}
                      disabled={pending || fableGenerating || (!session.fableFile && !session.reportFile)}
                      active={!!session.fableFile}
                      ungenerated={!session.fableFile}
                      title={session.fableFile ? '查看寓言' : fableGenerating ? '正在生成寓言' : '生成寓言（调用模型）'}
                      onClick={() => session.fableFile ? openArtifact(session.sessionNumber, 'fable') : setFableTarget(session)}
                    >
                      寓言
                    </SessionAction>
                    <SessionAction
                      testId={`session-review-button-${session.sessionNumber}`}
                      disabled={pending || (session.hasReview && !session.reviewFile)}
                      active={!!session.hasReview}
                      title={session.hasReview ? '查看复检记录' : '开始复习'}
                      onClick={() => session.hasReview ? openArtifact(session.sessionNumber, 'review') : setReviewTarget(session)}
                    >
                      {session.hasReview ? '复检记录' : '复习'}
                    </SessionAction>
                    <button
                      type="button"
                      data-testid={`study-wall-delete-session-${session.sessionNumber}`}
                      title="注销此份"
                      aria-label="注销"
                      onClick={() => setDeleteTarget(session)}
                      className={`flex h-8 min-w-0 w-full items-center justify-center rounded border px-0.5 text-xs transition-colors ${
                        isAcademic ? 'border-red-300/20 bg-transparent text-red-300 hover:bg-red-500/10' : 'border-[#9b2c2c]/25 bg-white text-[#9b2c2c] hover:bg-[#9b2c2c]/10'
                      }`}
                    >
                      注销
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {reviewTarget && <ReviewFlash title={topic.title} date={reviewTarget.date.slice(0, 10)} onComplete={() => { setReviewTarget(null); actions.reviewTopic() }} />}
      <FableStyleDialog
        open={fableTarget !== null}
        tags={fableStyleTags}
        defaultSelected={lastFableTags}
        onClose={() => setFableTarget(null)}
        onConfirm={(selectedTags, description) => {
          if (!fableTarget) return
          const sessionNumber = fableTarget.sessionNumber
          setFableTarget(null)
          void useStore.getState().generateStudyFable({ dirName: topic.dirName, sessionNumber, selectedTags, description })
        }}
      />
      {deleteTarget && (
        <ConfirmDialog
          open
          title="注销谈话记录"
          icon="trash"
          confirmLabel="确认注销"
          confirmVariant="danger"
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => {
            const sessionNumber = deleteTarget.sessionNumber
            setDeleteTarget(null)
            void useStore.getState().deleteArchivedSession(topic.dirName, sessionNumber)
          }}
        >
          即将注销此份记录 <strong>{topic.title} / 第{deleteTarget.sessionNumber}</strong>。<br /><br />
          {attachmentsFor(deleteTarget).length > 0 && <>以下附件将一并销毁：<br /><span className="opacity-60">{attachmentsFor(deleteTarget).join(' · ')}</span><br /><br /></>}
          <span className="text-red-400">不可撤销。没有副本。没有备份。</span>
        </ConfirmDialog>
      )}
      {actions.pendingReport && actions.reportOpen && <ArchiveReportModal result={actions.pendingReport} onClose={actions.closePendingReport} />}
    </div>
  )
}

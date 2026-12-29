import { useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Group, TopicMeta } from '@shared/index'
import { BriefingListColumn } from '@/components/BriefingListColumn'
import { ArchiveReportModal } from '@/components/ArchiveReportModal'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { GuidePopover } from '@/components/GuidePopover'
import { openStudyTopicFromTree, withSessionReplaced, withStudySaved } from '@/lib/study-navigation'
import { filterStudyTopics, mergePendingArchives } from '@/lib/study-wall'
import { STUDY_FONT_STYLES, normalizeStudyFontSize } from '@/lib/study-font-size'
import { useStore } from '@/store'
import { PinnedSection } from '@/components/PinnedSection'
import { PinToggleButton } from '@/components/PinToggleButton'
import { globalPinnedItems, normalItems } from '@/lib/content-pins'
import { PinnedTopicDnd } from './PinnedTopicDnd'

export function StudySourcePanel({ embeddedInDirColumn = false, listContainer, onItemOpened }: {
  embeddedInDirColumn?: boolean
  /** 方案一外置目录列承载节点；传入 null 表示尚未就绪 */
  listContainer?: HTMLElement | null
  onItemOpened?: () => void
}) {
  const theme = useStore(state => state.briefingTheme)
  const collapsed = useStore(state => state.studyListCollapsed)
  const toggleCollapsed = useStore(state => state.toggleStudyList)
  const groups = useStore(state => state.groups)
  const library = useStore(state => state.library)
  const pendingArchives = useStore(state => state.pendingArchives)
  const pendingReports = useStore(state => state.pendingReports)
  const unsavedSessions = useStore(state => state.unsavedSessions)
  const activeGroupId = useStore(state => state.activeGroupId)
  const expandedTopics = useStore(state => state.studyExpandedTopics)
  const selectedDirName = useStore(state => state.studySelectedDirName)
  const selectedSessionNumber = useStore(state => state.studySelectedSessionNumber)
  const query = useStore(state => state.studySearchQuery)
  const studyFontSize = useStore(state => state.studyFontSize)
  const demoNotesHidden = useStore(state => state.demoNotesHidden)
  const openPreStudy = useStore(state => state.openPreStudy)
  const contentPins = useStore(state => state.contentPins)
  const [creating, setCreating] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [menuOpen, setMenuOpen] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Group | null>(null)
  const [guideOpen, setGuideOpen] = useState(false)
  const [reportDirName, setReportDirName] = useState<string | null>(null)
  // 左栏树默认收起分组，与右侧学习墙互补；树内展开不改动学习墙的分组折叠状态。
  const [treeExpandedGroups, setTreeExpandedGroups] = useState<Record<string, boolean>>({})
  const guideRef = useRef<HTMLButtonElement>(null)
  const merged = useMemo(() => mergePendingArchives(library, pendingArchives), [library, pendingArchives])
  const effectiveGroups = groups.length > 0 ? groups : [{ id: 'default', name: '默认', color: '#d97757' }]
  const firstUnsaved = unsavedSessions[0]
  const pendingReport = reportDirName ? pendingReports[reportDirName] ?? merged.find(topic => topic.dirName === reportDirName)?.pendingReport : undefined
  const isAcademic = theme !== 'newspaper'
  const uiFontSize = STUDY_FONT_STYLES[normalizeStudyFontSize(studyFontSize)]
  const visibleTopics = useMemo(() => merged.filter(topic => {
    if (activeGroupId && topic.groupId !== activeGroupId) return false
    const groupMatches = query.trim() && effectiveGroups.some(group => group.id === topic.groupId && group.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    return groupMatches || filterStudyTopics([topic], null, query).length > 0
  }), [merged, activeGroupId, query, effectiveGroups])
  const pinnedTopics = useMemo(() => globalPinnedItems(visibleTopics, contentPins, 'studyTopics', topic => topic.dirName), [visibleTopics, contentPins])

  const openWall = async (groupId: string | null) => {
    await withStudySaved(async () => {
      const state = useStore.getState()
      state.setActiveGroup(groupId)
      state.openStudyWall()
      await state.setBriefingSource('study')
      if (useStore.getState().currentPage !== 'briefing') await useStore.getState().goto('briefing')
    })
    onItemOpened?.()
  }

  const submitCreate = () => {
    const name = newGroupName.trim()
    if (name) void useStore.getState().createGroup(name)
    setNewGroupName('')
    setCreating(false)
  }

  const submitRename = (id: string) => {
    const name = renameValue.trim()
    if (name) void useStore.getState().renameGroup(id, name)
    setRenaming(null)
    setRenameValue('')
  }

  const renderTopicRow = (topic: TopicMeta, pinnedView = false) => {
    const topicExpanded = expandedTopics[topic.dirName] ?? false
    const group = effectiveGroups.find(item => item.id === topic.groupId) ?? effectiveGroups[0]
    const pinned = contentPins.studyTopics.includes(topic.dirName)
    const row = (
      <div key={topic.dirName}>
        <div className="group/topic flex items-center gap-1">
          <button data-testid={`study-topic-toggle-${topic.dirName}`} aria-label={`${topicExpanded ? '收起' : '展开'}${topic.title}会话`} aria-expanded={topicExpanded} onClick={() => useStore.getState().toggleStudyTopic(topic.dirName)} className={`inline-flex h-7 w-7 min-h-7 min-w-7 shrink-0 items-center justify-center text-sm ${isAcademic ? 'text-parchment/80' : 'text-[#5c5046]'}`}>{topicExpanded ? '▾' : '▸'}</button>
          <button title={topic.title} data-testid={`study-topic-row-${topic.dirName}`} onClick={() => { void openStudyTopicFromTree(topic.dirName); onItemOpened?.() }} className={`min-h-7 min-w-0 flex-1 truncate text-left text-[0.8em] ${selectedDirName === topic.dirName ? (isAcademic ? 'text-ember' : 'text-[#8a3a3a]') : isAcademic ? 'text-parchment/85 hover:text-parchment' : 'text-[#2a2420]'}`}>{topic.title}</button>
          {pinnedView && <span className={`shrink-0 rounded border px-1 py-0.5 text-[11px] ${isAcademic ? 'border-parchment/20 text-parchment/80' : 'border-[#1a1a1a]/20 text-[#5c5046]'}`}>{group.name}</span>}
          {(pendingReports[topic.dirName] ?? topic.pendingReport) && <button data-testid={`study-tree-pending-report-badge-${topic.dirName}`} onClick={() => setReportDirName(topic.dirName)} className={`min-h-7 shrink-0 text-[11px] ${isAcademic ? 'text-ember' : 'text-[#8a3a3a]'}`}>新报告</button>}
          <PinToggleButton
            testId={`pin-study-tree-topic-${topic.dirName}`}
            title={topic.title}
            pinned={pinned}
            onToggle={() => { void useStore.getState().toggleContentPin('studyTopics', topic.dirName) }}
            className="opacity-0 group-hover/topic:opacity-100 group-focus-within/topic:opacity-100 aria-pressed:opacity-100"
          />
        </div>
        {topicExpanded && <div className="ml-5 mt-0.5 space-y-0.5">
          {[...topic.sessions].sort((a, b) => b.sessionNumber - a.sessionNumber).map(session => {
            const pending = pendingArchives.some(item => item.dirName === topic.dirName && item.sessionNumber === session.sessionNumber)
            return <button title={`第 ${session.sessionNumber} 次 · ${pending ? '整理中' : session.hasReview ? '已复习' : session.date.slice(0, 10)}`} key={session.sessionNumber} data-testid={`study-session-row-${topic.dirName}-${session.sessionNumber}`} onClick={() => { void openStudyTopicFromTree(topic.dirName, session.sessionNumber); onItemOpened?.() }} className={`block min-h-7 w-full truncate text-left text-xs ${selectedDirName === topic.dirName && selectedSessionNumber === session.sessionNumber ? 'text-ember' : isAcademic ? 'text-parchment/80 hover:text-parchment' : 'text-[#5c5046] hover:text-[#2a2420]'}`}>第 {session.sessionNumber} 次 · {pending ? '整理中' : session.hasReview ? '已复习' : session.date.slice(0, 10)}</button>
          })}
        </div>}
      </div>
    )
    return pinnedView ? <PinnedTopicDnd key={topic.dirName} topic={topic} orderedTopics={pinnedTopics}>{row}</PinnedTopicDnd> : row
  }

  const guideButton = demoNotesHidden.includes('study-source') ? undefined : <button ref={guideRef} type="button" data-testid="group-guide-button" aria-label="分组使用指南" onClick={() => setGuideOpen(true)} className={`h-7 w-7 min-h-7 min-w-7 rounded-full border text-xs ${isAcademic ? 'border-parchment/20 text-parchment/85 hover:text-parchment' : 'border-[#1a1a1a]/20 bg-white text-[#5c5046] hover:text-[#2a2420]'}`} title="分组使用指南">?</button>
  const modals = (<>
    <GuidePopover open={guideOpen} anchorRef={guideRef} onClose={() => setGuideOpen(false)} />
    {deleteTarget && <ConfirmDialog open title="解散分组" icon="warning" confirmLabel="确认解散" confirmVariant="danger" onCancel={() => setDeleteTarget(null)} onConfirm={() => { void useStore.getState().deleteGroup(deleteTarget.id); setDeleteTarget(null) }}>分组内主题会移回默认分组，不会删除任何学习文件。</ConfirmDialog>}
  </>)

  const listBody = (
      <div className="space-y-3 p-3">
        <button data-testid="new-topic-button" onClick={() => openPreStudy({ mode: 'progress', topic: '' })} className="w-full rounded-md bg-ember px-3 py-2 text-[0.9em] font-medium text-ink">新学习</button>
        <input data-testid="study-topic-search" value={query} onChange={event => useStore.getState().setStudySearchQuery(event.target.value)} placeholder="搜索主题……" className={`w-full rounded border bg-transparent px-3 py-2 text-[0.8em] ${isAcademic ? 'border-parchment/20 text-parchment placeholder:text-parchment/65 placeholder:opacity-100' : 'border-[#1a1a1a]/20 text-[#1a1a1a] placeholder:text-[#5c5046] placeholder:opacity-100'}`} />

        {firstUnsaved && (
          <div className={`rounded-md border p-3 ${isAcademic ? 'border-ember/30 bg-ember/5' : 'border-[#d97757]/30 bg-[#d97757]/5'}`}>
            <div className={`text-xs ${isAcademic ? 'text-parchment/75' : 'text-[#5c5046]'}`}>未完成的会话</div>
            <div data-testid="unsaved-session-title" title={firstUnsaved.topic} className="mt-1 truncate font-serif text-[0.9em]">{firstUnsaved.topic}</div>
            <div className="mt-2 flex gap-3 text-[0.8em]">
              <button data-testid="continue-unsaved-button" onClick={() => void withSessionReplaced(() => useStore.getState().restoreSession(firstUnsaved))} className={`min-h-7 ${isAcademic ? 'text-ember' : 'text-[#8a3a3a]'}`}>继续</button>
              <button data-testid="burn-unsaved-button" onClick={() => { useStore.getState().burnLiveSession(firstUnsaved.id); useStore.getState().removeUnsavedSession(firstUnsaved.id) }} className={`min-h-7 ${isAcademic ? 'text-red-300 hover:text-red-200' : 'text-[#9b2c2c]'}`}>焚毁</button>
            </div>
          </div>
        )}

        <button data-testid="group-tab-all" onClick={() => void openWall(null)} className={`min-h-7 w-full rounded px-2 py-1.5 text-left text-[0.8em] ${activeGroupId === null ? (isAcademic ? 'bg-ember/20 font-semibold text-[#f2a487]' : 'bg-[#8a3a3a]/10 text-[#8a3a3a]') : isAcademic ? 'text-parchment/80' : 'text-[#5c5046]'}`}>全部</button>
        <PinnedSection scope="studyTopics" count={pinnedTopics.length}>
          <div className="space-y-1">{pinnedTopics.map(topic => renderTopicRow(topic, true))}</div>
        </PinnedSection>
        <div className="space-y-2">
          {effectiveGroups.map(group => {
            const expanded = Boolean(query.trim()) || (treeExpandedGroups[group.id] ?? activeGroupId === group.id)
            const groupMatches = query.trim() && group.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
            const baseTopics = groupMatches ? merged.filter(topic => topic.groupId === group.id) : filterStudyTopics(merged, group.id, query)
            const topics = normalItems(baseTopics, contentPins, 'studyTopics', topic => topic.dirName)
            if (query.trim() && !groupMatches && topics.length === 0) return null
            return (
              <section key={group.id}>
                <div className="group flex items-center gap-1">
                  <button
                    data-testid={`study-group-toggle-${group.id}`}
                    aria-label={`${expanded ? '收起' : '展开'}${group.name}`}
                    aria-expanded={expanded}
                    onClick={() => setTreeExpandedGroups(prev => ({ ...prev, [group.id]: !expanded }))}
                    className={`inline-flex h-7 w-7 min-h-7 min-w-7 shrink-0 items-center justify-center rounded text-sm ${isAcademic ? 'text-parchment/80 hover:bg-parchment/10' : 'text-[#5c5046] hover:bg-black/5'}`}
                  >
                    {expanded ? '▾' : '▸'}
                  </button>
                  {renaming === group.id ? (
                    <input data-testid="group-rename-input" value={renameValue} onChange={event => setRenameValue(event.target.value)} onBlur={() => submitRename(group.id)} onKeyDown={event => { if (event.key === 'Enter') submitRename(group.id); if (event.key === 'Escape') setRenaming(null) }} className="min-w-0 flex-1 rounded border border-ember/50 bg-transparent px-1 py-0.5 text-xs outline-none" autoFocus />
                  ) : (
                    <button data-testid={`group-tab-${group.id}`} title={`在学习墙查看「${group.name}」`} onClick={() => void openWall(group.id)} className={`min-h-7 min-w-0 flex-1 truncate rounded px-1 text-left text-[0.8em] ${activeGroupId === group.id ? (isAcademic ? 'text-ember' : 'text-[#8a3a3a]') : ''}`}>
                      <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: group.color }} />{group.name}<span className={`ml-1 ${isAcademic ? 'text-parchment/70' : 'text-[#5c5046]'}`}>{topics.length}</span>
                    </button>
                  )}
                  {group.id !== 'default' && <button aria-label={`${group.name}更多操作`} onClick={() => setMenuOpen(menuOpen === group.id ? null : group.id)} className={`h-7 w-7 rounded opacity-0 focus:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 ${isAcademic ? 'text-parchment/80' : 'text-[#5c5046]'}`}>⋯</button>}
                </div>
                {menuOpen === group.id && (
                  <div className={`ml-6 mt-1 rounded border text-xs ${isAcademic ? 'border-slate/30 bg-ink text-parchment' : 'border-[#1a1a1a]/15 bg-white text-[#2a2420]'}`}>
                    <button onClick={() => { setRenaming(group.id); setRenameValue(group.name); setMenuOpen(null) }} className="block w-full px-2 py-1 text-left">重命名</button>
                    <button data-testid="group-delete-button" onClick={() => { setDeleteTarget(group); setMenuOpen(null) }} className="block w-full px-2 py-1 text-left text-red-300">解散分组</button>
                  </div>
                )}
                {expanded && <div className={`ml-4 mt-1 space-y-1 border-l pl-2 ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`}>
                  {topics.map(topic => renderTopicRow(topic))}
                </div>}
              </section>
            )
          })}
        </div>

        {creating ? (
          <input data-testid="create-group-input" value={newGroupName} onChange={event => setNewGroupName(event.target.value)} onBlur={submitCreate} onKeyDown={event => { if (event.key === 'Enter') submitCreate(); if (event.key === 'Escape') setCreating(false) }} placeholder="分组名称" className="w-full rounded border border-ember/40 bg-transparent px-2 py-1 text-[0.8em] outline-none" autoFocus />
        ) : (
          <button data-testid="create-group-button" onClick={() => setCreating(true)} className={`w-full rounded border border-dashed py-1.5 text-[0.8em] ${isAcademic ? 'border-parchment/30 text-parchment/85 hover:border-parchment/60' : 'border-[#1a1a1a]/25 text-[#4a3f37] hover:border-[#1a1a1a]/50'}`}>+ 新建分组</button>
        )}
      </div>
  )

  if (embeddedInDirColumn) {
    return (<>
      {listContainer ? createPortal(
        <div data-testid="study-source-dir-list" className={`flex h-full w-full flex-col ${isAcademic ? 'text-parchment' : 'text-[#1a1a1a]'}`} style={{ fontSize: uiFontSize }}>
          <div className={`flex shrink-0 items-center justify-between border-b px-3 py-3 ${isAcademic ? 'border-parchment/15' : 'border-[#c9c3b8]'}`}>
            <span className={`text-sm font-serif ${isAcademic ? 'text-parchment' : 'text-[#2a1f1a]'}`}>学习</span>
            {guideButton}
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">{listBody}</div>
        </div>,
        listContainer,
      ) : null}
      {modals}
      {reportDirName && pendingReport && <ArchiveReportModal result={pendingReport} onClose={() => { useStore.getState().dismissPendingReport(reportDirName); setReportDirName(null) }} />}
    </>)
  }

  return (<>
    <BriefingListColumn
      collapsed={collapsed}
      onToggle={toggleCollapsed}
      theme={theme}
      width={80}
      title="学习"
      uiFontSize={uiFontSize}
      headerExtra={guideButton}
    >
      {listBody}
      {modals}
    </BriefingListColumn>
    {reportDirName && pendingReport && <ArchiveReportModal result={pendingReport} onClose={() => { useStore.getState().dismissPendingReport(reportDirName); setReportDirName(null) }} />}
  </>)
}

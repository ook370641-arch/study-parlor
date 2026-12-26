import { useMemo, useRef, useState, type CSSProperties } from 'react'
import { AlbumWall } from '@/components/album-wall/AlbumWall'
import { DemoNotePopover } from '@/components/demo/DemoNotePopover'
import { GravityField } from '@/components/GravityField'
import { GroupRecCard } from '@/components/GroupRecCard'
import { Quote } from '@/components/Quote'
import { StrategyToggle } from '@/components/StrategyToggle'
import { StudyControlsGroup } from '@/components/StudyControlsGroup'
import { WildCardRecCard } from '@/components/WildCardRecCard'
import type { DemoNote } from '@/lib/demo-notes'
import { STUDY_FONT_STYLES, normalizeStudyFontSize } from '@/lib/study-font-size'
import { withSessionReplaced } from '@/lib/study-navigation'
import { buildStudyWallGroups, filterStudyTopics, mergePendingArchives, recommendationExistsInLibrary } from '@/lib/study-wall'
import { useTerminology } from '@/lib/terminology'
import { useStore } from '@/store'
import { StudyTopicRow } from './StudyTopicRow'
import { useStudyGravityDrag } from './useStudyGravityDrag'
import { PinnedSection } from '@/components/PinnedSection'
import { PinnedTopicDnd } from './PinnedTopicDnd'
import { globalPinnedItems, normalItems } from '@/lib/content-pins'

export function StudyWall() {
  const theme = useStore(state => state.briefingTheme)
  const profile = useStore(state => state.profile)
  const groups = useStore(state => state.groups)
  const library = useStore(state => state.library)
  const pendingArchives = useStore(state => state.pendingArchives)
  const activeGroupId = useStore(state => state.activeGroupId)
  const query = useStore(state => state.studySearchQuery)
  const expandedGroups = useStore(state => state.studyExpandedGroups)
  const wildcard = useStore(state => state.wildcardInspiration)
  const groupInspirations = useStore(state => state.groupInspirations)
  const unsavedSessions = useStore(state => state.unsavedSessions)
  const studyFontSize = useStore(state => state.studyFontSize)
  const openPreStudy = useStore(state => state.openPreStudy)
  const contentPins = useStore(state => state.contentPins)
  const demoNotesHidden = useStore(state => state.demoNotesHidden)
  const t = useTerminology()
  const [openNote, setOpenNote] = useState<DemoNote['id'] | null>(null)
  const [helpMenuOpen, setHelpMenuOpen] = useState(false)
  const helpButtonRef = useRef<HTMLButtonElement>(null)
  const { dragState, beginDrag } = useStudyGravityDrag()
  const merged = useMemo(() => mergePendingArchives(library, pendingArchives), [library, pendingArchives])
  const effectiveGroups = useMemo(() => groups.length > 0 ? groups : [{ id: 'default', name: '默认', color: '#d97757' }], [groups])
  const wallGroups = useMemo(
    () => buildStudyWallGroups(effectiveGroups, merged, activeGroupId, query, groupInspirations),
    [effectiveGroups, merged, activeGroupId, query, groupInspirations],
  )
  const isAcademic = theme !== 'newspaper'
  const firstUnsaved = unsavedSessions[0]
  const visibleTopics = filterStudyTopics(merged, activeGroupId, query)
  const pinnedTopics = useMemo(() => globalPinnedItems(visibleTopics, contentPins, 'studyTopics', topic => topic.dirName), [visibleTopics, contentPins])
  const fontSize = STUDY_FONT_STYLES[normalizeStudyFontSize(studyFontSize)]
  const showWildcard = !wildcard || !recommendationExistsInLibrary(wildcard.topic, merged)
  const wildcardGroupId = activeGroupId ?? 'default'
  const helpOptions: Array<{ id: DemoNote['id']; label: string; testId: string }> = ([
    { id: 'review', label: '复习是怎么来的', testId: 'demo-info-review' },
    { id: 'learning-chart', label: '学习图表是怎么来的', testId: 'demo-info-learning-chart' },
  ] as const).filter(option => !demoNotesHidden.includes(option.id))

  return (
    <AlbumWall
      domain="study"
      testId="study-wall"
      style={{ fontSize } as CSSProperties}
      className={isAcademic ? 'text-parchment' : 'bg-[#f5f2ed] text-[#1a1a1a]'}
    >
      <header data-testid="study-wall-header" className="relative mb-6 flex flex-col items-start justify-between gap-4 lg:flex-row">
        <div>
          <h1 data-testid="home-greeting" className="font-serif text-[1.25em] font-semibold">{t.homeGreeting}，{profile.name}</h1>
          <p className={`mt-1 text-[13px] ${isAcademic ? 'text-parchment/75' : 'text-[#5c5046]'}`}>沿分组整理主题，从任何一行继续夜谈。</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1">
          {helpOptions.length > 0 && (
            <div className="relative">
              <button
                ref={helpButtonRef}
                type="button"
                data-testid="study-help-menu-button"
                aria-label="帮助与说明"
                aria-expanded={helpMenuOpen}
                onClick={() => setHelpMenuOpen(value => !value)}
                className={`flex h-7 min-w-7 items-center justify-center rounded-full border px-2 text-xs transition-colors ${
                  isAcademic ? 'border-parchment/25 text-parchment/85 hover:border-parchment/50 hover:text-parchment' : 'border-[#2a1f1a]/25 bg-white text-[#5c5046] hover:text-[#2a1f1a]'
                }`}
              >
                <span aria-hidden="true" className="mr-1">ⓘ</span>说明
              </button>
              {helpMenuOpen && (
                <div
                  data-testid="study-help-menu"
                  className={`absolute right-0 top-9 z-30 min-w-48 rounded border p-1 shadow-xl ${isAcademic ? 'border-slate/30 bg-ink text-parchment' : 'border-[#1a1a1a]/15 bg-white text-[#2a2420]'}`}
                >
                  {helpOptions.map(option => (
                    <button
                      key={option.id}
                      type="button"
                      data-testid={option.testId}
                      onClick={() => {
                        setHelpMenuOpen(false)
                        setOpenNote(value => value === option.id ? null : option.id)
                      }}
                      className={`block min-h-7 w-full rounded px-3 py-1.5 text-left text-xs hover:bg-ember/10 ${openNote === option.id ? 'text-ember' : ''}`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <StudyControlsGroup surface="home" fontMode="study" />
        </div>
      </header>
      <div data-testid="study-strategy-row" className="mb-3 flex justify-end [&_button]:min-h-7 [&_button]:h-7 [&_button]:w-auto [&_button]:px-2 [&_button]:text-xs"><StrategyToggle /></div>
      <DemoNotePopover noteId={openNote} anchorRef={helpButtonRef} onClose={() => setOpenNote(null)} theme={theme} />
      <Quote surface="home" />

      {firstUnsaved && <div className="my-4 flex items-center justify-between rounded-md border border-ember/25 bg-ember/5 px-4 py-3 text-[0.75em]"><span>继续未完成：{firstUnsaved.topic}</span><div className="flex gap-3"><button data-testid="wall-continue-unsaved-button" onClick={() => void withSessionReplaced(() => useStore.getState().restoreSession(firstUnsaved))} className={`min-h-7 ${isAcademic ? 'text-ember' : 'text-[#8a3a3a]'}`}>继续</button><button data-testid="wall-burn-unsaved-button" onClick={() => { useStore.getState().burnLiveSession(firstUnsaved.id); useStore.getState().removeUnsavedSession(firstUnsaved.id) }} className={`min-h-7 ${isAcademic ? 'text-red-300' : 'text-[#9b2c2c]'}`}>焚毁</button></div></div>}

      {visibleTopics.length === 0 && query && <div className="py-8 text-center"><p className={isAcademic ? 'text-parchment/80' : 'text-[#5c5046]'}>没有找到相关主题。</p><button onClick={() => useStore.getState().setStudySearchQuery('')} className={`mt-3 min-h-7 underline ${isAcademic ? 'text-ember' : 'text-[#8a3a3a]'}`}>清除搜索</button></div>}
      {merged.length === 0 && <div className="py-8 text-center"><p className={isAcademic ? 'text-parchment/80' : 'text-[#5c5046]'}>还没有学习主题。</p><button data-testid="study-wall-new-topic-button" onClick={() => openPreStudy({ mode: 'progress', topic: '', groupId: activeGroupId ?? 'default' })} className="mt-4 min-h-7 rounded bg-ember px-4 py-2 text-ink">开始新学习</button></div>}
      {showWildcard && (
        <div
          data-testid="study-wildcard-slot"
          className={`mb-5 grid grid-cols-1 gap-x-5 xl:grid-cols-2 [&_button[title="换一条"]]:!h-7 [&_button[title="换一条"]]:!w-7 ${
            isAcademic
              ? '[&_.text-wildcard]:!text-[#c9bcff] [&_button[title="换一条"]]:!text-parchment/85'
              : '[&_.text-wildcard]:!text-[#4b3585] [&_button[title="换一条"]]:!text-[#5c5046]'
          }`}
        >
          <WildCardRecCard onClickTopic={topic => openPreStudy({ mode: 'progress', topic, groupId: wildcardGroupId })} />
        </div>
      )}

      <PinnedSection scope="studyTopics" count={pinnedTopics.length}>
        <div data-testid="study-pinned-topic-list" className="columns-1 gap-x-5 xl:columns-2">{pinnedTopics.map(topic => {
          const group = effectiveGroups.find(item => item.id === topic.groupId) ?? effectiveGroups[0]
          return <PinnedTopicDnd key={topic.dirName} topic={topic} orderedTopics={pinnedTopics}><StudyTopicRow topic={topic} group={group} showGroupBadge /></PinnedTopicDnd>
        })}</div>
      </PinnedSection>

      {wallGroups.map(({ group, topics, recommendations }) => {
        const normalTopics = normalItems(topics, contentPins, 'studyTopics', topic => topic.dirName)
        const hasRecommendations = recommendations.length > 0
        if (!activeGroupId && query && normalTopics.length === 0 && !hasRecommendations) return null
        if (!activeGroupId && merged.length === 0 && normalTopics.length === 0 && !hasRecommendations) return null
        const recommendationCard = recommendations.includes('group')
          ? <GroupRecCard group={group} topics={merged.filter(topic => topic.groupId === group.id)} onClickTopic={topic => openPreStudy({ mode: 'progress', topic, groupId: group.id })} />
          : null
        const collapsed = !(expandedGroups[group.id] ?? true)
        return (
          <section key={group.id} data-group-section={group.id}>
            <div data-testid={`study-group-header-${group.id}`} className="group/header mb-3 mt-6 flex select-none items-center gap-1.5 py-1">
              <button
                type="button"
                onClick={() => useStore.getState().toggleStudyGroup(group.id)}
                aria-label={`${collapsed ? '展开' : '收起'}${group.name}`}
                aria-expanded={!collapsed}
                className={`inline-flex h-7 w-7 min-h-7 min-w-7 items-center justify-center rounded text-sm hover:text-ember ${isAcademic ? 'text-parchment/80' : 'text-[#5c5046]'}`}
              >
                {collapsed ? '▸' : '▾'}
              </button>
              <h2 className="font-serif">{group.name}</h2>
              <span className={isAcademic ? 'text-parchment/75' : 'text-[#5c5046]'}>{normalTopics.length}</span>
            </div>
            {!collapsed && (
              <div data-testid={`study-group-content-${group.id}`}>
                {normalTopics.length === 0 && merged.length === 0 ? null : (
                  <div data-testid={`study-group-list-${group.id}`} className={`columns-1 gap-x-5 border-t xl:columns-2 ${isAcademic ? 'border-parchment/10' : 'border-[#1a1a1a]/10'}`}>
                    {recommendationCard}
                    {normalTopics.map(topic => <StudyTopicRow key={topic.dirName} topic={topic} group={group} onBeginDrag={beginDrag} />)}
                    {normalTopics.length === 0 && <button data-testid="study-wall-new-topic-button" onClick={() => openPreStudy({ mode: 'progress', topic: '', groupId: group.id })} className={`py-5 text-xs underline ${isAcademic ? 'text-ember' : 'text-[#8a3a3a]'}`}>从本组开始</button>}
                  </div>
                )}
              </div>
            )}
          </section>
        )
      })}
      {dragState?.active && <GravityField groups={effectiveGroups} topics={library} draggingTopic={dragState.topic} dragPosition={{ x: dragState.currentX, y: dragState.currentY }} />}
    </AlbumWall>
  )
}
